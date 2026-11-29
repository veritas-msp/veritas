/**
 * Minimal cron matcher: "minute hour day-of-month month day-of-week", with `*`, numbers,
 * ranges (`1-5`), lists (`1,15`) and steps (`*\/15`, `0-30/10`). Day of week 0-7, where
 * 0 and 7 are Sunday. As in cron, when both day fields are restricted, either may match.
 */
export interface Cron {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  anyDayOfMonth: boolean;
  anyDayOfWeek: boolean;
}

function parseField(field: string, min: number, max: number): Set<number> {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const match = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part.trim());
    if (!match) throw new Error(`Invalid cron field: "${field}"`);
    const [, range, from, to, step] = match;
    const start = range === "*" ? min : Number(from);
    const end = range === "*" ? max : to !== undefined ? Number(to) : step ? max : start;
    const increment = step ? Number(step) : 1;
    if (start < min || end > max || start > end || increment < 1) {
      throw new Error(`Cron value out of range: "${field}"`);
    }
    for (let v = start; v <= end; v += increment) values.add(v);
  }
  return values;
}

export function parseCron(expression: string): Cron {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) throw new Error("A cron expression has 5 fields.");
  const [minute, hour, dom, month, dow] = fields as [string, string, string, string, string];
  const daysOfWeek = parseField(dow, 0, 7);
  if (daysOfWeek.has(7)) daysOfWeek.add(0);
  return {
    minutes: parseField(minute, 0, 59),
    hours: parseField(hour, 0, 23),
    daysOfMonth: parseField(dom, 1, 31),
    months: parseField(month, 1, 12),
    daysOfWeek,
    anyDayOfMonth: dom === "*",
    anyDayOfWeek: dow === "*",
  };
}

/** Does the minute containing `date` (server time zone) match the expression? */
export function cronMatches(cron: Cron, date: Date): boolean {
  if (!cron.minutes.has(date.getMinutes())) return false;
  if (!cron.hours.has(date.getHours())) return false;
  if (!cron.months.has(date.getMonth() + 1)) return false;
  const domOk = cron.daysOfMonth.has(date.getDate());
  const dowOk = cron.daysOfWeek.has(date.getDay());
  if (cron.anyDayOfMonth && cron.anyDayOfWeek) return true;
  if (cron.anyDayOfMonth) return dowOk;
  if (cron.anyDayOfWeek) return domOk;
  return domOk || dowOk;
}
