/**
 * Which Windows build a machine runs, and what that says once compared with the catalog of
 * fixes (see msrcCvrf.js). Pure functions: the queries live in services/patches.
 */

function toInt(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * Windows version reported by the agent inventory (equipment `data`), or null when the machine
 * does not run Windows.
 * @param {any} data equipment data (data.os from the agent)
 * @param {{ family?: string, platform?: string | null }} [opts]
 */
export function readDeviceWindowsOs(data, { family = "ordinateurs", platform = null } = {}) {
  const d = data && typeof data === "object" ? data : {};
  const os = d.os && typeof d.os === "object" ? d.os : {};
  const name = String(os.name || d.systeme || "").trim();
  const plat = String(platform || d.platform || "").toLowerCase();
  const isWindows = plat ? plat === "windows" : /windows/i.test(name);
  if (!isWindows) return null;
  let build = toInt(os.build);
  if (build == null) {
    const m = /^\d+\.\d+\.(\d+)/.exec(String(os.version || ""));
    if (m) build = toInt(m[1]);
  }
  const ubr = toInt(os.ubr);
  const edition = family === "serveurs" || /server/i.test(name) ? "server" : "client";
  return {
    name: name || null,
    displayVersion: os.displayVersion ? String(os.displayVersion) : null,
    build,
    ubr,
    edition,
    version: build != null && ubr != null ? `10.0.${build}.${ubr}` : null,
  };
}

export function buildKey(build, edition) {
  return `${build}|${edition}`;
}

/**
 * State of a machine against the catalog.
 * - unknown: no catalog yet, or the agent does not report the build revision;
 * - unsupported: Microsoft no longer ships fixes for this build (end of servicing, preview build);
 * - vulnerable: at least one fix published for its build is missing;
 * - ok: every fix of the catalog period is installed.
 * @param {{
 *   os: ReturnType<typeof readDeviceWindowsOs>,
 *   counts?: { total?: number } | null,
 *   catalogReady: boolean,
 *   servicedBuilds: Set<string>,
 * }} input
 * @returns {{ status: "ok" | "vulnerable" | "unknown" | "unsupported", reason: string | null }}
 */
export function classifyExposure({ os, counts, catalogReady, servicedBuilds }) {
  if (!catalogReady) return { status: "unknown", reason: "catalog" };
  if (!os || os.build == null || os.ubr == null) return { status: "unknown", reason: "noBuild" };
  if (!servicedBuilds.has(buildKey(os.build, os.edition))) {
    return { status: "unsupported", reason: "notServiced" };
  }
  if ((counts?.total || 0) > 0) return { status: "vulnerable", reason: null };
  return { status: "ok", reason: null };
}

const STATUS_ORDER = { vulnerable: 0, unsupported: 1, unknown: 2, ok: 3 };

/** Most urgent first: exploited, then critical, then the number of missing fixes. */
export function compareDeviceExposure(a, b) {
  const sa = STATUS_ORDER[a.exposure?.status] ?? 9;
  const sb = STATUS_ORDER[b.exposure?.status] ?? 9;
  if (sa !== sb) return sa - sb;
  const ea = a.exposure || {};
  const eb = b.exposure || {};
  return (
    (eb.exploited || 0) - (ea.exploited || 0) ||
    (eb.critical || 0) - (ea.critical || 0) ||
    (eb.cves || 0) - (ea.cves || 0) ||
    String(a.name || "").localeCompare(String(b.name || ""))
  );
}
