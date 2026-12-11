const pad = (n) => String(n).padStart(2, "0");

function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * "YYYY-MM-DD" for an <input type="date">, read in the user's time zone.
 *
 * The API serialises SQL DATE columns as midnight local time in UTC
 * ("2026-10-31T23:00:00.000Z" for 1 November in Paris): cutting at "T" shows the day before.
 */
export function toDateInputValue(value) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : localDay(value);
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text.slice(0, 10) : localDay(date);
}

/** Today (plus `months`) as "YYYY-MM-DD" in the user's time zone. */
export function todayDateInputValue(months = 0) {
  const date = new Date();
  if (months) date.setMonth(date.getMonth() + months);
  return localDay(date);
}

/**
 * Upper bound for <input type="datetime-local">: without it, Chrome accepts a 6-digit year
 * and does not move on to the next field after the 4th digit.
 */
export const MAX_DATETIME_LOCAL = "9999-12-31T23:59";

/** Upper bound for <input type="date">, same reason as MAX_DATETIME_LOCAL. */
export const MAX_DATE = "9999-12-31";

/**
 * Gives every date / datetime-local field without a `max` the 9999 bound when it gets focus,
 * so the year stops at 4 digits and the cursor moves on, in fields built dynamically too.
 */
export function installDateInputYearLimit() {
  document.addEventListener(
    "focusin",
    (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.hasAttribute("max")) return;
      if (input.type === "date") input.setAttribute("max", MAX_DATE);
      else if (input.type === "datetime-local") input.setAttribute("max", MAX_DATETIME_LOCAL);
    },
    true,
  );
}
