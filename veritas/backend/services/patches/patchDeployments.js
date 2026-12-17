import { pool } from "../../database/db.js";
import { ensurePatchManagementSchema } from "../schema/ensurePatchManagementSchema.js";
import { ensureRmmJobsSchema } from "../schema/ensureRmmJobsSchema.js";
import { validateJobRequest } from "../../routes/rmm/rmmJobs.js";
import { isAgentVersionOlderThan, normalizePlatform } from "../../utils/rmm/rmmAgentPackage.js";
import { getRmmUpdateScanState } from "../../utils/rmm/rmmUpdates.js";
import { logRmmAgentEquipmentActivity } from "../../utils/rmm/rmmEquipmentLog.js";
import {
  ACTIVE_TARGET_STATUSES,
  decideDeploymentStep,
  nextLocalTime,
  summarizeTargets,
  targetUpdateFromJob,
  validateDeploymentInput,
} from "../../utils/patches/patchDeploymentRules.js";

/**
 * Windows update deployments (Cybersécurité › Correctifs › Déploiements).
 *
 * Each target becomes an ordinary RMM job "updates.install" (the device's Actions tab and its
 * activity log show it), queued by the dispatcher when its wave starts. The dispatcher runs once
 * a minute: it follows the jobs, moves to the next wave, pauses on a pilot failure and queues the
 * scheduled reboots.
 */

export const PATCH_JOB_AUTHOR = "system:patch";
const MIN_AGENT_VERSION_FOR_JOBS = "1.2.0";
const MIN_AGENT_VERSION_FOR_TARGETED = "1.3.0";
const REBOOT_MESSAGE =
  "Redémarrage dans 5 minutes pour terminer les mises à jour Windows (support informatique).";

class DeploymentError extends Error {
  constructor(message, status = 400, code = "INVALID_DEPLOYMENT") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export { DeploymentError };

async function ensureSchemas() {
  if (!(await ensurePatchManagementSchema()) || !(await ensureRmmJobsSchema())) {
    throw new DeploymentError("Patch management schema unavailable", 503, "SCHEMA_UNAVAILABLE");
  }
}

function mapDeployment(row, counts = null) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    content: row.content || {},
    reboot: row.reboot,
    rebootTime: row.reboot_time,
    timeZone: row.time_zone,
    startAt: row.start_at,
    waves: row.waves || [],
    haltOnFailure: row.halt_on_failure,
    jobExpiryHours: row.job_expiry_hours,
    currentWave: row.current_wave,
    waveStartedAt: row.wave_started_at,
    pausedReason: row.paused_reason,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
    cancelledByName: row.cancelled_by_name,
    counts: counts || undefined,
  };
}

function mapTarget(row) {
  return {
    id: row.id,
    wave: row.wave,
    family: row.equipment_family,
    equipmentId: row.equipment_id,
    name: row.equipment_name,
    clientId: row.client_id,
    clientName: row.client_name || null,
    agentId: row.agent_id,
    status: row.status,
    jobId: row.job_id,
    installed: row.installed,
    failedCount: row.failed_count,
    rebootRequired: row.reboot_required,
    rebootDueAt: row.reboot_due_at,
    rebootJobId: row.reboot_job_id,
    rebootJobStatus: row.reboot_job_status || null,
    detail: row.detail,
    queuedAt: row.queued_at,
    finishedAt: row.finished_at,
  };
}

function defaultName(locale = "fr") {
  const date = new Date().toLocaleDateString(locale === "en" ? "en-GB" : "fr-FR");
  return locale === "en" ? `Updates of ${date}` : `Correctifs du ${date}`;
}

