import moment from "moment";

/* Hours given to a new event when only its day is known (a click on a date). */
export const DEFAULT_DAY_START_TIME = "09:00";
export const DEFAULT_DAY_END_TIME = "12:00";
const MULTI_DAY_END_TIME = "18:00";
const CLICK_DURATION_MINUTES = 60;
const DATE_FORMAT = "YYYY-MM-DD";
const TIME_FORMAT = "HH:mm";

function isMidnight(m) {
  return m.hours() === 0 && m.minutes() === 0 && m.seconds() === 0;
}

function isWeekend(m) {
  const day = m.day();
  return day === 0 || day === 6;
}

function countDaysInclusive(firstDay, lastDay, businessDaysOnly) {
  let count = 0;
  const cursor = firstDay.clone();
  while (cursor.isSameOrBefore(lastDay, "day")) {
    if (!businessDaysOnly || !isWeekend(cursor)) count += 1;
    cursor.add(1, "day");
  }
  return Math.max(1, count);
}

function timedSchedule(start, end) {
  return {
    startDate: start.format(DATE_FORMAT),
    startTime: start.format(TIME_FORMAT),
    endDate: end.format(DATE_FORMAT),
    endTime: end.format(TIME_FORMAT),
    allDay: false,
    businessDaysOnly: true,
    durationDays: 1,
  };
}

function singleDaySchedule(day) {
  return {
    startDate: day.format(DATE_FORMAT),
    startTime: DEFAULT_DAY_START_TIME,
    endDate: day.format(DATE_FORMAT),
    endTime: DEFAULT_DAY_END_TIME,
    allDay: false,
    businessDaysOnly: true,
    durationDays: 1,
  };
}

/** Schedule of the "New event" button: the next half hour, for one hour. */
export function defaultNewEventSchedule(now = new Date()) {
  const start = moment(now).seconds(0).milliseconds(0);
  const remainder = start.minutes() % 30;
  if (remainder) start.add(30 - remainder, "minutes");
  return timedSchedule(start, start.clone().add(CLICK_DURATION_MINUTES, "minutes"));
}

/** A whole day picked without a time: 09:00–12:00 that day. */
export function scheduleForDay(day) {
  const m = moment(day);
  return singleDaySchedule((m.isValid() ? m : moment()).startOf("day"));
}

/**
 * Schedule fields of the creation form for a calendar selection (`end` is exclusive,
 * as the calendar reports it).
 * - Whole days (month view, all-day row): one day gives 09:00–12:00 that day, several
 *   days give an all-day event over exactly those days.
 * - A dragged time range gives that range; a click on a time slot gives one hour from it.
 */
export function scheduleFromSlotSelection({ start, end, action } = {}) {
  const startM = moment(start);
  if (!start || !startM.isValid()) return defaultNewEventSchedule();
  const endM = end ? moment(end) : null;
  const hasEnd = Boolean(endM && endM.isValid() && endM.isAfter(startM));
  const wholeDays = isMidnight(startM) && (!hasEnd || isMidnight(endM));
  if (wholeDays) {
    const firstDay = startM.clone().startOf("day");
    const lastDay = hasEnd ? endM.clone().subtract(1, "day").startOf("day") : firstDay.clone();
    if (!lastDay.isAfter(firstDay, "day")) return singleDaySchedule(firstDay);
    // Counting business days would move an end that falls on a weekend: count every day then.
    const businessDaysOnly = !isWeekend(firstDay) && !isWeekend(lastDay);
    return {
      startDate: firstDay.format(DATE_FORMAT),
      startTime: DEFAULT_DAY_START_TIME,
      endDate: lastDay.format(DATE_FORMAT),
      endTime: MULTI_DAY_END_TIME,
      allDay: true,
      businessDaysOnly,
      durationDays: countDaysInclusive(firstDay, lastDay, businessDaysOnly),
    };
  }
  const isClick = action === "click" || action === "doubleClick" || !hasEnd;
  const endTimed = isClick ? startM.clone().add(CLICK_DURATION_MINUTES, "minutes") : endM;
  return timedSchedule(startM, endTimed);
}

/**
 * Form update for one field. Moving the start of a timed event moves its end too, so the
 * event keeps its length instead of ending before it starts.
 */
export function applyEventFormFieldChange(form, field, value) {
  const next = { ...form, [field]: value };
  if (form.allDay || (field !== "startDate" && field !== "startTime")) return next;
  const parse = (date, time) => moment(`${date} ${time}`, `${DATE_FORMAT} ${TIME_FORMAT}`, true);
  const prevStart = parse(form.startDate, form.startTime);
  const prevEnd = parse(form.endDate, form.endTime);
  const nextStart = parse(next.startDate, next.startTime);
  if (!prevStart.isValid() || !prevEnd.isValid() || !nextStart.isValid()) return next;
  const durationMinutes = Math.max(0, prevEnd.diff(prevStart, "minutes"));
  const nextEnd = nextStart.clone().add(durationMinutes, "minutes");
  return {
    ...next,
    endDate: nextEnd.format(DATE_FORMAT),
    endTime: nextEnd.format(TIME_FORMAT),
  };
}
