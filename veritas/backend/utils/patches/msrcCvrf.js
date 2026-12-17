/**
 * Windows vulnerabilities from Microsoft's monthly security update documents (MSRC CVRF API,
 * https://api.msrc.microsoft.com/cvrf/v3.0) and from CISA's catalog of exploited ones (KEV).
 *
 * Only what can be checked on a machine is kept: a CVE fixed in a Windows cumulative update,
 * with the build it brings ("10.0.26100.10248" → build 26100, revision 10248). A machine whose
 * build matches and whose revision (UBR) is lower is missing the fix. Windows 11 24H2 and
 * Server 2025 share build 26100 with different updates: fixes are kept per edition.
 */

export const MSRC_API_BASE = "https://api.msrc.microsoft.com/cvrf/v3.0";
export const CISA_KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

const SEVERITY_RANK = { critical: 4, important: 3, moderate: 2, low: 1 };

/** "critical" | "important" | "moderate" | "low" | null */
export function normalizeSeverity(value) {
  const key = String(value || "")
    .trim()
    .toLowerCase();
  return SEVERITY_RANK[key] ? key : null;
}

export function severityRank(value) {
  return SEVERITY_RANK[normalizeSeverity(value)] || 0;
}

/** "10.0.26100.10248" → { build: 26100, ubr: 10248 }; other products (6.2.9200…, 2.8.1) included. */
export function parseFixedBuild(value) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(String(value || "").trim());
  if (!m) return null;
  const build = Number(m[3]);
  const ubr = Number(m[4]);
  if (!Number.isSafeInteger(build) || !Number.isSafeInteger(ubr)) return null;
  return { major: Number(m[1]), minor: Number(m[2]), build, ubr };
}

/**
 * Windows operating system named by an MSRC product, or null for anything else (Office,
 * Defender, WSL, Windows Admin Center…).
 * @returns {{ edition: "client" | "server" } | null}
 */
export function windowsProductEdition(name) {
  const n = String(name || "").trim();
  if (/^Windows Server \d{4}/i.test(n)) return { edition: "server" };
  if (/^Windows (10|11)\b/i.test(n)) return { edition: "client" };
  return null;
}

/** "Publicly Disclosed:No;Exploited:Yes;Latest Software Release:…" */
export function parseExploitStatus(value) {
  const out = { exploited: false, publiclyDisclosed: false };
  for (const part of String(value || "").split(";")) {
    const [rawKey, rawValue] = part.split(":");
    const key = String(rawKey || "")
      .trim()
      .toLowerCase();
    const yes = /^\s*yes\s*$/i.test(String(rawValue || ""));
    if (key === "exploited") out.exploited = yes;
    if (key === "publicly disclosed") out.publiclyDisclosed = yes;
  }
  return out;
}

function text(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "object" && typeof value.Value === "string") return value.Value.trim();
  return "";
}

function validDate(value) {
  let s = String(value || "").trim();
  // CVRF dates without a zone are UTC ("2026-12-08T08:00:00").
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s += "Z";
  const t = Date.parse(s);
  // CVRF writes "0001-01-01T00:00:00" for "not specified".
  return Number.isFinite(t) && t > Date.UTC(2000, 0, 1) ? new Date(t).toISOString() : null;
}

function normalizeKb(value) {
  const m = /^(?:KB)?(\d{6,8})$/i.exec(String(value || "").trim());
  return m ? `KB${m[1]}` : null;
}

/**
 * Reads one monthly document.
 * @param {any} doc parsed JSON of /cvrf/{id}
 * @param {{ releasedAt?: string | null }} [opts] release date of the document (from /updates)
 * @returns {{
 *   cves: Array<{ cveId: string, title: string, impact: string | null, severity: string | null,
 *     cvss: number | null, exploited: boolean, publiclyDisclosed: boolean, releasedAt: string | null }>,
 *   fixes: Array<{ cveId: string, build: number, edition: "client" | "server", fixedUbr: number,
 *     kb: string | null, kbs: string[], products: string[] }>,
 * }}
 */
