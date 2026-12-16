/**
 * Pauses pointées sur une tâche de ticket prestation / installation
 * (`sales_form_data.pmTasks[].breaks`). Chaque pause garde un début et une fin ;
 * les heures effectives de la tâche retirent ces pauses de sa plage début → fin.
 */

export const MAX_SALES_TASK_BREAKS = 24;

function toIsoOrNull(value) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Garde les pauses complètes (début et fin valides, fin après début), triées par début.
 * @param {unknown} raw
 * @returns {{ id: string, startAt: string, endAt: string }[]}
 */
export function sanitizeSalesTaskBreaks(raw) {
  if (!Array.isArray(raw)) return [];
  const breaks = [];
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== "object" || breaks.length >= MAX_SALES_TASK_BREAKS) return;
    const startAt = toIsoOrNull(entry.startAt ?? entry.start_at);
    const endAt = toIsoOrNull(entry.endAt ?? entry.end_at);
    if (!startAt || !endAt || new Date(endAt) <= new Date(startAt)) return;
    const id =
      String(entry.id ?? "")
        .trim()
        .slice(0, 64) || `break-${index + 1}`;
    breaks.push({ id, startAt, endAt });
  });
  return breaks.sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
}
