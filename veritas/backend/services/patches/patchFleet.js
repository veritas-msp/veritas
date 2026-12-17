import { pool } from "../../database/db.js";
import { ensurePatchManagementSchema } from "../schema/ensurePatchManagementSchema.js";
import {
  fetchRmmSettings,
  effectiveOfflineThresholdMinutes,
  isAgentOnline,
} from "../../utils/rmm/rmmSettings.js";
import { getRmmPendingUpdateCount, getRmmUpdateScanState } from "../../utils/rmm/rmmUpdates.js";
import {
  buildKey,
  classifyExposure,
  compareDeviceExposure,
  readDeviceWindowsOs,
} from "../../utils/patches/patchExposure.js";

/**
 * Windows machines with the RMM agent, crossed with the CVE catalog (Cybersécurité › Correctifs).
 */

/** Share of the fixes of the month (vs the most patched build) under which a build is no longer serviced. */
const SERVICED_SHARE = 0.2;
const MAX_FLEET_CVES = 3000;
const MAX_DEVICE_CVES = 2000;

const SEVERITY_ORDER_SQL = `CASE c.severity WHEN 'critical' THEN 4 WHEN 'important' THEN 3 WHEN 'moderate' THEN 2 WHEN 'low' THEN 1 ELSE 0 END`;

const DEVICE_COLUMNS = (family) => `
  '${family}' AS family, e.id, e.name, e.client_id, c.name AS client_name,
  e.data->'os' AS os, e.data->>'systeme' AS systeme, e.data->>'platform' AS data_platform,
  e.data->>'lastFullInventoryAt' AS last_full_inventory_at,
  (e.data->'updates') - 'history' - 'driverItems' - 'optionalItems' - 'upgradeItems' AS updates,
  a.id AS agent_id, a.agent_version, a.last_seen_at, a.platform AS agent_platform`;

/** Windows machines followed by an active agent. `ids`: only these equipment ids. */
export async function listAgentDevices({ ids = null } = {}) {
  const params = [];
  let filter = "";
  if (ids) {
    params.push(ids);
    filter = `AND e.id = ANY($1::uuid[])`;
  }
  const { rows } = await pool.query(
    `SELECT ${DEVICE_COLUMNS("ordinateurs")}
       FROM v_b_clients_m_ordinateurs e
       JOIN v_b_rmm_agents a ON a.id = e.agent_id AND a.status = 'active'
       LEFT JOIN v_b_clients c ON c.id = e.client_id
      WHERE COALESCE(e.is_active, TRUE) ${filter}
     UNION ALL
     SELECT ${DEVICE_COLUMNS("serveurs")}
       FROM v_b_clients_m_servers e
       JOIN v_b_rmm_agents a ON a.id = e.agent_id AND a.status = 'active'
       LEFT JOIN v_b_clients c ON c.id = e.client_id
      WHERE COALESCE(e.is_active, TRUE) ${filter}`,
    params,
  );
  return rows;
}

function securityPendingCount(updates) {
  if (!updates || typeof updates !== "object") return 0;
  const n = Number(updates.securityPendingCount);
  if (Number.isFinite(n) && n >= 0) return n;
  const items = Array.isArray(updates.pendingItems) ? updates.pendingItems : [];
  return items.filter(
    (i) => ["security", "critical"].includes(String(i?.classification || "")) || i?.severity,
  ).length;
}

/**
 * Build revisions Microsoft still ships fixes for, and the latest cumulative update of each.
 * Serviced: the build is in the last big monthly document (Patch Tuesday) with a real share of
 * its fixes; a build that only appears for a handful of CVEs has left servicing.
 */
async function readBuildFacts() {
  const [latestRows, perDoc] = await Promise.all([
    pool.query(
      `SELECT DISTINCT ON (os_build, edition) os_build, edition, fixed_ubr, kb, released_at
         FROM v_b_cve_windows_fixes
        ORDER BY os_build, edition, fixed_ubr DESC`,
    ),
    pool.query(
      `SELECT os_build, edition, released_at, count(*)::int AS n
         FROM v_b_cve_windows_fixes
        GROUP BY os_build, edition, released_at`,
    ),
  ]);
  const latest = new Map();
  for (const r of latestRows.rows) {
    latest.set(buildKey(r.os_build, r.edition), {
      kb: r.kb,
      ubr: r.fixed_ubr,
      releasedAt: r.released_at,
    });
  }
  const serviced = new Set();
  const docs = new Map();
  for (const r of perDoc.rows) {
    const when = r.released_at ? new Date(r.released_at).toISOString() : "";
    if (!docs.has(when)) docs.set(when, []);
    docs.get(when).push(r);
  }
  const totals = [...docs.entries()].map(([when, rows]) => ({
    when,
    rows,
    total: rows.reduce((s, r) => s + r.n, 0),
  }));
  const biggest = totals.reduce((m, d) => Math.max(m, d.total), 0);
  const main = totals
    .filter((d) => d.total >= biggest * 0.5)
    .sort((a, b) => b.when.localeCompare(a.when))[0];
  if (main) {
    const top = main.rows.reduce((m, r) => Math.max(m, r.n), 0);
    for (const r of main.rows)
      if (r.n >= top * SERVICED_SHARE) serviced.add(buildKey(r.os_build, r.edition));
  }
  return { serviced, latest, catalogReady: latestRows.rows.length > 0 };
}

