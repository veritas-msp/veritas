/**
 * Ancien volume hebdomadaire de la page SLA (ex. 39 h). Il n'est plus saisi : la journée
 * type des prestations se règle jour par jour (Administration › Prestations › Temps de
 * travail), et le serveur ne s'en sert plus que pour en déduire la valeur de départ.
 * Il reste lu et conservé dans les réglages SLA.
 */

export const DEFAULT_WEEKLY_WORKED_HOURS = 39;
const MIN_WEEKLY_WORKED_HOURS = 1;
const MAX_WEEKLY_WORKED_HOURS = 80;

export function normalizeWeeklyWorkedHours(value, fallback = DEFAULT_WEEKLY_WORKED_HOURS) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(
    MAX_WEEKLY_WORKED_HOURS,
    Math.max(MIN_WEEKLY_WORKED_HOURS, Math.round(n * 100) / 100),
  );
}
