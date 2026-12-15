import API_BASE_URL from "../../config";
import { createApiError, readApiErrorPayload } from "../../utils/apiErrors";

/** Technician rounds (Planning › Round). */
const BASE_URL = `${API_BASE_URL}/planning-tours`;
const jsonHeaders = { "Content-Type": "application/json" };

async function request(path, { method = "GET", body, signal } = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: jsonHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const payload = await readApiErrorPayload(res);
    throw createApiError(payload?.error || "Round request failed.", {
      code: payload?.code,
      status: res.status,
    });
  }
  return await res.json();
}

/** One technician's day: round (or null), stops, departure defaults, rights. */
export function fetchTourDay({ technicianId, date, signal } = {}) {
  const params = new URLSearchParams({ technicianId: String(technicianId), date: String(date) });
  return request(`/day?${params.toString()}`, { signal });
}

/** Open tickets to place in the round: `scope` is technician, unassigned or all. */
export async function fetchTourCandidates({
  technicianId,
  date,
  scope = "technician",
  search = "",
  clientId = null,
  signal,
} = {}) {
  const params = new URLSearchParams({
    technicianId: String(technicianId),
    date: String(date),
    scope,
  });
  if (search) params.set("q", search);
  if (clientId) params.set("clientId", String(clientId));
  const data = await request(`/candidates?${params.toString()}`, { signal });
  return Array.isArray(data?.candidates) ? data.candidates : [];
}

/** Saves the whole round; `publish` puts it in the planning. */
export function saveTourDay(payload) {
  return request("/day", { method: "PUT", body: payload });
}

export function unpublishTour(tourId) {
  return request(`/${encodeURIComponent(tourId)}/unpublish`, { method: "POST" });
}

export function deleteTour(tourId) {
  return request(`/${encodeURIComponent(tourId)}`, { method: "DELETE" });
}

/** Done / skipped / planned, by the technician of the round or a planner. */
export function updateTourStopStatus(tourId, stopId, status) {
  return request(`/${encodeURIComponent(tourId)}/stops/${encodeURIComponent(stopId)}`, {
    method: "PATCH",
    body: { status },
  });
}

/** A company's sites with their address and position. */
export function fetchTourClientSites(clientId, { signal } = {}) {
  return request(`/client-sites?clientId=${encodeURIComponent(String(clientId))}`, { signal });
}

/** Locates a company site (and keeps its position on the site when allowed). */
export function locateTourSite({ clientId, siteId, lang }) {
  return request("/locate-site", { method: "POST", body: { clientId, siteId, lang } });
}
