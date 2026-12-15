import fetch from "node-fetch";
import {
  getUnifiSettingsMap,
  resolveCarrierApiKey,
  resolveNetworkApiKey,
  resolveSiteManagerApiKey,
} from "../../../utils/integrations/unifiIntegrationStatus.js";

export const UI_API_BASE = "https://api.ui.com";

export async function getUnifiApiKeys(overrides = {}) {
  const map = await getUnifiSettingsMap();
  return {
    siteManager: resolveSiteManagerApiKey(map, overrides.siteManager || overrides.apiKey),
    network: resolveNetworkApiKey(map, overrides.network),
    carrierFabric: resolveCarrierApiKey(map, overrides.carrierFabric || overrides.carrier),
  };
}

export async function fetchUiApi(path, { apiKey, method = "GET", body, query } = {}) {
  if (!apiKey) {
    const err = new Error("UniFi API key missing");
    err.status = 400;
    throw err;
  }
  const url = new URL(
    path.startsWith("http") ? path : `${UI_API_BASE}${path.startsWith("/") ? path : `/${path}`}`,
  );
  if (query && typeof query === "object") {
    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") return;
      if (Array.isArray(value)) {
        value.forEach((item) => url.searchParams.append(key, String(item)));
      } else {
        url.searchParams.set(key, String(value));
      }
    });
  }
  const response = await fetch(url.toString(), {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-API-KEY": apiKey,
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(
      payload?.message ||
        payload?.error ||
        payload?.meta?.msg ||
        `UniFi API HTTP ${response.status}`,
    );
    err.status = response.status;
    err.details = payload;
    throw err;
  }
  return payload;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.hosts)) return value.hosts;
  if (Array.isArray(value?.sites)) return value.sites;
  if (Array.isArray(value?.devices)) return value.devices;
  if (Array.isArray(value?.subscribers)) return value.subscribers;
  return [];
}

export function extractUiList(payload) {
  return asArray(payload);
}

function normalizeMac(mac) {
  return String(mac || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-f0-9]/g, "");
}

function deviceFeatures(device = {}) {
  const raw = device.features;
  // Network Integration API : tableau (["switching", "accessPoint"]) ou objet par fonction.
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.keys(raw) : [];
  return list.map((f) => String(f || "").toLowerCase());
}

function classifyUnifiDevice(device = {}) {
  const model = String(
    device.model ||
      device.productModel ||
      device.productLine ||
      device.shortname ||
      device.type ||
      "",
  ).toLowerCase();
  const name = String(device.name || device.hostname || "").toLowerCase();
  const productLine = String(device.productLine || device.product_line || "").toLowerCase();
  const shortname = String(device.shortname || device.model || "").toLowerCase();
  const typeHint = String(device.type || device.deviceType || device.category || "").toLowerCase();
  const features = deviceFeatures(device);
  const featureBlob = features.join(" ");
  const blob = `${model} ${name} ${productLine} ${shortname} ${typeHint} ${featureBlob}`;
  // Le nom est libre (« Switch près de la gateway ») : seul le modèle désigne une passerelle.
  const hardwareBlob = `${model} ${shortname} ${typeHint}`;

  const hasFeature = (...needles) =>
    features.some((f) => needles.some((n) => f === n || f.includes(n)));

  // Une UDM / UCG annonce aussi « switching » : la passerelle passe avant le switch.
  if (
    hasFeature("gateway", "securitygateway") ||
    /\b(udm|uxg|ucg|ugw|usg|udr|ux\d*|dream.?(machine|router)|cloud.?gateway|security.?gateway|unifi.?express)\b/.test(
      hardwareBlob,
    ) ||
    typeHint.includes("ugw") ||
    typeHint === "gateway" ||
    /^(udm|uxg|ucg|ugw|usg|udr|ux)/i.test(shortname)
  ) {
    return {
      category: "gateway",
      moduleKey: "Routeur",
    };
  }
  if (/\b(uck|cloud.?key|unvr|unas)\b/.test(hardwareBlob) || /^(uck|unvr|unas)/i.test(shortname)) {
    // Consoles sans fonction réseau (Cloud Key, NVR, NAS) : supervisées, non importables.
    return {
      category: "console",
      moduleKey: null,
    };
  }

  if (
    hasFeature("accesspoint", "access_point", "wifi", "wireless", "uap") ||
    /\b(uap|u6|u7|uai|u7-|u6-|wifi|access.?point|\bap\b)\b/.test(blob) ||
    typeHint.includes("uap") ||
    typeHint === "ap" ||
    /^u(6|7|ap|ai)/i.test(shortname)
  ) {
    return {
      category: "ap",
      moduleKey: "BorneWifi",
    };
  }
  if (
    hasFeature("switching", "switch", "usw") ||
    /\b(usw|switch|enterprise.?switch)\b/.test(blob) ||
    typeHint.includes("usw") ||
    typeHint === "switch" ||
    /^usw/i.test(shortname)
  ) {
    return {
      category: "switch",
      moduleKey: "Switch",
    };
  }
  if (/\b(edgerouter|er-)\b/.test(blob) || /^er[-_]/i.test(shortname)) {
    return {
      category: "router",
      moduleKey: "Routeur",
    };
  }
  if (hasFeature("routing", "firewall") || /\bgateway\b/.test(hardwareBlob)) {
    return {
      category: "gateway",
      moduleKey: "Routeur",
    };
  }
  if (/\b(switch)\b/.test(blob)) {
    return {
      category: "switch",
      moduleKey: "Switch",
    };
  }
  return {
    category: "other",
    moduleKey: null,
  };
}

