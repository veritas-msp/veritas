/** Pure helpers for technician rounds (no DB access — unit tested). */

export const TOUR_STATUSES = ["draft", "published"];
export const STOP_KINDS = ["ticket", "event", "custom", "break"];
export const STOP_STATUSES = ["planned", "done", "skipped"];
export const CANDIDATE_SCOPES = ["technician", "unassigned", "all"];
export const MAX_TOUR_STOPS = 40;
export const DEFAULT_START_TIME = "08:30";
export const DEFAULT_DAY_END_TIME = "18:00";
export const DEFAULT_STOP_MINUTES = 60;
export const MAX_STOP_MINUTES = 720;
/** Stops that become (or already are) planning events once the tour is published. */
export const EVENT_STOP_KINDS = ["ticket", "custom"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK_RE = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
const EVENT_META_MARKER = "<!--VERITAS_EVENT_META:";
const EVENT_TITLE_MAX = 255;

export function isUuid(value) {
  return UUID_RE.test(String(value || ""));
}

/** "YYYY-MM-DD" for a real calendar day, else null. */
export function parseTourDate(value) {
  const match = DATE_RE.exec(String(value || "").trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  if (y < 2000 || y > 2100) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** "HH:MM" (24 h) or null; accepts "8:05" and "08:05:00". */
export function parseClockTime(value) {
  if (value == null) return null;
  const match = CLOCK_RE.exec(String(value).trim());
  if (!match) return null;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export function clockToMinutes(value) {
  const clock = parseClockTime(value);
  if (!clock) return null;
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
}

/** Minutes since midnight to "HH:MM", kept inside the day. */
export function minutesToClock(minutes) {
  const value = Math.min(Math.max(Math.round(Number(minutes) || 0), 0), 23 * 60 + 59);
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function cleanText(value, max) {
  if (value == null) return "";
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
    .slice(0, max);
}

function parseCoordinate(value, limit) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || Math.abs(number) > limit) return undefined;
  return Math.round(number * 1e6) / 1e6;
}

/** Both coordinates or neither; undefined when one of them is malformed. */
export function parseCoordinates(latitude, longitude) {
  const lat = parseCoordinate(latitude, 90);
  const lon = parseCoordinate(longitude, 180);
  if (lat === undefined || lon === undefined) return undefined;
  if (lat === null || lon === null) return { latitude: null, longitude: null };
  return { latitude: lat, longitude: lon };
}

function parseOptionalInt(value, { min, max }) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) return undefined;
  return number;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const text = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(text)) return true;
  if (["0", "false", "no", "off"].includes(text)) return false;
  return fallback;
}

export function normalizeStopKind(value) {
  const kind = String(value || "")
    .trim()
    .toLowerCase();
  return STOP_KINDS.includes(kind) ? kind : null;
}

export function normalizeStopStatus(value) {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return STOP_STATUSES.includes(status) ? status : null;
}

export function normalizeCandidateScope(value) {
  const scope = String(value || "")
    .trim()
    .toLowerCase();
  return CANDIDATE_SCOPES.includes(scope) ? scope : "technician";
}