/** Equipment rows of the targets, with their agent. */
async function loadTargetEquipment(targets) {
  const byFamily = { ordinateurs: [], serveurs: [] };
  for (const t of targets) byFamily[t.family].push(t.id);
  const out = new Map();
  for (const [family, table] of [
    ["ordinateurs", "v_b_clients_m_ordinateurs"],
    ["serveurs", "v_b_clients_m_servers"],
  ]) {
    if (!byFamily[family].length) continue;
    const { rows } = await pool.query(
      `SELECT e.id, e.name, e.client_id, e.agent_id, a.platform, a.agent_version, a.status AS agent_status
         FROM ${table} e
         LEFT JOIN v_b_rmm_agents a ON a.id = e.agent_id
        WHERE e.id = ANY($1::uuid[])`,
      [byFamily[family]],
    );
    for (const r of rows) out.set(`${family}:${r.id}`, { ...r, family });
  }
  return out;
}

/**
 * Creates a deployment (it starts at its start date, the dispatcher does the rest).
 * @param {object} body console input (see validateDeploymentInput)
 * @param {{ userId?: string | null, userName: string, locale?: string }} actor
 */
export async function createDeployment(body, actor) {
  await ensureSchemas();
  const checked = validateDeploymentInput(body);
  if (checked.error) throw new DeploymentError(checked.error);
  const v = checked.value;
  const equipment = await loadTargetEquipment(v.targets);
  const missing = v.targets.filter((t) => !equipment.has(t.key));
  if (missing.length === v.targets.length)
    throw new DeploymentError("None of these machines exists");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO v_b_patch_deployments
         (name, status, content, reboot, reboot_time, time_zone, start_at, waves, halt_on_failure, job_expiry_hours,
          current_wave, created_by, created_by_name)
       VALUES ($1, 'scheduled', $2::jsonb, $3, $4, $5, $6, $7::jsonb, $8, $9, 1, $10, $11)
       RETURNING *`,
      [
        v.name || defaultName(actor?.locale),
        JSON.stringify(v.content),
        v.reboot,
        v.rebootTime,
        v.timeZone,
        v.startAt,
        JSON.stringify(v.waves),
        v.haltOnFailure,
        v.jobExpiryHours,
        actor?.userId ? String(actor.userId) : null,
        actor?.userName || null,
      ],
    );
    const deployment = rows[0];
    const values = [];
    const params = [];
    for (const t of v.targets) {
      const eq = equipment.get(t.key);
      if (!eq) continue;
      params.push(deployment.id, t.wave, eq.client_id, t.family, eq.id, eq.name, eq.agent_id);
      const base = params.length - 7;
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`,
      );
    }
    await client.query(
      `INSERT INTO v_b_patch_deployment_targets
         (deployment_id, wave, client_id, equipment_family, equipment_id, equipment_name, agent_id)
       VALUES ${values.join(", ")}`,
      params,
    );
    await client.query("COMMIT");
    // Starts now when it should: no need to wait for the next round of the dispatcher.
    runDeploymentDispatcher({ onlyId: deployment.id }).catch((err) =>
      console.warn("[patches] first dispatch:", err.message),
    );
    return { id: deployment.id, ignored: missing.length };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listDeployments({ limit = 100 } = {}) {
  await ensureSchemas();
  const { rows } = await pool.query(
    `SELECT d.*,
            (SELECT jsonb_object_agg(s.status, s.n) FROM (
               SELECT status, count(*)::int AS n FROM v_b_patch_deployment_targets t
                WHERE t.deployment_id = d.id GROUP BY status) s) AS status_counts
       FROM v_b_patch_deployments d
      ORDER BY (d.status IN ('scheduled', 'running', 'paused')) DESC, d.created_at DESC
      LIMIT $1`,
    [Math.min(500, Math.max(1, Number(limit) || 100))],
  );
  return rows.map((r) => {
    const raw = r.status_counts || {};
    const targets = Object.entries(raw).flatMap(([status, n]) =>
      Array.from({ length: n }, () => ({ status })),
    );
    return mapDeployment(r, summarizeTargets(targets));
  });
}