export function parseCvrfDocument(doc, { releasedAt = null } = {}) {
  const productNames = new Map();
  for (const p of doc?.ProductTree?.FullProductName || []) {
    if (p?.ProductID) productNames.set(String(p.ProductID), text(p.Value) || String(p.Value || ""));
  }
  const windowsProducts = new Map();
  for (const [id, name] of productNames) {
    const info = windowsProductEdition(name);
    if (info) windowsProducts.set(id, { name, edition: info.edition });
  }

  const cves = [];
  const fixes = [];
  for (const v of Array.isArray(doc?.Vulnerability) ? doc.Vulnerability : []) {
    const cveId = String(v?.CVE || "")
      .trim()
      .toUpperCase();
    if (!/^CVE-\d{4}-\d{4,}$/.test(cveId)) continue;

    // build|edition → lowest fixed revision (a later re-release lists more updates: any one fixes it).
    const perBuild = new Map();
    const windowsIds = new Set();
    for (const r of Array.isArray(v.Remediations) ? v.Remediations : []) {
      // Type 2 = vendor fix; hotpatch builds are numbered apart from the cumulative updates.
      if (r?.Type !== 2 || String(r.SubType || "") !== "Security Update") continue;
      const fixed = parseFixedBuild(r.FixedBuild);
      if (!fixed || fixed.major !== 10) continue;
      const kb = normalizeKb(text(r.Description));
      for (const pid of Array.isArray(r.ProductID) ? r.ProductID : []) {
        const product = windowsProducts.get(String(pid));
        if (!product) continue;
        windowsIds.add(String(pid));
        const key = `${fixed.build}|${product.edition}`;
        let entry = perBuild.get(key);
        if (!entry) {
          entry = {
            cveId,
            build: fixed.build,
            edition: product.edition,
            fixedUbr: fixed.ubr,
            kb,
            kbs: new Set(),
            products: new Set(),
          };
          perBuild.set(key, entry);
        }
        if (fixed.ubr < entry.fixedUbr) {
          entry.fixedUbr = fixed.ubr;
          entry.kb = kb;
        }
        if (kb) entry.kbs.add(kb);
        entry.products.add(product.name);
      }
    }
    if (!perBuild.size) continue;

    let severity = null;
    let impact = null;
    let exploited = false;
    let publiclyDisclosed = false;
    for (const t of Array.isArray(v.Threats) ? v.Threats : []) {
      const ids = Array.isArray(t?.ProductID) ? t.ProductID.map(String) : [];
      const concernsWindows = !ids.length || ids.some((id) => windowsIds.has(id));
      if (!concernsWindows) continue;
      const value = text(t.Description);
      if (t.Type === 3) {
        const s = normalizeSeverity(value);
        if (severityRank(s) > severityRank(severity)) severity = s;
      } else if (t.Type === 0 && value && !impact) {
        impact = value;
      } else if (t.Type === 1) {
        const status = parseExploitStatus(value);
        exploited = exploited || status.exploited;
        publiclyDisclosed = publiclyDisclosed || status.publiclyDisclosed;
      }
    }
    let cvss = null;
    for (const set of Array.isArray(v.CVSSScoreSets) ? v.CVSSScoreSets : []) {
      const ids = Array.isArray(set?.ProductID) ? set.ProductID.map(String) : [];
      if (ids.length && !ids.some((id) => windowsIds.has(id))) continue;
      const score = Number(set?.BaseScore);
      if (Number.isFinite(score) && score > 0 && (cvss == null || score > cvss)) cvss = score;
    }
    const history = Array.isArray(v.RevisionHistory) ? v.RevisionHistory : [];
    const firstRevision = history.map((h) => validDate(h?.Date)).find(Boolean) || null;

    cves.push({
      cveId,
      title: text(v.Title).slice(0, 300),
      impact: impact ? impact.slice(0, 80) : null,
      severity,
      cvss,
      exploited,
      publiclyDisclosed,
      releasedAt: firstRevision || validDate(releasedAt),
    });
    for (const entry of perBuild.values()) {
      fixes.push({
        ...entry,
        kbs: [...entry.kbs].sort(),
        products: [...entry.products].sort(),
      });
    }
  }
  return { cves, fixes };
}

/**
 * Monthly documents worth reading: released within the last `months` months.
 * @param {any} index parsed JSON of /updates
 */
export function selectCvrfDocuments(index, { months = 12, now = Date.now() } = {}) {
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - months);
  const docs = [];
  for (const item of Array.isArray(index?.value) ? index.value : []) {
    const id = String(item?.ID || "").trim();
    const released = Date.parse(item?.InitialReleaseDate || "");
    if (!id || !/^[A-Za-z0-9-]{4,20}$/.test(id) || !Number.isFinite(released)) continue;
    if (released < since.getTime() || released > now + 86_400_000) continue;
    docs.push({
      id,
      title: String(item.DocumentTitle || id).slice(0, 200),
      releasedAt: new Date(released).toISOString(),
      revisedAt: validDate(item.CurrentReleaseDate) || new Date(released).toISOString(),
      url: `${MSRC_API_BASE}/cvrf/${encodeURIComponent(id)}`,
    });
  }
  return docs.sort((a, b) => a.releasedAt.localeCompare(b.releasedAt));
}

/**
 * CISA "Known Exploited Vulnerabilities" feed → Map CVE → details.
 * @returns {{ version: string | null, released: string | null, entries: Map<string, object> }}
 */
export function parseKevCatalog(feed) {
  const entries = new Map();
  for (const item of Array.isArray(feed?.vulnerabilities) ? feed.vulnerabilities : []) {
    const cveId = String(item?.cveID || "")
      .trim()
      .toUpperCase();
    if (!/^CVE-\d{4}-\d{4,}$/.test(cveId)) continue;
    entries.set(cveId, {
      cveId,
      dateAdded: /^\d{4}-\d{2}-\d{2}$/.test(item.dateAdded || "") ? item.dateAdded : null,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate || "") ? item.dueDate : null,
      ransomware: String(item.knownRansomwareCampaignUse || "").toLowerCase() === "known",
      name: String(item.vulnerabilityName || "").slice(0, 300),
    });
  }
  return {
    version: feed?.catalogVersion ? String(feed.catalogVersion).slice(0, 40) : null,
    released: validDate(feed?.dateReleased),
    entries,
  };
}