/** One stop of a saved tour; errors name the faulty fields. */
export function parseStopPayload(raw) {
  const errors = [];
  const source = raw && typeof raw === "object" ? raw : {};
  const kind = normalizeStopKind(source.kind);
  if (!kind) errors.push("kind");
  const ticketId = kind === "ticket" ? String(source.ticketId || "").trim() : "";
  if (kind === "ticket" && !isUuid(ticketId)) errors.push("ticketId");
  const eventId =
    kind === "event" ? parseOptionalInt(source.eventId, { min: 1, max: 2147483647 }) : null;
  if (kind === "event" && !eventId) errors.push("eventId");
  const clientId = parseOptionalInt(source.clientId, { min: 1, max: Number.MAX_SAFE_INTEGER });
  if (clientId === undefined) errors.push("clientId");
  const coordinates = parseCoordinates(source.latitude, source.longitude);
  if (coordinates === undefined) errors.push("coordinates");
  const durationMinutes =
    source.durationMinutes === undefined || source.durationMinutes === null
      ? DEFAULT_STOP_MINUTES
      : parseOptionalInt(source.durationMinutes, { min: 0, max: MAX_STOP_MINUTES });
  if (durationMinutes === undefined || durationMinutes === null) errors.push("durationMinutes");
  const fixedTime = source.fixedTime ? parseClockTime(source.fixedTime) : null;
  if (source.fixedTime && !fixedTime) errors.push("fixedTime");
  const travelMinutes = parseOptionalInt(source.travelMinutes, { min: 0, max: 1440 });
  if (travelMinutes === undefined) errors.push("travelMinutes");
  let travelKm = null;
  if (source.travelKm !== null && source.travelKm !== undefined && source.travelKm !== "") {
    const km = Number(source.travelKm);
    if (!Number.isFinite(km) || km < 0 || km > 5000) errors.push("travelKm");
    else travelKm = Math.round(km * 10) / 10;
  }
  const label = cleanText(source.label, 255);
  const address = cleanText(source.address, 500);
  if (kind === "custom" && !label && !address) errors.push("label");
  return {
    errors,
    value: {
      id: isUuid(source.id) ? String(source.id).toLowerCase() : null,
      kind,
      ticketId: kind === "ticket" && isUuid(ticketId) ? ticketId.toLowerCase() : null,
      eventId: kind === "event" ? eventId || null : null,
      clientId: clientId || null,
      siteId: cleanText(source.siteId, 120) || null,
      label,
      address,
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
      durationMinutes: durationMinutes ?? DEFAULT_STOP_MINUTES,
      fixedTime,
      plannedStart: parseClockTime(source.plannedStart),
      plannedEnd: parseClockTime(source.plannedEnd),
      travelMinutes: travelMinutes ?? null,
      travelKm,
      notes: cleanText(source.notes, 2000),
    },
  };
}

/** Whole tour as sent by the tour editor (settings + ordered stops). */
export function parseTourPayload(body) {
  const source = body && typeof body === "object" ? body : {};
  const errors = [];
  const technicianId = String(source.technicianId || "").trim();
  if (!isUuid(technicianId)) errors.push("technicianId");
  const date = parseTourDate(source.date);
  if (!date) errors.push("date");
  const startTime = source.startTime ? parseClockTime(source.startTime) : DEFAULT_START_TIME;
  if (!startTime) errors.push("startTime");
  const dayEndTime = source.dayEndTime ? parseClockTime(source.dayEndTime) : DEFAULT_DAY_END_TIME;
  if (!dayEndTime) errors.push("dayEndTime");
  const startCoordinates = parseCoordinates(source.startLatitude, source.startLongitude);
  if (startCoordinates === undefined) errors.push("startCoordinates");
  const rawStops = Array.isArray(source.stops) ? source.stops : [];
  if (!Array.isArray(source.stops) && source.stops !== undefined) errors.push("stops");
  if (rawStops.length > MAX_TOUR_STOPS) errors.push("stops");
  const stops = [];
  const seenIds = new Set();
  const seenEvents = new Set();
  rawStops.slice(0, MAX_TOUR_STOPS).forEach((rawStop, index) => {
    const { value, errors: stopErrors } = parseStopPayload(rawStop);
    stopErrors.forEach((field) => errors.push(`stops[${index}].${field}`));
    if (value.id) {
      if (seenIds.has(value.id)) errors.push(`stops[${index}].id`);
      seenIds.add(value.id);
    }
    if (value.eventId) {
      if (seenEvents.has(value.eventId)) errors.push(`stops[${index}].eventId`);
      seenEvents.add(value.eventId);
    }
    stops.push(value);
  });
  const expectedUpdatedAt = source.expectedUpdatedAt ? String(source.expectedUpdatedAt) : null;
  if (expectedUpdatedAt && Number.isNaN(new Date(expectedUpdatedAt).getTime())) {
    errors.push("expectedUpdatedAt");
  }
  return {
    errors,
    values: {
      technicianId: isUuid(technicianId) ? technicianId.toLowerCase() : null,
      date,
      startTime: startTime || DEFAULT_START_TIME,
      dayEndTime: dayEndTime || DEFAULT_DAY_END_TIME,
      startLabel: cleanText(source.startLabel, 255),
      startAddress: cleanText(source.startAddress, 500),
      startLatitude: startCoordinates?.latitude ?? null,
      startLongitude: startCoordinates?.longitude ?? null,
      returnToStart: parseBoolean(source.returnToStart, true),
      notes: cleanText(source.notes, 2000),
      publish: parseBoolean(source.publish, false),
      expectedUpdatedAt,
      stops,
    },
  };
}

