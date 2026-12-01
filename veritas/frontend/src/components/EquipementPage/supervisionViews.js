/**
 * Vues de travail du centre de supervision (file des techniciens niveau 2).
 *
 * Une vue s'applique à l'alerte principale : les alertes fusionnées suivent leur
 * principale. Les échéances de contrats / licences ne sont pas des pannes : elles ont
 * leur propre vue et ne polluent pas la file.
 */

export const SUPERVISION_VIEWS = ["todo", "mine", "in_progress", "all", "deadlines"];

export function isDeadlineItem(item) {
  return String(item?.domain || "").toLowerCase() === "contracts";
}

function workflowOf(item) {
  return item?.workflowStatus || "open";
}

export function isHandledBy(item, userId) {
  if (userId == null || userId === "") return false;
  const wf = workflowOf(item);
  if (wf !== "acked" && wf !== "linked") return false;
  const owner = item?.alertState?.ackedBy ?? item?.ackedBy ?? null;
  return owner != null && String(owner) === String(userId);
}

export function rootMatchesView(item, view, userId) {
  if (view === "deadlines") return isDeadlineItem(item);
  if (isDeadlineItem(item)) return false;
  const wf = workflowOf(item);
  if (view === "todo") return wf === "open";
  if (view === "in_progress") return wf === "acked" || wf === "linked";
  if (view === "mine") return isHandledBy(item, userId);
  return true;
}

function parentLookup(items) {
  const byAlertId = new Map();
  for (const item of items) {
    if (item?.alertId) byAlertId.set(String(item.alertId), item);
  }
  return (item) =>
    item?.isMergeChild && item.parentAlertId
      ? byAlertId.get(String(item.parentAlertId)) || item
      : item;
}

/**
 * Garde les alertes dont la principale appartient à la vue.
 * @param {any[]} items
 * @param {any[]} universe
 * @param {string} view
 * @param {string | number | null} [userId]
 */
export function filterByView(items = [], universe = [], view = "todo", userId = null) {
  const rootOf = parentLookup(Array.isArray(universe) && universe.length ? universe : items);
  return (Array.isArray(items) ? items : []).filter((item) =>
    rootMatchesView(rootOf(item), view, userId),
  );
}

/**
 * Nombre de lignes principales (incidents) par vue.
 * @param {any[]} items
 * @param {string | number | null} [userId]
 */
export function countViews(items = [], userId = null) {
  const counts = { todo: 0, mine: 0, in_progress: 0, all: 0, deadlines: 0 };
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.muted || item.isMergeChild) continue;
    for (const view of SUPERVISION_VIEWS) {
      if (rootMatchesView(item, view, userId)) counts[view] += 1;
    }
  }
  return counts;
}

/** Âge d'une alerte en minutes (null si inconnu). */
export function alertAgeMinutes(item, now = Date.now()) {
  const raw =
    item?.notifiedAt ||
    item?.alertAt ||
    item?.alertState?.meta?.checkmkAlertAt ||
    item?.alertState?.createdAt;
  if (!raw) return null;
  const ms = typeof raw === "number" ? raw : new Date(raw).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round((now - ms) / 60000));
}

/**
 * État de la synchro Checkmk pour l'en-tête (écran TV) : à quand remonte la dernière,
 * et si elle a pris du retard par rapport à l'intervalle réglé.
 * @param {any} status réponse de /checkmk/sync-status
 * @param {number} [now]
 */
export function syncFreshness(status, now = Date.now()) {
  if (!status) return { state: "unknown", minutes: null };
  const times = [status.lastPollerAt, status.lastManualAt]
    .map((value) => (value ? new Date(value).getTime() : NaN))
    .filter((ms) => Number.isFinite(ms));
  const last = times.length ? Math.max(...times) : null;
  const minutes = last == null ? null : Math.max(0, Math.round((now - last) / 60000));
  if (!status.pollerActive) return { state: "suspended", minutes };
  if (minutes == null) return { state: "never", minutes };
  const interval = Number(status.syncIntervalMinutes) > 0 ? Number(status.syncIntervalMinutes) : 30;
  // Un cycle peut glisser un peu : en retard seulement au-delà de 2 intervalles.
  if (minutes > Math.max(interval * 2, interval + 10)) return { state: "late", minutes };
  return { state: "fresh", minutes };
}

/**
 * Alertes arrivées depuis le dernier passage : ouvertes, principales, hors échéances.
 * `known` null = premier chargement, rien n'est annoncé.
 * @param {Set<string> | null} known
 * @param {any[]} items
 */
export function detectNewArrivals(known, items = []) {
  const list = Array.isArray(items) ? items : [];
  const next = new Set(list.map((item) => String(item?.id || "")).filter(Boolean));
  if (!known) return { known: next, arrived: [] };
  const arrived = list.filter(
    (item) =>
      item &&
      !known.has(String(item.id)) &&
      workflowOf(item) === "open" &&
      !item.isMergeChild &&
      !item.muted &&
      !isDeadlineItem(item),
  );
  return { known: next, arrived };
}

/** « 5 min », « 2 h », « 3 j » : durée courte et lisible. */
export function formatAge(minutes, units = {}) {
  if (minutes == null) return "—";
  const u = { min: "min", h: "h", d: "j", ...units };
  if (minutes < 60) return `${Math.max(1, minutes)} ${u.min}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} ${u.h}`;
  return `${Math.floor(hours / 24)} ${u.d}`;
}
