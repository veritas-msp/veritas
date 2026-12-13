import express from "express";
import fetch from "node-fetch";
import jwt from "jsonwebtoken";
import { pool } from "../../../database/db.js";
import verifyJWT, { getJwtSecret } from "../../../middleware/auth.js";
import { evaluateMonitoringAlert } from "../../../services/supervision/equipmentMonitoringAlertDispatcher.js";
import { getCheckmkMonitoringSettings } from "../../../utils/integrations/checkmkMonitoringSettings.js";
import { mergeHostStatus } from "./bulkLiveStatus.js";
const router = express.Router();
const TABLE = "v_b_equipment_checkmk_monitoring";
const DEFAULT_SYNC_MIN_INTERVAL_MS = 30 * 60 * 1000;
const RECENT_ALERT_DAYS = 7;
/** Keep CheckMK event/notification history bounded (force refresh rebuilds this window). */
const EVENT_RETENTION_DAYS = 90;
function normalizeCheckmkTimestampMs(raw) {
  if (raw == null || raw === "") return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) return num < 1e12 ? num * 1000 : num;
  const d = new Date(String(raw).trim().replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function getEventTimeMs(event) {
  const raw =
    event?.time ??
    event?.log_time ??
    event?.timestamp ??
    event?.event_time ??
    event?.created ??
    null;
  return normalizeCheckmkTimestampMs(raw);
}

/** Prefer CheckMK service last_state_change (when the problem started), then last_check. */
function getServiceAlertAtMs(service) {
  if (!service || typeof service !== "object") return null;
  const raw =
    service.lastStateChange ??
    service.last_state_change ??
    service.extensions?.last_state_change ??
    service.attributes?.last_state_change ??
    service.raw?.extensions?.last_state_change ??
    service.raw?.last_state_change ??
    service.lastCheck ??
    service.last_check ??
    service.extensions?.last_check ??
    null;
  return normalizeCheckmkTimestampMs(raw);
}

function toIsoFromMs(ms) {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null;
  try {
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
}
/** Unwrap CheckMK REST `{ type, value }` wrappers (and nested value objects). */
function unwrapCheckmkValue(raw) {
  let current = raw;
  for (let depth = 0; depth < 4; depth += 1) {
    if (current == null) return current;
    if (typeof current !== "object" || Array.isArray(current)) return current;
    if (!Object.prototype.hasOwnProperty.call(current, "value")) return current;
    current = current.value;
  }
  return current;
}

function parseEventStateRaw(rawState) {
  const unwrapped = unwrapCheckmkValue(rawState);
  if (typeof unwrapped === "number") return unwrapped;
  if (typeof unwrapped === "string") {
    const match =
      unwrapped.match(/\((OK|WARN(?:ING)?|CRIT(?:ICAL)?|UNKNOWN|UP|DOWN|UNREACH(?:ABLE)?)\)/i) ||
      unwrapped.match(/\b(OK|WARN(?:ING)?|CRIT(?:ICAL)?|UNKNOWN|UP|DOWN|UNREACH(?:ABLE)?)\b/i);
    if (match) {
      const s = match[1].toUpperCase();
      if (s === "OK" || s === "UP") return 0;
      if (s === "WARN" || s === "WARNING") return 1;
      if (
        s === "CRIT" ||
        s === "CRITICAL" ||
        s === "DOWN" ||
        s === "UNREACH" ||
        s === "UNREACHABLE"
      )
        return 2;
      return 3;
    }
    const n = parseInt(unwrapped, 10);
    if (!Number.isNaN(n)) return n;
  }
  return 0;
}
function getEventStateNum(event) {
  if (typeof event?.state === "number") return event.state;
  if (event?.state != null && typeof event.state !== "number")
    return parseEventStateRaw(event.state);
  if (typeof event?.state_info === "number") return event.state_info;
  if (event?.state_info != null) return parseEventStateRaw(event.state_info);
  if (Array.isArray(event)) return parseEventStateRaw(event[5]);
  if (event?.raw && Array.isArray(event.raw)) return parseEventStateRaw(event.raw[5]);
  return 0;
}
function isAlertEvent(event) {
  const state = getEventStateNum(event);
  return state === 1 || state === 2;
}
function stripHostPrefixFromServiceName(name) {
  const raw = String(name || "").trim();
  if (!raw || !raw.includes(":")) return raw;
  // CheckMK ids are often "hostname:Service description".
  // Never split on drive letters ("E:/") or labels that already contain a colon ("Filesystem E:/").
  const colonIdx = raw.indexOf(":");
  const hostPart = raw.slice(0, colonIdx).trim();
  const rest = raw.slice(colonIdx + 1).trim();
  if (!rest) return raw;
  // Hostname-like: no spaces, ≥2 chars (avoids Windows "C:"), DNS charset
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(hostPart) && hostPart.length >= 2) {
    return rest;
  }
  return raw;
}

/** CheckMK filesystem checks are often bare "/" or "E:/" — make the label explicit. */
function enrichServiceDisplayName(name) {
  const raw = String(name || "").trim();
  if (!raw) return raw;
  if (/^filesystem\b/i.test(raw)) return raw;
  if (raw === "/" || /^\/[\w./-]*$/.test(raw) || /^[A-Za-z]:([\\/].*)?$/.test(raw)) {
    return `Filesystem ${raw}`;
  }
  return raw;
}

function serviceDisplayName(service) {
  const raw = String(
    service?.title ||
      service?.display_name ||
      service?.description ||
      service?.extensions?.display_name ||
      service?.extensions?.description ||
      service?.attributes?.display_name ||
      service?.attributes?.description ||
      service?.raw?.extensions?.display_name ||
      service?.raw?.extensions?.description ||
      service?.id ||
      service?.name ||
      "",
  ).trim();
  return enrichServiceDisplayName(stripHostPrefixFromServiceName(raw));
}
function eventServiceName(event) {
  const raw = String(
    event?.service ||
      event?.service_name ||
      event?.log_service_description ||
      event?.service_description ||
      event?.serviceDescription ||
      event?.service_display_name ||
      event?.display_name ||
      "",
  ).trim();
  return enrichServiceDisplayName(stripHostPrefixFromServiceName(raw));
}
function uniqueNonEmpty(values, limit = 3) {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    const key = String(value || "").trim();
    if (!key) continue;
    const normalized = key.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

/** Normalize CheckMK service/host state to 0=OK, 1=WARN, 2=CRIT, 3=UNKNOWN. */
function normalizeServiceStateNum(rawState) {
  const unwrapped = unwrapCheckmkValue(rawState);
  if (unwrapped == null || unwrapped === "") return null;
  if (typeof unwrapped === "number" && Number.isFinite(unwrapped)) {
    if (unwrapped >= 0 && unwrapped <= 3) return unwrapped;
    return null;
  }
  const asString = String(unwrapped).trim();
  if (!asString) return null;
  const asInt = Number(asString);
  if (
    Number.isFinite(asInt) &&
    asInt >= 0 &&
    asInt <= 3 &&
    String(Math.trunc(asInt)) === asString
  ) {
    return Math.trunc(asInt);
  }
  const match =
    asString.match(/\((OK|WARN(?:ING)?|CRIT(?:ICAL)?|UNKNOWN|UP|DOWN|UNREACH)\)/i) ||
    asString.match(/\b(OK|WARN(?:ING)?|CRIT(?:ICAL)?|UNKNOWN|UP|DOWN|UNREACH(?:ABLE)?)\b/i);
  if (match) {
    const token = match[1].toUpperCase();
    if (token === "OK" || token === "UP") return 0;
    if (token === "WARN" || token === "WARNING") return 1;
    if (
      token === "CRIT" ||
      token === "CRITICAL" ||
      token === "DOWN" ||
      token === "UNREACH" ||
      token === "UNREACHABLE"
    ) {
      return 2;
    }
    return 3;
  }
  return parseEventStateRaw(unwrapped);
}

/** Rank service states for "worst wins": CRIT > WARN > UNKNOWN > OK. */
function serviceStateSeverityRank(stateNum) {
  if (stateNum === 2) return 3;
  if (stateNum === 1) return 2;
  if (stateNum === 3) return 1;
  if (stateNum === 0) return 0;
  return -1;
}

function worseServiceState(a, b) {
  if (a == null) return b;
  if (b == null) return a;
  return serviceStateSeverityRank(b) > serviceStateSeverityRank(a) ? b : a;
}

/**
 * CheckMK host state scale differs from services: 0=UP, 1=DOWN, 2=UNREACHABLE.
 * Map to service-equivalent severity (0 ok / 1 warn / 2 crit) for summary status.
 */
function normalizeHostStateToSeverity(rawState) {
  const unwrapped = unwrapCheckmkValue(rawState);
  if (unwrapped == null || unwrapped === "") return null;
  if (typeof unwrapped === "string") {
    const token = unwrapped.trim().toUpperCase();
    if (!token) return null;
    if (token === "UP" || token === "OK") return 0;
    if (token === "DOWN" || token === "UNREACH" || token === "UNREACHABLE") return 2;
    if (token === "WARN" || token === "WARNING") return 1;
    if (token === "CRIT" || token === "CRITICAL") return 2;
    if (token === "UNKNOWN") return 3;
  }
  const asInt = Number(unwrapped);
  if (Number.isFinite(asInt) && String(Math.trunc(asInt)) === String(unwrapped).trim()) {
    const n = Math.trunc(asInt);
    if (n === 0) return 0;
    // Host numeric: 1=DOWN, 2=UNREACHABLE → both critical for supervision.
    if (n === 1 || n === 2) return 2;
  }
  return normalizeServiceStateNum(unwrapped);
}

function getServiceStateNum(service) {
  const raw =
    service?.raw && typeof service.raw === "object" && !Array.isArray(service.raw)
      ? service.raw
      : null;
  const candidates = [
    service?.state,
    service?.state_num,
    service?.hard_state,
    service?.soft_state,
    service?.extensions?.state,
    service?.extensions?.hard_state,
    service?.attributes?.state,
    service?.attributes?.hard_state,
    raw?.extensions?.state,
    raw?.extensions?.hard_state,
    raw?.extensions?.attributes?.state,
    raw?.extensions?.attributes?.hard_state,
    Array.isArray(service?.raw) ? service.raw[1] : null,
  ];
  let worst = null;
  for (const candidate of candidates) {
    const n = normalizeServiceStateNum(candidate);
    if (n == null) continue;
    worst = worseServiceState(worst, n);
  }
  return worst == null ? 3 : worst;
}

/** Checkmk scheduled downtime on a service row (normalized, raw REST row or stored snapshot). */
export function isServiceInDowntime(service) {
  if (!service || typeof service !== "object") return false;
  if (typeof service.inDowntime === "boolean") return service.inDowntime;
  const raw =
    service?.raw && typeof service.raw === "object" && !Array.isArray(service.raw)
      ? service.raw
      : null;
  const depth = unwrapCheckmkValue(
    service.scheduled_downtime_depth ??
      service.extensions?.scheduled_downtime_depth ??
      service.attributes?.scheduled_downtime_depth ??
      raw?.extensions?.scheduled_downtime_depth ??
      raw?.extensions?.attributes?.scheduled_downtime_depth ??
      null,
  );
  return Number(depth) > 0;
}

/** Checkmk scheduled downtime on the host itself (hosts.js and bulk merge set `inDowntime`). */
function isHostInDowntime(host) {
  if (!host || typeof host !== "object") return false;
  if (host.inDowntime === true) return true;
  const depth = unwrapCheckmkValue(
    host.scheduled_downtime_depth ??
      host.extensions?.scheduled_downtime_depth ??
      host.attributes?.scheduled_downtime_depth ??
      null,
  );
  return Number(depth) > 0;
}

function toFiniteCount(raw) {
  const unwrapped = unwrapCheckmkValue(raw);
  const n = Number(unwrapped);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function resolveHostDetails(monitoringData, hostDetails = null) {
  return (
    hostDetails ||
    monitoringData?.hostDetails ||
    monitoringData?.host_details ||
    monitoringData?.host ||
    null
  );
}

/** Accept plain arrays or CheckMK `{ value: [...] }` / `{ services: [...] }` wrappers. */
function asCheckmkList(raw) {
  const unwrapped = unwrapCheckmkValue(raw);
  if (Array.isArray(unwrapped)) return unwrapped;
  if (Array.isArray(raw)) return raw;
  if (unwrapped && typeof unwrapped === "object") {
    if (Array.isArray(unwrapped.services)) return unwrapped.services;
    if (Array.isArray(unwrapped.events)) return unwrapped.events;
    if (Array.isArray(unwrapped.value)) return unwrapped.value;
  }
  return [];
}

/**
 * @param {any} monitoringData
 * @param {any} lastSyncedAt
 * @param {any} [hostDetails]
 * @param {{ liveOnly?: boolean, ignoreDowntime?: boolean }} [options]
 */
export function computeMonitoringSummary(
  monitoringData,
  lastSyncedAt,
  hostDetails = null,
  options = {},
) {
  const liveOnly = Boolean(options?.liveOnly);
  // Alerting paths: a Checkmk downtime is planned maintenance, never an alert.
  const ignoreDowntime = Boolean(options?.ignoreDowntime);
  if (!monitoringData || typeof monitoringData !== "object") {
    return {
      status: "no_data",
      critServices: 0,
      warnServices: 0,
      recentAlerts: 0,
      recentCritAlerts: 0,
      recentWarnAlerts: 0,
      primaryService: null,
      failingServices: [],
      hostName: null,
      lastSyncedAt: lastSyncedAt || null,
    };
  }
  const host = resolveHostDetails(monitoringData, hostDetails);
  const hostInDowntime = isHostInDowntime(host);
  const servicesRaw = monitoringData?.services?.services ?? monitoringData?.services;
  const allServices = asCheckmkList(servicesRaw);
  if (ignoreDowntime && hostInDowntime) {
    return {
      status: "ok",
      critServices: 0,
      warnServices: 0,
      recentAlerts: 0,
      recentCritAlerts: 0,
      recentWarnAlerts: 0,
      primaryService: null,
      failingServices: [],
      alertAt: null,
      inDowntime: true,
      hostName:
        String(host?.name || host?.host_name || host?.hostname || host?.title || "").trim() || null,
      hostState: host?.state ?? null,
      lastSyncedAt: lastSyncedAt || null,
    };
  }
  const services = ignoreDowntime
    ? allServices.filter((s) => !isServiceInDowntime(s))
    : allServices;
  // Host-level counters include services in downtime: only trust them when no row was set aside.
  const useHostCounters = services.length === allServices.length;
  const eventsRaw = monitoringData?.events?.events ?? monitoringData?.events;
  const events = liveOnly ? [] : asCheckmkList(eventsRaw);
  const critServiceRows = services.filter((s) => getServiceStateNum(s) === 2);
  const warnServiceRows = services.filter((s) => getServiceStateNum(s) === 1);
  let critServices = critServiceRows.length;
  let warnServices = warnServiceRows.length;
  const cutoff = Date.now() - RECENT_ALERT_DAYS * 24 * 60 * 60 * 1000;
  const recentAlertEvents = events.filter((e) => {
    if (!isAlertEvent(e)) return false;
    const t = getEventTimeMs(e);
    return t != null && t >= cutoff;
  });
  const recentCritAlerts = recentAlertEvents.filter((e) => getEventStateNum(e) === 2).length;
  const recentWarnAlerts = recentAlertEvents.filter((e) => getEventStateNum(e) === 1).length;
  const serviceStats = useHostCounters ? host?.serviceStats || host?.service_stats || null : null;
  const hostCritCount = toFiniteCount(serviceStats?.crit ?? serviceStats?.num_services_crit);
  const hostWarnCount = toFiniteCount(serviceStats?.warn ?? serviceStats?.num_services_warn);
  if (critServices === 0 && hostCritCount > 0) critServices = hostCritCount;
  if (warnServices === 0 && hostWarnCount > 0) warnServices = hostWarnCount;
  const hostWorstRaw = useHostCounters
    ? (serviceStats?.worstState ??
      serviceStats?.worst_service_state ??
      host?.worst_service_state ??
      host?.worstServiceState ??
      host?.worst_state ??
      null)
    : null;
  const hostWorstService = normalizeServiceStateNum(hostWorstRaw);
  // hosts.js stores host.state as "UP"|"DOWN"|"UNREACHABLE" — must not be confused with service worst_state.
  const hostStateSeverity = normalizeHostStateToSeverity(
    host?.state ?? host?.host_state ?? host?.extensions?.state ?? host?.attributes?.state ?? null,
  );
  const hostIsDown = hostStateSeverity === 2;
  let status = "ok";
  // Live / supervision: status comes from current services + host state only.
  // Historical events must not keep a resolved host in warning/critical.
  if (critServices > 0 || hostWorstService === 2 || hostIsDown) status = "critical";
  else if (warnServices > 0 || hostWorstService === 1) status = "warning";
  else if (!liveOnly && recentCritAlerts > 0) status = "critical";
  else if (!liveOnly && recentWarnAlerts > 0) status = "warning";
  let failingServices = uniqueNonEmpty(
    (critServiceRows.length ? critServiceRows : warnServiceRows).map(serviceDisplayName),
  );
  // Host stats can flag warn/crit while service rows are empty or states unparsed → still try non-OK services.
  if (!failingServices.length && (status === "critical" || status === "warning")) {
    const nonOkRows = services.filter((s) => {
      const n = getServiceStateNum(s);
      return n === 1 || n === 2;
    });
    const preferredRows =
      status === "critical"
        ? nonOkRows.filter((s) => getServiceStateNum(s) === 2)
        : nonOkRows.filter((s) => getServiceStateNum(s) === 1);
    failingServices = uniqueNonEmpty(
      (preferredRows.length ? preferredRows : nonOkRows).map(serviceDisplayName),
    );
  }
  if (!failingServices.length && hostIsDown) {
    failingServices = ["Host DOWN"];
  }
  const collectServiceNamesFromEvents = (eventList) => {
    const preferred =
      status === "critical"
        ? eventList.filter((e) => getEventStateNum(e) === 2)
        : eventList.filter((e) => getEventStateNum(e) === 1);
    const sourceEvents = preferred.length ? preferred : eventList;
    return uniqueNonEmpty(
      [...sourceEvents]
        .sort((a, b) => (getEventTimeMs(b) || 0) - (getEventTimeMs(a) || 0))
        .map(eventServiceName),
    );
  };
  if (!liveOnly && !failingServices.length && recentAlertEvents.length) {
    failingServices = collectServiceNamesFromEvents(recentAlertEvents);
  }
  // Broader fallback: any alert event in retained history (not only last 7 days).
  if (!liveOnly && !failingServices.length) {
    const allAlertEvents = events.filter(isAlertEvent);
    if (allAlertEvents.length) failingServices = collectServiceNamesFromEvents(allAlertEvents);
  }
  // Notifications often carry the service description when the services list is incomplete.
  if (!liveOnly && !failingServices.length) {
    const notificationsRaw =
      monitoringData?.notifications?.notifications ??
      monitoringData?.notifications?.events ??
      monitoringData?.notifications;
    const notifications = asCheckmkList(notificationsRaw).filter(isAlertEvent);
    if (notifications.length) failingServices = collectServiceNamesFromEvents(notifications);
  }
  if (!liveOnly && !failingServices.length) {
    const hostEventsRaw =
      monitoringData?.hostEventsDetailed?.events ?? monitoringData?.hostEventsDetailed;
    const hostEvents = asCheckmkList(hostEventsRaw).filter(isAlertEvent);
    if (hostEvents.length) failingServices = collectServiceNamesFromEvents(hostEvents);
  }

  // Alert raise time = CheckMK service last_state_change (same clock as Events & notifications).
  let alertAt = null;
  if (status === "critical" || status === "warning") {
    const failingRows = critServiceRows.length ? critServiceRows : warnServiceRows;
    const primaryName = failingServices[0] || null;
    const primaryRow =
      (primaryName ? failingRows.find((row) => serviceDisplayName(row) === primaryName) : null) ||
      failingRows[0] ||
      null;
    const primaryMs = getServiceAlertAtMs(primaryRow);
    const rowTimes = failingRows.map(getServiceAlertAtMs).filter((t) => t != null);
    const bestServiceMs = primaryMs ?? (rowTimes.length ? Math.max(...rowTimes) : null);
    if (bestServiceMs != null) {
      alertAt = toIsoFromMs(bestServiceMs);
    } else if (!liveOnly && recentAlertEvents.length) {
      const eventTimes = recentAlertEvents.map((e) => getEventTimeMs(e)).filter((t) => t != null);
      if (eventTimes.length) alertAt = toIsoFromMs(Math.max(...eventTimes));
    } else if (hostIsDown) {
      alertAt = toIsoFromMs(
        normalizeCheckmkTimestampMs(
          host?.lastStateChange ??
            host?.last_state_change ??
            host?.lastCheck ??
            host?.last_check ??
            null,
        ),
      );
    }
  }

  return {
    status,
    critServices,
    warnServices,
    recentAlerts: recentAlertEvents.length,
    recentCritAlerts,
    recentWarnAlerts,
    primaryService: failingServices[0] || null,
    failingServices,
    alertAt,
    inDowntime: hostInDowntime,
    hostName:
      String(host?.name || host?.host_name || host?.hostname || host?.title || "").trim() || null,
    hostState: host?.state ?? null,
    lastSyncedAt: lastSyncedAt || null,
  };
}

/**
 * Live failing services for supervision reconcile (one alert per service).
 * Host DOWN is returned separately when no service rows explain the outage.
 * Checkmk downtimes are planned maintenance: a host in downtime has nothing failing,
 * and a service in downtime is left out.
 * @param {any} monitoringData
 * @param {any} [hostDetails]
 */
export function listLiveFailingServices(monitoringData, hostDetails = null) {
  const servicesRaw = monitoringData?.services?.services ?? monitoringData?.services;
  const host = resolveHostDetails(monitoringData, hostDetails);
  const hostInDowntime = isHostInDowntime(host);
  if (hostInDowntime) {
    return {
      services: [],
      hostIsDown: false,
      hostInDowntime: true,
      hostAlertAt: null,
      hostName:
        String(host?.name || host?.host_name || host?.hostname || host?.title || "").trim() || null,
      hostState: host?.state ?? null,
    };
  }
  const services = asCheckmkList(servicesRaw).filter((row) => !isServiceInDowntime(row));
  const hostStateSeverity = normalizeHostStateToSeverity(
    host?.state ?? host?.host_state ?? host?.extensions?.state ?? host?.attributes?.state ?? null,
  );
  const hostIsDown = hostStateSeverity === 2;
  const hostAlertAt = toIsoFromMs(
    normalizeCheckmkTimestampMs(
      host?.lastStateChange ??
        host?.last_state_change ??
        host?.lastCheck ??
        host?.last_check ??
        null,
    ),
  );
  const failing = [];
  const seen = new Set();
  for (const row of services) {
    const stateNum = getServiceStateNum(row);
    if (stateNum !== 1 && stateNum !== 2) continue;
    const name = serviceDisplayName(row);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    failing.push({
      serviceName: name,
      severity: stateNum === 2 ? "critical" : "warning",
      stateNum,
      alertAt: toIsoFromMs(getServiceAlertAtMs(row)),
      pluginOutput:
        String(
          row?.plugin_output ||
            row?.extensions?.plugin_output ||
            row?.attributes?.plugin_output ||
            row?.summary ||
            "",
        ).trim() || null,
    });
  }
  return {
    services: failing,
    hostIsDown,
    hostInDowntime: false,
    hostAlertAt,
    hostName:
      String(host?.name || host?.host_name || host?.hostname || host?.title || "").trim() || null,
    hostState: host?.state ?? null,
  };
}

/**
 * Count CheckMK events + notifications within the last N days (integration supervision history).
 */
export function countCheckmkHistoryLastDays(monitoringData, days = 30) {
  if (!monitoringData || typeof monitoringData !== "object") {
    return {
      events: 0,
      notifications: 0,
      total: 0,
    };
  }
  const sinceDays = Math.min(Math.max(Number(days) || 30, 1), 365);
  const cutoff = Date.now() - sinceDays * 24 * 60 * 60 * 1000;
  const events = Array.isArray(monitoringData?.events?.events) ? monitoringData.events.events : [];
  const notifications = Array.isArray(monitoringData?.notifications?.notifications)
    ? monitoringData.notifications.notifications
    : Array.isArray(monitoringData?.notifications?.events)
      ? monitoringData.notifications.events
      : [];
  const inWindow = (item) => {
    const t = getEventTimeMs(item);
    return t != null && t >= cutoff;
  };
  const eventsCount = events.filter(inWindow).length;
  const notificationsCount = notifications.filter(inWindow).length;
  return {
    events: eventsCount,
    notifications: notificationsCount,
    total: eventsCount + notificationsCount,
  };
}

/**
 * Flatten recent CheckMK events/notifications for equipment alert history.
 */
export function listCheckmkHistoryItems(monitoringData, { days = 30, limit = 50 } = {}) {
  if (!monitoringData || typeof monitoringData !== "object") return [];
  const sinceDays = Math.min(Math.max(Number(days) || 30, 1), 365);
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const cutoff = Date.now() - sinceDays * 24 * 60 * 60 * 1000;
  const events = Array.isArray(monitoringData?.events?.events) ? monitoringData.events.events : [];
  const notifications = Array.isArray(monitoringData?.notifications?.notifications)
    ? monitoringData.notifications.notifications
    : Array.isArray(monitoringData?.notifications?.events)
      ? monitoringData.notifications.events
      : [];

  const formatHistoryTitle = (entry, severity) => {
    const severityLabel =
      severity === "critical" ? "Critical" : severity === "warning" ? "Warning" : "Info";
    const service = eventServiceName(entry);
    if (service && !/^(warning|critical|ok|unknown)$/i.test(service)) {
      return `${severityLabel} - ${service}`;
    }
    const raw = String(
      entry?.description || entry?.plugin_output || entry?.text || entry?.message || "",
    ).trim();
    if (raw) {
      if (/^(warning|critical)\s*[-–—]/i.test(raw)) return raw;
      if (!/^(warning|critical|ok|unknown)$/i.test(raw)) return `${severityLabel} - ${raw}`;
    }
    const host = String(entry?.host_name || entry?.host || entry?.hostname || "").trim();
    if (host) return `${severityLabel} - ${host}`;
    return severityLabel;
  };

  const items = [];
  for (const event of events) {
    const t = getEventTimeMs(event);
    if (t == null || t < cutoff) continue;
    const state = getEventStateNum(event);
    const severity = state === 2 ? "critical" : state === 1 ? "warning" : "info";
    const title = formatHistoryTitle(event, severity);
    items.push({
      id: `ckmk-evt-${t}-${String(title).slice(0, 40)}`,
      source: "checkmk",
      kind: "event",
      title: String(title),
      subtitle: eventServiceName(event) || event?.host_name || null,
      typeKey: "checkmk_event",
      typeKind: "label",
      domain: "devices",
      criterionKey: null,
      eventType: "checkmk_event",
      severity,
      status: "open",
      at: new Date(t).toISOString(),
      ticketId: null,
    });
  }
  for (const notif of notifications) {
    const t = getEventTimeMs(notif);
    if (t == null || t < cutoff) continue;
    const state = getEventStateNum(notif);
    const severity = state === 2 ? "critical" : state === 1 ? "warning" : "info";
    const title = formatHistoryTitle(notif, severity);
    items.push({
      id: `ckmk-notif-${t}-${String(title).slice(0, 40)}`,
      source: "checkmk",
      kind: "notification",
      title: String(title),
      subtitle: eventServiceName(notif) || notif?.host_name || null,
      typeKey: "checkmk_notification",
      typeKind: "label",
      domain: "devices",
      criterionKey: null,
      eventType: "checkmk_notification",
      severity,
      status: "open",
      at: new Date(t).toISOString(),
      ticketId: null,
    });
  }
  items.sort((a, b) => {
    const ta = a.at ? new Date(a.at).getTime() : 0;
    const tb = b.at ? new Date(b.at).getTime() : 0;
    return tb - ta;
  });
  return items.slice(0, lim);
}

function startOfLocalDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function localDayKey(date) {
  const d = startOfLocalDay(date);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/**
 * Day buckets of CheckMK events + notifications (warning / critical only) for a client.
 */
function buildCheckmkEvolutionSeries(monitoringRows, { days = 7 } = {}) {
  const sinceDays = Math.min(Math.max(Number(days) || 7, 1), 365);
  const buckets = [];
  const map = new Map();
  for (let i = sinceDays - 1; i >= 0; i -= 1) {
    const d = startOfLocalDay(new Date());
    d.setDate(d.getDate() - i);
    const key = localDayKey(d);
    const entry = {
      key,
      date: d.toISOString(),
      critical: 0,
      warning: 0,
      total: 0,
    };
    buckets.push(entry);
    map.set(key, entry);
  }
  const cutoff = Date.now() - sinceDays * 24 * 60 * 60 * 1000;
  for (const row of Array.isArray(monitoringRows) ? monitoringRows : []) {
    const data = row?.monitoring_data;
    if (!data || typeof data !== "object") continue;
    const events = Array.isArray(data?.events?.events) ? data.events.events : [];
    const notifications = Array.isArray(data?.notifications?.notifications)
      ? data.notifications.notifications
      : Array.isArray(data?.notifications?.events)
        ? data.notifications.events
        : [];
    for (const item of [...events, ...notifications]) {
      const t = getEventTimeMs(item);
      if (t == null || t < cutoff) continue;
      const state = getEventStateNum(item);
      const sev = state === 2 ? "critical" : state === 1 ? "warning" : null;
      if (!sev) continue;
      const entry = map.get(localDayKey(new Date(t)));
      if (!entry) continue;
      if (sev === "critical") entry.critical += 1;
      else entry.warning += 1;
      entry.total += 1;
    }
  }
  return buckets;
}

const INTERNAL_BASE = `http://127.0.0.1:${process.env.PORT || 3001}`;
const EQUIPMENT_FAMILY_TABLES = {
  servers: "v_b_clients_m_servers",
  stockage: "v_b_clients_m_stockage",
  nas: "v_b_clients_m_stockage",
  firewall: "v_b_clients_m_firewall",
  switch: "v_b_clients_m_switch",
  wifi: "v_b_clients_m_wifi",
  alimentation: "v_b_clients_m_alimentation",
  routeur: "v_b_clients_m_routeur",
  toip: "v_b_clients_m_toip",
  internet: "v_b_clients_m_internet",
};

/** Synthetic request for background fleet sync (no user session). */
export function buildSystemCheckmkReq() {
  return {
    headers: {},
    __systemCheckmk: true,
  };
}

function resolveInternalAuthHeaders(req) {
  const headers = {
    Accept: "application/json",
  };
  if (req?.__systemCheckmk || (!req?.headers?.cookie && !req?.headers?.authorization)) {
    const token = jwt.sign(
      {
        id: 0,
        username: "system-checkmk",
        role: "system",
        purpose: null,
      },
      getJwtSecret(),
      {
        algorithm: "HS256",
        expiresIn: "10m",
      },
    );
    headers.Authorization = `Bearer ${token}`;
    return headers;
  }
  if (req.headers.cookie) headers.Cookie = req.headers.cookie;
  if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  return headers;
}

/**
 * A failed sync of one host, with a code the admin logs turn into a cause and a fix:
 * host_not_found, checkmk_timeout, checkmk_unreachable, checkmk_error, not_mapped.
 */
class CheckmkSyncError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CheckmkSyncError";
    this.code = code;
  }
}

/** Error for a failed host or services fetch, from what internalCheckMKGet recorded. */
export function fetchFailureError(what, failure) {
  if (failure?.status === 404) {
    return new CheckmkSyncError(
      "host_not_found",
      `Host not found in CheckMK (${what}): renamed, deleted or on another site.`,
    );
  }
  if (failure?.timeout) {
    return new CheckmkSyncError(
      "checkmk_timeout",
      `CheckMK did not answer within ${Math.round(failure.timeoutMs / 1000)} s (${what}).`,
    );
  }
  if (failure?.network) {
    return new CheckmkSyncError(
      "checkmk_unreachable",
      `CheckMK unreachable (${what}): ${failure.message}`,
    );
  }
  const detail = failure?.status
    ? `HTTP ${failure.status}${failure.message ? ` - ${failure.message}` : ""}`
    : "no data";
  return new CheckmkSyncError("checkmk_error", `CheckMK error (${what}): ${detail}`);
}

/** Short reason from an API error body ({ error, details } or text). */
function errorBodySummary(text) {
  try {
    const body = JSON.parse(text);
    return [body?.error, body?.details].filter(Boolean).join(": ").slice(0, 200);
  } catch {
    return String(text || "").slice(0, 200);
  }
}

/**
 * GET on the Veritas CheckMK API. Returns null on failure; `failure`, when given, receives
 * why (status, timeout, network error) so the caller can explain it.
 * @param {any} req
 * @param {string} path
 * @param {Record<string, unknown>} [query]
 * @param {{ timeoutMs?: number, failure?: Record<string, unknown> | null }} [options]
 */
export async function internalCheckMKGet(
  req,
  path,
  query = {},
  { timeoutMs = 25000, failure = null } = {},
) {
  const url = new URL(`${INTERNAL_BASE}/api/checkmk${path}`);
  for (const [k, v] of Object.entries(query)) {
    if (v != null && v !== "") url.searchParams.set(k, String(v));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(Number(timeoutMs) || 25000, 5000));
  try {
    const res = await fetch(url.toString(), {
      headers: resolveInternalAuthHeaders(req),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.warn(`[checkmk equipment-sync] ${path} → ${res.status}: ${text.slice(0, 150)}`);
      if (failure) Object.assign(failure, { status: res.status, message: errorBodySummary(text) });
      return null;
    }
    return res.json();
  } catch (err) {
    if (err?.name === "AbortError") {
      console.warn(`[checkmk equipment-sync] ${path} → timeout after ${timeoutMs}ms`);
      if (failure) Object.assign(failure, { timeout: true, timeoutMs });
      return null;
    }
    console.warn(`[checkmk equipment-sync] ${path} → ${err?.message || err}`);
    if (failure) Object.assign(failure, { network: true, message: err?.message || String(err) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function getAvailabilityPeriodRange(periodKey) {
  const endTime = new Date();
  endTime.setHours(23, 59, 59, 999);
  const startTime = new Date(endTime);
  if (periodKey === "1m") startTime.setMonth(startTime.getMonth() - 1);
  else if (periodKey === "3m") startTime.setMonth(startTime.getMonth() - 3);
  else if (periodKey === "1y") startTime.setFullYear(startTime.getFullYear() - 1);
  startTime.setHours(0, 0, 0, 0);
  return {
    startTime,
    endTime,
  };
}
function eventDedupeKey(event) {
  if (event?.id != null && event.id !== "") return `id:${event.id}`;
  if (event?.event_id != null) return `eid:${event.event_id}`;
  const t = event?.time ?? event?.timestamp ?? event?.log_time ?? "";
  const svc = event?.service ?? event?.log_service_description ?? "";
  const msg = event?.message ?? event?.event_text ?? event?.plugin_output ?? "";
  return `t:${t}|s:${svc}|m:${String(msg).slice(0, 80)}`;
}
function mergeEventLists(existing = [], incoming = []) {
  const map = new Map();
  for (const e of existing) map.set(eventDedupeKey(e), e);
  for (const e of incoming) map.set(eventDedupeKey(e), e);
  return [...map.values()];
}

function pruneEventsByRetention(events = [], retentionDays = EVENT_RETENTION_DAYS) {
  const list = Array.isArray(events) ? events : [];
  const days = Math.min(Math.max(Number(retentionDays) || EVENT_RETENTION_DAYS, 7), 365);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return list.filter((event) => {
    const t = getEventTimeMs(event);
    // Keep undated rows so we don't wipe poorly-shaped payloads.
    if (t == null) return true;
    return t >= cutoff;
  });
}

function sortEventsNewestFirst(events = []) {
  return [...(Array.isArray(events) ? events : [])].sort(
    (a, b) => (getEventTimeMs(b) || 0) - (getEventTimeMs(a) || 0),
  );
}
function rowToResponse(row, availabilityPeriod = "1m") {
  if (!row) return null;
  const monitoringData = row.monitoring_data || {};
  const availabilityByPeriod = monitoringData.availabilityByPeriod || {};
  return {
    equipmentId: row.equipment_id,
    clientId: row.client_id,
    equipmentFamily: row.equipment_family,
    checkmkHostName: row.checkmk_host_name,
    checkmkSite: row.checkmk_site,
    lastSyncedAt: row.last_synced_at,
    hostDetails: row.host_details || null,
    checkmkData: {
      services: monitoringData.services || null,
      events: monitoringData.events || null,
      availability: availabilityByPeriod[availabilityPeriod] ?? monitoringData.availability ?? null,
      hostEventsDetailed: monitoringData.hostEventsDetailed || null,
      notifications: monitoringData.notifications || null,
      availabilityByPeriod,
    },
    availabilityByPeriod,
  };
}
async function getStoredMonitoring(equipmentId) {
  const r = await pool.query(`SELECT * FROM ${TABLE} WHERE equipment_id = $1::uuid`, [equipmentId]);
  return r.rows[0] || null;
}
async function verifyEquipmentMapping(equipmentId, clientId, family, hostName) {
  const table = EQUIPMENT_FAMILY_TABLES[family];
  if (!table) return false;
  try {
    const r = await pool.query(
      `SELECT id FROM ${table}
        WHERE id = $1::uuid AND client_id = $2
          AND NULLIF(TRIM(COALESCE(
            checkmk_host_name,
            data->>'checkmk_host_name',
            data->'checkmkMapping'->>'checkmk_host_name',
            ''
          )), '') = $3
        LIMIT 1`,
      [equipmentId, clientId, hostName],
    );
    return r.rows.length > 0;
  } catch (err) {
    if (err?.code !== "42703") throw err;
    const fallback = await pool.query(
      `SELECT id FROM ${table}
        WHERE id = $1::uuid AND client_id = $2
          AND NULLIF(TRIM(COALESCE(
            data->>'checkmk_host_name',
            data->'checkmkMapping'->>'checkmk_host_name',
            ''
          )), '') = $3
        LIMIT 1`,
      [equipmentId, clientId, hostName],
    );
    return fallback.rows.length > 0;
  }
}
async function fetchAndMergeCheckMKData(
  req,
  { hostName, site, existingMonitoringData, incrementalFrom, fullRefresh = false, mode = "full" },
) {
  const fleetMode = String(mode || "full").toLowerCase() === "fleet";
  const now = new Date();
  const eventsEndTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  let eventsStartTime;
  if (fullRefresh || !incrementalFrom) {
    eventsStartTime = new Date(eventsEndTime);
    eventsStartTime.setDate(eventsStartTime.getDate() - EVENT_RETENTION_DAYS);
    eventsStartTime.setHours(0, 0, 0, 0);
  } else {
    eventsStartTime = new Date(new Date(incrementalFrom).getTime() - 24 * 60 * 60 * 1000);
  }
  const siteParam = site || null;
  const queryBase = {
    site: siteParam,
  };

  // Fleet / supervision center: live status only (services + host). Keep historical
  // events/availability from previous syncs — those are for reports, not alert queue.
  if (fleetMode) {
    const servicesFailure = {};
    const hostFailure = {};
    const [services, hostDetails] = await Promise.all([
      internalCheckMKGet(req, `/services/${encodeURIComponent(hostName)}`, queryBase, {
        timeoutMs: 20000,
        failure: servicesFailure,
      }),
      internalCheckMKGet(req, `/host/${encodeURIComponent(hostName)}`, queryBase, {
        timeoutMs: 20000,
        failure: hostFailure,
      }),
    ]);
    // The host answer comes first: an unknown host also makes the services call fail.
    if (!hostDetails) throw fetchFailureError("host", hostFailure);
    if (!services) throw fetchFailureError("services", servicesFailure);
    const prev = existingMonitoringData || {};
    return {
      monitoringData: {
        services,
        events: prev.events || null,
        hostEventsDetailed: prev.hostEventsDetailed || null,
        notifications: prev.notifications || null,
        availabilityByPeriod: prev.availabilityByPeriod || {},
        availability: prev.availability ?? prev.availabilityByPeriod?.["1m"] ?? null,
      },
      hostDetails,
    };
  }

  const servicesFailure = {};
  const hostFailure = {};
  const [
    services,
    events,
    hostDetails,
    hostEventsDetailed,
    notifications,
    avail1m,
    avail3m,
    avail1y,
  ] = await Promise.all([
    internalCheckMKGet(
      req,
      `/services/${encodeURIComponent(hostName)}`,
      {
        ...queryBase,
        start_time: eventsStartTime.toISOString(),
        end_time: eventsEndTime.toISOString(),
      },
      { failure: servicesFailure },
    ),
    internalCheckMKGet(req, `/events-period/${encodeURIComponent(hostName)}`, {
      ...queryBase,
      start_time: eventsStartTime.toISOString(),
      end_time: eventsEndTime.toISOString(),
    }),
    internalCheckMKGet(req, `/host/${encodeURIComponent(hostName)}`, queryBase, {
      failure: hostFailure,
    }),
    internalCheckMKGet(req, `/host-events/${encodeURIComponent(hostName)}`, {
      ...queryBase,
      start_time: eventsStartTime.toISOString(),
      end_time: eventsEndTime.toISOString(),
    }),
    internalCheckMKGet(req, `/notifications/${encodeURIComponent(hostName)}`, {
      ...queryBase,
      start_time: eventsStartTime.toISOString(),
      end_time: eventsEndTime.toISOString(),
    }),
    (async () => {
      const { startTime, endTime } = getAvailabilityPeriodRange("1m");
      const data = await internalCheckMKGet(
        req,
        `/availability-table/${encodeURIComponent(hostName)}`,
        {
          ...queryBase,
          start_time: startTime.toISOString(),
          end_time: endTime.toISOString(),
        },
      );
      return data?.availability ?? null;
    })(),
    (async () => {
      const { startTime, endTime } = getAvailabilityPeriodRange("3m");
      const data = await internalCheckMKGet(
        req,
        `/availability-table/${encodeURIComponent(hostName)}`,
        {
          ...queryBase,
          start_time: startTime.toISOString(),
          end_time: endTime.toISOString(),
        },
      );
      return data?.availability ?? null;
    })(),
    (async () => {
      const { startTime, endTime } = getAvailabilityPeriodRange("1y");
      const data = await internalCheckMKGet(
        req,
        `/availability-table/${encodeURIComponent(hostName)}`,
        {
          ...queryBase,
          start_time: startTime.toISOString(),
          end_time: endTime.toISOString(),
        },
      );
      return data?.availability ?? null;
    })(),
  ]);

  if (fullRefresh && !hostDetails) throw fetchFailureError("host", hostFailure);
  if (fullRefresh && !services) throw fetchFailureError("services", servicesFailure);

  const prev = existingMonitoringData || {};
  const incomingEvents = Array.isArray(events?.events) ? events.events : [];
  const mergedEventsList = sortEventsNewestFirst(
    pruneEventsByRetention(
      fullRefresh ? incomingEvents : mergeEventLists(prev.events?.events || [], incomingEvents),
    ),
  );
  const mergedEvents =
    events || fullRefresh
      ? {
          ...(events || prev.events || {}),
          events: mergedEventsList,
          events_count: mergedEventsList.length,
        }
      : prev.events || null;

  const incomingHostEvents = Array.isArray(hostEventsDetailed?.events)
    ? hostEventsDetailed.events
    : [];
  const mergedHostEventsList = sortEventsNewestFirst(
    pruneEventsByRetention(
      fullRefresh
        ? incomingHostEvents
        : mergeEventLists(prev.hostEventsDetailed?.events || [], incomingHostEvents),
    ),
  );
  const mergedHostEvents =
    hostEventsDetailed || fullRefresh
      ? {
          ...(hostEventsDetailed || prev.hostEventsDetailed || {}),
          events: mergedHostEventsList,
          events_count: mergedHostEventsList.length,
        }
      : prev.hostEventsDetailed || null;

  const incomingNotifications = notifications?.notifications || notifications?.events || [];
  const mergedNotificationsList = sortEventsNewestFirst(
    pruneEventsByRetention(
      fullRefresh
        ? incomingNotifications
        : mergeEventLists(
            prev.notifications?.notifications || prev.notifications?.events || [],
            incomingNotifications,
          ),
    ),
  );
  const mergedNotifications =
    notifications || prev.notifications || fullRefresh
      ? {
          ...(notifications || prev.notifications || {}),
          notifications: mergedNotificationsList,
          events: mergedNotificationsList,
          notifications_count: mergedNotificationsList.length,
          events_count: mergedNotificationsList.length,
          last_notification: mergedNotificationsList[0] || null,
          last_notification_timestamp: mergedNotificationsList[0]?.timestamp || null,
        }
      : prev.notifications || null;
  const availabilityByPeriod = {
    ...(prev.availabilityByPeriod || {}),
    ...(avail1m != null
      ? {
          "1m": avail1m,
        }
      : {}),
    ...(avail3m != null
      ? {
          "3m": avail3m,
        }
      : {}),
    ...(avail1y != null
      ? {
          "1y": avail1y,
        }
      : {}),
  };
  return {
    monitoringData: {
      services: services || (fullRefresh ? null : prev.services) || null,
      events: mergedEvents,
      hostEventsDetailed: mergedHostEvents,
      notifications: mergedNotifications,
      availabilityByPeriod,
      availability: availabilityByPeriod["1m"] ?? prev.availability ?? null,
    },
    hostDetails: hostDetails || (fullRefresh ? null : prev.hostDetails) || null,
  };
}
export async function runEquipmentMonitoringSync(
  req,
  {
    equipmentId,
    clientId,
    family,
    hostName,
    site,
    force = false,
    syncMode = "full",
    mkSettings: mkSettingsArg = null,
    availabilityPeriod = "1m",
    prefetched = null,
  },
) {
  if (!equipmentId || !clientId || !family || !hostName) {
    throw new Error("Missing parameters: equipmentId, clientId, family, hostName are required.");
  }
  const isMapped = await verifyEquipmentMapping(equipmentId, clientId, family, hostName);
  if (!isMapped) {
    throw new CheckmkSyncError(
      "not_mapped",
      "Equipment not found or not mapped to this CheckMK host.",
    );
  }
  const existing = await getStoredMonitoring(equipmentId);
  const mkSettings = mkSettingsArg || (await getCheckmkMonitoringSettings());
  const fleetMode = String(syncMode || "full").toLowerCase() === "fleet";
  if (!force && mkSettings.syncSuspended) {
    if (existing) {
      return {
        ...rowToResponse(existing, availabilityPeriod),
        skipped: true,
        message: "CheckMK automatic sync is suspended in Admin → Integrations.",
      };
    }
    return {
      equipmentId,
      checkmkData: null,
      hostDetails: null,
      lastSyncedAt: null,
      skipped: true,
      message: "CheckMK automatic sync is suspended in Admin → Integrations.",
    };
  }
  const syncMinIntervalMs = mkSettings.syncIntervalMs || DEFAULT_SYNC_MIN_INTERVAL_MS;
  if (!force && existing?.last_synced_at) {
    const lastSyncMs = new Date(existing.last_synced_at).getTime();
    if (!Number.isNaN(lastSyncMs) && Date.now() - lastSyncMs < syncMinIntervalMs) {
      // Toujours réconcilier les alertes à partir du cache (règles / retour OK).
      let alertReconcile = null;
      if (!mkSettings.surveillanceSuspended) {
        try {
          const { reconcileEquipmentSupervisionAlerts } =
            await import("../../../utils/supervision/supervisionAlertReconcile.js");
          alertReconcile = await reconcileEquipmentSupervisionAlerts({
            clientId,
            equipmentId,
            family,
            hostName,
            equipmentName: hostName,
            monitoringData: existing.monitoring_data || null,
            hostDetails: existing.host_details || null,
            lastSyncedAt: existing.last_synced_at,
            mkSettings,
          });
        } catch (err) {
          console.error("[checkmk] reconcile supervision alerts (cached):", err?.message || err);
        }
      }
      return {
        ...rowToResponse(existing, availabilityPeriod),
        skipped: true,
        alertReconcile,
        message: `Recent synchronization (< ${mkSettings.syncIntervalMinutes} min), using database data.`,
      };
    }
  }
  // Fleet sync hands over live status read in bulk; the host details merge needs a
  // previous full read (OS, tags…), otherwise we fall back to the per-host fetch.
  const bulkHostDetails =
    fleetMode && prefetched?.hostStatus
      ? mergeHostStatus(existing?.host_details || null, prefetched.hostStatus, hostName)
      : null;
  const { monitoringData, hostDetails } = bulkHostDetails
    ? {
        monitoringData: {
          ...(existing?.monitoring_data || {}),
          services: { host_name: hostName, services: prefetched.services || [] },
        },
        hostDetails: bulkHostDetails,
      }
    : await fetchAndMergeCheckMKData(req, {
        hostName,
        site,
        existingMonitoringData: existing?.monitoring_data || {},
        incrementalFrom: force && !fleetMode ? null : existing?.last_synced_at || null,
        fullRefresh: Boolean(force) && !fleetMode,
        mode: fleetMode ? "fleet" : "full",
      });
  const nowIso = new Date().toISOString();
  if (existing) {
    await pool.query(
      `UPDATE ${TABLE}
       SET monitoring_data = $1::jsonb,
           host_details = $2::jsonb,
           checkmk_host_name = $3,
           checkmk_site = $4,
           last_synced_at = $5::timestamptz,
           updated_at = NOW()
       WHERE equipment_id = $6::uuid`,
      [
        JSON.stringify(monitoringData),
        hostDetails ? JSON.stringify(hostDetails) : null,
        hostName,
        site || null,
        nowIso,
        equipmentId,
      ],
    );
  } else {
    await pool.query(
      `INSERT INTO ${TABLE}
         (equipment_id, client_id, equipment_family, checkmk_host_name, checkmk_site,
          monitoring_data, host_details, last_synced_at)
       VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::timestamptz)`,
      [
        equipmentId,
        clientId,
        family,
        hostName,
        site || null,
        JSON.stringify(monitoringData),
        hostDetails ? JSON.stringify(hostDetails) : null,
        nowIso,
      ],
    );
  }
  const updated = await getStoredMonitoring(equipmentId);
  const summary = computeMonitoringSummary(
    monitoringData,
    nowIso,
    hostDetails || updated?.host_details || null,
    { liveOnly: fleetMode },
  );
  // Ticket automation stays on the dedicated alert scan / poller — fleet sync only refreshes live status.
  if (!fleetMode && !mkSettings.surveillanceSuspended) {
    const alertSummary = computeMonitoringSummary(
      monitoringData,
      nowIso,
      hostDetails || updated?.host_details || null,
      { ignoreDowntime: true },
    );
    evaluateMonitoringAlert({
      clientId,
      equipmentId,
      equipmentFamily: family,
      equipmentName: hostName,
      monitorStatus: alertSummary.status,
      source: "checkmk",
      details: alertSummary,
    }).catch((err) => {
      console.error("[checkmk] evaluateMonitoringAlert:", err.message);
    });
  }

  // Centre de supervision : réconciliation alertes (service-level) après chaque sync réussie.
  let alertReconcile = null;
  if (!mkSettings.surveillanceSuspended) {
    try {
      const { reconcileEquipmentSupervisionAlerts } =
        await import("../../../utils/supervision/supervisionAlertReconcile.js");
      alertReconcile = await reconcileEquipmentSupervisionAlerts({
        clientId,
        equipmentId,
        family,
        hostName,
        equipmentName: hostName,
        monitoringData,
        hostDetails: hostDetails || updated?.host_details || null,
        lastSyncedAt: nowIso,
        mkSettings,
      });
    } catch (err) {
      console.error("[checkmk] reconcile supervision alerts:", err?.message || err);
    }
  }

  return {
    ...rowToResponse(updated, availabilityPeriod),
    skipped: false,
    summary,
    alertReconcile,
    message: "Synchronization completed.",
  };
}
router.post("/equipment-monitoring/summaries", verifyJWT, async (req, res) => {
  try {
    const { clientId, equipmentIds } = req.body || {};
    let rows = [];
    if (clientId != null) {
      const r = await pool.query(
        `SELECT equipment_id, monitoring_data, host_details, last_synced_at FROM ${TABLE} WHERE client_id = $1`,
        [clientId],
      );
      rows = r.rows;
    } else if (Array.isArray(equipmentIds) && equipmentIds.length > 0) {
      const r = await pool.query(
        `SELECT equipment_id, monitoring_data, host_details, last_synced_at FROM ${TABLE} WHERE equipment_id = ANY($1::uuid[])`,
        [equipmentIds],
      );
      rows = r.rows;
    } else {
      return res.json({
        summaries: {},
      });
    }
    const summaries = {};
    for (const row of rows) {
      summaries[row.equipment_id] = computeMonitoringSummary(
        row.monitoring_data,
        row.last_synced_at,
        row.host_details || null,
      );
    }
    res.json({
      summaries,
    });
  } catch (err) {
    console.error("POST /checkmk/equipment-monitoring/summaries:", err);
    res.status(500).json({
      error: err.message || "Error reading monitoring summaries",
    });
  }
});

/** Evolution N jours : events + notifications CheckMK (warning / critical). clientId optionnel = parc global. */
router.post("/equipment-monitoring/evolution", verifyJWT, async (req, res) => {
  try {
    const { clientId, days = 7 } = req.body || {};
    const sinceDays = Math.min(Math.max(Number(days) || 7, 1), 365);
    let result;
    if (clientId != null && clientId !== "") {
      result = await pool.query(
        `SELECT equipment_id, monitoring_data FROM ${TABLE} WHERE client_id = $1`,
        [clientId],
      );
    } else {
      result = await pool.query(`SELECT equipment_id, monitoring_data FROM ${TABLE}`);
    }
    const series = buildCheckmkEvolutionSeries(result.rows || [], {
      days: sinceDays,
    });
    res.json({
      days: sinceDays,
      series,
    });
  } catch (err) {
    console.error("POST /checkmk/equipment-monitoring/evolution:", err);
    res.status(500).json({
      error: err.message || "Error reading monitoring evolution",
    });
  }
});
router.get("/equipment-monitoring/:equipmentId", verifyJWT, async (req, res) => {
  try {
    const { equipmentId } = req.params;
    const availabilityPeriod = req.query.availability_period || "1m";
    const row = await getStoredMonitoring(equipmentId);
    if (!row) {
      return res.json({
        equipmentId,
        lastSyncedAt: null,
        checkmkData: null,
        hostDetails: null,
        availabilityByPeriod: {},
      });
    }
    res.json(rowToResponse(row, availabilityPeriod));
  } catch (err) {
    console.error("GET /checkmk/equipment-monitoring:", err);
    res.status(500).json({
      error: err.message || "Error reading monitoring data",
    });
  }
});
router.post("/equipment-monitoring/sync", verifyJWT, async (req, res) => {
  try {
    const {
      equipmentId,
      clientId,
      family,
      hostName,
      site,
      force = false,
      availabilityPeriod = "1m",
    } = req.body || {};
    const result = await runEquipmentMonitoringSync(req, {
      equipmentId,
      clientId,
      family,
      hostName,
      site,
      force: force === true || force === "true" || force === 1,
      availabilityPeriod,
    });
    res.json(result);
  } catch (err) {
    console.error("POST /checkmk/equipment-monitoring/sync:", err);
    const msg = err.message || "Error during synchronization";
    if (msg.includes("not found") || msg.includes("not mapped")) {
      return res.status(404).json({
        error: msg,
      });
    }
    if (msg.includes("Missing parameters")) {
      return res.status(400).json({
        error: msg,
      });
    }
    res.status(500).json({
      error: msg,
    });
  }
});
export default router;