export async function getDeployment(id) {
  await ensureSchemas();
  const { rows } = await pool.query(`SELECT * FROM v_b_patch_deployments WHERE id::text = $1`, [
    String(id),
  ]);
  if (!rows[0]) return null;
  const targets = await pool.query(
    `SELECT t.*, c.name AS client_name, rj.status AS reboot_job_status
       FROM v_b_patch_deployment_targets t
       LEFT JOIN v_b_clients c ON c.id = t.client_id
       LEFT JOIN v_b_rmm_jobs rj ON rj.id = t.reboot_job_id
      WHERE t.deployment_id = $1
      ORDER BY t.wave, c.name NULLS LAST, t.equipment_name`,
    [rows[0].id],
  );
  const mapped = targets.rows.map(mapTarget);
  return { ...mapDeployment(rows[0], summarizeTargets(mapped)), targets: mapped };
}

/** Cancels what has not started: pending targets, jobs still waiting for their agent. */
export async function cancelDeployment(id, actor) {
  await ensureSchemas();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `UPDATE v_b_patch_deployments
          SET status = 'cancelled', cancelled_by_name = $2, finished_at = NOW(), updated_at = NOW()
        WHERE id::text = $1 AND status IN ('scheduled', 'running', 'paused')
        RETURNING id`,
      [String(id), actor?.userName || null],
    );
    if (!rows[0]) {
      await client.query("ROLLBACK");
      return false;
    }
    await client.query(
      `UPDATE v_b_rmm_jobs SET status = 'cancelled', finished_at = NOW(), error = 'Deployment cancelled'
        WHERE status = 'queued' AND id IN (
          SELECT job_id FROM v_b_patch_deployment_targets WHERE deployment_id = $1 AND job_id IS NOT NULL
          UNION SELECT reboot_job_id FROM v_b_patch_deployment_targets WHERE deployment_id = $1 AND reboot_job_id IS NOT NULL)`,
      [rows[0].id],
    );
    await client.query(
      `UPDATE v_b_patch_deployment_targets
          SET status = 'cancelled', finished_at = NOW(), updated_at = NOW()
        WHERE deployment_id = $1 AND (status = 'pending' OR (status = 'queued' AND job_id IN (
          SELECT id FROM v_b_rmm_jobs WHERE status = 'cancelled')))`,
      [rows[0].id],
    );
    await client.query("COMMIT");
    return true;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** After a pause on a pilot failure: goes on with the next wave now. */
export async function resumeDeployment(id) {
  await ensureSchemas();
  const { rows } = await pool.query(
    `UPDATE v_b_patch_deployments
        SET status = 'running', current_wave = current_wave + 1, wave_started_at = NOW(),
            paused_reason = NULL, updated_at = NOW()
      WHERE id::text = $1 AND status = 'paused'
      RETURNING id`,
    [String(id)],
  );
  if (!rows[0]) return false;
  runDeploymentDispatcher({ onlyId: rows[0].id }).catch((err) =>
    console.warn("[patches] resume:", err.message),
  );
  return true;
}

/** Tries again the machines that failed or were off: they go back to the current wave. */
export async function retryDeploymentFailures(id) {
  await ensureSchemas();
  const { rows } = await pool.query(`SELECT * FROM v_b_patch_deployments WHERE id::text = $1`, [
    String(id),
  ]);
  const d = rows[0];
  if (!d || d.status === "cancelled") return 0;
  const updated = await pool.query(
    `UPDATE v_b_patch_deployment_targets
        SET status = 'pending', wave = $2, job_id = NULL, detail = NULL, installed = NULL, failed_count = NULL,
            queued_at = NULL, finished_at = NULL, updated_at = NOW()
      WHERE deployment_id = $1 AND status IN ('failed', 'partial', 'offline')
      RETURNING id`,
    [d.id, d.current_wave],
  );
  if (updated.rowCount) {
    await pool.query(
      `UPDATE v_b_patch_deployments
          SET status = 'running', finished_at = NULL, paused_reason = NULL, updated_at = NOW()
        WHERE id = $1`,
      [d.id],
    );
    runDeploymentDispatcher({ onlyId: d.id }).catch((err) =>
      console.warn("[patches] retry:", err.message),
    );
  }
  return updated.rowCount;
}

// ---------- dispatcher ----------

