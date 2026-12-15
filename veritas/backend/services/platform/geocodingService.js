/**
 * Address → coordinates through Nominatim (OpenStreetMap), called by the server: the
 * browser's content security policy does not allow the page to reach it, and the server
 * can respect the service's usage policy (one request per second, identified client,
 * cached answers). GEOCODER_URL points to another Nominatim-compatible instance;
 * GEOCODER_DISABLED=true turns geolocation off.
 */

const DEFAULT_GEOCODER_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "Veritas-MSP geocoder (self-hosted PSA)";
const MIN_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const MAX_PENDING = 20;
const LANGUAGES = new Set(["fr", "en", "de", "it", "es"]);

export class GeocodingError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const cache = new Map();
let queue = Promise.resolve();
let lastCallAt = 0;
let pending = 0;

export function isGeocodingDisabled() {
  return /^(1|true|yes|on)$/i.test(String(process.env.GEOCODER_DISABLED || "").trim());
}

function geocoderUrl() {
  return String(process.env.GEOCODER_URL || "").trim() || DEFAULT_GEOCODER_URL;
}

/** Trimmed single-line query of 3 to 300 characters, else null. */
export function normalizeGeocodeQuery(value) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 3 || text.length > 300) return null;
  return text;
}

/** Nominatim answer → [{ latitude, longitude, label }], invalid entries dropped. */
export function parseGeocoderResults(payload, max = 1) {
  if (!Array.isArray(payload)) return [];
  const results = [];
  for (const hit of payload) {
    const latitude = Number(hit?.lat);
    const longitude = Number(hit?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
    results.push({
      latitude: Math.round(latitude * 1e6) / 1e6,
      longitude: Math.round(longitude * 1e6) / 1e6,
      label: String(hit?.display_name || "").slice(0, 300),
    });
    if (results.length >= max) break;
  }
  return results;
}

function readCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.results;
}

function writeCache(key, results) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  cache.set(key, { results, expires: Date.now() + CACHE_TTL_MS });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Runs the calls one after the other, at least MIN_INTERVAL_MS apart. */
function throttled(task) {
  if (pending >= MAX_PENDING) {
    return Promise.reject(
      new GeocodingError(429, "Too many geolocation requests, try again.", "GEOCODER_BUSY"),
    );
  }
  pending += 1;
  const run = queue.then(async () => {
    const wait = lastCallAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return task();
  });
  queue = run
    .catch(() => {})
    .finally(() => {
      pending -= 1;
    });
  return run;
}

/**
 * @param {unknown} query
 * @param {{ language?: unknown, limit?: unknown,
 *   fetchImpl?: (url: URL, init: object) => Promise<{ ok: boolean, json: () => Promise<unknown> }> }} [options]
 */
export async function geocodeAddress(query, { language = "fr", limit = 1, fetchImpl } = {}) {
  const text = normalizeGeocodeQuery(query);
  if (!text) {
    throw new GeocodingError(400, "The address is too short to locate.", "GEOCODE_QUERY_INVALID");
  }
  if (isGeocodingDisabled()) {
    throw new GeocodingError(503, "Geolocation is turned off on this server.", "GEOCODER_DISABLED");
  }
  const lang = LANGUAGES.has(String(language || "").slice(0, 2))
    ? String(language).slice(0, 2)
    : "fr";
  const max = Math.min(Math.max(Number.parseInt(String(limit), 10) || 1, 1), 5);
  const key = `${lang}|${max}|${text.toLowerCase()}`;
  const cached = readCache(key);
  if (cached) return cached;
  const doFetch = fetchImpl || globalThis.fetch;
  const results = await throttled(async () => {
    const url = new URL(geocoderUrl());
    url.searchParams.set("q", text);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", String(max));
    url.searchParams.set("addressdetails", "0");
    let response;
    try {
      response = await doFetch(url, {
        headers: {
          Accept: "application/json",
          "Accept-Language": lang,
          "User-Agent": USER_AGENT,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new GeocodingError(
        502,
        "The mapping service cannot be reached.",
        "GEOCODER_UNREACHABLE",
      );
    }
    if (!response.ok) {
      throw new GeocodingError(502, "The mapping service did not answer.", "GEOCODER_UNAVAILABLE");
    }
    return parseGeocoderResults(await response.json().catch(() => null), max);
  });
  writeCache(key, results);
  return results;
}

/** For tests: forget cached answers and pacing. */
export function resetGeocodingStateForTests() {
  cache.clear();
  queue = Promise.resolve();
  lastCallAt = 0;
  pending = 0;
}
