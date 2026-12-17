/**
 * OS updates reported by the RMM agent (inventory.updates).
 *
 * Agents 1.3+ (`scanSource` set) scan Windows Update on their own schedule and send, with every
 * heartbeat, a summary of their last scan; the update lists and the history come only with a new
 * scan (or a full sync). Older agents send the scan only with a full sync.
 */

/** Lists sent only when the scan changed: kept from the previous heartbeat otherwise. */
export const RMM_UPDATE_DETAIL_KEYS = [
  "pendingItems",
  "driverItems",
  "optionalItems",
  "upgradeItems",
  "history",
];

/** Without a successful scan for this long, the pending count is no longer trusted. */
export const DEFAULT_UPDATE_SCAN_STALE_HOURS = 72;

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function toTime(value) {
  if (!value) return NaN;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : NaN;
}

/**
 * Merges a new `updates` block into the stored one.
 * @param {object|null} previous stored inventory.updates
 * @param {object|null} next inventory.updates from the agent
 * @param {{ now?: Date }} [opts]
 */
export function mergeRmmUpdates(previous, next, { now = new Date() } = {}) {
  const prev = asObject(previous) || {};
  const incoming = asObject(next);
  if (!incoming) return previous ?? undefined;

  let merged;
  if (incoming.scanSource) {
    // The summary always describes the agent's last scan: take it as is, fields absent included
    // (a cleared scanError must not survive). Lists stay only if they belong to that same scan.
    merged = { ...incoming };
    const sameScan = Boolean(incoming.scanId) && incoming.scanId === prev.scanId;
    const hasDetails = RMM_UPDATE_DETAIL_KEYS.some((key) => incoming[key] !== undefined);
    if (!hasDetails) {
      if (sameScan) {
        for (const key of RMM_UPDATE_DETAIL_KEYS) {
          if (prev[key] !== undefined) merged[key] = prev[key];
        }
        if (prev.detailsMissing) merged.detailsMissing = true;
      } else if (incoming.lastScanAt) {
        // Counts of a scan whose lists never reached us: say so rather than show older lists.
        merged.detailsMissing = true;
      }
    }
  } else {
    // Agents < 1.3: light heartbeats bring hotfixes and the reboot flag, full syncs the scan.
    merged = { ...prev, ...incoming };
    merged.pendingItems = incoming.pendingItems ?? prev.pendingItems;
    merged.driverItems = incoming.driverItems ?? prev.driverItems;
    merged.pendingCount = incoming.pendingCount ?? prev.pendingCount;
    merged.driverCount = incoming.driverCount ?? prev.driverCount;
    merged.pending = incoming.pending ?? prev.pending;
    // A newer successful scan clears the error of an older failed one.
    const newScan = toTime(incoming.lastScanAt) > (toTime(prev.lastScanAt) || 0);
    if (newScan && incoming.scanError === undefined) delete merged.scanError;
    for (const key of RMM_UPDATE_DETAIL_KEYS) {
      if (merged[key] === undefined) delete merged[key];
    }
  }

  // Pending reboot: remember since when (the agent only reports a flag).
  if (merged.rebootRequired === true) {
    merged.rebootRequiredSince =
      prev.rebootRequired === true && prev.rebootRequiredSince
        ? prev.rebootRequiredSince
        : now.toISOString();
  } else {
    delete merged.rebootRequiredSince;
  }
  return merged;
}

/** Number of pending updates; `pending` is a boolean on every agent, never a count. */
export function getRmmPendingUpdateCount(updates) {
  const u = asObject(updates);
  if (!u) return 0;
  const count = Number(u.pendingCount ?? u.count);
  if (Number.isFinite(count) && count > 0) return count;
  if (Array.isArray(u.pendingItems)) return u.pendingItems.length;
  if (Array.isArray(u.pending)) return u.pending.length;
  return 0;
}

/**
 * How much the update data can be trusted.
 * @returns {{
 *   scheduled: boolean, known: boolean, fresh: boolean, lastScanAt: string|null,
 *   ageHours: number|null, error: string|null, errorCode: string|null, stuck: boolean
 * }}
 * `scheduled`: the agent scans on its own (1.3+). `known`: a scan ever succeeded.
 * `fresh`: the last successful scan is younger than `staleHours`.
 */
export function getRmmUpdateScanState(
  updates,
  { now = Date.now(), staleHours = DEFAULT_UPDATE_SCAN_STALE_HOURS } = {},
) {
  const u = asObject(updates) || {};
  const last = toTime(u.lastScanAt);
  const ageHours = Number.isFinite(last) ? Math.max(0, (now - last) / 3_600_000) : null;
  return {
    scheduled: Boolean(u.scanSource),
    known: ageHours != null,
    fresh: ageHours != null && ageHours <= staleHours,
    lastScanAt: Number.isFinite(last) ? new Date(last).toISOString() : null,
    ageHours: ageHours == null ? null : Math.round(ageHours * 10) / 10,
    error: u.scanError ? String(u.scanError) : null,
    errorCode: u.scanErrorCode ? String(u.scanErrorCode) : null,
    stuck: u.scanStuck === true,
  };
}

function daysSince(value, now) {
  const t = toTime(value);
  return Number.isFinite(t) ? (now - t) / 86_400_000 : null;
}

/**
 * Supervision criteria from the update data of an online RMM agent.
 * @param {object} updates inventory.updates
 * @param {{ now?: number, scanStaleHours?: number, securityOverdueDays?: number, rebootPendingDays?: number }} t
 * @returns {Array<{ key: string, detail: object }>}
 */
export function evaluateRmmUpdateCriteria(updates, t = {}) {
  const u = asObject(updates);
  if (!u) return [];
  const now = t.now ?? Date.now();
  const out = [];

  // Only agents that scan on their own can be blamed for an old scan.
  if (u.scanSource) {
    const staleHours = t.scanStaleHours ?? DEFAULT_UPDATE_SCAN_STALE_HOURS;
    const scan = getRmmUpdateScanState(u, { now, staleHours });
    const disabledServices = Array.isArray(u.health?.disabledServices)
      ? u.health.disabledServices
      : [];
    if (!scan.fresh || scan.stuck) {
      out.push({
        key: "updates_scan_stale",
        detail: {
          lastScanAt: scan.lastScanAt,
          scanError: scan.error,
          scanErrorCode: scan.errorCode,
          disabledServices,
          hours: staleHours,
        },
      });
    }
  }

  const securityCount = Number(u.securityPendingCount);
  const overdueDays = t.securityOverdueDays ?? 30;
  const oldestDays = daysSince(u.oldestPendingSecurityReleasedAt, now);
  if (securityCount > 0 && oldestDays != null && oldestDays >= overdueDays) {
    out.push({
      key: "updates_security_overdue",
      detail: {
        securityPendingCount: securityCount,
        oldestReleasedAt: u.oldestPendingSecurityReleasedAt,
        days: Math.floor(oldestDays),
      },
    });
  }

  const rebootDays = daysSince(u.rebootRequiredSince, now);
  if (u.rebootRequired === true && rebootDays != null && rebootDays >= (t.rebootPendingDays ?? 7)) {
    out.push({
      key: "updates_reboot_pending",
      detail: { rebootRequiredSince: u.rebootRequiredSince, days: Math.floor(rebootDays) },
    });
  }

  const failures = Number(u.installFailureCount);
  if (Number.isFinite(failures) && failures > 0) {
    out.push({
      key: "updates_install_failed",
      detail: { installFailureCount: failures, lastInstallFailureAt: u.lastInstallFailureAt || null },
    });
  }
  return out;
}