async function logOnEquipment(target, action, details = {}) {
  try {
    await logRmmAgentEquipmentActivity(pool, {
      clientId: target.client_id,
      equipmentName: target.equipment_name,
      equipmentId: target.equipment_id,
      equipmentFamily: target.equipment_family,
      action,
      userName: details.requestedBy || "Veritas",
      details: { kind: "patch_deployment", ...details },
    });
  } catch (err) {
    console.warn("[patches] log:", err.message);
  }
}

async function setTarget(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  await pool.query(
    `UPDATE v_b_patch_deployment_targets SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $1`,
    [id, ...keys.map((k) => fields[k])],
  );
}

/** Queues the update job of one target (or explains why it cannot run). */
async function dispatchTarget(deployment, target, now) {
  const { rows } = await pool.query(
    `SELECT a.id, a.status, a.platform, a.agent_version, a.client_id, e.data -> 'updates' AS updates
       FROM (
         SELECT agent_id, data FROM v_b_clients_m_ordinateurs WHERE $1::text = 'ordinateurs' AND id = $2::uuid
         UNION ALL
         SELECT agent_id, data FROM v_b_clients_m_servers WHERE $1::text = 'serveurs' AND id = $2::uuid
       ) e
       JOIN v_b_rmm_agents a ON a.id = e.agent_id`,
    [target.equipment_family, target.equipment_id],
  );
  const agent = rows[0];
  const finish = (status, detail) =>
    setTarget(target.id, { status, detail, finished_at: new Date(now).toISOString() });
  if (!agent || agent.status !== "active") return finish("skipped", "no_agent");
  if (normalizePlatform(agent.platform) !== "windows") return finish("skipped", "not_windows");
  const content = deployment.content || {};
  const kbs = Array.isArray(content.kbs) ? content.kbs : [];
  if (
    isAgentVersionOlderThan(
      agent.agent_version,
      kbs.length ? MIN_AGENT_VERSION_FOR_TARGETED : MIN_AGENT_VERSION_FOR_JOBS,
    )
  ) {
    return finish("skipped", "agent_too_old");
  }
  if (kbs.length) {
    // A fresh scan that lists none of the chosen KBs: nothing to install there.
    const updates = agent.updates && typeof agent.updates === "object" ? agent.updates : {};
    const scan = getRmmUpdateScanState(updates, { now });
    const pending = new Set(
      (Array.isArray(updates.pendingItems) ? updates.pendingItems : []).map((i) =>
        String(i?.kb || "").toUpperCase(),
      ),
    );
    if (
      scan.scheduled &&
      scan.fresh &&
      Array.isArray(updates.pendingItems) &&
      !kbs.some((kb) => pending.has(kb))
    ) {
      return finish("not_needed", "none_pending");
    }
  }
  const validated = validateJobRequest(
    "updates.install",
    {
      scope: content.scope === "all" ? "all" : "security",
      reboot: deployment.reboot === "if_required" ? "if_required" : "never",
      kbs,
    },
    agent.platform,
  );
  if (validated.error) return finish("failed", validated.error);
  const requestedBy = deployment.created_by_name
    ? `${deployment.created_by_name} · ${deployment.name}`
    : deployment.name;
  const job = await pool.query(
    `INSERT INTO v_b_rmm_jobs
       (agent_id, client_id, kind, label, payload, timeout_seconds, created_by, created_by_name, expires_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, NOW() + $9 * INTERVAL '1 hour')
     RETURNING id`,
    [
      agent.id,
      agent.client_id,
      validated.kind,
      validated.label,
      JSON.stringify(validated.payload),
      validated.timeoutSeconds,
      PATCH_JOB_AUTHOR,
      requestedBy.slice(0, 200),
      deployment.job_expiry_hours || 24,
    ],
  );
  await setTarget(target.id, {
    status: "queued",
    job_id: job.rows[0].id,
    agent_id: agent.id,
    queued_at: new Date(now).toISOString(),
  });
  await logOnEquipment(
    target,
    `Patch deployment « ${deployment.name} » — ${validated.label} queued`,
    {
      deploymentId: deployment.id,
      jobId: job.rows[0].id,
      requestedBy: deployment.created_by_name || null,
    },
  );
  return null;
}

