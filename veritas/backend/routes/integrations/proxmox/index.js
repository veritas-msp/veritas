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
import { downsamplePoints } from "../../../utils/integrations/checkmkPerfData.js";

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

const SPARK_TTL_MS = 5 * 60 * 1000;
const sparkCache = new Map();

function slugKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Last 24 h of a Proxmox storage behind an alert (queue id pve:<cluster>:<equipment>:storage-…),
 * in the shape of the Checkmk sparkline: { metric, unit, value, warn, crit, points }.
 * GET /api/proxmox/alert-sparkline?queueItemId=…
 */
router.get(
  "/alert-sparkline",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    const queueItemId = String(req.query.queueItemId || "");
    const m = queueItemId.match(/^pve:(\d+):([^:]+):(storage-.+)$/);
    if (!m) return res.json({ metric: null, points: [] });
    const cached = sparkCache.get(queueItemId);
    if (cached && Date.now() - cached.at < SPARK_TTL_MS) return res.json(cached.body);
    try {
      const id = Number(m[1]);
      const [cluster, inventory] = await Promise.all([getCluster(id), getClusterInventory(id)]);
      const node = (inventory?.nodes || []).find((n) => String(n.equipmentId) === m[2]);
      const storage = (inventory?.storages || []).find(
        (st) =>
          st.node === node?.node &&
          ["warning", "critical"].some((sev) => slugKey(`storage-${st.storage}-${sev}`) === m[3]),
      );
      if (!cluster || !node || !storage) return res.json({ metric: null, points: [] });
      const client = createProxmoxClient(await getClusterCredentials(id));
      const rows = await client.get(
        `/nodes/${encodeURIComponent(node.node)}/storage/${encodeURIComponent(storage.storage)}/rrddata`,
        { timeframe: "day", cf: "AVERAGE" },
      );
      const points = downsamplePoints(
        (Array.isArray(rows) ? rows : [])
          .filter((r) => Number(r.total) > 0 && Number.isFinite(Number(r.used)))
          .map((r) => [Number(r.time), Math.round((Number(r.used) / Number(r.total)) * 1000) / 10]),
        48,
      );
      const body = {
        metric: "storage_used_percent",
        unit: "%",
        value: points.length ? points[points.length - 1][1] : (storage.usedPercent ?? null),
        warn: cluster.storageWarnPercent,
        crit: cluster.storageCritPercent,
        points,
      };
      sparkCache.set(queueItemId, { at: Date.now(), body });
      if (sparkCache.size > 300) sparkCache.delete(sparkCache.keys().next().value);
      res.json(body);
    } catch (error) {
      res.status(502).json({ error: error?.message || "Proxmox unreachable" });
    }
  },
);

export default router;
