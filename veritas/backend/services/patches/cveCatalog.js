import { pool } from "../../database/db.js";
import { runWithoutAudit } from "../../utils/platform/auditContext.ts";
import { ensurePatchManagementSchema } from "../schema/ensurePatchManagementSchema.js";
import {
  CISA_KEV_URL,
  MSRC_API_BASE,
  parseCvrfDocument,
  parseKevCatalog,
  selectCvrfDocuments,
} from "../../utils/patches/msrcCvrf.js";

/**
 * Local copy of the Windows vulnerabilities (Cybersécurité › Correctifs).
 *
 * Once a day: Microsoft's list of monthly security documents, each document of the last
 * CATALOG_MONTHS months read again only when Microsoft revised it (recent ones) or once a week
 * (older ones, they weigh ~20 MB each), then CISA's list of exploited vulnerabilities.
 * Reference data, not business data: written without audit log entries.
 */

export const CATALOG_MONTHS = 12;
const INDEX_SOURCE = "msrc:index";
const KEV_SOURCE = "kev";
const SYNC_INTERVAL_MS = 24 * 3_600_000;
const RETRY_AFTER_ERROR_MS = 3 * 3_600_000;
const RECENT_DOC_MS = 100 * 86_400_000;
const OLD_DOC_REFRESH_MS = 7 * 86_400_000;
const FETCH_TIMEOUT_MS = 180_000;

