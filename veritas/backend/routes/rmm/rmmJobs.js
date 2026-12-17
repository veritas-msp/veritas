import { pool } from "../../database/db.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { ensureRmmJobsSchema } from "../../services/schema/ensureRmmJobsSchema.js";
import { addRmmScriptPresets } from "../../utils/rmm/rmmScriptPresets.js";
import { isAgentVersionOlderThan, normalizePlatform } from "../../utils/rmm/rmmAgentPackage.js";
import { logRmmAgentEquipmentActivity } from "../../utils/rmm/rmmEquipmentLog.js";

/**
 * Remote actions on RMM agents ("jobs"): run a script, reboot, control services and
 * processes, install OS updates and software.
 *
 * Console → POST /rmm/agents/:id/jobs (queued) → the agent receives it with its next
 * command poll (≤ 20 s) → runs it as SYSTEM / root → POST /rmm/agent/jobs/:id/result.
 * Every job is written to the equipment activity log with its author and outcome.
 */

const MIN_AGENT_VERSION_FOR_JOBS = "1.2.0";
const MIN_AGENT_VERSION_FOR_TARGETED_UPDATES = "1.3.0";
const MAX_OUTPUT_CHARS = 256 * 1024;
const MAX_RESULT_BYTES = 2 * 1024 * 1024;
const MAX_SCRIPT_CHARS = 64 * 1024;
const MAX_JOBS_PER_POLL = 5;
const SHELLS = {
  windows: ["powershell", "cmd"],
  linux: ["bash", "sh"],
  macos: ["zsh", "bash", "sh"],
};
const ALL_SHELLS = new Set(["powershell", "cmd", "bash", "sh", "zsh"]);
/** winget / apt / dnf / brew / snap package id. */
const PACKAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._+\-:@/ ]*$/;
/** Steps an agent reports while a long job runs (software.install / software.uninstall). */
const PROGRESS_PHASES = new Set(["prepare", "download", "install", "uninstall"]);

const requireRemoteActions = requireAnyPermission("rmm.remote_actions");
/** Reading jobs / scripts: RMM admins and technicians allowed to act. */
const requireJobViewer = requireAnyPermission("rmm.remote_actions", "rmm.manage", "admin_panel.rmm");

const KIND_LABELS = {
  script: "Script",
  power: "Power",
  "services.list": "List services",
  "service.control": "Service",
  "processes.list": "List processes",
  "process.kill": "Kill process",
  "updates.install": "Install OS updates",
  "software.search": "Search software",
  "software.install": "Install software",
  "software.uninstall": "Uninstall software",
};

/** Jobs that change the machine's inventory: ask for a fresh full sync once they succeed. */
const KINDS_REFRESHING_INVENTORY = new Set(["updates.install", "software.install", "software.uninstall"]);

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * PostgreSQL refuses the NUL character in text and jsonb ("unsupported Unicode escape").
 * One service or process name holding it was enough to lose the whole result.
 * @param {unknown} value
 * @returns {any}
 */
export function stripNulChars(value) {
  if (typeof value === "string") return value.replaceAll("\u0000", "");
  if (Array.isArray(value)) return value.map(stripNulChars);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [stripNulChars(k), stripNulChars(v)]));
  }
  return value;
}

const UPDATE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Array of short strings, each mapped by `map` (null = invalid). Missing: [].
 * Returns null when the list is not an array, too long or holds an invalid entry.
 */
function cleanList(value, map, max = 50) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) return null;
  const out = [];
  for (const raw of value) {
    const mapped = typeof raw === "string" ? map(raw.trim()) : null;
    if (!mapped) return null;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}
function cleanText(value, max = 200) {
  const s = String(value ?? "").trim();
  return s.length > max ? s.slice(0, max) : s;
}

/**
 * Validates a job request for an agent of `platform`.
 * @returns {{ kind, payload, timeoutSeconds, label } | { error }}
 */
