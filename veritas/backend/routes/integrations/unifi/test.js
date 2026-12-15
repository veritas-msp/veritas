import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import { restoreMaskedSecrets } from "../../../utils/platform/settingsHelper.js";
import {
  UI_API_BASE,
  fetchUiApi,
  extractUiList,
  listAllHosts,
  listAllSites,
  listCarrierSubscribers,
  listNetworkSitesViaConnector,
  mapUnifiHost,
  mapUnifiSite,
} from "./utils.js";

const router = express.Router();

const KNOWN_APIS = new Set(["all", "site-manager", "network", "carrier-fabric"]);

function errorPayload(err) {
  return {
    error: err?.message || "UniFi connection failed",
    details:
      err?.details && typeof err.details === "object"
        ? JSON.stringify(err.details).slice(0, 500)
        : null,
  };
}

/**
 * Accès « par site » : le connecteur cloud répond-il sur une console en ligne ? Sans lui,
 * les appareils d'une console multi-sites ne peuvent pas être répartis par entreprise.
 */
async function probeConnector(networkKey, hosts, sites) {
  const sitesByHost = new Map();
  for (const site of sites) {
    if (!site.hostId) continue;
    sitesByHost.set(site.hostId, (sitesByHost.get(site.hostId) || 0) + 1);
  }
  const candidate =
    hosts.find((host) => host.isOnline !== false && sitesByHost.has(host.id)) ||
    hosts.find((host) => host.isOnline !== false) ||
    null;
  if (!candidate) return { ok: null, console: null };
  const networkSites = await listNetworkSitesViaConnector({
    networkApiKey: networkKey,
    hostId: candidate.id,
  });
  return { ok: networkSites !== null, console: candidate.name || candidate.id };
}

async function testAll({ siteManagerKey, networkKey, carrierKey }) {
  const rawHosts = await listAllHosts(siteManagerKey);
  const hosts = rawHosts.map(mapUnifiHost).filter((host) => host.id);
  const sites = await listAllSites(siteManagerKey)
    .then((rows) => rows.map(mapUnifiSite))
    .catch(() => null);
  const multiSiteConsoles = (() => {
    if (!sites) return null;
    const counts = new Map();
    for (const site of sites) counts.set(site.hostId, (counts.get(site.hostId) || 0) + 1);
    return [...counts.values()].filter((n) => n > 1).length;
  })();
  const connector = await probeConnector(networkKey || siteManagerKey, hosts, sites || []);
  let carrier = null;
  if (carrierKey) {
    try {
      carrier = { ok: true, subscribersCount: (await listCarrierSubscribers(carrierKey)).length };
    } catch (err) {
      carrier = { ok: false, error: err.message };
    }
  }
  return {
    success: true,
    api: "all",
    message: "Site Manager connection successful",
    baseUrl: UI_API_BASE,
    hostsCount: hosts.length,
    onlineHostsCount: hosts.filter((host) => host.isOnline === true).length,
    sitesCount: sites ? sites.length : null,
    multiSiteConsoles,
    siteFiltering: connector.ok,
    siteFilteringConsole: connector.console,
    carrier,
    subscribersCount: carrier?.ok ? carrier.subscribersCount : null,
  };
}

router.post("/test", verifyJWT, async (req, res) => {
  try {
    const api = String(req.body?.api || "site-manager")
      .trim()
      .toLowerCase();
    if (!KNOWN_APIS.has(api)) {
      return res.status(400).json({
        success: false,
        error: "Unknown UniFi API. Use all, site-manager, network or carrier-fabric.",
      });
    }
    const maskedKeySetting =
      api === "network"
        ? "UNIFI_NETWORK_API_KEY"
        : api === "carrier-fabric"
          ? "UNIFI_CARRIER_FABRIC_API_KEY"
          : ["UNIFI_SITE_MANAGER_API_KEY", "UNIFI_API_KEY"];
    await restoreMaskedSecrets(req.body, {
      apiKey: maskedKeySetting,
      UNIFI_SITE_MANAGER_API_KEY: ["UNIFI_SITE_MANAGER_API_KEY", "UNIFI_API_KEY"],
      UNIFI_NETWORK_API_KEY: "UNIFI_NETWORK_API_KEY",
      UNIFI_CARRIER_FABRIC_API_KEY: "UNIFI_CARRIER_FABRIC_API_KEY",
      UNIFI_API_KEY: "UNIFI_API_KEY",
    });
    const body = req.body || {};

    if (api === "all") {
      const siteManagerKey = String(
        body.UNIFI_SITE_MANAGER_API_KEY || body.apiKey || body.UNIFI_API_KEY || "",
      ).trim();
      if (!siteManagerKey) {
        return res.status(400).json({ success: false, error: "Site Manager API key required" });
      }
      return res.json(
        await testAll({
          siteManagerKey,
          networkKey: String(body.UNIFI_NETWORK_API_KEY || "").trim(),
          carrierKey: String(body.UNIFI_CARRIER_FABRIC_API_KEY || "").trim(),
        }),
      );
    }

    const apiKey = String(
      body.apiKey ||
        body.UNIFI_SITE_MANAGER_API_KEY ||
        body.UNIFI_NETWORK_API_KEY ||
        body.UNIFI_CARRIER_FABRIC_API_KEY ||
        body.UNIFI_API_KEY ||
        "",
    ).trim();
    if (!apiKey) {
      return res.status(400).json({ success: false, error: "API key required" });
    }

    if (api === "carrier-fabric") {
      const subscribers = await listCarrierSubscribers(apiKey);
      return res.json({
        success: true,
        message: "Carrier Fabric connection successful",
        api,
        baseUrl: UI_API_BASE,
        subscribersCount: subscribers.length,
      });
    }

    const payload = await fetchUiApi("/v1/hosts", { apiKey, query: { pageSize: 25 } });
    const hosts = extractUiList(payload);
    let sitesCount = null;
    try {
      const sitesPayload = await fetchUiApi("/v1/sites", { apiKey, query: { pageSize: 1 } });
      sitesCount =
        typeof sitesPayload?.totalCount === "number"
          ? sitesPayload.totalCount
          : extractUiList(sitesPayload).length;
    } catch {
      sitesCount = null;
    }
    return res.json({
      success: true,
      message:
        api === "network"
          ? "Network API key accepted (Site Manager hosts reachable)"
          : "Site Manager connection successful",
      api,
      baseUrl: UI_API_BASE,
      hostsCount: typeof payload?.totalCount === "number" ? payload.totalCount : hosts.length,
      sitesCount,
    });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    return res.status(status === 401 || status === 403 ? 400 : status >= 500 ? 500 : 400).json({
      success: false,
      ...errorPayload(err),
    });
  }
});

export default router;
