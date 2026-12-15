/**
 * Appareils d'un site UniFi lié à une entreprise : une seule lecture, partagée par l'import
 * de matériel et par le relevé des alertes du centre de supervision.
 *
 * 1. API Network via le connecteur cloud : liste du site exact (identifiant Network résolu
 *    depuis le site Site Manager lié).
 * 2. Sinon Site Manager : liste de la console seule. Sur une console à un seul site, c'est
 *    la liste du site ; sur une console multi-sites, `scope: "console"` signale que les
 *    appareils ne sont pas attribuables à un site.
 *
 * `cache` (createUnifiLookupCache) évite de relire sites et consoles à chaque entreprise
 * pendant un même relevé.
 */
import {
  fetchNetworkDevicesViaConnector,
  listAllHosts,
  listAllSites,
  listDevicesForHost,
  listNetworkSitesViaConnector,
  mapUnifiHost,
  mapUnifiSite,
  normalizeUnifiDevice,
  pickNetworkSiteId,
} from "./utils.js";

export function createUnifiLookupCache() {
  return {
    sites: null,
    networkSites: new Map(),
    hostDevices: new Map(),
  };
}

async function siteManagerSites(keys, cache) {
  if (!keys.siteManager) return [];
  if (!cache.sites) {
    cache.sites = listAllSites(keys.siteManager)
      .then((rows) => rows.map(mapUnifiSite).filter((site) => site.id))
      .catch(() => []);
  }
  return cache.sites;
}

async function networkSites(keys, hostId, cache) {
  if (!keys.network) return null;
  if (!cache.networkSites.has(hostId)) {
    cache.networkSites.set(
      hostId,
      listNetworkSitesViaConnector({ networkApiKey: keys.network, hostId }),
    );
  }
  return cache.networkSites.get(hostId);
}

async function consoleDevices(keys, hostId, cache) {
  if (!cache.hostDevices.has(hostId)) {
    cache.hostDevices.set(
      hostId,
      listDevicesForHost(keys.siteManager, hostId).then((rows) =>
        rows.map((device) => normalizeUnifiDevice(device, { hostId })),
      ),
    );
  }
  return cache.hostDevices.get(hostId);
}

/**
 * @returns {Promise<null | {
 *   devices: object[], scope: "site" | "console", source: "network" | "site-manager",
 *   networkSiteId: string | null, siteCount: number, siteName: string | null
 * }>} null quand aucune clé ne permet la lecture.
 */
export async function loadUnifiSiteDevices({
  keys,
  hostId,
  siteId,
  siteName = null,
  cache = createUnifiLookupCache(),
}) {
  if (!hostId) return null;
  const sites = await siteManagerSites(keys, cache);
  const sitesOnHost = sites.filter((site) => String(site.hostId || "") === String(hostId));
  const linkedSite = sitesOnHost.find((site) => String(site.id) === String(siteId)) || null;
  const label = linkedSite?.name || siteName || null;

  if (siteId) {
    const candidates = await networkSites(keys, hostId, cache);
    const networkSiteId = pickNetworkSiteId(candidates || [], {
      siteId,
      siteNames: [siteName, linkedSite?.name, linkedSite?.internalName],
    });
    if (networkSiteId) {
      const raw = await fetchNetworkDevicesViaConnector({
        networkApiKey: keys.network,
        hostId,
        siteId: networkSiteId,
      });
      if (raw) {
        return {
          devices: raw.map((device) =>
            normalizeUnifiDevice(device, { hostId, siteId: networkSiteId }),
          ),
          scope: "site",
          source: "network",
          networkSiteId,
          siteCount: sitesOnHost.length || candidates.length,
          siteName: label,
        };
      }
    }
  }

  if (!keys.siteManager) return null;
  const devices = await consoleDevices(keys, hostId, cache);
  return {
    devices,
    // Nombre de sites inconnu (lecture des sites en échec) : prudence, comme multi-sites.
    scope: sitesOnHost.length === 1 ? "site" : "console",
    source: "site-manager",
    networkSiteId: null,
    siteCount: sitesOnHost.length,
    siteName: label,
  };
}

/** Consoles du tenant avec leurs sites (2 lectures paginées). */
export async function listUnifiConsoles(keys) {
  const [hosts, sites] = await Promise.all([
    listAllHosts(keys.siteManager),
    listAllSites(keys.siteManager)
      .then((rows) => rows.map(mapUnifiSite))
      .catch(() => null),
  ]);
  const byHost = new Map();
  for (const site of sites || []) {
    if (!site.id || !site.hostId) continue;
    const key = String(site.hostId);
    if (!byHost.has(key)) byHost.set(key, []);
    byHost.get(key).push({ id: site.id, name: site.name || site.id });
  }
  const consoles = hosts
    .map(mapUnifiHost)
    .filter((host) => host.id)
    .map((host) => ({
      ...host,
      sites: (byHost.get(String(host.id)) || []).sort((a, b) =>
        String(a.name).localeCompare(String(b.name), "fr", { sensitivity: "base" }),
      ),
    }))
    .sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""), "fr", { sensitivity: "base" }),
    );
  return { consoles, sitesAvailable: sites !== null };
}