export function validateJobRequest(kind, rawPayload, platform) {
  const plat = normalizePlatform(platform);
  const p = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
  switch (kind) {
    case "script": {
      const shell = cleanText(p.shell, 16).toLowerCase() || SHELLS[plat][0];
      if (!ALL_SHELLS.has(shell) || !SHELLS[plat].includes(shell)) {
        return { error: `Shell ${shell} is not available on ${plat}` };
      }
      const body = String(p.body ?? "");
      if (!body.trim()) return { error: "Script body is empty" };
      if (body.length > MAX_SCRIPT_CHARS) return { error: "Script too long (64 KB max)" };
      const timeoutSeconds = clampInt(p.timeoutSeconds, 10, 3600, 300);
      const name = cleanText(p.name, 120) || null;
      return {
        kind,
        payload: { shell, body, name, scriptId: p.scriptId ? cleanText(p.scriptId, 64) : null },
        timeoutSeconds,
        label: name ? `Script « ${name} »` : `Script ${shell}`,
      };
    }
    case "power": {
      const action = cleanText(p.action, 16);
      if (!["reboot", "shutdown"].includes(action)) return { error: "action must be reboot or shutdown" };
      const delaySeconds = clampInt(p.delaySeconds, 0, 3600, 60);
      const message = cleanText(p.message, 200) || null;
      return {
        kind,
        payload: { action, delaySeconds, message },
        timeoutSeconds: 60,
        label: action === "reboot" ? "Reboot" : "Shutdown",
      };
    }
    case "services.list":
    case "processes.list":
      return { kind, payload: {}, timeoutSeconds: 60, label: KIND_LABELS[kind] };
    case "service.control": {
      const name = cleanText(p.name, 200);
      const action = cleanText(p.action, 16);
      if (!name || /[\r\n"'`;&|<>$]/.test(name)) return { error: "Invalid service name" };
      if (!["start", "stop", "restart"].includes(action)) return { error: "action must be start, stop or restart" };
      return { kind, payload: { name, action }, timeoutSeconds: 120, label: `Service ${name} : ${action}` };
    }
    case "process.kill": {
      // No clamping here: an invalid pid must be refused, never turned into pid 1.
      const pid = Number(p.pid);
      if (!Number.isInteger(pid) || pid <= 1 || pid > 2_147_483_647) return { error: "Invalid pid" };
      const name = cleanText(p.name, 200) || null;
      return { kind, payload: { pid, name }, timeoutSeconds: 30, label: `Kill ${name || pid} (pid ${pid})` };
    }
    case "updates.install": {
      const scope = p.scope === "all" ? "all" : "security";
      const reboot = p.reboot === "if_required" ? "if_required" : "never";
      // Optional: exactly these updates (Windows Update ids / KB numbers), whatever the scope.
      const updateIds = cleanList(p.updateIds, (v) => (UPDATE_ID_RE.test(v) ? v.toLowerCase() : null));
      const kbs = cleanList(p.kbs, (v) => {
        const m = /^(?:KB)?(\d{6,8})$/i.exec(v);
        return m ? `KB${m[1]}` : null;
      });
      if (updateIds === null || kbs === null) return { error: "Invalid update list" };
      const payload = { scope, reboot };
      if (updateIds.length) payload.updateIds = updateIds;
      if (kbs.length) payload.kbs = kbs;
      const targeted = updateIds.length + kbs.length;
      return {
        kind,
        payload,
        timeoutSeconds: clampInt(p.timeoutSeconds, 300, 4 * 3600, 2 * 3600),
        label: targeted
          ? `Install ${kbs.length ? kbs.slice(0, 3).join(", ") : `${updateIds.length} update(s)`}${kbs.length > 3 ? "…" : ""}`
          : scope === "all"
            ? "Install all OS updates"
            : "Install security updates",
      };
    }
    case "software.search": {
      const query = cleanText(p.query, 100);
      if (query.length < 2) return { error: "Search needs at least 2 characters" };
      return { kind, payload: { query }, timeoutSeconds: 120, label: `Search « ${query} »` };
    }
    case "software.install": {
      // Package id as known by winget / apt / dnf / brew: no shell metacharacters, and not
      // a column winget cut short ("Microsoft.VisualStudio.2022.Build…").
      const id = cleanText(p.id || p.name, 200);
      if (!id || !PACKAGE_ID_RE.test(id)) return { error: "Invalid package id", code: "INVALID_PACKAGE_ID" };
      const manager = p.manager ? cleanText(p.manager, 16) : null;
      const name = cleanText(p.name, 200) || id;
      return {
        kind,
        payload: { id, name, manager },
        timeoutSeconds: 1800,
        label: `Install ${name}`,
      };
    }
    case "software.uninstall": {
      // Uninstalling works from the inventory, i.e. the program's display name as Windows
      // or macOS shows it: "7-Zip 24.08 (x64)", "Microsoft Visual C++ 2015-2022 Redistributable…".
      // The agents pass it as one argument (never through a shell): only control characters
      // and a leading dash (read as an option) are refused, and on macOS a path separator.
      const id = cleanText(p.id || p.name, 200);
      if (!id || /[\u0000-\u001f\u007f]/.test(id) || id.startsWith("-")) {
        return { error: "Invalid package name", code: "INVALID_PACKAGE_ID" };
      }
      if (plat === "macos" && (id.includes("/") || id.includes(".."))) {
        return { error: "Invalid package name", code: "INVALID_PACKAGE_ID" };
      }
      const manager = p.manager ? cleanText(p.manager, 16) : null;
      const name = cleanText(p.name, 200) || id;
      const version = cleanText(p.version, 100) || null;
      return {
        kind,
        payload: { id, name, manager, version },
        timeoutSeconds: 1800,
        label: `Uninstall ${name}`,
      };
    }
    default:
      return { error: `Unknown job kind ${kind}` };
  }
}

function mapJobRow(row, { withOutput = false } = {}) {
  if (!row) return null;
  const job = {
    id: row.id,
    agent_id: row.agent_id,
    kind: row.kind,
    label: row.label,
    payload: row.kind === "script" ? { ...row.payload, body: withOutput ? row.payload?.body : undefined } : row.payload,
    status: row.status,
    timeout_seconds: row.timeout_seconds,
    created_by_name: row.created_by_name,
    created_at: row.created_at,
    sent_at: row.sent_at,
    started_at: row.started_at,
    finished_at: row.finished_at,
    exit_code: row.exit_code,
    error: row.error,
    progress: row.progress || null,
  };
  if (withOutput) {
    job.output = row.output;
    job.result = row.result;
  } else {
    job.has_output = Boolean(row.output);
  }
  return job;
}

/** Marks jobs whose agent never answered as lost / expired (lazily, when someone looks). */
async function sweepStaleJobs(agentId) {
  await pool.query(
    `UPDATE v_b_rmm_jobs
        SET status = CASE WHEN status = 'queued' THEN 'expired' ELSE 'lost' END,
            finished_at = NOW(),
            error = CASE WHEN status = 'queued' THEN 'The agent did not pick the job up in time'
                         ELSE 'No result from the agent (machine off, agent restarted?)' END
      WHERE agent_id = $1
        AND (
          (status = 'queued' AND expires_at < NOW())
          OR (status = 'sent' AND sent_at < NOW() - (timeout_seconds + 600) * INTERVAL '1 second')
        )`,
    [agentId],
  );
}

/**
 * Step reported by the agent while a job runs: { phase, percent, detail }.
 * Unknown phases, out-of-range percents and long details are dropped, never stored.
 * @returns {{ phase: string, percent: number | null, detail: string | null } | null}
 */
export function sanitizeJobProgress(body) {
  const phase = cleanText(body?.phase, 20).toLowerCase();
  if (!PROGRESS_PHASES.has(phase)) return null;
  const raw = body?.percent;
  const n = raw == null || raw === "" ? Number.NaN : Number(raw);
  const percent = Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 10) / 10 : null;
  const detail = cleanText(stripNulChars(String(body?.detail ?? "")), 120) || null;
  return { phase, percent, detail };
}

/**
 * Called by the command poll: hands queued jobs to the agent (marks them sent).
 * Agents older than 1.2.0 do not know jobs: nothing is handed over.
 */
export async function claimJobsForAgent(agent) {
  if (!agent?.id || isAgentVersionOlderThan(agent.agent_version, MIN_AGENT_VERSION_FOR_JOBS)) return [];
  if (!(await ensureRmmJobsSchema())) return [];
  const result = await pool.query(
    `UPDATE v_b_rmm_jobs
        SET status = 'sent', sent_at = NOW()
      WHERE id IN (
        SELECT id FROM v_b_rmm_jobs
         WHERE agent_id = $1 AND status = 'queued' AND expires_at > NOW()
         ORDER BY created_at
         LIMIT ${MAX_JOBS_PER_POLL}
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id, kind, payload, timeout_seconds`,
    [agent.id],
  );
  return result.rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    payload: row.payload,
    timeoutSeconds: row.timeout_seconds,
  }));
}

