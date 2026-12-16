/**
 * Pauses pointées sur une tâche de ticket prestation / installation (`task.breaks`).
 * Une pause a un début et une fin ; le temps effectif d'une tâche est sa plage
 * début → fin moins ses pauses (rognées sur la plage, chevauchements fusionnés).
 */

export const MAX_TASK_BREAKS = 24;

const MINUTE_MS = 60_000;

function toMs(value) {
  if (value == null || value === "") return NaN;
  return new Date(value).getTime();
}

function taskRangeMs(task) {
  const start = toMs(task?.startAt);
  const end = toMs(task?.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return { start, end };
}

/** Pauses complètes et lisibles d'une tâche, triées par début. */
export function normalizeTaskBreaks(raw) {
  if (!Array.isArray(raw)) return [];
  const breaks = [];
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || breaks.length >= MAX_TASK_BREAKS) return;
    const startAt = entry.startAt ?? entry.start_at ?? null;
    const endAt = entry.endAt ?? entry.end_at ?? null;
    const start = toMs(startAt);
    const end = toMs(endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    breaks.push({
      id: String(entry.id ?? "").trim() || `break-${index + 1}`,
      startAt: String(startAt),
      endAt: String(endAt),
    });
  });
  return breaks.sort((a, b) => toMs(a.startAt) - toMs(b.startAt));
}

/** Durée brute de la plage début → fin (0 sans plage valide). */
export function taskGrossDurationMs(task) {
  const range = taskRangeMs(task);
  return range ? range.end - range.start : 0;
}

/** Durée cumulée des pauses comprises dans la plage de la tâche. */
export function taskBreakMs(task) {
  const range = taskRangeMs(task);
  if (!range) return 0;
  const intervals = normalizeTaskBreaks(task?.breaks)
    .map((entry) => [
      Math.max(range.start, toMs(entry.startAt)),
      Math.min(range.end, toMs(entry.endAt)),
    ])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursorStart = null;
  let cursorEnd = null;
  for (const [start, end] of intervals) {
    if (cursorEnd == null || start > cursorEnd) {
      if (cursorEnd != null) total += cursorEnd - cursorStart;
      cursorStart = start;
      cursorEnd = end;
    } else if (end > cursorEnd) {
      cursorEnd = end;
    }
  }
  if (cursorEnd != null) total += cursorEnd - cursorStart;
  return total;
}

/** Temps effectif : plage début → fin moins les pauses. */
export function taskWorkedMs(task) {
  return Math.max(0, taskGrossDurationMs(task) - taskBreakMs(task));
}

/**
 * Contrôle des pauses saisies dans le formulaire d'une tâche.
 * @param {{ startAt?: string|null, endAt?: string|null }[]} breaks valeurs ISO (ou vides)
 * @returns {{ index: number, code: "incomplete"|"order"|"outside"|"overlap" }|null}
 *   la première erreur trouvée, ou null.
 */
export function findTaskBreakError(breaks, taskStartAt, taskEndAt) {
  const list = Array.isArray(breaks) ? breaks : [];
  const rangeStart = toMs(taskStartAt);
  const rangeEnd = toMs(taskEndAt);
  const parsed = [];
  for (let index = 0; index < list.length; index += 1) {
    const start = toMs(list[index]?.startAt);
    const end = toMs(list[index]?.endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { index, code: "incomplete" };
    if (end <= start) return { index, code: "order" };
    if (
      !Number.isFinite(rangeStart) ||
      !Number.isFinite(rangeEnd) ||
      start < rangeStart ||
      end > rangeEnd
    ) {
      return { index, code: "outside" };
    }
    parsed.push({ index, start, end });
  }
  const sorted = [...parsed].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].start < sorted[i - 1].end) return { index: sorted[i].index, code: "overlap" };
  }
  return null;
}

function sameLocalDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function roundDownToQuarter(ms) {
  const quarter = 15 * MINUTE_MS;
  return Math.floor(ms / quarter) * quarter;
}

/**
 * Créneau proposé pour une nouvelle pause dans la plage [startMs, endMs] :
 * 12 h → 13 h le jour du début s'il tient dans la plage et reste libre, sinon
 * 30 min après la dernière pause (ou au milieu de la plage), bornées à la fin.
 * @returns {{ start: number, end: number }|null}
 */
export function suggestTaskBreakSlot(startMs, endMs, existing = []) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
  const taken = (Array.isArray(existing) ? existing : [])
    .map((entry) => ({ start: toMs(entry?.startAt), end: toMs(entry?.endAt) }))
    .filter((entry) => Number.isFinite(entry.start) && Number.isFinite(entry.end));
  const isFree = (start, end) => taken.every((entry) => end <= entry.start || start >= entry.end);

  const noon = new Date(startMs);
  noon.setHours(12, 0, 0, 0);
  const lunchStart = noon.getTime();
  const lunchEnd = lunchStart + 60 * MINUTE_MS;
  if (lunchStart >= startMs && lunchEnd <= endMs && isFree(lunchStart, lunchEnd)) {
    return { start: lunchStart, end: lunchEnd };
  }

  const lastEnd = taken.reduce((max, entry) => Math.max(max, entry.end), -Infinity);
  let start =
    Number.isFinite(lastEnd) && lastEnd < endMs
      ? lastEnd
      : roundDownToQuarter(startMs + (endMs - startMs) / 2);
  start = Math.min(Math.max(start, startMs), endMs - MINUTE_MS);
  const end = Math.min(start + 30 * MINUTE_MS, endMs);
  return end > start ? { start, end } : null;
}

/**
 * Libellé d'une pause : heures seules quand elle tombe le jour de référence
 * (début de la tâche), date et heure sinon.
 */
export function formatTaskBreakRange(
  entry,
  { formatDateTime, formatTime, joiner = "→", referenceAt = null } = {},
) {
  const start = new Date(entry?.startAt);
  const end = new Date(entry?.endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
  const reference = referenceAt ? new Date(referenceAt) : null;
  const time = typeof formatTime === "function" ? formatTime : (value) => String(value);
  const dateTime = typeof formatDateTime === "function" ? formatDateTime : time;
  const startOnReferenceDay =
    reference && !Number.isNaN(reference.getTime()) && sameLocalDay(start, reference);
  const startLabel = startOnReferenceDay ? time(entry.startAt) : dateTime(entry.startAt);
  const endLabel = sameLocalDay(start, end) ? time(entry.endAt) : dateTime(entry.endAt);
  return `${startLabel} ${joiner} ${endLabel}`;
}
