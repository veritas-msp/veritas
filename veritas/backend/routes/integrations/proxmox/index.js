/**
 * Proxmox VE integration: clusters (API token, read only), connection test, manual sync
 * and the last inventory read.  Mounted on /api/proxmox.
 */
import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import { requireAnyPermission } from "../../../middleware/permissions.js";
import { createProxmoxClient, normalizeProxmoxUrl } from "./client.js";
import {
  createCluster,
  deleteCluster,
  getCluster,
  getClusterCredentials,
  getClusterInventory,
  listClusters,
  parseClusterInput,
  updateCluster,
} from "./store.js";
import { runProxmoxClusterSync } from "./sync.js";

const router = express.Router();
const canManage = requireAnyPermission("admin_panel.integrations");

function clusterId(req) {
  const id = Number.parseInt(String(req.params.id || ""), 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

router.get("/clusters", verifyJWT, canManage, async (_req, res) => {
  try {
    res.json({ clusters: await listClusters() });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not list Proxmox clusters" });
  }
});

router.post("/clusters", verifyJWT, canManage, async (req, res) => {
  const { value, errors } = parseClusterInput(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(", ") });
  try {
    const cluster = await createCluster(value);
    // First read right away, so the operator sees the inventory without waiting.
    const sync = cluster.enabled ? await runProxmoxClusterSync(cluster.id) : null;
    res.status(201).json({ cluster: await getCluster(cluster.id), sync });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not save the cluster" });
  }
});

router.patch("/clusters/:id", verifyJWT, canManage, async (req, res) => {
  const id = clusterId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  const { value, errors } = parseClusterInput(req.body, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors.join(", ") });
  try {
    const cluster = await updateCluster(id, value);
    if (!cluster) return res.status(404).json({ error: "Cluster not found" });
    res.json({ cluster });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not save the cluster" });
  }
});

router.delete("/clusters/:id", verifyJWT, canManage, async (req, res) => {
  const id = clusterId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  try {
    const removed = await deleteCluster(id);
    if (!removed) return res.status(404).json({ error: "Cluster not found" });
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not delete the cluster" });
  }
});

/**
 * Test a connection. Body: { apiUrl, tokenId, tokenSecret, verifyTls } or { clusterId } to
 * test a saved cluster (a missing secret in the body falls back to the saved one).
 */
router.post("/test", verifyJWT, canManage, async (req, res) => {
  const body = req.body || {};
  try {
    let credentials = null;
    const savedId = Number.parseInt(String(body.clusterId ?? ""), 10);
    if (Number.isFinite(savedId) && savedId > 0) credentials = await getClusterCredentials(savedId);
    credentials = {
      apiUrl: normalizeProxmoxUrl(body.apiUrl) || credentials?.apiUrl,
      tokenId: String(body.tokenId || "").trim() || credentials?.tokenId,
      secret: String(body.tokenSecret || "").trim() || credentials?.secret,
      verifyTls:
        body.verifyTls !== undefined ? Boolean(body.verifyTls) : Boolean(credentials?.verifyTls),
    };
    if (!credentials.apiUrl || !credentials.tokenId || !credentials.secret) {
      return res
        .status(400)
        .json({ success: false, error: "URL, token ID and secret are required" });
    }
    const client = createProxmoxClient(credentials);
    const version = await client.get("/version");
    const resources = await client.get("/cluster/resources");
    const list = Array.isArray(resources) ? resources : [];
    res.json({
      success: true,
      version: version?.version || null,
      nodes: list.filter((r) => r.type === "node").length,
      guests: list.filter(
        (r) => (r.type === "qemu" || r.type === "lxc") && Number(r.template) !== 1,
      ).length,
      storages: list.filter((r) => r.type === "storage").length,
      testedAt: new Date().toISOString(),
    });
  } catch (error) {
    const status = error?.status === 401 || error?.status === 403 ? 401 : 502;
    res
      .status(status)
      .json({ success: false, error: error?.message || "Proxmox connection error" });
  }
});

router.post("/clusters/:id/sync", verifyJWT, canManage, async (req, res) => {
  const id = clusterId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  const result = await runProxmoxClusterSync(id);
  res.status(result.ok ? 200 : 502).json({ ...result, cluster: await getCluster(id) });
});

router.get("/clusters/:id/inventory", verifyJWT, canManage, async (req, res) => {
  const id = clusterId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  try {
    const cluster = await getCluster(id);
    if (!cluster) return res.status(404).json({ error: "Cluster not found" });
    res.json({ cluster, inventory: await getClusterInventory(id) });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not read the inventory" });
  }
});

export default router;
