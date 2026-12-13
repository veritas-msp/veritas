/** Indicateurs du mode TV : l'instant (file affichée) et les 24 dernières heures (historique). */
import { alertAgeMinutes } from "./supervisionViews";

export const DAY_MS = 24 * 60 * 60 * 1000;

const toMs = (value) => {
  if (value == null || value === "") return null;
  const ms = typeof value === "number" ? value : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
};

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** L'instant : ce que l'équipe doit faire maintenant (ni fusionnées, ni alertes test). */
export function computeTvKpis(items = [], now = Date.now()) {
  const list = (Array.isArray(items) ? items : []).filter(
    (item) => item && !item.isMergeChild && !item.isTest,
  );
  const toTake = list.filter((item) => (item.workflowStatus || "open") === "open");
  const ages = toTake.map((item) => alertAgeMinutes(item, now)).filter((age) => age != null);
  return {
    toTake: toTake.length,
    inProgress: list.length - toTake.length,
    oldestToTakeMinutes: ages.length ? Math.max(...ages) : null,
  };
}

/** Clé de tri de l'historique (la plus récente des dates de l'alerte). */
export function historySortMs(alert) {
  return (
    toMs(alert?.deletedAt) ??
    toMs(alert?.closedAt) ??
    toMs(alert?.updatedAt) ??
    toMs(alert?.createdAt)
  );
}

/**
 * Les 24 dernières heures, à partir des alertes de l'historique (tous statuts).
 * - nouvelles : levées dans la fenêtre ;
 * - résolues : fermées dans la fenêtre, dont celles retombées seules (sans intervenant) ;
 * - prise en charge : délai médian levée → prise, pour les alertes prises dans la fenêtre ;
 * - résolution : délai médian levée → fermeture, pour les alertes fermées par l'équipe ;
 */
export function computeLast24hKpis(alerts = [], now = Date.now()) {
  const since = now - DAY_MS;
  // Pas de borne haute : l'écran garde une heure figée entre deux tics, une alerte toute
  // fraîche serait sinon « dans le futur » et ignorée.
  const inWindow = (ms) => ms != null && ms >= since;
  const seen = new Set();
  const list = (Array.isArray(alerts) ? alerts : []).filter((alert) => {
    if (!alert || alert.deletedAt || alert.parentAlertId) return false;
    const key = String(alert.id ?? "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const raised = list.filter((alert) => inWindow(toMs(alert.createdAt)));
  const closed = list.filter(
    (alert) => alert.status === "closed" && inWindow(toMs(alert.closedAt)),
  );
  const selfCleared = closed.filter((alert) => alert.closedBy == null).length;

  const pickupMinutes = list
    .map((alert) => [toMs(alert.createdAt), toMs(alert.ackedAt)])
    .filter(([created, acked]) => created != null && inWindow(acked) && acked >= created)
    .map(([created, acked]) => (acked - created) / 60000);
  const resolveMinutes = closed
    .filter((alert) => alert.closedBy != null)
    .map((alert) => [toMs(alert.createdAt), toMs(alert.closedAt)])
    .filter(([created, done]) => created != null && done >= created)
    .map(([created, done]) => (done - created) / 60000);

  return {
    raised: raised.length,
    closed: closed.length,
    selfCleared,
    pickupMedianMinutes: median(pickupMinutes),
    resolveMedianMinutes: median(resolveMinutes),
  };
}