/** Reads the jobs of the queued / running targets. */
async function followJobs(deployment, targets, now) {
  const followed = targets.filter(
    (t) => ACTIVE_TARGET_STATUSES.has(t.status) && t.status !== "pending" && t.job_id,
  );
  if (!followed.length) return;
  const { rows } = await pool.query(`SELECT * FROM v_b_rmm_jobs WHERE id = ANY($1::uuid[])`, [
    followed.map((t) => t.job_id),
  ]);
  const jobs = new Map(rows.map((j) => [j.id, j]));
  for (const target of followed) {
    const update = targetUpdateFromJob(jobs.get(target.job_id) || null, { now });
    if (!update || update.status === target.status) continue;
    if (update.expireJob) {
      await pool.query(
        `UPDATE v_b_rmm_jobs SET status = 'expired', finished_at = NOW(),
                error = 'The agent did not pick the job up in time'
          WHERE id = $1 AND status = 'queued'`,
        [target.job_id],
      );
    }
    if (update.loseJob) {
      await pool.query(
        `UPDATE v_b_rmm_jobs SET status = 'lost', finished_at = NOW(),
                error = 'No result from the agent (machine off, agent restarted?)'
          WHERE id = $1 AND status = 'sent'`,
        [target.job_id],
      );
    }
    const fields = { status: update.status };
    if (update.detail !== undefined) fields.detail = update.detail;
    if (update.installed !== undefined) fields.installed = update.installed;
    if (update.failedCount !== undefined) fields.failed_count = update.failedCount;
    if (update.rebootRequired !== undefined) fields.reboot_required = update.rebootRequired;
    if (!ACTIVE_TARGET_STATUSES.has(update.status))
      fields.finished_at = new Date(now).toISOString();
    if (update.rebootRequired && deployment.reboot === "scheduled" && deployment.reboot_time) {
      fields.reboot_due_at = nextLocalTime(
        now,
        deployment.reboot_time,
        deployment.time_zone,
      ).toISOString();
    }
    await setTarget(target.id, fields);
    target.status = update.status;
    if (fields.reboot_required !== undefined) target.reboot_required = fields.reboot_required;
    if (fields.reboot_due_at) target.reboot_due_at = fields.reboot_due_at;
  }
}

/** Scheduled reboots whose time has come. Returns how many are still to come. */
async function queueDueReboots(deployment, targets, now) {
  if (deployment.reboot !== "scheduled") return 0;
  let waiting = 0;
  for (const t of targets) {
    if (!t.reboot_required || t.reboot_job_id || !t.reboot_due_at) continue;
    if (!["succeeded", "partial"].includes(t.status)) continue;
    if (new Date(t.reboot_due_at).getTime() > now) {
      waiting += 1;
      continue;
    }
    const validated = validateJobRequest(
      "power",
      { action: "reboot", delaySeconds: 300, message: REBOOT_MESSAGE },
      "windows",
    );
    const job = await pool.query(
      `INSERT INTO v_b_rmm_jobs
         (agent_id, client_id, kind, label, payload, timeout_seconds, created_by, created_by_name, expires_at)
       SELECT a.id, a.client_id, $2, $3, $4::jsonb, $5, $6, $7, NOW() + INTERVAL '6 hours'
         FROM v_b_rmm_agents a WHERE a.id = $1 AND a.status = 'active'
       RETURNING id`,
      [
        t.agent_id,
        validated.kind,
        validated.label,
        JSON.stringify(validated.payload),
        validated.timeoutSeconds,
        PATCH_JOB_AUTHOR,
        (deployment.created_by_name
          ? `${deployment.created_by_name} · ${deployment.name}`
          : deployment.name
        ).slice(0, 200),
      ],
    );
    if (job.rows[0]) {
      await setTarget(t.id, { reboot_job_id: job.rows[0].id });
      t.reboot_job_id = job.rows[0].id;
    } else {
      await setTarget(t.id, { reboot_due_at: null, detail: "reboot_no_agent" });
    }
  }
  return waiting;
}