let running = null;
let progress = null;

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": "Veritas (patch catalog)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${new URL(url).host})`);
  return res.json();
}

async function readStates(db = pool) {
  const { rows } = await db.query(`SELECT * FROM v_b_cve_feed_state`);
  return new Map(rows.map((r) => [r.source, r]));
}

async function writeState(source, fields, db = pool) {
  await db.query(
    `INSERT INTO v_b_cve_feed_state (source, title, revision, released_at, fetched_at, checked_at, item_count, error)
     VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7)
     ON CONFLICT (source) DO UPDATE SET
       title = COALESCE(EXCLUDED.title, v_b_cve_feed_state.title),
       revision = COALESCE(EXCLUDED.revision, v_b_cve_feed_state.revision),
       released_at = COALESCE(EXCLUDED.released_at, v_b_cve_feed_state.released_at),
       fetched_at = COALESCE(EXCLUDED.fetched_at, v_b_cve_feed_state.fetched_at),
       checked_at = NOW(),
       item_count = COALESCE(EXCLUDED.item_count, v_b_cve_feed_state.item_count),
       error = EXCLUDED.error`,
    [
      source,
      fields.title ?? null,
      fields.revision ?? null,
      fields.releasedAt ?? null,
      fields.fetchedAt ?? null,
      fields.itemCount ?? null,
      fields.error ? String(fields.error).slice(0, 500) : null,
    ],
  );
}

/** Replaces what a monthly document brought (its CVEs and their fixed builds). */
async function storeDocument(doc, parsed) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ids = parsed.cves.map((c) => c.cveId);
    await client.query(
      `DELETE FROM v_b_cve_windows_fixes
        WHERE cve_id IN (SELECT cve_id FROM v_b_cve_catalog WHERE source_doc = $1) OR cve_id = ANY($2::text[])`,
      [doc.id, ids],
    );
    await client.query(
      `DELETE FROM v_b_cve_catalog WHERE source_doc = $1 AND NOT (cve_id = ANY($2::text[]))`,
      [doc.id, ids],
    );
    if (parsed.cves.length) {
      await client.query(
        `INSERT INTO v_b_cve_catalog
           (cve_id, title, impact, severity, cvss, exploited, publicly_disclosed, released_at, source_doc, updated_at)
         SELECT x.cve_id, x.title, x.impact, x.severity, x.cvss, x.exploited, x.publicly_disclosed, x.released_at, $2, NOW()
           FROM jsonb_to_recordset($1::jsonb) AS x(cve_id text, title text, impact text, severity text, cvss numeric,
                exploited boolean, publicly_disclosed boolean, released_at timestamptz)
         ON CONFLICT (cve_id) DO UPDATE SET
           title = EXCLUDED.title, impact = EXCLUDED.impact, severity = EXCLUDED.severity, cvss = EXCLUDED.cvss,
           exploited = EXCLUDED.exploited, publicly_disclosed = EXCLUDED.publicly_disclosed,
           released_at = EXCLUDED.released_at, source_doc = EXCLUDED.source_doc, updated_at = NOW()`,
        [
          JSON.stringify(
            parsed.cves.map((c) => ({
              cve_id: c.cveId,
              title: c.title,
              impact: c.impact,
              severity: c.severity,
              cvss: c.cvss,
              exploited: c.exploited,
              publicly_disclosed: c.publiclyDisclosed,
              released_at: c.releasedAt || doc.releasedAt,
            })),
          ),
          doc.id,
        ],
      );
    }
    if (parsed.fixes.length) {
      await client.query(
        `INSERT INTO v_b_cve_windows_fixes (cve_id, os_build, edition, fixed_ubr, kb, kbs, products, released_at)
         SELECT x.cve_id, x.os_build, x.edition, x.fixed_ubr, x.kb,
                ARRAY(SELECT jsonb_array_elements_text(x.kbs)), ARRAY(SELECT jsonb_array_elements_text(x.products)), $2
           FROM jsonb_to_recordset($1::jsonb) AS x(cve_id text, os_build int, edition text, fixed_ubr int, kb text,
                kbs jsonb, products jsonb)
         ON CONFLICT (cve_id, os_build, edition) DO UPDATE SET
           fixed_ubr = LEAST(v_b_cve_windows_fixes.fixed_ubr, EXCLUDED.fixed_ubr),
           kb = CASE WHEN EXCLUDED.fixed_ubr < v_b_cve_windows_fixes.fixed_ubr THEN EXCLUDED.kb ELSE v_b_cve_windows_fixes.kb END,
           kbs = ARRAY(SELECT DISTINCT unnest(v_b_cve_windows_fixes.kbs || EXCLUDED.kbs)),
           products = ARRAY(SELECT DISTINCT unnest(v_b_cve_windows_fixes.products || EXCLUDED.products))`,
        [
          JSON.stringify(
            parsed.fixes.map((f) => ({
              cve_id: f.cveId,
              os_build: f.build,
              edition: f.edition,
              fixed_ubr: f.fixedUbr,
              kb: f.kb,
              kbs: f.kbs,
              products: f.products,
            })),
          ),
          doc.releasedAt,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function applyKev(kev) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE v_b_cve_catalog SET kev = FALSE, kev_added = NULL, kev_due = NULL, kev_ransomware = FALSE WHERE kev`,
    );
    const entries = [...kev.entries.values()].map((e) => ({
      cve_id: e.cveId,
      added: e.dateAdded,
      due: e.dueDate,
      ransomware: e.ransomware,
    }));
    if (entries.length) {
      await client.query(
        `UPDATE v_b_cve_catalog c
            SET kev = TRUE, kev_added = x.added::date, kev_due = x.due::date, kev_ransomware = x.ransomware
           FROM jsonb_to_recordset($1::jsonb) AS x(cve_id text, added text, due text, ransomware boolean)
          WHERE c.cve_id = x.cve_id`,
        [JSON.stringify(entries)],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function needsFetch(doc, state, { force, now }) {
  if (force || !state?.fetched_at || state.error) return true;
  if (state.revision === doc.revisedAt) return false;
  const recent = now - Date.parse(doc.releasedAt) < RECENT_DOC_MS;
  return recent || now - new Date(state.fetched_at).getTime() > OLD_DOC_REFRESH_MS;
}

async function runSync({ force = false, fetchImpl = fetch, months = CATALOG_MONTHS } = {}) {
  const now = Date.now();
  progress = { phase: "index", done: 0, total: 0 };
  let index;
  try {
    index = await fetchJson(`${MSRC_API_BASE}/updates`, fetchImpl);
  } catch (err) {
    await writeState(INDEX_SOURCE, { error: `Microsoft: ${err.message}` });
    throw err;
  }
  const docs = selectCvrfDocuments(index, { months, now });
  const states = await readStates();
  progress = { phase: "documents", done: 0, total: docs.length };
  let failures = 0;
  for (const doc of docs) {
    const source = `msrc:${doc.id}`;
    if (needsFetch(doc, states.get(source), { force, now })) {
      progress = { ...progress, doc: doc.id };
      try {
        const parsed = parseCvrfDocument(await fetchJson(doc.url, fetchImpl), {
          releasedAt: doc.releasedAt,
        });
        await storeDocument(doc, parsed);
        await writeState(source, {
          title: doc.title,
          revision: doc.revisedAt,
          releasedAt: doc.releasedAt,
          fetchedAt: new Date().toISOString(),
          itemCount: parsed.cves.length,
        });
      } catch (err) {
        failures += 1;
        console.warn(`[patches] ${doc.id}: ${err.message}`);
        await writeState(source, {
          title: doc.title,
          releasedAt: doc.releasedAt,
          error: err.message,
        });
      }
    }
    progress = { ...progress, done: progress.done + 1 };
  }
  // Documents that left the period: their CVEs go (and their fixes with them).
  const keep = docs.map((d) => d.id);
  if (keep.length) {
    await pool.query(`DELETE FROM v_b_cve_catalog WHERE NOT (source_doc = ANY($1::text[]))`, [
      keep,
    ]);
    await pool.query(
      `DELETE FROM v_b_cve_feed_state WHERE source LIKE 'msrc:%' AND source <> $2 AND NOT (source = ANY($1::text[]))`,
      [keep.map((id) => `msrc:${id}`), INDEX_SOURCE],
    );
  }

  progress = { phase: "kev", done: docs.length, total: docs.length };
  try {
    const kev = parseKevCatalog(await fetchJson(CISA_KEV_URL, fetchImpl));
    await applyKev(kev);
    await writeState(KEV_SOURCE, {
      title: "CISA Known Exploited Vulnerabilities",
      revision: kev.version,
      releasedAt: kev.released,
      fetchedAt: new Date().toISOString(),
      itemCount: kev.entries.size,
    });
  } catch (err) {
    console.warn(`[patches] CISA KEV: ${err.message}`);
    await writeState(KEV_SOURCE, {
      title: "CISA Known Exploited Vulnerabilities",
      error: err.message,
    });
  }
  await writeState(INDEX_SOURCE, {
    title: "Microsoft Security Updates",
    fetchedAt: new Date().toISOString(),
    itemCount: docs.length,
    error: failures ? `${failures} document(s) could not be read` : null,
  });
  return { documents: docs.length, failures };
}

/**
 * Brings the catalog up to date (one run at a time: a second call gets the running one).
 * @param {{ force?: boolean, fetchImpl?: typeof fetch, months?: number }} [opts]
 */
export function syncCveCatalog(opts = {}) {
  if (running) return running;
  running = (async () => {
    if (!(await ensurePatchManagementSchema()))
      throw new Error("Patch management schema unavailable");
    return runWithoutAudit(() => runSync(opts));
  })().finally(() => {
    running = null;
    progress = null;
  });
  return running;
}

export function isCatalogSyncRunning() {
  return Boolean(running);
}

/** True when the daily check is due (sooner after a failure). */
export async function isCatalogSyncDue(now = Date.now()) {
  if (running) return false;
  if (!(await ensurePatchManagementSchema())) return false;
  const { rows } = await pool.query(
    `SELECT checked_at, fetched_at, error FROM v_b_cve_feed_state WHERE source = $1`,
    [INDEX_SOURCE],
  );
  const state = rows[0];
  if (!state?.checked_at) return true;
  const checked = new Date(state.checked_at).getTime();
  return (
    now - checked > (state.error && !state.fetched_at ? RETRY_AFTER_ERROR_MS : SYNC_INTERVAL_MS)
  );
}

/** What the console shows about the catalog. */
export async function getCatalogStatus() {
  if (!(await ensurePatchManagementSchema()))
    return { ready: false, syncing: false, documents: [] };
  const [states, counts] = await Promise.all([
    readStates(),
    pool.query(
      `SELECT count(*)::int AS cves, count(*) FILTER (WHERE kev)::int AS kev,
              count(*) FILTER (WHERE exploited OR kev)::int AS exploited
         FROM v_b_cve_catalog`,
    ),
  ]);
  const index = states.get(INDEX_SOURCE) || null;
  const kev = states.get(KEV_SOURCE) || null;
  const documents = [...states.values()]
    .filter((s) => s.source.startsWith("msrc:") && s.source !== INDEX_SOURCE)
    .map((s) => ({
      id: s.source.slice(5),
      title: s.title,
      releasedAt: s.released_at,
      fetchedAt: s.fetched_at,
      cves: s.item_count,
      error: s.error,
    }))
    .sort((a, b) => new Date(b.releasedAt || 0).getTime() - new Date(a.releasedAt || 0).getTime());
  const c = counts.rows[0] || {};
  return {
    ready: (c.cves || 0) > 0,
    syncing: Boolean(running),
    progress: progress ? { ...progress } : null,
    months: CATALOG_MONTHS,
    cveCount: c.cves || 0,
    kevCount: c.kev || 0,
    exploitedCount: c.exploited || 0,
    lastCheckAt: index?.checked_at || null,
    lastSuccessAt: index?.fetched_at || null,
    error: index?.error || null,
    kev: kev
      ? {
          version: kev.revision,
          fetchedAt: kev.fetched_at,
          count: kev.item_count,
          error: kev.error,
        }
      : null,
    latestDocument: documents[0] || null,
    documents,
  };
}
