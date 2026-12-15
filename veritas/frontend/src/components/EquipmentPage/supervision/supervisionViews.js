/**
 * Vues de l'onglet « Alertes » du centre de supervision.
 *
 *  - Toutes (vue par défaut) : une seule liste, les alertes à prendre en tête.
 *  - À prendre : l'outil alerte et personne n'intervient (compteur de l'onglet).
 *  - En cours : une intervention est ouverte (l'alerte peut être en observation).
 *  - Les miennes : interventions dont je suis l'intervenant (filtre de la barre).
 *
 * Les échéances de contrats / licences ne sont pas des pannes : elles n'apparaissent pas ici.
 */

const SUPERVISION_VIEWS = ["todo", "in_progress", "mine"];

export function isDeadlineItem(item) {
  return String(item?.domain || "").toLowerCase() === "contracts";
}

function workflowOf(item) {
  const wf = item?.workflowStatus || "open";
  // « linked » (ancien ticket lié) = en cours.
  return wf === "linked" ? "acked" : wf;
}

export function isHandledBy(item, userId) {
  if (userId == null || userId === "") return false;
  if (workflowOf(item) !== "acked") return false;
  const owner =
    item?.intervention?.assigneeUserId ?? item?.alertState?.ackedBy ?? item?.ackedBy ?? null;
  return owner != null && String(owner) === String(userId);
}

export function rootMatchesView(item, view, userId) {
  if (isDeadlineItem(item)) return false;
  const wf = workflowOf(item);
  if (view === "all") return true;
  if (view === "todo") return wf === "open";
  if (view === "in_progress") return wf === "acked";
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
  const counts = { todo: 0, in_progress: 0, mine: 0 };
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
export function detectNewArrivals(known, items = [], { isSilent } = {}) {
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
      !isDeadlineItem(item) &&
      // Outil réglé « sans popup ni son » (Règles d'alerte › Par provenance).
      !isSilent?.(item),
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