export function registerRmmJobRoutes(router, { verifyJWT, verifyAgentAuth, resolveAgentEquipmentLogTarget, resolveRmmActor }) {
  const ensureSchema = async (_req, res, next) => {
    if (await ensureRmmJobsSchema()) return next();
    return res.status(503).json({ error: "RMM jobs schema unavailable" });
  };

  async function logJob(agent, job, action, details = {}, actor = null) {
    try {
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent.client_id,
        equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
        equipmentId: agent.ordinateur_id || agent.serveur_id || null,
        equipmentFamily: agent.serveur_id ? "serveurs" : "ordinateurs",
        action,
        userId: actor?.userId || null,
        userName: actor?.userName || "RMM agent",
        details: { kind: "rmm_job", jobId: job.id, jobKind: job.kind, ...details },
      });
    } catch (err) {
      console.error("[rmm-jobs] log:", err.message);
    }
  }

  // ---------- console ----------

  router.post("/agents/:id/jobs", verifyJWT, requireRemoteActions, ensureSchema, async (req, res) => {
    try {
      const agent = await resolveAgentEquipmentLogTarget(req.params.id);
      if (!agent) return res.status(404).json({ error: "Agent not found or inactive" });
      if (isAgentVersionOlderThan(agent.agent_version, MIN_AGENT_VERSION_FOR_JOBS)) {
        return res.status(409).json({
          error: `Remote actions need agent ${MIN_AGENT_VERSION_FOR_JOBS} or later (this one runs ${agent.agent_version || "?"}). Update the agent first.`,
          code: "AGENT_TOO_OLD",
          agent_version: agent.agent_version,
          min_version: MIN_AGENT_VERSION_FOR_JOBS,
        });
      }
      let { kind, payload } = req.body || {};
      // A library script is resolved server-side: the agent receives the stored body.
      if (kind === "script" && payload?.scriptId) {
        const script = await pool.query(`SELECT * FROM v_b_rmm_scripts WHERE id::text = $1`, [String(payload.scriptId)]);
        if (!script.rows.length) return res.status(404).json({ error: "Script not found" });
        const s = script.rows[0];
        if (s.platform !== "any" && s.platform !== normalizePlatform(agent.platform)) {
          return res.status(400).json({ error: `This script targets ${s.platform}` });
        }
        payload = { shell: s.shell, body: s.body, name: s.name, scriptId: s.id, timeoutSeconds: payload.timeoutSeconds || s.timeout_seconds };
      }
      const validated = validateJobRequest(kind, payload, agent.platform);
      if (validated.error) {
        return res.status(400).json({ error: validated.error, code: validated.code || "INVALID_JOB" });
      }
      // Before 1.3 the agent ignores the list and would install every update of the scope.
      if (
        validated.kind === "updates.install" &&
        (validated.payload.updateIds || validated.payload.kbs) &&
        isAgentVersionOlderThan(agent.agent_version, MIN_AGENT_VERSION_FOR_TARGETED_UPDATES)
      ) {
        return res.status(409).json({
          error: `Installing chosen updates needs agent ${MIN_AGENT_VERSION_FOR_TARGETED_UPDATES} or later (this one runs ${agent.agent_version || "?"}).`,
          code: "AGENT_TOO_OLD",
          agent_version: agent.agent_version,
          min_version: MIN_AGENT_VERSION_FOR_TARGETED_UPDATES,
        });
      }

      const actor = await resolveRmmActor(req);
      const inserted = await pool.query(
        `INSERT INTO v_b_rmm_jobs (agent_id, client_id, kind, label, payload, timeout_seconds, created_by, created_by_name)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
         RETURNING *`,
        [
          agent.id,
          agent.client_id,
          validated.kind,
          validated.label,
          JSON.stringify(validated.payload),
          validated.timeoutSeconds,
          actor.userId ? String(actor.userId) : null,
          actor.userName,
        ],
      );
      // Wake the agent: it polls faster while jobs are pending.
      await pool.query(
        `UPDATE v_b_rmm_agents
            SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('heartbeatRequestedAt', to_jsonb(NOW()::text))
          WHERE id = $1`,
        [agent.id],
      );
      const job = inserted.rows[0];
      await logJob(agent, job, `RMM action requested — ${job.label}`, { event: "request" }, actor);
      res.status(201).json(mapJobRow(job, { withOutput: true }));
    } catch (err) {
      console.error("[rmm-jobs] create:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.get("/agents/:id/jobs", verifyJWT, requireJobViewer, ensureSchema, async (req, res) => {
    try {
      await sweepStaleJobs(req.params.id);
      const limit = clampInt(req.query.limit, 1, 200, 50);
      const kinds = String(req.query.kinds || "").split(",").map((k) => k.trim()).filter(Boolean);
      const params = [req.params.id, limit];
      let where = "agent_id = $1";
      if (kinds.length) {
        params.push(kinds);
        where += ` AND kind = ANY($${params.length}::text[])`;
      }
      const result = await pool.query(
        `SELECT * FROM v_b_rmm_jobs WHERE ${where} ORDER BY created_at DESC LIMIT $2`,
        params,
      );
      res.json(result.rows.map((row) => mapJobRow(row)));
    } catch (err) {
      console.error("[rmm-jobs] list:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.get("/jobs/:jobId", verifyJWT, requireJobViewer, ensureSchema, async (req, res) => {
    try {
      const result = await pool.query(`SELECT * FROM v_b_rmm_jobs WHERE id::text = $1`, [req.params.jobId]);
      if (!result.rows.length) return res.status(404).json({ error: "Job not found" });
      await sweepStaleJobs(result.rows[0].agent_id);
      const fresh = await pool.query(`SELECT * FROM v_b_rmm_jobs WHERE id::text = $1`, [req.params.jobId]);
      res.json(mapJobRow(fresh.rows[0], { withOutput: true }));
    } catch (err) {
      console.error("[rmm-jobs] get:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.post("/jobs/:jobId/cancel", verifyJWT, requireRemoteActions, ensureSchema, async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE v_b_rmm_jobs SET status = 'cancelled', finished_at = NOW()
          WHERE id::text = $1 AND status = 'queued'
          RETURNING *`,
        [req.params.jobId],
      );
      if (!result.rows.length) {
        return res.status(409).json({ error: "Only a job still waiting for the agent can be cancelled", code: "NOT_CANCELLABLE" });
      }
      const job = result.rows[0];
      const agent = await resolveAgentEquipmentLogTarget(job.agent_id);
      if (agent) await logJob(agent, job, `RMM action cancelled — ${job.label}`, { event: "cancel" }, await resolveRmmActor(req));
      res.json(mapJobRow(job, { withOutput: true }));
    } catch (err) {
      console.error("[rmm-jobs] cancel:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  // ---------- script library ----------

  function validateScript(body) {
    const name = cleanText(body?.name, 120);
    const shell = cleanText(body?.shell, 16).toLowerCase();
    const platform = ["windows", "linux", "macos", "any"].includes(body?.platform) ? body.platform : "any";
    const text = String(body?.body ?? "");
    if (!name) return { error: "Name required" };
    if (!ALL_SHELLS.has(shell)) return { error: "Invalid shell" };
    if (platform !== "any" && !SHELLS[platform].includes(shell)) return { error: `${shell} is not available on ${platform}` };
    if (platform === "any" && !["sh", "bash"].includes(shell)) return { error: "A script for every platform must be sh or bash (Linux / macOS)" };
    if (!text.trim()) return { error: "Script body is empty" };
    if (text.length > MAX_SCRIPT_CHARS) return { error: "Script too long (64 KB max)" };
    return {
      name,
      shell,
      platform,
      body: text,
      description: cleanText(body?.description, 500) || null,
      timeoutSeconds: clampInt(body?.timeoutSeconds, 10, 3600, 300),
    };
  }

  router.get("/scripts", verifyJWT, requireJobViewer, ensureSchema, async (_req, res) => {
    try {
      const result = await pool.query(`SELECT * FROM v_b_rmm_scripts ORDER BY lower(name)`);
      res.json(result.rows);
    } catch (err) {
      console.error("[rmm-scripts] list:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.post("/scripts", verifyJWT, requireRemoteActions, ensureSchema, async (req, res) => {
    try {
      const v = validateScript(req.body);
      if (v.error) return res.status(400).json({ error: v.error });
      const actor = await resolveRmmActor(req);
      const result = await pool.query(
        `INSERT INTO v_b_rmm_scripts (name, description, shell, platform, body, timeout_seconds, created_by, created_by_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [v.name, v.description, v.shell, v.platform, v.body, v.timeoutSeconds, actor.userId ? String(actor.userId) : null, actor.userName],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error("[rmm-scripts] create:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.post("/scripts/presets", verifyJWT, requireRemoteActions, ensureSchema, async (_req, res) => {
    try {
      res.json(await addRmmScriptPresets());
    } catch (err) {
      console.error("[rmm-scripts] presets:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.put("/scripts/:scriptId", verifyJWT, requireRemoteActions, ensureSchema, async (req, res) => {
    try {
      const v = validateScript(req.body);
      if (v.error) return res.status(400).json({ error: v.error });
      const result = await pool.query(
        `UPDATE v_b_rmm_scripts
            SET name = $2, description = $3, shell = $4, platform = $5, body = $6, timeout_seconds = $7, updated_at = NOW()
          WHERE id::text = $1 RETURNING *`,
        [req.params.scriptId, v.name, v.description, v.shell, v.platform, v.body, v.timeoutSeconds],
      );
      if (!result.rows.length) return res.status(404).json({ error: "Script not found" });
      res.json(result.rows[0]);
    } catch (err) {
      console.error("[rmm-scripts] update:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.delete("/scripts/:scriptId", verifyJWT, requireRemoteActions, ensureSchema, async (req, res) => {
    try {
      const result = await pool.query(`DELETE FROM v_b_rmm_scripts WHERE id::text = $1`, [req.params.scriptId]);
      if (!result.rowCount) return res.status(404).json({ error: "Script not found" });
      res.json({ ok: true });
    } catch (err) {
      console.error("[rmm-scripts] delete:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  // ---------- agent ----------

  router.post("/agent/jobs/:jobId/start", verifyAgentAuth, ensureSchema, async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE v_b_rmm_jobs SET started_at = COALESCE(started_at, NOW())
          WHERE id::text = $1 AND agent_id = $2 AND status = 'sent'
          RETURNING id`,
        [req.params.jobId, req.agent.id],
      );
      if (!result.rows.length) return res.status(409).json({ error: "Job not runnable", code: "JOB_NOT_RUNNABLE" });
      res.json({ ok: true });
    } catch (err) {
      console.error("[rmm-jobs] start:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  // Where a long job stands (agent 1.3.0+): downloading 45 %, installing… The console
  // reads it with the job; the result replaces nothing of it.
  router.post("/agent/jobs/:jobId/progress", verifyAgentAuth, ensureSchema, async (req, res) => {
    try {
      const progress = sanitizeJobProgress(req.body);
      if (!progress) return res.status(400).json({ error: "Invalid progress", code: "INVALID_PROGRESS" });
      const result = await pool.query(
        `UPDATE v_b_rmm_jobs
            SET progress = $3::jsonb || jsonb_build_object('at', to_jsonb(NOW()::text)),
                started_at = COALESCE(started_at, NOW())
          WHERE id::text = $1 AND agent_id = $2 AND status = 'sent'
          RETURNING id`,
        [req.params.jobId, req.agent.id, JSON.stringify(progress)],
      );
      if (!result.rows.length) return res.status(409).json({ error: "Job not running", code: "JOB_NOT_RUNNING" });
      res.json({ ok: true });
    } catch (err) {
      console.error("[rmm-jobs] progress:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });

  router.post("/agent/jobs/:jobId/result", verifyAgentAuth, ensureSchema, async (req, res) => {
    try {
      const body = req.body || {};
      const status = body.status === "succeeded" ? "succeeded" : "failed";
      let output = typeof body.output === "string" ? stripNulChars(body.output) : null;
      if (output && output.length > MAX_OUTPUT_CHARS) {
        output = `${output.slice(0, MAX_OUTPUT_CHARS)}\n… (output truncated)`;
      }
      let result = body.result && typeof body.result === "object" ? stripNulChars(body.result) : null;
      if (result && Buffer.byteLength(JSON.stringify(result)) > MAX_RESULT_BYTES) {
        result = { truncated: true };
      }
      const updated = await pool.query(
        `UPDATE v_b_rmm_jobs
            SET status = $3,
                exit_code = $4,
                output = $5,
                error = $6,
                result = $7::jsonb,
                started_at = COALESCE(started_at, NOW()),
                finished_at = NOW()
          WHERE id::text = $1 AND agent_id = $2 AND status IN ('sent', 'lost')
          RETURNING *`,
        [
          req.params.jobId,
          req.agent.id,
          status,
          Number.isInteger(body.exitCode) ? body.exitCode : null,
          output,
          body.error ? cleanText(body.error, 2000) : null,
          result ? JSON.stringify(result) : null,
        ],
      );
      if (!updated.rows.length) return res.status(409).json({ error: "Job not running", code: "JOB_NOT_RUNNING" });
      const job = updated.rows[0];

      if (status === "succeeded" && KINDS_REFRESHING_INVENTORY.has(job.kind)) {
        await pool.query(
          `UPDATE v_b_rmm_agents
              SET config = (COALESCE(config, '{}'::jsonb) - 'syncNotBefore') || jsonb_build_object('syncRequestedAt', to_jsonb(NOW()::text))
            WHERE id = $1`,
          [req.agent.id],
        );
      }
      // Listing jobs are high-frequency and read-only, and so are the inventories Veritas
      // queues itself (Hyper-V): keep the activity log for actions.
      if (!["services.list", "processes.list", "software.search"].includes(job.kind) && job.created_by !== "system:virt") {
        const agent = await resolveAgentEquipmentLogTarget(req.agent.id);
        if (agent) {
          await logJob(
            agent,
            job,
            status === "succeeded"
              ? `RMM action succeeded — ${job.label}`
              : `RMM action failed — ${job.label}${job.error ? `: ${job.error}` : job.exit_code != null ? ` (exit ${job.exit_code})` : ""}`,
            { event: status, exitCode: job.exit_code, requestedBy: job.created_by_name },
          );
        }
      }
      res.json({ ok: true });
    } catch (err) {
      console.error("[rmm-jobs] result:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  });
}
