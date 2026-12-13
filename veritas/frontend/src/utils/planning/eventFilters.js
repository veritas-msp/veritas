const RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
function getEventStartMs(event) {
  if (!event || typeof event !== "object") return null;
  const raw = event.event_start ?? event["start"] ?? event.start;
  if (raw == null || raw === "") return null;
  const start = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(start.getTime()) ? null : start.getTime();
}
function getEventEndMs(event) {
  if (!event || typeof event !== "object") return null;
  const raw = event.event_end ?? event["end"] ?? event.end ?? event.end_at;
  if (raw == null || raw === "") return null;
  const end = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(end.getTime()) ? null : end.getTime();
}
export function isUpcomingEvent(event, now = Date.now()) {
  const endMs = getEventEndMs(event);
  if (endMs != null) return endMs >= now;
  const startMs = getEventStartMs(event);
  return startMs != null && startMs >= now;
}
export function isRecentEvent(event, now = Date.now()) {
  const endMs = getEventEndMs(event);
  if (endMs == null) return false;
  return endMs < now && endMs >= now - RECENT_WINDOW_MS;
}
export function filterUpcomingEvents(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => isUpcomingEvent(event))
    .sort((a, b) => getEventStartMs(a) - getEventStartMs(b));
}
export function filterRecentEvents(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => isRecentEvent(event))
    .sort((a, b) => getEventEndMs(b) - getEventEndMs(a));
}
