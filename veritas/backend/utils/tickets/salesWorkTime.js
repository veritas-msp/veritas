/**
 * Journée type des tickets de prestation / installation (Administration › Prestations ›
 * Temps de travail) : heures travaillées pour chaque jour de la semaine, index 0 = dimanche.
 * Le frontend s'en sert pour convertir les heures effectives des tâches en jours.
 */
export const SALES_WORK_TIME_SECTION = "sales";
export const SALES_WORK_TIME_KEY = "sales_work_time_json";
export const DEFAULT_SALES_DAY_HOURS = [0, 8, 8, 8, 8, 7, 0];
export const MAX_SALES_DAY_HOURS = 24;

function normalizeDayHoursValue(value, fallback) {
  if (value === "" || value == null) return fallback;
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(MAX_SALES_DAY_HOURS, Math.max(0, n));
  return Math.round(clamped * 4) / 4;
}

export function normalizeSalesWorkTime(input, fallbackDayHours = DEFAULT_SALES_DAY_HOURS) {
  const source = input && typeof input === "object" ? input : {};
  const raw = source.dayHours;
  const base =
    Array.isArray(fallbackDayHours) && fallbackDayHours.length === 7
      ? fallbackDayHours
      : DEFAULT_SALES_DAY_HOURS;
  const dayHours = base.map((fallback, day) => {
    if (Array.isArray(raw)) return normalizeDayHoursValue(raw[day], fallback);
    if (raw && typeof raw === "object") return normalizeDayHoursValue(raw[day], fallback);
    return fallback;
  });
  return { dayHours };
}

/**
 * Avant ce réglage, la page SLA répartissait un volume hebdomadaire (ex. 39 h) sur ses
 * jours ouverts : 8 h × 4 puis 7 h le dernier jour. On en repart tant que rien n'est
 * enregistré, pour garder les mêmes jours qu'avant.
 */
export function deriveDayHoursFromSla(slaSettings) {
  const schedule = Array.isArray(slaSettings?.weekSchedule) ? slaSettings.weekSchedule : [];
  const openDays = [1, 2, 3, 4, 5, 6, 0].filter((day) =>
    schedule.some((row) => Number(row?.day) === day && row?.enabled),
  );
  const weekly = Number(slaSettings?.weeklyWorkedHours);
  if (!openDays.length || !Number.isFinite(weekly) || weekly <= 0) {
    return [...DEFAULT_SALES_DAY_HOURS];
  }
  const fullDay = Math.max(1, Math.ceil(weekly / openDays.length));
  const perDay = openDays.map(() => fullDay);
  let total = fullDay * openDays.length;
  for (let i = perDay.length - 1; i >= 0 && total > weekly; i -= 1) {
    const step = Math.min(1, total - weekly);
    perDay[i] = Math.max(0, Math.round((perDay[i] - step) * 100) / 100);
    total = Math.round((total - step) * 100) / 100;
  }
  const dayHours = [0, 0, 0, 0, 0, 0, 0];
  openDays.forEach((day, index) => {
    dayHours[day] = Math.min(MAX_SALES_DAY_HOURS, perDay[index]);
  });
  return normalizeSalesWorkTime({ dayHours }).dayHours;
}
