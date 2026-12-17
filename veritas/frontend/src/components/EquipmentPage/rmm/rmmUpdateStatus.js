/**
 * Windows Update data reported by the RMM agent: how far it can be trusted.
 * Same rules as the server (backend/utils/rmm/rmmUpdates.js).
 */

/** Without a successful scan for this long, the pending count is no longer trusted. */
export const UPDATE_SCAN_STALE_HOURS = 72;

function toTime(value) {
  if (!value) return NaN;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : NaN;
}

/**
 * @param {object} updates inventory.updates
 * @param {number} [now]
 * @param {string|null} [fullInventoryAt] agents < 1.3 only looked for updates during a full
 *   inventory and sent no scan date: that inventory's date stands in for it.
 * @returns {{
 *   scheduled: boolean, known: boolean, fresh: boolean, inProgress: boolean, stuck: boolean,
 *   lastScanAt: string|null, ageHours: number|null, error: string|null, errorCode: string|null
 * }}
 * `scheduled`: agent 1.3+ (scans on its own). `known`: a scan ever succeeded.
 */
export function getRmmUpdateScanInfo(updates, now = Date.now(), fullInventoryAt = null) {
  const u = updates && typeof updates === "object" ? updates : {};
  const last = toTime(u.lastScanAt || (u.scanSource ? null : fullInventoryAt));
  const ageHours = Number.isFinite(last) ? Math.max(0, (now - last) / 3_600_000) : null;
  return {
    scheduled: Boolean(u.scanSource),
    known: ageHours != null,
    fresh: ageHours != null && ageHours <= UPDATE_SCAN_STALE_HOURS,
    inProgress: u.scanInProgress === true,
    stuck: u.scanStuck === true,
    lastScanAt: Number.isFinite(last) ? new Date(last).toISOString() : null,
    ageHours,
    error: u.scanError ? String(u.scanError) : null,
    errorCode: u.scanErrorCode ? String(u.scanErrorCode).toUpperCase() : null,
  };
}

/**
 * True when the pending count says nothing about today: the last successful scan is too old,
 * or an agent 1.3+ never managed one. Without any scan date (old data), the count is kept.
 */
export function isRmmUpdateScanUntrusted(scan) {
  return Boolean((scan.known && !scan.fresh) || (scan.scheduled && !scan.known));
}

/** Pending count of a scan that can be trusted, else null. */
export function getTrustedPendingCount(updates, now = Date.now(), fullInventoryAt = null) {
  const u = updates && typeof updates === "object" ? updates : {};
  const scan = getRmmUpdateScanInfo(u, now, fullInventoryAt);
  if (isRmmUpdateScanUntrusted(scan)) return null;
  const count = Number(u.pendingCount);
  if (Number.isFinite(count)) return count;
  return Array.isArray(u.pendingItems) ? u.pendingItems.length : null;
}

/**
 * Windows Update errors seen most often, by code: the console explains them in its own words
 * (keys of rmmActionsI18n `updates.errors`).
 */
const ERROR_KEYS = {
  "0X8024402C": "proxy",
  "0X80072EFD": "network",
  "0X80072EE2": "network",
  "0X80072F8F": "clock",
  "0X8024401C": "wsus",
  "0X80244022": "wsus",
  "0X80244017": "wsus",
  "0X80244019": "wsus",
  "0X8024401F": "wsus",
  "0X80070422": "serviceDisabled",
  "0X8024002E": "serviceDisabled",
  "0X80240438": "network",
  "0X8024A105": "network",
};

export function getUpdateErrorKey(code) {
  return ERROR_KEYS[String(code || "").toUpperCase()] || null;
}

/** Display group of an update (security first). */
export function getUpdateKind(item) {
  const classification = String(item?.classification || "").toLowerCase();
  if (item?.security === true || classification === "security") return "security";
  if (classification === "critical") return "critical";
  if (classification === "rollup") return "rollup";
  if (classification === "definition") return "definition";
  if (classification === "driver") return "driver";
  if (classification === "upgrade") return "upgrade";
  if (classification === "featurepack" || classification === "servicepack") return "feature";
  // Agents < 1.3 only sent the (translated) category name.
  if (!classification && /secur|sécurité|sicherheit|sicurezza|seguridad/i.test(item?.category || item?.title || "")) {
    return "security";
  }
  return "update";
}

/** Number of whole days since a date (null if unknown). */
export function daysSince(value, now = Date.now()) {
  const t = toTime(value);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86_400_000)) : null;
}