async function stepDeployment(deployment, now) {
  const { rows: targets } = await pool.query(
    `SELECT * FROM v_b_patch_deployment_targets WHERE deployment_id = $1 ORDER BY wave, equipment_name`,
    [deployment.id],
  );
  await followJobs(deployment, targets, now);
  // Cancelled: only the installs already handed to an agent are followed to their end.
  if (deployment.status === "cancelled") return;
  const pendingReboots = await queueDueReboots(deployment, targets, now);

  // Several steps can follow each other in one round (a wave of machines all skipped…).
  for (let guard = 0; guard < 4; guard++) {
    const decision = decideDeploymentStep(deployment, targets, { now, pendingReboots });
    if (decision.action === "dispatch") {
      if (deployment.status === "scheduled") {
        await pool.query(
          `UPDATE v_b_patch_deployments SET status = 'running', wave_started_at = COALESCE(wave_started_at, NOW()), updated_at = NOW() WHERE id = $1`,
          [deployment.id],
        );
        deployment.status = "running";
        deployment.wave_started_at = deployment.wave_started_at || new Date(now).toISOString();
      }
      for (const t of targets.filter(
        (x) => Number(x.wave) === decision.wave && x.status === "pending",
      )) {
        try {
          await dispatchTarget(deployment, t, now);
        } catch (err) {
          console.warn(`[patches] dispatch ${t.equipment_name}:`, err.message);
          await setTarget(t.id, {
            status: "failed",
            detail: String(err.message).slice(0, 300),
            finished_at: new Date(now).toISOString(),
          });
        }
      }
      const fresh = await pool.query(
        `SELECT * FROM v_b_patch_deployment_targets WHERE deployment_id = $1`,
        [deployment.id],
      );
      targets.splice(0, targets.length, ...fresh.rows);
      continue;
    }
    if (decision.action === "advance") {
      await pool.query(
        `UPDATE v_b_patch_deployments SET current_wave = $2, wave_started_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [deployment.id, decision.wave],
      );
      deployment.current_wave = decision.wave;
      deployment.wave_started_at = new Date(now).toISOString();
      continue;
    }
    if (decision.action === "pause") {
      await pool.query(
        `UPDATE v_b_patch_deployments SET status = 'paused', paused_reason = $2, updated_at = NOW() WHERE id = $1`,
        [deployment.id, `wave_failed:${decision.wave}:${decision.failures}`],
      );
    } else if (decision.action === "complete") {
      await pool.query(
        `UPDATE v_b_patch_deployments SET status = 'completed', finished_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [deployment.id],
      );
    }
    break;
  }
}

let dispatching = null;

/**
 * One round of the dispatcher over the deployments in progress (and the finished ones still
 * waiting for a scheduled reboot).
 * @param {{ onlyId?: string, now?: number }} [opts]
 */
export async function runDeploymentDispatcher({ onlyId = null, now = Date.now() } = {}) {
  if (dispatching) return dispatching;
  dispatching = (async () => {
    if (!(await ensurePatchManagementSchema()) || !(await ensureRmmJobsSchema())) return;
    const { rows } = await pool.query(
      `SELECT * FROM v_b_patch_deployments d
        WHERE (d.status IN ('scheduled', 'running', 'paused')
               OR (d.status = 'cancelled' AND EXISTS (
                 SELECT 1 FROM v_b_patch_deployment_targets t
                  WHERE t.deployment_id = d.id AND t.status IN ('queued', 'running'))))
          ${onlyId ? "AND d.id = $1" : ""}
        ORDER BY d.created_at`,
      onlyId ? [onlyId] : [],
    );
    for (const d of rows) {
      try {
        await stepDeployment(d, now);
      } catch (err) {
        console.error(`[patches] deployment ${d.id}:`, err.message);
      }
    }
  })().finally(() => {
    dispatching = null;
  });
  return dispatching;
}
