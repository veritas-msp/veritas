import API_BASE_URL from "../../config";
import { createApiError, readApiErrorPayload } from "../../utils/apiErrors";

/**
 * Address search through the Veritas server (the browser may not call the mapping
 * service itself): [{ latitude, longitude, label }], best match first.
 */
export async function searchAddress(query, { lang = "fr", limit = 1, signal } = {}) {
  const params = new URLSearchParams({ q: String(query || ""), lang, limit: String(limit) });
  const res = await fetch(`${API_BASE_URL}/geocode/search?${params.toString()}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    signal,
  });
  if (!res.ok) {
    const payload = await readApiErrorPayload(res);
    throw createApiError(payload?.error || "Geolocation failed.", {
      code: payload?.code,
      status: res.status,
    });
  }
  const data = await res.json();
  return Array.isArray(data?.results) ? data.results : [];
}