/** Missing fixes per distinct (build, edition, revision). */
async function readExposureCounts(tuples) {
  if (!tuples.length) return new Map();
  const { rows } = await pool.query(
    `WITH d AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(build int, edition text, ubr int)
     )
     SELECT d.build, d.edition, d.ubr,
            count(*)::int AS total,
            count(*) FILTER (WHERE c.severity = 'critical')::int AS critical,
            count(*) FILTER (WHERE c.exploited OR c.kev)::int AS exploited,
            count(*) FILTER (WHERE c.kev)::int AS kev,
            max(c.cvss)::float AS max_cvss,
            min(f.released_at) AS oldest_missing_at
       FROM d
       JOIN v_b_cve_windows_fixes f ON f.os_build = d.build AND f.edition = d.edition AND f.fixed_ubr > d.ubr
       JOIN v_b_cve_catalog c ON c.cve_id = f.cve_id
      GROUP BY d.build, d.edition, d.ubr`,
    [JSON.stringify(tuples)],
  );
  return new Map(rows.map((r) => [`${r.build}|${r.edition}|${r.ubr}`, r]));
}

function deviceKey(row) {
  return `${row.family}:${row.id}`;
}

/**
 * Every Windows machine of the fleet with its state against the catalog.
 * @param {{ now?: number }} [opts]
 */
export async function getPatchFleet({ now = Date.now() } = {}) {
  if (!(await ensurePatchManagementSchema()))
    throw new Error("Patch management schema unavailable");
  const [rows, facts, settings] = await Promise.all([
    listAgentDevices(),
    readBuildFacts(),
    fetchRmmSettings(),
  ]);
  const offlineMinutes = effectiveOfflineThresholdMinutes(
    settings.heartbeatIntervalMinutes,
    settings.offlineThresholdMinutes,
  );

  const devices = [];
  const tuples = new Map();
  for (const row of rows) {
    const os = readDeviceWindowsOs(
      { os: row.os, systeme: row.systeme, platform: row.data_platform },
      { family: row.family, platform: row.agent_platform || row.data_platform },
    );
    if (!os) continue;
    if (os.build != null && os.ubr != null) {
      const key = `${os.build}|${os.edition}|${os.ubr}`;
      if (!tuples.has(key))
        tuples.set(key, { build: os.build, edition: os.edition, ubr: os.ubr, n: 0 });
      tuples.get(key).n += 1;
    }
    devices.push({ row, os });
  }
  const counts = await readExposureCounts([...tuples.values()]);

  const out = devices.map(({ row, os }) => {
    const c =
      os.build != null && os.ubr != null ? counts.get(`${os.build}|${os.edition}|${os.ubr}`) : null;
    const exposure = classifyExposure({
      os,
      counts: c,
      catalogReady: facts.catalogReady,
      servicedBuilds: facts.serviced,
    });
    const latest =
      os.build != null ? facts.latest.get(buildKey(os.build, os.edition)) || null : null;
    const updates = row.updates && typeof row.updates === "object" ? row.updates : {};
    const scanUpdates =
      updates.lastScanAt || updates.scanSource
        ? updates
        : { ...updates, lastScanAt: row.last_full_inventory_at };
    const scan = getRmmUpdateScanState(scanUpdates, { now });
    return {
      key: deviceKey(row),
      family: row.family,
      id: row.id,
      name: row.name,
      clientId: row.client_id,
      clientName: row.client_name,
      agentId: row.agent_id,
      agentVersion: row.agent_version,
      online: isAgentOnline(row.last_seen_at, offlineMinutes),
      lastSeenAt: row.last_seen_at,
      os,
      scan: {
        lastScanAt: scan.lastScanAt,
        fresh: scan.fresh,
        scheduled: scan.scheduled,
        error: scan.error,
        errorCode: scan.errorCode,
      },
      pending: {
        total: getRmmPendingUpdateCount(updates),
        security: securityPendingCount(updates),
        kbs: (Array.isArray(updates.pendingItems) ? updates.pendingItems : [])
          .map((i) => i?.kb)
          .filter(Boolean)
          .slice(0, 30),
      },
      rebootRequired: updates.rebootRequired === true,
      exposure: {
        ...exposure,
        cves: c?.total || 0,
        critical: c?.critical || 0,
        exploited: c?.exploited || 0,
        kev: c?.kev || 0,
        maxCvss: c?.max_cvss ?? null,
        oldestMissingAt: c?.oldest_missing_at || null,
        latestKb: latest?.kb || null,
        latestUbr: latest?.ubr ?? null,
      },
    };
  });
  out.sort(compareDeviceExposure);

  const kpis = {
    devices: out.length,
    ok: 0,
    vulnerable: 0,
    exploited: 0,
    unknown: 0,
    unsupported: 0,
    critical: 0,
  };
  for (const d of out) {
    kpis[d.exposure.status] += 1;
    if (d.exposure.exploited > 0) kpis.exploited += 1;
    if (d.exposure.critical > 0) kpis.critical += 1;
  }
  return { devices: out, kpis, tuples: [...tuples.values()] };
}

