/**
 * Avis « Alerte résolue » du centre de supervision (Administration › Paramètres des alertes) :
 * une petite carte dans un coin de l'écran quand une alerte retombe. Mêmes listes que
 * backend notificationSoundsService.js.
 */
export const RESOLVED_NOTICE_POSITIONS = ["bottom-right", "bottom-left", "top-right", "top-left"];
export const RESOLVED_NOTICE_ANIMATIONS = ["slide", "fade", "none"];
export const RESOLVED_NOTICE_SEVERITIES = ["all", "critical"];
export const RESOLVED_NOTICE_SECONDS = { min: 3, max: 30 };

export const DEFAULT_RESOLVED_NOTICE = {
  enabled: true,
  severity: "all",
  position: "bottom-right",
  durationSeconds: 8,
  animation: "slide",
};

export function normalizeResolvedNotice(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const pick = (list, value, fallback) => (list.includes(value) ? value : fallback);
  const seconds = Math.round(Number(source.durationSeconds));
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_RESOLVED_NOTICE.enabled,
    severity: pick(RESOLVED_NOTICE_SEVERITIES, source.severity, DEFAULT_RESOLVED_NOTICE.severity),
    position: pick(RESOLVED_NOTICE_POSITIONS, source.position, DEFAULT_RESOLVED_NOTICE.position),
    durationSeconds: Number.isFinite(seconds)
      ? Math.min(RESOLVED_NOTICE_SECONDS.max, Math.max(RESOLVED_NOTICE_SECONDS.min, seconds))
      : DEFAULT_RESOLVED_NOTICE.durationSeconds,
    animation: pick(
      RESOLVED_NOTICE_ANIMATIONS,
      source.animation,
      DEFAULT_RESOLVED_NOTICE.animation,
    ),
  };
}

/**
 * L'alerte de la file qui vient de retomber, telle qu'elle était affichée. null si elle n'y
 * était pas (entreprise en sourdine, doublon rattaché) : on n'annonce que ce qui quitte la file.
 */
export function findResolvedQueueItem(alert, queue) {
  const id = String(alert?.queueItemId || alert?.id || "");
  if (!id) return null;
  const items = Array.isArray(queue) ? queue : [];
  return items.find((item) => String(item?.queueItemId || item?.id || "") === id) || null;
}

/** L'alerte qui retombe doit-elle être annoncée, d'après les réglages de l'admin ? */
export function shouldAnnounceResolved(item, settings) {
  const s = normalizeResolvedNotice(settings);
  if (!s.enabled || !item) return false;
  return s.severity === "all" || item.severity === "critical";
}
