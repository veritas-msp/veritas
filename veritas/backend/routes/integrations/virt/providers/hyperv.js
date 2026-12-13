/**
 * Hyper-V: the host is read by the Veritas RMM agent installed on it. A sync queues the
 * inventory script as an RMM job; the next sync (or the same one, when it waits) reads
 * the job's output. Nothing is opened on the network and no Windows password is stored.
 */
import { pool } from "../../../../database/db.js";
import { ensureRmmJobsSchema } from "../../../../services/schema/ensureRmmJobsSchema.js";
import { isAgentVersionOlderThan } from "../../../../utils/rmm/rmmAgentPackage.js";
import { backupStatusOf } from "../shared.js";
import { HYPERV_SCRIPT } from "./hypervScript.ps1.js";

const HYPERV_JOB_AUTHOR = "system:virt";
const MIN_AGENT_VERSION = "1.2.0";
/** An agent that has not reported for this long is offline. */
const AGENT_OFFLINE_MS = 15 * 60_000;
/** A job left unanswered this long is abandoned and queued again. */
const JOB_STALE_MS = 20 * 60_000;

const toArray = (v) => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);

export async function getHypervAgent(agentId) {
  const { rows } = await pool.query(
    `SELECT a.id, a.client_id, a.hostname, a.status, a.platform, a.agent_version, a.last_seen_at,
            cl.name AS client_name
       FROM v_b_rmm_agents a LEFT JOIN v_b_clients cl ON cl.id = a.client_id
      WHERE a.id::text = $1`,
    [String(agentId || "")],
  );
  return rows[0] || null;
}

/** Windows agents that can read a Hyper-V host, for the connection form. */
export async function listHypervCandidateAgents() {
  const { rows } = await pool.query(
    `SELECT a.id, a.hostname, a.agent_version, a.last_seen_at, a.client_id, cl.name AS client_name
       FROM v_b_rmm_agents a LEFT JOIN v_b_clients cl ON cl.id = a.client_id
      WHERE a.status = 'active' AND a.platform = 'windows'
      ORDER BY cl.name NULLS LAST, a.hostname`,
  );
  return rows.map((r) => ({
    id: r.id,
    hostname: r.hostname,
    agentVersion: r.agent_version,
    lastSeenAt: r.last_seen_at,
    clientId: r.client_id,
    clientName: r.client_name,
    supported: !isAgentVersionOlderThan(r.agent_version, MIN_AGENT_VERSION),
  }));
}

/** Why an agent cannot run the inventory, or null. */
export function agentProblem(agent, now = Date.now()) {
  if (!agent) return "The RMM agent of this host no longer exists.";
  if (agent.status !== "active") return `The RMM agent of ${agent.hostname} is ${agent.status}.`;
  if (agent.platform && agent.platform !== "windows")
    return `${agent.hostname} is not a Windows machine.`;
  if (isAgentVersionOlderThan(agent.agent_version, MIN_AGENT_VERSION)) {
    return `The RMM agent of ${agent.hostname} runs ${agent.agent_version || "?"}; ${MIN_AGENT_VERSION} or later is needed.`;
  }
  const seen = agent.last_seen_at ? new Date(agent.last_seen_at).getTime() : 0;
  if (now - seen > AGENT_OFFLINE_MS) {
    const minutes = seen ? Math.round((now - seen) / 60_000) : null;
    return minutes
      ? `The RMM agent of ${agent.hostname} has not reported for ${minutes} min.`
      : `The RMM agent of ${agent.hostname} has never reported.`;
  }
  return null;
}

export async function queueHypervJob(agent) {
  await ensureRmmJobsSchema();
  const { rows } = await pool.query(
    `INSERT INTO v_b_rmm_jobs (agent_id, client_id, kind, label, payload, timeout_seconds, created_by, created_by_name)
     VALUES ($1, $2, 'script', $3, $4::jsonb, 300, $5, 'Veritas')
     RETURNING id`,
    [
      agent.id,
      agent.client_id,
      "Script « Veritas Hyper-V inventory »",
      JSON.stringify({
        shell: "powershell",
        body: HYPERV_SCRIPT,
        name: "Veritas Hyper-V inventory",
      }),
      HYPERV_JOB_AUTHOR,
    ],
  );
  await pool.query(
    `UPDATE v_b_rmm_agents
        SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('heartbeatRequestedAt', to_jsonb(NOW()::text))
      WHERE id = $1`,
    [agent.id],
  );
  return String(rows[0].id);
}

export async function getJob(jobId) {
  if (!jobId) return null;
  await ensureRmmJobsSchema();
  const { rows } = await pool.query(
    `SELECT id, status, output, error, exit_code, created_at, finished_at FROM v_b_rmm_jobs WHERE id::text = $1`,
    [String(jobId)],
  );
  return rows[0] || null;
}