/** État numérique du contrôleur local (`stat/device`). */
const LOCAL_DEVICE_STATES = {
  0: "offline",
  1: "online",
  2: "pending_adoption",
  4: "updating",
  5: "provisioning",
  6: "heartbeat_missed",
  7: "adopting",
  9: "adoption_error",
  10: "adoption_failed",
  11: "isolated",
};

function deviceStatus(raw = {}) {
  for (const value of [raw.status, raw.state, raw.connectionState]) {
    if (typeof value === "number") return LOCAL_DEVICE_STATES[value] || String(value);
    const text = String(value ?? "").trim();
    if (text) return text;
  }
  return "";
}

export function normalizeUnifiDevice(raw = {}, { hostId = null, siteId = null } = {}) {
  const classification = classifyUnifiDevice(raw);
  const id = raw.id || raw.device_id || raw.deviceId || raw.mac || null;
  const mac = raw.mac || raw.macAddress || raw.mac_address || "";
  return {
    id,
    name:
      raw.name ||
      raw.hostname ||
      raw.displayName ||
      (mac ? `Device-${String(mac).slice(-5)}` : "UniFi device"),
    mac,
    macNormalized: normalizeMac(mac),
    model: raw.model || raw.productModel || raw.shortname || "",
    ip: raw.ip || raw.ipAddress || raw.ip_address || raw.ipMgmt || "",
    version: raw.version || raw.firmware || raw.firmwareVersion || "",
    serial: raw.serial || raw.serialNumber || raw.serial_number || "",
    status: deviceStatus(raw),
    isConsole: raw.isConsole === true,
    hostId: hostId || raw.hostId || raw.host_id || null,
    siteId: siteId || raw.siteId || raw.site_id || null,
    category: classification.category,
    moduleKey: classification.moduleKey,
    raw,
  };
}

/** Console Site Manager → forme utilisée par l'interface. */
export function mapUnifiHost(raw = {}) {
  const reported = raw.reportedState || {};
  const hardware = reported.hardware || raw.hardware || {};
  const state = String(reported.state || reported.deviceState || raw.status || "").toLowerCase();
  let isOnline = null;
  if (raw.isOnline === true || ["connected", "online"].includes(state)) isOnline = true;
  else if (raw.isOnline === false || ["disconnected", "offline"].includes(state)) isOnline = false;
  return {
    id: raw.id || raw.hostId || raw.host_id || null,
    name:
      reported.name ||
      reported.hostname ||
      raw.userData?.name ||
      raw.hostname ||
      raw.name ||
      raw.id ||
      null,
    model: hardware.name || hardware.shortname || hardware.model || raw.model || "",
    ip: raw.ipAddress || reported.ip || reported.ipAddrs?.[0] || raw.ip || "",
    isOnline,
    type: raw.type || null,
  };
}