/**
 * Keeps the times the editor computed; when one is missing (older client, script), lays the
 * stops end to end from the start time with their travel and fixed arrival times.
 */
export function fillMissingSchedule(startTime, stops) {
  const list = Array.isArray(stops) ? stops : [];
  const complete = list.every((stop) => {
    const start = clockToMinutes(stop.plannedStart);
    const end = clockToMinutes(stop.plannedEnd);
    return start != null && end != null && end >= start;
  });
  if (complete) return list.map((stop) => ({ ...stop }));
  let cursor = clockToMinutes(startTime) ?? clockToMinutes(DEFAULT_START_TIME);
  return list.map((stop) => {
    cursor += Number(stop.travelMinutes) || 0;
    const fixed = clockToMinutes(stop.fixedTime);
    if (fixed != null && fixed > cursor) cursor = fixed;
    const start = cursor;
    cursor += Number(stop.durationMinutes) || 0;
    return {
      ...stop,
      plannedStart: minutesToClock(start),
      plannedEnd: minutesToClock(cursor),
    };
  });
}

/** Wall-clock bounds of a stop for v_b_events ("YYYY-MM-DD HH:MM:SS"), end after start. */
export function stopWallClockRange(date, stop) {
  let start = clockToMinutes(stop?.plannedStart) ?? clockToMinutes(DEFAULT_START_TIME);
  let end = clockToMinutes(stop?.plannedEnd);
  const lastMinute = 23 * 60 + 59;
  if (end == null || end <= start) {
    end = Math.min(start + Math.max(Number(stop?.durationMinutes) || 0, 15), lastMinute);
  }
  if (end <= start) start = Math.max(end - 15, 0);
  return {
    start: `${date} ${minutesToClock(start)}:00`,
    end: `${date} ${minutesToClock(end)}:00`,
  };
}

/** Same encoding as the planning UI (base64 of the UTF-8 JSON). */
export function encodeEventMeta(meta) {
  return Buffer.from(JSON.stringify(meta), "utf8").toString("base64");
}

export function decodeEventMeta(description) {
  const raw = String(description || "");
  const markerIndex = raw.indexOf(EVENT_META_MARKER);
  if (markerIndex === -1) return null;
  const endIndex = raw.indexOf("-->", markerIndex);
  if (endIndex === -1) return null;
  try {
    const encoded = raw.slice(markerIndex + EVENT_META_MARKER.length, endIndex).trim();
    const meta = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    return meta && typeof meta === "object" ? meta : null;
  } catch {
    return null;
  }
}

/** Visible notes, then the machine meta the planning reads (ticket link, assignee, tour). */
export function buildStopEventDescription(notes, meta) {
  const text = String(notes || "").trim();
  const marker = `${EVENT_META_MARKER}${encodeEventMeta(meta)}-->`;
  return text ? `${text}\n\n${marker}` : marker;
}

/**
 * @param {{ kind?: string | null, label?: string | null } | null | undefined} stop
 * @param {{ ticketNumber?: string | null, ticketTitle?: string | null,
 *   clientName?: string | null, fallback?: string | null }} [context]
 */
