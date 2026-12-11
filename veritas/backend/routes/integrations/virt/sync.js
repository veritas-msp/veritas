/**
 * Synchronisation of a Hyper-V, AWS or Azure connection: read the inventory, import the
 * hosts and VMs as servers of the linked company, open or close supervision alerts.
 */
import { pool } from "../../../database/db.js";
import { readAwsInventory } from "./providers/aws.js";
import { readAzureInventory } from "./providers/azure.js";
import {
  agentProblem,
  getHypervAgent,
  getJob,
  hypervInventoryFrom,
  jobIsStale,
  parseHypervOutput,
  queueHypervJob,
} from "./providers/hyperv.js";
import {
  buildVirtAlerts,
  inventoryEntries,
  planInventoryImport,
  reconcileVirtAlerts,
  writeServerPlan,
} from "./shared.js";
import {
  getConnection,
  getConnectionInventory,
  getConnectionSecret,
  saveSyncResult,
  setPendingJob,
} from "./store.js";

const running = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function credentialsFor(connection, secret) {
  if (connection.provider === "aws") {
    return { accessKeyId: connection.config.accessKeyId, secretAccessKey: secret };
  }
  if (connection.provider === "azure") {
    return { tenantId: connection.config.tenantId, appId: connection.config.appId, secret };
  }
  return null;
}

/**
 * Hyper-V: the inventory of the last finished job, queuing the next one. With `waitMs`,
 * waits for the job just queued (manual sync, connection test).
 * Returns { doc } | { pending: true } | { offline: message } | throws.
 */
async function readHyperv(connection, { waitMs = 0 } = {}) {
  const agent = await getHypervAgent(connection.config.agentId);
  const problem = agentProblem(agent);
  let job = await getJob(connection.pendingJobId);
  if (job && ["queued", "sent"].includes(job.status) && !jobIsStale(job)) {
    if (!waitMs) return { pending: true };
  } else if (job && job.status === "succeeded") {
    await setPendingJob(connection.id, null);
    const doc = parseHypervOutput(job.output);
    if (!waitMs && !problem) await setPendingJob(connection.id, await queueHypervJob(agent));
    return { doc };
  } else if (job && job.status === "failed") {
    await setPendingJob(connection.id, null);
    // A script error is reported, then retried on the next sync.
    if (!waitMs) {
      const marker = String(job.output || "").match(/VERITAS_HYPERV_ERROR\s+(.+)/);
      throw new Error(
        marker
          ? marker[1].trim()
          : job.error || `The Hyper-V script failed (exit ${job.exit_code ?? "?"})`,
      );
    }
    job = null;
  } else {
    job = null;
  }

  if (problem) return { offline: problem, agent };
  if (!job) {
    const jobId = await queueHypervJob(agent);
    await setPendingJob(connection.id, jobId);
    job = await getJob(jobId);
  }
  if (!waitMs) return { pending: true };
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await sleep(2000);
    job = await getJob(job.id);
    if (!job || !["queued", "sent"].includes(job.status)) break;
  }
  if (job?.status === "succeeded") {
    await setPendingJob(connection.id, null);
    return { doc: parseHypervOutput(job.output) };
  }
  if (job?.status === "failed") {
    await setPendingJob(connection.id, null);
    const marker = String(job.output || "").match(/VERITAS_HYPERV_ERROR\s+(.+)/);
    throw new Error(
      marker
        ? marker[1].trim()
        : job.error || `The Hyper-V script failed (exit ${job.exit_code ?? "?"})`,
    );
  }
  return { pending: true };
}