/** Site Site Manager → { id, hostId, name, internalName }. */
export function mapUnifiSite(raw = {}) {
  const meta = raw.meta || raw.siteMeta || {};
  const id = raw.siteId || raw.id || raw.site_id || null;
  return {
    id,
    hostId: raw.hostId || raw.host_id || meta.hostId || null,
    name: meta.desc || meta.name || raw.name || raw.siteName || id,
    internalName: meta.name || null,
  };
}

/**
 * `/v1/devices` regroupe les appareils par console ([{ hostId, hostName, devices: [...] }]).
 * Ne garde que ceux de `hostId` : une entrée sans console identifiée n'est attribuée à
 * personne (mieux vaut aucune alerte qu'une alerte chez le mauvais client).
 */
export function flattenHostDevices(entries = [], hostId) {
  const wanted = String(hostId || "");
  const items = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (Array.isArray(entry?.devices)) {
      const entryHost = String(entry.hostId || entry.host_id || "");
      if (wanted && entryHost !== wanted) continue;
      for (const device of entry.devices) {
        const deviceHost = String(device?.hostId || device?.host_id || entryHost);
        if (wanted && deviceHost !== wanted) continue;
        items.push({ ...device, hostId: deviceHost, hostName: entry.hostName || null });
      }
    } else if (entry && (entry.mac || entry.id || entry.name)) {
      const deviceHost = String(entry.hostId || entry.host_id || "");
      if (wanted && deviceHost !== wanted) continue;
      items.push(entry);
    }
  }
  return items;
}

export async function listAllHosts(apiKey) {
  const items = [];
  let nextToken = null;
  do {
    const payload = await fetchUiApi("/v1/hosts", {
      apiKey,
      query: {
        pageSize: 200,
        nextToken: nextToken || undefined,
      },
    });
    items.push(...extractUiList(payload));
    nextToken = payload?.nextToken || payload?.next_token || null;
  } while (nextToken);
  return items;
}

export async function listAllSites(apiKey) {
  const items = [];
  let nextToken = null;
  do {
    const payload = await fetchUiApi("/v1/sites", {
      apiKey,
      query: {
        pageSize: 200,
        nextToken: nextToken || undefined,
      },
    });
    items.push(...extractUiList(payload));
    nextToken = payload?.nextToken || payload?.next_token || null;
  } while (nextToken);
  return items;
}

/**
 * Appareils d'une seule console. Le filtre de l'API s'écrit `hostIds[]` ; la réponse est
 * de toute façon refiltrée (`flattenHostDevices`) pour ne jamais mélanger les consoles.
 */
export async function listDevicesForHost(apiKey, hostId) {
  if (!hostId) return [];
  const items = [];
  let nextToken = null;
  do {
    const payload = await fetchUiApi("/v1/devices", {
      apiKey,
      query: {
        "hostIds[]": [hostId],
        pageSize: 200,
        nextToken: nextToken || undefined,
      },
    });
    items.push(...flattenHostDevices(extractUiList(payload), hostId));
    nextToken = payload?.nextToken || payload?.next_token || null;
  } while (nextToken);
  return items;
}

async function fetchConnectorPages(path, apiKey, limit) {
  const items = [];
  let offset = 0;
  for (;;) {
    const payload = await fetchUiApi(path, { apiKey, query: { offset, limit } });
    const page = extractUiList(payload);
    items.push(...page);
    const total = Number(payload?.totalCount ?? payload?.total ?? NaN);
    offset += page.length;
    if (!page.length || (Number.isFinite(total) && offset >= total) || page.length < limit) break;
  }
  return items;
}

function connectorBase(hostId) {
  return `/v1/connector/consoles/${encodeURIComponent(hostId)}/proxy/network/integration/v1`;
}

/**
 * Sites Network d'une console via le connecteur cloud, ou null si le connecteur n'est pas
 * joignable (console hors ligne, firmware trop ancien, clé sans accès).
 */
export async function listNetworkSitesViaConnector({ networkApiKey, hostId }) {
  if (!networkApiKey || !hostId) return null;
  try {
    const items = await fetchConnectorPages(`${connectorBase(hostId)}/sites`, networkApiKey, 100);
    return items
      .map((raw) => ({
        id: raw.id || raw.siteId || raw.site_id || null,
        name: raw.name || raw.meta?.desc || raw.siteName || null,
        internalName: raw.internalReference || raw.meta?.name || null,
      }))
      .filter((site) => site.id);
  } catch {
    return null;
  }
}

