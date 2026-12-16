/**
 * Journée type des tickets de prestation / installation : heures travaillées pour
 * chaque jour de la semaine (Administration › Prestations › Temps de travail),
 * ex. lundi → jeudi 8 h, vendredi 7 h, week-end non travaillé.
 *
 * Elle sert à convertir les heures effectives des tâches en jours, jour par jour :
 * 7 h un vendredi font 1 jour, 7 h un lundi font 0,88 jour.
 */
import { normalizeTaskBreaks } from "./salesTaskBreaks";

/** Index = jour JavaScript (0 = dimanche … 6 = samedi). */
export const DEFAULT_SALES_DAY_HOURS = [0, 8, 8, 8, 8, 7, 0];
export const MAX_SALES_DAY_HOURS = 24;
/** Ordre d'affichage : lundi → dimanche. */
export const SALES_WORK_WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const LOCALE_TAGS = { fr: "fr-FR", en: "en-GB", de: "de-DE", it: "it-IT", es: "es-ES" };

/** Balise de langue pour Intl (« fr » → « fr-FR »). */
export function salesLocaleTag(locale) {
  return LOCALE_TAGS[String(locale || "").slice(0, 2)] || "fr-FR";
}

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function normalizeDayHoursValue(value, fallback) {
  if (value === "" || value == null) return fallback;
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(MAX_SALES_DAY_HOURS, Math.max(0, n));
  return Math.round(clamped * 4) / 4;
}

/** Réglage lisible : `{ dayHours: number[7] }`, heures au quart d'heure, 0 → 24. */
export function normalizeSalesWorkTime(input) {
  const source = input && typeof input === "object" ? input : {};
  const raw = source.dayHours;
  const dayHours = DEFAULT_SALES_DAY_HOURS.map((fallback, day) => {
    if (Array.isArray(raw)) return normalizeDayHoursValue(raw[day], fallback);
    if (raw && typeof raw === "object") return normalizeDayHoursValue(raw[day], fallback);
    return fallback;
  });
  return { dayHours };
}

export function getSalesWeeklyHours(settings) {
  const { dayHours } = normalizeSalesWorkTime(settings);
  return Math.round(dayHours.reduce((sum, hours) => sum + hours, 0) * 100) / 100;
}

/**
 * Longueur de journée retenue pour un jour non travaillé (tâche posée un samedi) :
 * la journée type la plus longue de la semaine, 8 h si aucune.
 */
export function getSalesReferenceDayHours(settings) {
  const { dayHours } = normalizeSalesWorkTime(settings);
  const max = Math.max(...dayHours);
  return max > 0 ? max : 8;
}

function toMs(value) {
  if (value == null || value === "") return NaN;
  return new Date(value).getTime();
}

function startOfLocalDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function nextLocalDay(dayStartMs) {
  const d = new Date(dayStartMs);
  d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function minutesOfDay(ms) {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

function atMinutes(dayStartMs, minutes) {
  const d = new Date(dayStartMs);
  d.setHours(0, minutes, 0, 0);
  return d.getTime();
}

/** Pauses rognées sur la plage et fusionnées, triées. */
function mergedBreakIntervals(task, start, end) {
  const intervals = normalizeTaskBreaks(task?.breaks)
    .map((entry) => [Math.max(start, toMs(entry.startAt)), Math.min(end, toMs(entry.endAt))])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

function overlapMs(intervals, start, end) {
  let total = 0;
  for (const [s, e] of intervals) {
    const from = Math.max(s, start);
    const to = Math.min(e, end);
    if (to > from) total += to - from;
  }
  return total;
}

function emptyWorkload() {
  return { mode: "none", workedMs: 0, breakMs: 0, days: 0, segments: [] };
}

/**
 * Charge d'une tâche selon la journée type.
 *
 * - Plage sur un seul jour : heures effectives = début → fin moins les pauses (heures
 *   supplémentaires comprises) ; jours = heures ÷ journée type de ce jour.
 * - Plage sur plusieurs jours avec un horaire quotidien (ex. 08:00 → 17:00 du lundi au
 *   mercredi) : chaque jour compte sa fenêtre 08:00 → 17:00, pauses déduites, plafonnée
 *   à sa journée type ; les jours non travaillés sont ignorés.
 * - Plage de nuit (ex. 20:00 → 02:00) : une seule plage continue, comptée sur le jour
 *   de début.
 *
 * @returns {{ mode: "none"|"single"|"multi"|"continuous", workedMs: number,
 *   breakMs: number, days: number,
 *   segments: { dayStart: number, weekday: number, workedMs: number,
 *     standardHours: number, skipped?: boolean }[] }}
 */
export function computeTaskWorkload(task, settings) {
  const start = toMs(task?.startAt);
  const end = toMs(task?.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return emptyWorkload();

  const { dayHours } = normalizeSalesWorkTime(settings);
  const referenceHours = getSalesReferenceDayHours(settings);
  const breaks = mergedBreakIntervals(task, start, end);
  const breakMs = overlapMs(breaks, start, end);
  const firstDay = startOfLocalDay(start);
  const lastDay = startOfLocalDay(end - 1);

  const daysFor = (workedMs, weekday) => {
    const standard = dayHours[weekday] > 0 ? dayHours[weekday] : referenceHours;
    return workedMs / (standard * HOUR_MS);
  };

  const startWeekday = new Date(start).getDay();
  const startMinutes = minutesOfDay(start);
  const endMinutes = minutesOfDay(end);

  if (firstDay === lastDay || startMinutes >= endMinutes) {
    const workedMs = Math.max(0, end - start - breakMs);
    return {
      mode: firstDay === lastDay ? "single" : "continuous",
      workedMs,
      breakMs,
      days: daysFor(workedMs, startWeekday),
      segments: [
        {
          dayStart: firstDay,
          weekday: startWeekday,
          workedMs,
          standardHours: dayHours[startWeekday],
        },
      ],
    };
  }

  const segments = [];
  let workedMs = 0;
  let days = 0;
  for (let day = firstDay; day <= lastDay; day = nextLocalDay(day)) {
    const weekday = new Date(day).getDay();
    const standardHours = dayHours[weekday];
    const segStart = Math.max(start, atMinutes(day, startMinutes));
    const segEnd = Math.min(end, atMinutes(day, endMinutes));
    if (segEnd <= segStart) continue;
    if (standardHours <= 0) {
      segments.push({ dayStart: day, weekday, workedMs: 0, standardHours, skipped: true });
      continue;
    }
    const segWorked = Math.max(0, segEnd - segStart - overlapMs(breaks, segStart, segEnd));
    const capped = Math.min(segWorked, standardHours * HOUR_MS);
    workedMs += capped;
    days += capped / (standardHours * HOUR_MS);
    segments.push({ dayStart: day, weekday, workedMs: capped, standardHours });
  }
  return { mode: "multi", workedMs, breakMs, days, segments };
}

/** Jours arrondis au centième (évite 0.30000000000000004). */
export function roundWorkDays(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

/** Nombre de jours lisible dans la langue de l'interface : « 1 », « 0,88 », « 37,5 ». */
export function formatWorkDaysNumber(days, localeTag = "fr-FR") {
  const value = roundWorkDays(days);
  try {
    return new Intl.NumberFormat(localeTag, { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(value);
  }
}

/** Heures lisibles pour un réglage : « 8 », « 7,5 ». */
export function formatDayHoursNumber(hours, localeTag = "fr-FR") {
  const value = Math.round((Number(hours) || 0) * 100) / 100;
  try {
    return new Intl.NumberFormat(localeTag, { maximumFractionDigits: 2 }).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Résumé compact de la semaine : « lun.–jeu. 8 h · ven. 7 h » (jours non travaillés omis).
 * @param {(day: number) => string} weekdayShortLabel
 */
export function formatSalesWorkWeekSummary(settings, weekdayShortLabel, localeTag = "fr-FR") {
  const { dayHours } = normalizeSalesWorkTime(settings);
  const label = (day) => (typeof weekdayShortLabel === "function" ? weekdayShortLabel(day) : day);
  const groups = [];
  for (const day of SALES_WORK_WEEK_ORDER) {
    const hours = dayHours[day];
    const last = groups[groups.length - 1];
    if (last && last.hours === hours) last.days.push(day);
    else groups.push({ hours, days: [day] });
  }
  return groups
    .filter((group) => group.hours > 0)
    .map((group) => {
      const first = label(group.days[0]);
      const range =
        group.days.length === 1 ? first : `${first}–${label(group.days[group.days.length - 1])}`;
      return `${range} ${formatDayHoursNumber(group.hours, localeTag)} h`;
    })
    .join(" · ");
}

export { HOUR_MS as SALES_HOUR_MS, MINUTE_MS as SALES_MINUTE_MS };