/** Read the source. Returns { inventory } | { pending } and throws on errors. */
async function readInventory(connection, options) {
  if (connection.provider === "hyperv") {
    const result = await readHyperv(connection, options);
    if (result.doc) return { inventory: hypervInventoryFrom(result.doc, { connection }) };
    if (result.offline) {
      // Keep the last inventory, with the host marked offline (one alert, no "VM missing").
      const previous = await getConnectionInventory(connection.id);
      const hosts = (previous?.hosts || []).map((h) => ({
        ...h,
        status: "offline",
        statusDetail: result.offline,
      }));
      return {
        inventory: {
          ...(previous || { provider: "hyperv", guests: [], storages: [] }),
          hosts,
          guests: (previous?.guests || []).map((g) => ({ ...g, health: "ok", healthDetail: null })),
          storages: [],
          warnings: [result.offline],
          stale: true,
          readAt: new Date().toISOString(),
        },
        keepMissing: true,
      };
    }
    return { pending: true };
  }
  const secret = await getConnectionSecret(connection.id);
  if (!secret) throw new Error("Secret missing: enter it again in the connection settings");
  const credentials = credentialsFor(connection, secret);
  if (connection.provider === "aws")
    return { inventory: await readAwsInventory({ connection, credentials }) };
  if (connection.provider === "azure")
    return { inventory: await readAzureInventory({ connection, credentials }) };
  throw new Error(`Unknown provider ${connection.provider}`);
}

async function importAndAlert(connection, inventory, { keepMissing = false } = {}) {
  const { rows: existing } = await pool.query(
    `SELECT id, name, data FROM v_b_clients_m_servers WHERE client_id = $1`,
    [connection.clientId],
  );
  const plan = planInventoryImport({
    provider: connection.provider,
    connectionId: connection.id,
    connectionName: inventory.account?.label || connection.name,
    entries: inventoryEntries(inventory),
    existing,
    now: new Date().toISOString(),
    // The host could not be read: nothing has disappeared.
    markMissing: !keepMissing,
  });
  const servers = await writeServerPlan(connection.clientId, plan);
  for (const item of [...(inventory.hosts || []), ...(inventory.guests || [])]) {
    item.equipmentId = servers.refToId.get(item.ref) || null;
  }
  const alerts = await reconcileVirtAlerts(
    connection,
    buildVirtAlerts({ connection, inventory, refToId: servers.refToId }),
  );
  return { servers, alerts };
}

/** Read one connection and apply the result. Never throws: the outcome is stored and returned. */
export async function runVirtConnectionSync(connectionId, { waitMs = 0 } = {}) {
  if (running.has(connectionId)) return running.get(connectionId);
  const job = (async () => {
    const connection = await getConnection(connectionId);
    if (!connection) return { ok: false, error: "Connection not found" };
    try {
      const read = await readInventory(connection, { waitMs });
      if (read.pending) {
        return { ok: true, status: "pending", summary: connection.summary, warnings: [] };
      }
      const { inventory } = read;
      let result = null;
      if (connection.clientId && connection.importServers) {
        result = await importAndAlert(connection, inventory, { keepMissing: read.keepMissing });
      }
      inventory.summary = {
        hosts: (inventory.hosts || []).length,
        guests: (inventory.guests || []).length,
        running: (inventory.guests || []).filter((g) => g.status === "running").length,
        serversInserted: result?.servers.inserted ?? 0,
        serversUpdated: result?.servers.updated ?? 0,
        alertsOpen: result?.alerts.open ?? 0,
        alertsResolved: result?.alerts.resolved ?? 0,
      };
      const status = inventory.stale ? "error" : inventory.warnings.length ? "partial" : "ok";
      await saveSyncResult(connectionId, {
        inventory,
        status,
        error: inventory.warnings.join("\n") || null,
      });
      return {
        ok: status !== "error",
        status,
        summary: inventory.summary,
        warnings: inventory.warnings,
      };
    } catch (error) {
      const message = error?.message || String(error);
      await saveSyncResult(connectionId, {
        inventory: null,
        status: "error",
        error: message,
      }).catch(() => {});
      return { ok: false, error: message };
    }
  })();
  running.set(connectionId, job);
  try {
    return await job;
  } finally {
    running.delete(connectionId);
  }
}