export function buildStopEventTitle(
  stop,
  { ticketNumber = null, ticketTitle = "", clientName = "", fallback = "" } = {},
) {
  let title = "";
  if (stop?.kind === "ticket") {
    const subject = String(ticketTitle || "").trim();
    title = ticketNumber ? `#${ticketNumber}${subject ? ` · ${subject}` : ""}` : subject;
  }
  if (!title) title = String(stop?.label || "").trim();
  if (!title) title = String(clientName || "").trim();
  if (!title) title = String(fallback || "Intervention");
  return title.length > EVENT_TITLE_MAX ? `${title.slice(0, EVENT_TITLE_MAX - 1)}…` : title;
}

/** Client sites as stored in v_b_clients.sites (JSON array, legacy strings included). */
export function normalizeClientSites(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = raw.trim() ? [raw.trim()] : [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((site, index) => {
      if (site == null) return null;
      if (typeof site === "string") {
        const name = site.trim();
        return name
          ? {
              id: `legacy-${index}`,
              name,
              addressStreet: "",
              addressPostalCode: "",
              addressCity: "",
              addressCountry: "France",
              latitude: null,
              longitude: null,
              isPrimary: false,
            }
          : null;
      }
      if (typeof site !== "object") return null;
      const name = String(site.name || site.label || site.site || "").trim();
      if (!name) return null;
      const coordinates = parseCoordinates(site.latitude, site.longitude);
      return {
        id: String(site.id || "").trim() || `legacy-${index}`,
        name,
        addressStreet: String(site.addressStreet || site.street || "").trim(),
        addressPostalCode: String(site.addressPostalCode || site.postalCode || "").trim(),
        addressCity: String(site.addressCity || site.city || "").trim(),
        addressCountry: String(site.addressCountry || site.country || "France").trim() || "France",
        latitude: coordinates?.latitude ?? null,
        longitude: coordinates?.longitude ?? null,
        isPrimary: Boolean(site.isPrimary),
      };
    })
    .filter((site) => site !== null);
}

export function buildSiteAddress(site) {
  if (!site) return "";
  const cityPart = [site.addressPostalCode, site.addressCity].filter(Boolean).join(" ");
  const local = [site.addressStreet, cityPart].filter(Boolean).join(", ");
  if (local && site.addressCountry && site.addressCountry !== "France") {
    return `${local}, ${site.addressCountry}`;
  }
  return local;
}

/** Text sent to the geocoder for a site (address first, else its name). */
export function buildSiteGeocodeQuery(site) {
  if (!site) return "";
  const parts = [site.addressStreet, site.addressPostalCode, site.addressCity, site.addressCountry]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  return parts.length ? parts.join(", ") : site.name || "";
}

/**
 * Site of a ticket: its site_id, else the site named in its equipment info, else the
 * company's primary (or only) site.
 * @template {{ id: string, name: string, isPrimary?: boolean }} T
 * @param {{ sites?: T[], siteId?: string | null, siteName?: string | null }} [options]
 * @returns {T | null}
 */
export function resolveTicketSite({ sites = [], siteId = null, siteName = null } = {}) {
  const list = Array.isArray(sites) ? sites : [];
  if (!list.length) return null;
  const id = String(siteId || "").trim();
  if (id) {
    const byId = list.find((site) => site.id === id);
    if (byId) return byId;
  }
  const name = String(siteName || "")
    .trim()
    .toLowerCase();
  if (name) {
    const byName = list.find((site) => site.name.toLowerCase() === name);
    if (byName) return byName;
  }
  return list.find((site) => site.isPrimary) || (list.length === 1 ? list[0] : null);
}

/** What a colleague sees of a stop when the technician keeps their planning private: times. */
export function redactStop(stop) {
  return {
    ...stop,
    label: "",
    address: "",
    latitude: null,
    longitude: null,
    travelKm: null,
    notes: "",
    ticketId: null,
    eventId: null,
    clientId: null,
    clientName: null,
    clientIcon: null,
    clientIconColor: null,
    siteId: null,
    ticket: null,
    event: null,
    privacyRedacted: true,
  };
}

/** "16/12/2026" style label for notifications (the e-mail templates are French by default). */
export function formatTourDateLabel(date) {
  const parsed = parseTourDate(date);
  if (!parsed) return String(date || "");
  const [y, m, d] = parsed.split("-");
  return `${d}/${m}/${y}`;
}