function normalizeSiteLabel(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Identifiant Network (UUID) du site Site Manager lié : les deux API n'emploient pas le
 * même identifiant. Correspondance exacte (id, nom, nom interne) ou console à site unique ;
 * jamais d'approximation, qui rattacherait le mauvais site.
 */
export function pickNetworkSiteId(networkSites = [], { siteId = null, siteNames = [] } = {}) {
  if (!Array.isArray(networkSites) || !networkSites.length) return null;
  const byId = networkSites.find((site) => siteId && String(site.id) === String(siteId));
  if (byId) return byId.id;
  const targets = new Set(siteNames.map(normalizeSiteLabel).filter(Boolean));
  if (targets.size) {
    const byName = networkSites.find((site) => targets.has(normalizeSiteLabel(site.name)));
    if (byName) return byName.id;
    const byInternal = networkSites.find((site) =>
      targets.has(normalizeSiteLabel(site.internalName)),
    );
    if (byInternal) return byInternal.id;
  }
  if (networkSites.length === 1) return networkSites[0].id;
  return null;
}

/** Appareils d'un site Network via le connecteur cloud, ou null si la lecture échoue. */
export async function fetchNetworkDevicesViaConnector({ networkApiKey, hostId, siteId }) {
  if (!networkApiKey || !hostId || !siteId) return null;
  try {
    return await fetchConnectorPages(
      `${connectorBase(hostId)}/sites/${encodeURIComponent(siteId)}/devices`,
      networkApiKey,
      200,
    );
  } catch {
    return null;
  }
}

export async function listCarrierSubscribers(apiKey) {
  const payload = await fetchUiApi("/v1/carrier/subscribers", {
    apiKey,
    query: {
      pageSize: 200,
    },
  });
  return extractUiList(payload);
}

export async function fetchLocalNetworkDevices({
  apiUrl,
  apiKey,
  siteId = "default",
  rejectUnauthorized = false,
}) {
  let base = String(apiUrl || "").trim();
  if (!base) throw Object.assign(new Error("Controller URL required"), { status: 400 });
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  base = base.replace(/\/+$/, "");
  const key = String(apiKey || "").trim();
  if (!key) throw Object.assign(new Error("Network API key required"), { status: 400 });
  const site = String(siteId || "default").trim() || "default";
  const https = await import("https");
  const agent = new https.Agent({ rejectUnauthorized: rejectUnauthorized === true });
  const response = await fetch(
    `${base}/proxy/network/api/s/${encodeURIComponent(site)}/stat/device`,
    {
      method: "GET",
      headers: { "X-API-KEY": key, Accept: "application/json" },
      agent,
    },
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(
      payload?.meta?.msg || payload?.message || `UniFi Network HTTP ${response.status}`,
    );
    err.status = response.status;
    err.details = payload;
    throw err;
  }
  const list = Array.isArray(payload?.data) ? payload.data : [];
  return list.map((device) => normalizeUnifiDevice(device, { siteId: site }));
}

export async function testLocalNetworkConnection({ apiUrl, apiKey, rejectUnauthorized = false }) {
  let base = String(apiUrl || "").trim();
  if (!base) throw Object.assign(new Error("Controller URL required"), { status: 400 });
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  base = base.replace(/\/+$/, "");
  const key = String(apiKey || "").trim();
  if (!key) throw Object.assign(new Error("Network API key required"), { status: 400 });
  const https = await import("https");
  const agent = new https.Agent({ rejectUnauthorized: rejectUnauthorized === true });
  const response = await fetch(`${base}/proxy/network/api/s/default/self`, {
    method: "GET",
    headers: { "X-API-KEY": key, Accept: "application/json" },
    agent,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(
      payload?.meta?.msg || payload?.message || `UniFi Network HTTP ${response.status}`,
    );
    err.status = response.status;
    throw err;
  }
  return {
    host: base,
    site: payload?.data?.[0]?.name || payload?.data?.name || "default",
  };
}
