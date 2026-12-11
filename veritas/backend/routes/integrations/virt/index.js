/**
 * Hyper-V (through an RMM agent), AWS and Azure connections: CRUD, connection test,
 * manual sync and the last inventory read.  Mounted on /api/virt.
 */
import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import { requireAnyPermission } from "../../../middleware/permissions.js";
import { testAws } from "./providers/aws.js";
import { testAzure } from "./providers/azure.js";
import { agentProblem, getHypervAgent, listHypervCandidateAgents } from "./providers/hyperv.js";
import {
  PROVIDERS,
  createConnection,
  deleteConnection,
  getConnection,
  getConnectionInventory,
  getConnectionSecret,
  listConnections,
  parseConnectionInput,
  parseProviderConfig,
  updateConnection,
} from "./store.js";
import { credentialsFor, runVirtConnectionSync } from "./sync.js";

const router = express.Router();
const canManage = requireAnyPermission("admin_panel.integrations");
/** A manual Hyper-V sync waits this long for the agent to run the script. */
const HYPERV_WAIT_MS = 90_000;

function connectionId(req) {
  const id = Number.parseInt(String(req.params.id || ""), 10);
  return Number.isFinite(id) && id > 0 ? id : null;
}

router.get("/connections", verifyJWT, canManage, async (req, res) => {
  const provider = PROVIDERS.includes(String(req.query.provider))
    ? String(req.query.provider)
    : null;
  try {
    res.json({ connections: await listConnections(provider) });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not list the connections" });
  }
});

router.get("/hyperv/agents", verifyJWT, canManage, async (_req, res) => {
  try {
    res.json({ agents: await listHypervCandidateAgents() });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not list the RMM agents" });
  }
});

router.post("/connections", verifyJWT, canManage, async (req, res) => {
  const { value, errors } = parseConnectionInput(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(", ") });
  try {
    const connection = await createConnection(value);
    // First read right away, so the operator sees the inventory without waiting.
    const sync = connection.enabled
      ? await runVirtConnectionSync(connection.id, {
          waitMs: connection.provider === "hyperv" ? HYPERV_WAIT_MS : 0,
        })
      : null;
    res.status(201).json({ connection: await getConnection(connection.id), sync });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not save the connection" });
  }
});

router.patch("/connections/:id", verifyJWT, canManage, async (req, res) => {
  const id = connectionId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  try {
    const current = await getConnection(id);
    if (!current) return res.status(404).json({ error: "Connection not found" });
    const { value, errors } = parseConnectionInput(req.body, {
      partial: true,
      provider: current.provider,
      previousConfig: current.config,
    });
    if (errors.length) return res.status(400).json({ error: errors.join(", ") });
    res.json({ connection: await updateConnection(id, value) });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not save the connection" });
  }
});

router.delete("/connections/:id", verifyJWT, canManage, async (req, res) => {
  const id = connectionId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  try {
    if (!(await deleteConnection(id)))
      return res.status(404).json({ error: "Connection not found" });
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not delete the connection" });
  }
});

/**
 * Test credentials before saving. Body: { provider, config, secret } or { connectionId }
 * (with an empty secret, the stored one is used).
 */
router.post("/test", verifyJWT, canManage, async (req, res) => {
  const body = req.body || {};
  try {
    let provider = String(body.provider || "");
    let config;
    let secret = String(body.secret || "").trim();
    const existingId = Number.parseInt(String(body.connectionId || ""), 10);
    const existing =
      Number.isFinite(existingId) && existingId > 0 ? await getConnection(existingId) : null;
    if (existing) provider = existing.provider;
    if (!PROVIDERS.includes(provider)) return res.status(400).json({ error: "Unknown provider" });
    const parsed = parseProviderConfig(provider, body.config, existing?.config || {});
    if (parsed.errors.length) return res.status(400).json({ error: parsed.errors.join(", ") });
    config = parsed.config;
    if (!secret && existing) secret = (await getConnectionSecret(existing.id)) || "";

    if (provider === "hyperv") {
      const agent = await getHypervAgent(config.agentId);
      const problem = agentProblem(agent);
      if (problem) return res.json({ ok: false, error: problem });
      return res.json({ ok: true, host: agent.hostname, clientName: agent.client_name || null });
    }
    if (!secret) return res.status(400).json({ error: "secret is required" });
    const credentials = credentialsFor({ provider, config }, secret);
    if (provider === "aws") {
      const who = await testAws(credentials);
      return res.json({ ok: true, account: who.account, arn: who.arn });
    }
    const sub = await testAzure(credentials, config.subscriptionId);
    return res.json({ ok: true, subscription: sub.subscription, state: sub.state });
  } catch (error) {
    res.json({ ok: false, error: error?.message || "Connection failed" });
  }
});

router.post("/connections/:id/sync", verifyJWT, canManage, async (req, res) => {
  const id = connectionId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  const connection = await getConnection(id);
  if (!connection) return res.status(404).json({ error: "Connection not found" });
  const result = await runVirtConnectionSync(id, {
    waitMs: connection.provider === "hyperv" ? HYPERV_WAIT_MS : 0,
  });
  res.json({ ...result, connection: await getConnection(id) });
});

router.get("/connections/:id/inventory", verifyJWT, canManage, async (req, res) => {
  const id = connectionId(req);
  if (!id) return res.status(400).json({ error: "Invalid id" });
  try {
    res.json({ inventory: await getConnectionInventory(id) });
  } catch (error) {
    res.status(500).json({ error: error?.message || "Could not read the inventory" });
  }
});

export default router;
