/**
 * Live status of many Checkmk hosts in a handful of requests.
 *
 * The fleet sync used to ask Checkmk about each mapped host separately (services, then
 * host details, each behind its own auth check): 4+ requests per host and per cycle.
 * Here, one `service/collections/all` and one `host/collections/all` request cover a whole
 * chunk of hosts. Any host whose answer looks incomplete is reported in `missing`, and the
 * caller falls back to the per-host path for it.
 */
import {
  CHECKMK_HOST_COLUMNS,
  CHECKMK_SERVICE_COLUMNS,
  appendCheckmkColumns,
  checkmkFetch,
  normalizeCheckmkServiceItems,
} from "./utils.js";

/** Keep the query string well under common URL limits (Apache: 8190 bytes). */
const MAX_QUERY_CHARS = 3500;

export function hostKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase();
}

/** Livestatus filter matching any of the given names on `field`. */
export function buildAnyOfQuery(field, names) {
  const clauses = names.map((name) => ({ op: "=", left: field, right: name }));
  return clauses.length === 1 ? clauses[0] : { op: "or", expr: clauses };
}

/** Split host names so each chunk's encoded query stays short enough for a GET. */
export function chunkHostNames(names, maxQueryChars = MAX_QUERY_CHARS) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const name of names) {
    const cost = encodeURIComponent(
      JSON.stringify({ op: "=", left: "host_name", right: name }),
    ).length;
    if (current.length && size + cost > maxQueryChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(name);
    size += cost + 3;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function rowAttributes(item) {
  const extensions = item?.extensions || {};
  const attributes = extensions.attributes || item?.attributes || {};
  return Object.keys(attributes).length > 0 ? attributes : extensions;
}

async function getCollection(fetchImpl, url, authHeader) {
  const response = await fetchImpl(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json", Authorization: authHeader },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Checkmk ${response.status}: ${String(text).slice(0, 150)}`);
  }
  const body = await response.json();
  const items = body?.value || body?.items || body || [];
  return Array.isArray(items) ? items : [];
}

/**
 * @param {object} options
 * @param {string} options.apiUrl
 * @param {string} options.authHeader
 * @param {string[]} options.hostNames
 * @param {string} [options.site]
 * @param {typeof checkmkFetch} [options.fetchImpl]
 * @returns {Promise<{ services: Map<string, any[]>, hosts: Map<string, any>, missing: Set<string>, requests: number }>}
 */
export async function fetchBulkLiveStatus({
  apiUrl,
  authHeader,
  hostNames,
  site = "",
  fetchImpl = checkmkFetch,
}) {
  const unique = [...new Map(hostNames.map((name) => [hostKey(name), name])).values()].filter(
    Boolean,
  );
  const services = new Map();
  const hosts = new Map();
  const missing = new Set();
  let requests = 0;

  // Checkmk 2.5 rejects the `site` filter on these collections ("Unknown field"): drop it
  // for the rest of the run after the first refusal.
  let siteFilter = site;
  const fetchChunk = async (chunk) => {
    const hostUrl = new URL(`${apiUrl}/domain-types/host/collections/all`);
    appendCheckmkColumns(hostUrl, CHECKMK_HOST_COLUMNS);
    hostUrl.searchParams.set("query", JSON.stringify(buildAnyOfQuery("name", chunk)));
    if (siteFilter) hostUrl.searchParams.set("site", siteFilter);

    const serviceUrl = new URL(`${apiUrl}/domain-types/service/collections/all`);
    appendCheckmkColumns(serviceUrl, CHECKMK_SERVICE_COLUMNS);
    serviceUrl.searchParams.set("query", JSON.stringify(buildAnyOfQuery("host_name", chunk)));
    if (siteFilter) serviceUrl.searchParams.set("site", siteFilter);

    requests += 2;
    return Promise.all([
      getCollection(fetchImpl, hostUrl, authHeader),
      getCollection(fetchImpl, serviceUrl, authHeader),
    ]);
  };

  for (const chunk of chunkHostNames(unique)) {
    try {
      let hostRows;
      let serviceRows;
      try {
        [hostRows, serviceRows] = await fetchChunk(chunk);
      } catch (err) {
        const message = String(err?.message || "");
        if (!siteFilter || !message.startsWith("Checkmk 400") || !message.includes('"site"')) {
          throw err;
        }
        siteFilter = "";
        [hostRows, serviceRows] = await fetchChunk(chunk);
      }

      for (const row of hostRows) {
        const attributes = rowAttributes(row);
        const name = attributes.name || row?.id || row?.title;
        if (name) hosts.set(hostKey(name), { ...attributes, __raw: row });
      }
      const normalized = normalizeCheckmkServiceItems(serviceRows);
      normalized.forEach((service, index) => {
        const raw = serviceRows[index];
        const owner = rowAttributes(raw).host_name || String(raw?.id || "").split(":")[0];
        const key = hostKey(owner);
        if (!key) return;
        if (!services.has(key)) services.set(key, []);
        services.get(key).push(service);
      });

      for (const name of chunk) {
        const key = hostKey(name);
        const list = services.get(key) || [];
        // Unknown host, or rows without a state (older Checkmk without the columns):
        // let the per-host path handle it.
        if (!hosts.has(key) || list.some((svc) => svc.state === undefined || svc.state === null)) {
          missing.add(key);
        } else if (!services.has(key)) {
          services.set(key, []);
        }
      }
    } catch (err) {
      console.warn("[checkmk bulk] chunk failed, falling back per host:", err?.message || err);
      chunk.forEach((name) => missing.add(hostKey(name)));
    }
  }
  return { services, hosts, missing, requests };
}

function hostStateLabel(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const text = String(raw).toUpperCase().trim();
  if (text === "UP" || text === "DOWN" || text === "UNREACHABLE") return text;
  const n = Number.parseInt(String(raw), 10);
  if (n === 0) return "UP";
  if (n === 1) return "DOWN";
  if (n === 2) return "UNREACHABLE";
  return raw;
}

const present = (value) => value !== undefined && value !== null && value !== "";

/**
 * Fresh host details: live fields from the bulk status row, configuration fields
 * (OS, tags, parents…) kept from the last full read. Returns null without a previous
 * read, so the caller does a full per-host read the first time.
 */
export function mergeHostStatus(previous, status, hostName) {
  if (!previous || typeof previous !== "object" || !status) return null;
  const pick = (value, fallback) => (present(value) ? value : fallback);
  const prevStats = previous.serviceStats || {};
  return {
    ...previous,
    hostName: previous.hostName || hostName,
    alias: pick(status.alias, previous.alias),
    ipAddress: pick(status.address, previous.ipAddress),
    labels:
      status.labels && typeof status.labels === "object" && Object.keys(status.labels).length
        ? { ...(previous.labels || {}), ...status.labels }
        : previous.labels || {},
    state: present(status.state) ? hostStateLabel(status.state) : previous.state,
    stateType: pick(status.state_type, previous.stateType),
    pluginOutput: pick(
      status.plugin_output,
      pick(status.long_plugin_output, previous.pluginOutput),
    ),
    perfData: pick(status.perf_data, previous.perfData),
    lastCheck: pick(status.last_check, previous.lastCheck),
    lastStateChange: pick(status.last_state_change, previous.lastStateChange),
    serviceStats: {
      total: pick(status.num_services, prevStats.total ?? null),
      ok: pick(status.num_services_ok, prevStats.ok ?? null),
      warn: pick(status.num_services_warn, prevStats.warn ?? null),
      crit: pick(status.num_services_crit, prevStats.crit ?? null),
      unknown: pick(status.num_services_unknown, prevStats.unknown ?? null),
      worstState: pick(status.worst_service_state, prevStats.worstState ?? null),
    },
    inDowntime: present(status.scheduled_downtime_depth)
      ? Number(status.scheduled_downtime_depth) > 0
      : Boolean(previous.inDowntime),
    acknowledged: present(status.acknowledged)
      ? Boolean(Number(status.acknowledged)) || status.acknowledged === true
      : Boolean(previous.acknowledged),
    statusRaw: status.__raw || previous.statusRaw || null,
  };
}