export function jobIsStale(job, now = Date.now()) {
  return now - new Date(job.created_at).getTime() > JOB_STALE_MS;
}

/** The JSON document printed by the script, or throws with the reason. */
export function parseHypervOutput(output) {
  const text = String(output || "");
  const err = text.match(/VERITAS_HYPERV_ERROR\s+(.+)/);
  if (err) throw new Error(err[1].trim());
  const m = text.match(/VERITAS_HYPERV_BEGIN\s*([\s\S]*?)\s*VERITAS_HYPERV_END/);
  if (!m) throw new Error("The Hyper-V script returned no inventory.");
  return JSON.parse(m[1]);
}

const STATE = { Running: "running", Off: "stopped", Saved: "stopped", Paused: "paused" };

function vmHealth(vm) {
  const problems = [];
  let level = "ok";
  const raise = (to, text) => {
    problems.push(text);
    if (to === "critical" || level === "ok") level = to;
  };
  if (/Critical/i.test(vm.state || "")) raise("critical", `VM state ${vm.state}`);
  if (vm.replicationHealth === "Critical") raise("critical", "Replication health is critical");
  else if (vm.replicationHealth === "Warning") raise("warning", "Replication health is in warning");
  if (/^Running/.test(vm.state || "") && vm.heartbeat === "LostCommunication") {
    raise("warning", "The guest no longer answers the heartbeat");
  }
  return { level, detail: problems.join("; ") || null };
}

/** Normalised inventory (see shared.js) from the script's document. */
export function hypervInventoryFrom(doc, { connection, now = Date.now() }) {
  const h = doc.host || {};
  const hostRef = `hyperv:${connection.id}:host:${String(h.name || "host").toLowerCase()}`;
  const volumes = toArray(doc.volumes);
  const guests = toArray(doc.vms).map((vm) => {
    const health = vmHealth(vm);
    const status = STATE[vm.state] || (/Critical/.test(vm.state || "") ? "other" : "other");
    const lastBackupAt = vm.lastBackup || null;
    return {
      ref: `hyperv:${connection.id}:vm:${String(vm.id).toLowerCase()}`,
      id: vm.id,
      name: vm.name,
      kind: "hyperv-vm",
      status,
      statusLabel: vm.state,
      location: h.name || null,
      ip: toArray(vm.ips)[0] || null,
      os: vm.guestOs || null,
      vcpu: vm.vcpu || null,
      memBytes: vm.memStartup || null,
      memAssignedBytes: vm.memAssigned || null,
      dynamicMemory: Boolean(vm.dynamicMemory),
      diskBytes: vm.diskBytes || null,
      cpuPercent: vm.cpuUsage ?? null,
      uptimeSeconds: vm.uptime ?? null,
      generation: vm.generation ?? null,
      replication:
        vm.replicationState && vm.replicationState !== "Disabled"
          ? { state: vm.replicationState, health: vm.replicationHealth }
          : null,
      health: health.level,
      healthDetail: health.detail,
      // Hyper-V records the last successful VSS backup (Veeam, Windows Server Backup…):
      // a VM never backed up is "not covered", not "missing".
      backupCovered: Boolean(lastBackupAt),
      lastBackupAt,
      lastBackupError: null,
      backupStatus: backupStatusOf({
        covered: Boolean(lastBackupAt),
        lastBackupAt,
        maxAgeHours: connection.backupMaxAgeHours,
        now,
      }),
      checkpoints: vm.checkpoints
        ? { count: vm.checkpoints, oldestAt: vm.oldestCheckpoint || null }
        : null,
    };
  });
  const memBytes = Number(h.memBytes) || null;
  const diskBytes = volumes.reduce((sum, v) => sum + (Number(v.size) || 0), 0) || null;
  return {
    provider: "hyperv",
    account: {
      id: h.name || null,
      label: h.cluster ? `${h.name} (cluster ${h.cluster})` : h.name || null,
    },
    hosts: [
      {
        ref: hostRef,
        name: h.name || "Hyper-V",
        status: "online",
        ip: h.ip || null,
        os: h.os ? String(h.os).replace(/^Microsoft\s+/, "") : "Windows Server",
        vcpu: h.logicalProcessors || null,
        memBytes,
        diskBytes,
        cpuPercent: h.cpuLoad ?? null,
        memPercent:
          memBytes && h.memFreeBytes
            ? Math.round((1 - h.memFreeBytes / memBytes) * 1000) / 10
            : null,
        cluster: h.cluster || null,
      },
    ],
    guests,
    storages: volumes.map((v) => {
      const total = Number(v.size) || 0;
      const used = total - (Number(v.free) || 0);
      return {
        name: v.name,
        label: v.label || null,
        hostRef,
        total,
        used,
        usedPercent: total ? Math.round((used / total) * 1000) / 10 : null,
      };
    }),
    warnings: [],
    readAt: doc.readAt || new Date(now).toISOString(),
  };
}
