/**
 * Arithmetic of a technician round, without a routing service: the distance as the crow
 * flies is stretched to the road (detour factor), the driving time comes from a speed that
 * grows with the distance, plus a few minutes to park and reach the site. Pure functions.
 */

export const DEFAULT_STOP_MINUTES = 60;
export const DEFAULT_BREAK_MINUTES = 60;
export const ACCESS_MINUTES = 5;
export const MAX_TOUR_STOPS = 40;
const EARTH_RADIUS_KM = 6371;
/** Closer than this, two stops are the same place: no travel. */
const SAME_PLACE_KM = 0.15;
const DAY_MINUTES = 24 * 60;
/** Optimiser cost of a leg whose length is unknown, in minutes. */
const UNKNOWN_LEG_COST = 20;
/** A break without a time may move this much from its time before the optimiser minds. */
const BREAK_DRIFT_FREE_MINUTES = 60;
const CLOSED_TICKET_STATUSES = new Set(["resolved", "closed"]);

/** "HH:MM" → minutes since midnight, or null. */
export function clockToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Minutes since midnight → "HH:MM" (past midnight, the next day's hour). */
export function minutesToClock(total) {
  if (!Number.isFinite(total)) return "";
  const value = ((Math.round(total) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** @param {{ latitude?: unknown, longitude?: unknown } | null | undefined} point */
export function hasCoordinates(point) {
  if (!point || point.latitude == null || point.longitude == null) return false;
  if (point.latitude === "" || point.longitude === "") return false;
  const latitude = Number(point.latitude);
  const longitude = Number(point.longitude);
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

function toPoint(point) {
  return { latitude: Number(point.latitude), longitude: Number(point.longitude) };
}

/**
 * Great-circle distance in km.
 * @param {{ latitude: number, longitude: number }} a
 * @param {{ latitude: number, longitude: number }} b
 */
export function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Estimated road leg between two located points, or null when one is not located.
 * Short trips wind more (detour ≈ 1.5) and drive slower (≈ 25 km/h in town); long ones
 * approach 1.25 and 90 km/h.
 * @param {{ latitude?: unknown, longitude?: unknown } | null | undefined} from
 * @param {{ latitude?: unknown, longitude?: unknown } | null | undefined} to
 * @returns {{ km: number, minutes: number } | null}
 */
export function estimateLeg(from, to) {
  if (!from || !to || !hasCoordinates(from) || !hasCoordinates(to)) return null;
  const crow = haversineKm(toPoint(from), toPoint(to));
  if (crow < SAME_PLACE_KM) return { km: 0, minutes: 0 };
  const detour = 1.25 + 0.25 * Math.exp(-crow / 8);
  const km = crow * detour;
  const speed = Math.min(90, Math.max(22, 20 + 12 * Math.log1p(km)));
  return {
    km: Math.round(km * 10) / 10,
    minutes: Math.ceil((km / speed) * 60 + ACCESS_MINUTES),
  };
}

/**
 * The requester's availability that day, from the ticket's contact slots: windows in
 * minutes, whether the ticket has slots at all, and the other days it mentions.
 * A slot without date applies every day; without end, until the evening.
 */
export function availabilityForDate(slots, date) {
  const list = Array.isArray(slots) ? slots : [];
  const windows = [];
  const otherDays = new Set();
  for (const slot of list) {
    const day = String(slot?.date || "").trim();
    if (day && day !== date) {
      otherDays.add(day);
      continue;
    }
    const start = clockToMinutes(slot?.startTime) ?? 0;
    const end = clockToMinutes(slot?.endTime) ?? DAY_MINUTES;
    if (end <= start) continue;
    windows.push({ start, end, note: String(slot?.note || "").trim() });
  }
  windows.sort((a, b) => a.start - b.start);
  return { windows, hasSlots: list.length > 0, otherDays: [...otherDays].sort() };
}

/** Minutes of [start, end] outside the closest window (0 when inside or no window). */
function minutesOutside(start, end, windows) {
  if (!windows.length) return 0;
  let best = Infinity;
  for (const window of windows) {
    const gap = Math.max(0, window.start - start) + Math.max(0, end - window.end);
    if (gap < best) best = gap;
  }
  return best;
}

function stopDuration(stop) {
  const value = Number(stop?.durationMinutes);
  if (Number.isFinite(value) && value >= 0) return Math.min(Math.round(value), 720);
  return stop?.kind === "break" ? DEFAULT_BREAK_MINUTES : DEFAULT_STOP_MINUTES;
}

function stopSlots(stop) {
  return stop?.ticket?.contactSlots || stop?.contactSlots || [];
}

/**
 * Times, legs and warnings of the round, stop after stop.
 *
 * Travel goes from the last place reached: the departure, then each located stop. A break
 * happens where the technician is; after a stop without position, the next leg is unknown.
 * A fixed time is an appointment: arriving early means waiting, arriving after it is late.
 *
 * @param {{
 *   date?: string,
 *   startTime?: string,
 *   dayEndTime?: string,
 *   start?: { latitude?: unknown, longitude?: unknown } | null,
 *   returnToStart?: boolean,
 *   stops?: Array<any>,
 *   busy?: Array<{ start: number, end: number, title?: string, eventId?: unknown }>,
 * }} input
 */
export function computeTourSchedule({
  date = "",
  startTime = "08:30",
  dayEndTime = "18:00",
  start = null,
  returnToStart = true,
  stops = [],
  busy = [],
} = {}) {
  const dayStart = clockToMinutes(startTime) ?? 8 * 60 + 30;
  const dayEnd = clockToMinutes(dayEndTime) ?? 18 * 60;
  const origin = start && hasCoordinates(start) ? toPoint(start) : null;
  let position = origin;
  let clock = dayStart;
  const totals = {
    km: 0,
    travelMinutes: 0,
    workMinutes: 0,
    breakMinutes: 0,
    waitMinutes: 0,
    lateMinutes: 0,
    outsideMinutes: 0,
    conflictMinutes: 0,
    unknownLegs: 0,
    unlocatedStops: 0,
  };
  const rows = stops.map((stop) => {
    const isBreak = stop?.kind === "break";
    const located = !isBreak && hasCoordinates(stop);
    let leg = null;
    let legUnknown = false;
    if (!isBreak) {
      leg = located && position ? estimateLeg(position, stop) : null;
      legUnknown = !leg;
      if (legUnknown) totals.unknownLegs += 1;
      if (!located) totals.unlocatedStops += 1;
    }
    const travel = leg?.minutes ?? 0;
    const arrival = clock + travel;
    const fixed = clockToMinutes(stop?.fixedTime);
    const startAt = fixed != null ? Math.max(arrival, fixed) : arrival;
    const wait = fixed != null ? Math.max(0, fixed - arrival) : 0;
    const late = fixed != null ? Math.max(0, arrival - fixed) : 0;
    const duration = stopDuration(stop);
    const endAt = startAt + duration;
    clock = endAt;
    if (!isBreak) position = located ? toPoint(stop) : null;

    totals.km += leg?.km ?? 0;
    totals.travelMinutes += travel;
    totals.waitMinutes += wait;
    totals.lateMinutes += late;
    if (isBreak) totals.breakMinutes += duration;
    else totals.workMinutes += duration;

    const warnings = [];
    if (late > 0) warnings.push({ code: "late", minutes: late });
    if (!isBreak && !located) warnings.push({ code: "noLocation" });
    if (stop?.kind === "ticket") {
      const status = String(stop?.ticket?.status || "").toLowerCase();
      if (CLOSED_TICKET_STATUSES.has(status)) warnings.push({ code: "ticketClosed", status });
      const availability = availabilityForDate(stopSlots(stop), date);
      if (availability.hasSlots && !availability.windows.length) {
        warnings.push({ code: "unavailableDay", otherDays: availability.otherDays });
        totals.outsideMinutes += duration;
      } else {
        const outside = minutesOutside(startAt, endAt, availability.windows);
        if (outside > 0) {
          warnings.push({ code: "outsideAvailability", windows: availability.windows });
          totals.outsideMinutes += outside;
        }
      }
    }
    for (const slot of busy) {
      if (!slot || (slot.eventId != null && String(slot.eventId) === String(stop?.eventId))) {
        continue;
      }
      const overlap = Math.min(endAt, slot.end) - Math.max(startAt, slot.start);
      if (overlap > 0) {
        warnings.push({ code: "conflict", title: slot.title || "", start: slot.start });
        totals.conflictMinutes += overlap;
      }
    }
    if (endAt > dayEnd) warnings.push({ code: "afterDayEnd" });
    return {
      key: stop?.key,
      leg,
      legUnknown,
      arrival,
      start: startAt,
      end: endAt,
      wait,
      late,
      warnings,
    };
  });

  let returnLeg = null;
  let returnUnknown = false;
  let finish = clock;
  if (returnToStart && origin) {
    returnLeg = position ? estimateLeg(position, origin) : null;
    returnUnknown = !returnLeg && stops.length > 0;
    if (returnUnknown) totals.unknownLegs += 1;
    if (returnLeg) {
      totals.km += returnLeg.km;
      totals.travelMinutes += returnLeg.minutes;
      finish = clock + returnLeg.minutes;
    }
  }
  const overtime = Math.max(0, finish - dayEnd);
  totals.km = Math.round(totals.km * 10) / 10;
  return {
    dayStart,
    dayEnd,
    finish,
    overtime,
    returnLeg,
    returnUnknown,
    rows,
    totals,
    cost: scheduleCost(totals, overtime),
  };
}

/**
 * What the optimiser minimises: driving, then lateness on appointments (the heaviest: the
 * time was agreed), overlaps with other appointments, time outside the requester's
 * availability, overtime and waiting.
 * An unknown leg (stop without position) counts as a typical trip, so such a stop is not
 * "free" in the middle of the round.
 */
function scheduleCost(totals, overtime) {
  return (
    totals.travelMinutes +
    UNKNOWN_LEG_COST * totals.unknownLegs +
    10 * totals.lateMinutes +
    3 * totals.conflictMinutes +
    2 * totals.outsideMinutes +
    4 * overtime +
    0.5 * totals.waitMinutes
  );
}

/** Done or skipped stops keep their place when reordering. */
function isFrozen(stop) {
  return stop?.status === "done" || stop?.status === "skipped";
}

/**
 * Reorders the round to drive less while keeping appointments (fixed times), availability
 * and the end of the day. Completed stops keep their place; a break without a time follows
 * the round but stays near the time it had (lunch stays around lunch time).
 * Nearest neighbour then local search (relocation, 2-opt), deterministic.
 * @param {Array<any>} stops
 * @param {Record<string, any>} [context] the round without its stops (see computeTourSchedule)
 */
export function optimizeStopOrder(stops, context = {}) {
  const list = Array.isArray(stops) ? stops : [];
  const slots = [];
  const movable = [];
  list.forEach((stop, index) => {
    if (!isFrozen(stop)) {
      slots.push(index);
      movable.push(stop);
    }
  });
  if (movable.length < 2) return list.slice();
  const assemble = (order) => {
    const result = list.slice();
    order.forEach((stop, i) => {
      result[slots[i]] = stop;
    });
    return result;
  };
  // The time each break without a time has now: moving it far from there costs.
  const initialRows = computeTourSchedule({ ...context, stops: list }).rows;
  const breakTargets = new Map();
  list.forEach((stop, index) => {
    const start = initialRows[index]?.start;
    if (!isFrozen(stop) && stop?.kind === "break" && !stop?.fixedTime && Number.isFinite(start)) {
      breakTargets.set(stop, start);
    }
  });
  let evaluations = 0;
  const costOf = (order) => {
    evaluations += 1;
    const assembled = assemble(order);
    const schedule = computeTourSchedule({ ...context, stops: assembled });
    let drift = 0;
    if (breakTargets.size) {
      assembled.forEach((stop, index) => {
        const target = breakTargets.get(stop);
        const start = schedule.rows[index]?.start;
        if (target === undefined || !Number.isFinite(start)) return;
        drift += Math.max(0, Math.abs(start - target) - BREAK_DRIFT_FREE_MINUTES);
      });
    }
    return schedule.cost + 2 * drift;
  };

  let best = movable.slice();
  let bestCost = costOf(best);
  // Nearest neighbour leaves the breaks at the end: each goes where it costs the least.
  let greedy = nearestNeighbourOrder(movable, context.start);
  for (const pause of movable.filter((stop) => stop?.kind === "break")) {
    const rest = greedy.filter((stop) => stop !== pause);
    let placed = greedy;
    let placedCost = Infinity;
    for (let index = 0; index <= rest.length; index += 1) {
      const candidate = [...rest.slice(0, index), pause, ...rest.slice(index)];
      const cost = costOf(candidate);
      if (cost < placedCost) {
        placed = candidate;
        placedCost = cost;
      }
    }
    greedy = placed;
  }
  const greedyCost = costOf(greedy);
  if (greedyCost < bestCost - 0.01) {
    best = greedy;
    bestCost = greedyCost;
  }

  const MAX_EVALUATIONS = 60000;
  let improved = true;
  while (improved && evaluations < MAX_EVALUATIONS) {
    improved = false;
    // Relocation: one stop elsewhere.
    for (let i = 0; i < best.length && evaluations < MAX_EVALUATIONS; i += 1) {
      for (let j = 0; j < best.length && evaluations < MAX_EVALUATIONS; j += 1) {
        if (i === j) continue;
        const candidate = best.slice();
        const [moved] = candidate.splice(i, 1);
        candidate.splice(j, 0, moved);
        const cost = costOf(candidate);
        if (cost < bestCost - 0.01) {
          best = candidate;
          bestCost = cost;
          improved = true;
        }
      }
    }
    // 2-opt: a stretch driven the other way round.
    for (let i = 0; i < best.length - 1 && evaluations < MAX_EVALUATIONS; i += 1) {
      for (let j = i + 1; j < best.length && evaluations < MAX_EVALUATIONS; j += 1) {
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, j + 1).reverse(),
          ...best.slice(j + 1),
        ];
        const cost = costOf(candidate);
        if (cost < bestCost - 0.01) {
          best = candidate;
          bestCost = cost;
          improved = true;
        }
      }
    }
  }
  return assemble(best);
}

/** Closest next stop each time from the departure; unlocated stops keep their order, last. */
function nearestNeighbourOrder(stops, start) {
  const located = stops.filter((stop) => stop?.kind !== "break" && hasCoordinates(stop));
  const others = stops.filter((stop) => !located.includes(stop));
  const order = [];
  let current = start && hasCoordinates(start) ? toPoint(start) : null;
  const remaining = located.slice();
  while (remaining.length) {
    let pick = 0;
    if (current) {
      let bestDistance = Infinity;
      remaining.forEach((stop, index) => {
        const distance = haversineKm(/** @type {any} */ (current), toPoint(stop));
        if (distance < bestDistance) {
          bestDistance = distance;
          pick = index;
        }
      });
    }
    const [next] = remaining.splice(pick, 1);
    order.push(next);
    current = toPoint(next);
  }
  return [...order, ...others];
}

/**
 * Where a new stop costs the least: an index in `stops` (after the stops already done).
 * Without positions, at the end.
 * @param {Array<any>} stops
 * @param {any} stop
 * @param {Record<string, any>} [context] the round without its stops (see computeTourSchedule)
 */
export function cheapestInsertionIndex(stops, stop, context = {}) {
  const list = Array.isArray(stops) ? stops : [];
  let first = 0;
  list.forEach((entry, index) => {
    if (entry?.status === "done" || entry?.status === "skipped") first = index + 1;
  });
  let bestIndex = list.length;
  let bestCost = computeTourSchedule({ ...context, stops: [...list, stop] }).cost;
  for (let index = list.length - 1; index >= first; index -= 1) {
    const candidate = [...list.slice(0, index), stop, ...list.slice(index)];
    const cost = computeTourSchedule({ ...context, stops: candidate }).cost;
    if (cost < bestCost - 0.01) {
      bestCost = cost;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function pointParam(point) {
  if (point && hasCoordinates(point)) {
    const { latitude, longitude } = toPoint(point);
    return `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  }
  return String(point?.address || "").trim();
}

/**
 * Driving directions in Google Maps, in order. A link takes at most 9 intermediate stops:
 * longer rounds get several links, each one starting where the previous one ends.
 * @param {Array<{ latitude?: unknown, longitude?: unknown, address?: string } | null>} points
 * @returns {string[]}
 */
export function buildDirectionsUrls(points) {
  const params = (Array.isArray(points) ? points : []).map(pointParam).filter(Boolean);
  if (params.length < 2) return [];
  const urls = [];
  const SPAN = 10;
  for (let from = 0; from < params.length - 1; from += SPAN) {
    const to = Math.min(from + SPAN, params.length - 1);
    const search = new URLSearchParams({
      api: "1",
      origin: /** @type {string} */ (params[from]),
      destination: /** @type {string} */ (params[to]),
      travelmode: "driving",
    });
    const waypoints = params.slice(from + 1, to);
    if (waypoints.length) search.set("waypoints", waypoints.join("|"));
    urls.push(`https://www.google.com/maps/dir/?${search.toString()}`);
  }
  return urls;
}

/** Directions to one place from wherever the phone is. */
export function buildDestinationUrl(point) {
  const destination = pointParam(point);
  if (!destination) return null;
  const search = new URLSearchParams({ api: "1", destination, travelmode: "driving" });
  return `https://www.google.com/maps/dir/?${search.toString()}`;
}
