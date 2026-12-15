import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import { isUnifiIntegrationEnabled } from "../../../utils/integrations/unifiIntegrationStatus.js";
import {
  getUnifiApiKeys,
  listAllHosts,
  listAllSites,
  listCarrierSubscribers,
  mapUnifiHost,
  mapUnifiSite,
  normalizeUnifiDevice,
  fetchUiApi,
} from "./utils.js";
import { listUnifiConsoles, loadUnifiSiteDevices } from "./siteDevices.js";

const router = express.Router();

async function requireEnabled(res) {
  const enabled = await isUnifiIntegrationEnabled();
  if (!enabled) {
    res.status(400).json({
      success: false,
      error: "UniFi integration is disabled or not configured",
    });
    return false;
  }
  return true;
}

async function requireSiteManagerKeys(res) {
  if (!(await requireEnabled(res))) return null;
  const keys = await getUnifiApiKeys();
  if (!keys.siteManager) {
    res.status(400).json({ success: false, error: "Site Manager API key missing" });
    return null;
  }
  return keys;
}

function sendError(res, err) {
  return res.status(err.status && err.status < 500 ? err.status : 500).json({
    success: false,
    error: err.message,
  });
}

/** Consoles du tenant et leurs sites, en une réponse (fenêtre de liaison d'une entreprise). */
router.get("/consoles", verifyJWT, async (_req, res) => {
  try {
    const keys = await requireSiteManagerKeys(res);
    if (!keys) return;
    const result = await listUnifiConsoles(keys);
    return res.json({ success: true, ...result });
  } catch (err) {
    return sendError(res, err);
  }
});

router.get("/hosts", verifyJWT, async (_req, res) => {
  try {
    const keys = await requireSiteManagerKeys(res);
    if (!keys) return;
    const hosts = (await listAllHosts(keys.siteManager)).map(mapUnifiHost);
    return res.json({ success: true, hosts });
  } catch (err) {
    return sendError(res, err);
  }
});

router.get("/sites", verifyJWT, async (req, res) => {
  try {
    const keys = await requireSiteManagerKeys(res);
    if (!keys) return;
    const hostId = String(req.query.hostId || "").trim();
    let sites = (await listAllSites(keys.siteManager)).map(mapUnifiSite);
    if (hostId) {
      sites = sites.filter((site) => String(site.hostId || "") === hostId);
    }
    return res.json({ success: true, sites });
  } catch (err) {
    return sendError(res, err);
  }
});

/**
 * Appareils d'un site (aperçu de liaison, import de matériel). `scope: "console"` : la
 * console porte plusieurs sites et l'API Network n'a pas permis de filtrer par site.
 */
router.get("/devices", verifyJWT, async (req, res) => {
  try {
    const hostId = String(req.query.hostId || "").trim();
    const siteId = String(req.query.siteId || "").trim();
    const siteName = String(req.query.siteName || "").trim();
    if (!hostId) {
      return res.status(400).json({ success: false, error: "hostId is required" });
    }
    const keys = await requireSiteManagerKeys(res);
    if (!keys) return;
    const result = await loadUnifiSiteDevices({
      keys,
      hostId,
      siteId: siteId || null,
      siteName: siteName || null,
    });
    const devices = result?.devices || [];
    return res.json({
      success: true,
      hostId,
      siteId: siteId || null,
      networkSiteId: result?.networkSiteId || null,
      source: result?.source || null,
      scope: result?.scope || "console",
      siteCount: result?.siteCount ?? null,
      // Code stable, traduit par l'interface.
      warning: result?.scope === "console" ? "multi_site_unscoped" : null,
      devices,
      switches: devices.filter((d) => d.category === "switch"),
      accessPoints: devices.filter((d) => d.category === "ap"),
      gateways: devices.filter((d) => d.category === "gateway" || d.category === "router"),
      count: devices.length,
    });
  } catch (err) {
    return sendError(res, err);
  }
});

router.get("/devices/:deviceId/details", verifyJWT, async (req, res) => {
  try {
    if (!(await requireEnabled(res))) return;
    const hostId = String(req.query.hostId || "").trim();
    const siteId = String(req.query.siteId || "").trim();
    const deviceId = String(req.params.deviceId || "").trim();
    if (!hostId || !siteId || !deviceId) {
      return res.status(400).json({
        success: false,
        error: "hostId, siteId and deviceId are required",
      });
    }
    const keys = await getUnifiApiKeys();
    if (!keys.network) {
      return res.status(400).json({
        success: false,
        error: "Network API key missing",
      });
    }
    const path = `/v1/connector/consoles/${encodeURIComponent(hostId)}/proxy/network/integration/v1/sites/${encodeURIComponent(siteId)}/devices/${encodeURIComponent(deviceId)}`;
    const payload = await fetchUiApi(path, { apiKey: keys.network });
    const raw = payload?.data || payload;
    return res.json({
      success: true,
      device: normalizeUnifiDevice(raw, { hostId, siteId }),
    });
  } catch (err) {
    return sendError(res, err);
  }
});

router.get("/carrier/subscribers", verifyJWT, async (_req, res) => {
  try {
    if (!(await requireEnabled(res))) return;
    const keys = await getUnifiApiKeys();
    if (!keys.carrierFabric) {
      return res.status(400).json({
        success: false,
        error: "Carrier Fabric API key missing",
      });
    }
    const subscribers = (await listCarrierSubscribers(keys.carrierFabric)).map((raw) => ({
      id: raw.id || raw.subscriberId,
      name: raw.name || raw.displayName || raw.id,
      status: raw.status || raw.serviceState || "",
      hostId: raw.hostId || raw.host?.id || null,
    }));
    return res.json({ success: true, subscribers });
  } catch (err) {
    return sendError(res, err);
  }
});

export default router;