/** DATE columns come back as local midnight: their own day, as YYYY-MM-DD. */
function day(value) {
  if (!(value instanceof Date)) return value || null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function mapCveRow(r) {
  return {
    cveId: r.cve_id,
    title: r.title,
    impact: r.impact,
    severity: r.severity,
    cvss: r.cvss == null ? null : Number(r.cvss),
    exploited: r.exploited,
    publiclyDisclosed: r.publicly_disclosed,
    releasedAt: r.released_at,
    kev: r.kev,
    kevAdded: day(r.kev_added),
    kevDue: day(r.kev_due),
    kevRansomware: r.kev_ransomware,
  };
}

/**
 * CVEs missing on at least one machine, with the builds that fix them (the console finds the
 * machines concerned from them) and how many machines are concerned.
 * @param {Array<{ build: number, edition: string, ubr: number, n?: number }>} tuples
 */
export async function getFleetCves(tuples) {
  if (!tuples.length) return [];
  const { rows } = await pool.query(
    `WITH d AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(build int, edition text, ubr int, n int)
     )
     SELECT c.*, sum(d.n)::int AS devices,
            array_remove(array_agg(DISTINCT f.kb), NULL) AS kbs,
            jsonb_agg(DISTINCT jsonb_build_object('build', f.os_build, 'edition', f.edition, 'fixedUbr', f.fixed_ubr, 'kb', f.kb)) AS fixes
       FROM d
       JOIN v_b_cve_windows_fixes f ON f.os_build = d.build AND f.edition = d.edition AND f.fixed_ubr > d.ubr
       JOIN v_b_cve_catalog c ON c.cve_id = f.cve_id
      GROUP BY c.cve_id
      ORDER BY (c.exploited OR c.kev) DESC, ${SEVERITY_ORDER_SQL} DESC, c.cvss DESC NULLS LAST, devices DESC, c.cve_id DESC
      LIMIT ${MAX_FLEET_CVES}`,
    [JSON.stringify(tuples)],
  );
  return rows.map((r) => ({
    ...mapCveRow(r),
    devices: r.devices,
    kbs: r.kbs || [],
    fixes: r.fixes || [],
  }));
}

/** CVEs one machine is missing. */
export async function getDeviceCves({ family, id }) {
  if (!(await ensurePatchManagementSchema()))
    throw new Error("Patch management schema unavailable");
  const rows = (await listAgentDevices({ ids: [id] })).filter((r) => r.family === family);
  const row = rows[0];
  if (!row) return null;
  const os = readDeviceWindowsOs(
    { os: row.os, systeme: row.systeme, platform: row.data_platform },
    { family: row.family, platform: row.agent_platform || row.data_platform },
  );
  if (!os || os.build == null || os.ubr == null) return { os, cves: [], truncated: false };
  const { rows: cves } = await pool.query(
    `SELECT c.*, f.fixed_ubr, f.kb, f.kbs
       FROM v_b_cve_windows_fixes f
       JOIN v_b_cve_catalog c ON c.cve_id = f.cve_id
      WHERE f.os_build = $1 AND f.edition = $2 AND f.fixed_ubr > $3
      ORDER BY (c.exploited OR c.kev) DESC, ${SEVERITY_ORDER_SQL} DESC, c.cvss DESC NULLS LAST, c.cve_id DESC
      LIMIT ${MAX_DEVICE_CVES + 1}`,
    [os.build, os.edition, os.ubr],
  );
  return {
    os,
    truncated: cves.length > MAX_DEVICE_CVES,
    cves: cves.slice(0, MAX_DEVICE_CVES).map((r) => ({
      ...mapCveRow(r),
      fixedUbr: r.fixed_ubr,
      kb: r.kb,
      kbs: r.kbs || [],
    })),
  };
}
