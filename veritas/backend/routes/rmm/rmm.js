import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { rmmEnrollRateLimit, rmmEnrollFailureLimit } from "../../middleware/rateLimit.js";
import { generateEnrollmentCode, hashEnrollmentCode, enrollmentTokenHashCandidates } from "../../utils/rmm/rmmEnrollmentCode.js";
import { generateRmmToken, hashRmmSecret, encryptRmmToken, mapEnrollmentTokenRow } from "../../utils/rmm/rmmCrypto.js";
import { fetchRmmSettings, fetchRmmSettingsForAgent, fetchGlobalRmmSettings, saveRmmSettings, listTokenRmmSettings, fetchTokenRmmOverrides, saveTokenRmmSettings, deleteTokenRmmSettings, mergeRmmSettings, isAgentOnline, effectiveOfflineThresholdMinutes, requestFullSyncForAgents } from "../../utils/rmm/rmmSettings.js";
import { assertCommunityRmmAgentLimit, sendCommunityLimitError } from "../../utils/platform/communityLimits.js";
import { enableMonitoringAlertsForEquipment } from "../../utils/equipment/equipmentInventoryScan.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { requirePro } from "../../middleware/edition.js";
import fs from "fs";
import { streamWindowsSetupMsi, streamWindowsAgentUpdateMsi, getWindowsInstallerFilenames, isAgentVersionOlderThan, getAgentPackage, getLatestAgentVersion, listAgentPackages, streamAgentPackage, normalizePlatform, normalizeArch, getUnixInstallScriptPath, AGENT_PLATFORMS, diagnoseChecksumMismatch } from "../../utils/rmm/rmmAgentPackage.js";
import { registerRmmJobRoutes, claimJobsForAgent } from "./rmmJobs.js";
import { tryAcquireFullSyncSlot, busyRetryAfterSeconds, postponeAgentSync, acknowledgeFullSync, cachedSettingsForAgent, invalidateRmmSettingsCache, syncDue, requestStaggeredFullSync, COMMAND_POLL_SECONDS } from "../../utils/rmm/rmmFleetSync.js";
import { mergeRmmInventoryData, readRmmInventoryMode } from "../../utils/rmm/rmmInventory.js";
import { fetchRmmMetricHistory, metricIdToName, recordRmmMetricsFromHeartbeat, resolveDimId, resolveMetricId, dimIdToDrive } from "../../utils/rmm/rmmMetrics.js";
import { estimateRmmMetricsStorage, fetchRmmMetricsStorageStats } from "../../utils/rmm/rmmMetricsStorage.js";
import { maybeLogRmmAgentVersionChange, logRmmHeartbeatActivity, logRmmAgentEquipmentActivity } from "../../utils/rmm/rmmEquipmentLog.js";
import { findUnlinkedManualEquipment, getAgentEquipmentFamily, normalizeEquipmentFamily } from "../../utils/rmm/rmmEquipmentMatch.js";
const router = express.Router();
/** Menu Administration → RMM · Agents (`admin_panel.rmm`) must unlock the same APIs as legacy `rmm.manage`. */
function requireAdmin(req, res, next) {
  return requireAnyPermission("rmm.manage", "admin_panel.rmm")(req, res, next);
}
function parseEnrollmentExpiresAt(value, {
  requireFuture = false
} = {}) {
  if (value === undefined) {
    return {
      provided: false
    };
  }
  if (value === null || value === "") {
    return {
      provided: true,
      value: null
    };
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return {
      provided: true,
      error: "invalid_expires_at"
    };
  }
  if (requireFuture && date.getTime() <= Date.now()) {
    return {
      provided: true,
      error: "expires_at_past"
    };
  }
  return {
    provided: true,
    value: date.toISOString()
  };
}
function enrollmentExpiresAtError(code) {
  if (code === "expires_at_past") {
    return "Expiration must be in the future";
  }
  return "Invalid expiresAt";
}
async function resolveRmmActor(req) {
  const userId = req.user?.id || req.user?.user_id || null;
  if (!userId) {
    return {
      userId: null,
      userName: req.user?.name || req.user?.username || req.user?.email || "Unknown user"
    };
  }
  try {
    const userResult = await pool.query(`SELECT email, username FROM v_b_users WHERE id::text = $1`, [String(userId)]);
    if (userResult.rows.length > 0) {
      const user = userResult.rows[0];
      return {
        userId,
        userName: user.email || user.username || "Unknown user"
      };
    }
  } catch {}
  return {
    userId,
    userName: req.user?.name || req.user?.username || req.user?.email || "Unknown user"
  };
}
async function resolveAgentEquipmentLogTarget(agentId) {
  const result = await pool.query(
    `SELECT a.id, a.agent_version, a.status, a.client_id, a.ordinateur_id, a.serveur_id, a.hostname, a.machine_id,
            a.platform, a.os_arch,
            COALESCE(NULLIF(o.name, ''), NULLIF(o.data->>'nom', ''), NULLIF(o.data->>'name', ''), a.hostname, a.machine_id) AS equipment_name
     FROM v_b_rmm_agents a
     LEFT JOIN v_b_clients_m_ordinateurs o ON o.id = a.ordinateur_id
     WHERE a.id = $1 AND a.status = 'active'
     LIMIT 1`,
    [agentId]
  );
  return result.rows[0] || null;
}
/** Platform / arch of an agent row (rows enrolled before 1.1.0 are Windows). */
function agentPlatform(agent) {
  return normalizePlatform(agent?.platform);
}
function agentArch(agent) {
  return normalizeArch(agent?.os_arch, agent?.platform);
}
function latestVersionForAgent(agent) {
  return getLatestAgentVersion(agentPlatform(agent), agentArch(agent));
}
/** Server-log explanation of an agent's "Package checksum mismatch" (see diagnoseChecksumMismatch). */
const CHECKSUM_MISMATCH_CAUSES = {
  "stale-hash": "the agent received the published file but was given another hash (manifest.json from another build); the server now announces the file's own hash, retry the update",
  "altered-download": "the published file and its hash agree, the bytes changed on the way: a proxy, firewall or antivirus on that machine's network alters the download",
  "package-changed": "the published package was replaced since that attempt, retry the update"
};
function latestPackageForAgent(agent) {
  try {
    return getAgentPackage(agentPlatform(agent), agentArch(agent));
  } catch {
    return null;
  }
}
async function verifyAgentAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Agent not authenticated"
    });
  }
  const secret = authHeader.slice(7).trim();
  if (!secret) {
    return res.status(401).json({
      error: "Agent not authenticated"
    });
  }
  try {
    const result = await pool.query(`SELECT * FROM v_b_rmm_agents
       WHERE secret_hash = $1 AND status = 'active'
       LIMIT 1`, [hashRmmSecret(secret)]);
    if (!result.rows.length) {
      return res.status(401).json({
        error: "Invalid or revoked agent"
      });
    }
    req.agent = result.rows[0];
    next();
  } catch (err) {
    console.error("[rmm] verifyAgentAuth:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
}
/**
 * Validates an enrollment token: short code (`ABCD-EFGH-JKLM`, case/dash-insensitive) or legacy
 * hex token. Unknown/expired/revoked codes count as failed attempts for the caller's IP; once
 * the limit is reached every attempt is refused (429) until the window ends.
 */
async function validateEnrollmentToken(token, req = null) {
  const retryAfter = req ? rmmEnrollFailureLimit.isBlocked(req) : 0;
  if (retryAfter) {
    return {
      status: 429,
      retryAfter,
      error: "Too many invalid enrollment codes. Please try again later."
    };
  }
  const invalid = () => {
    if (req) rmmEnrollFailureLimit.fail(req);
    return {
      error: "Enrollment token invalid or expired"
    };
  };
  const hashes = enrollmentTokenHashCandidates(token);
  if (!hashes.length) return invalid();
  const result = await pool.query(`SELECT t.*, c.name AS client_name
     FROM v_b_rmm_enrollment_tokens t
     JOIN v_b_clients c ON c.id = t.client_id
     WHERE t.token_hash = ANY($1::text[])
       AND t.revoked_at IS NULL
       AND (t.expires_at IS NULL OR t.expires_at > NOW())
     LIMIT 1`, [hashes]);
  const row = result.rows[0];
  if (!row) return invalid();
  if (row.max_uses != null && row.uses_count >= row.max_uses) {
    return {
      error: "Enrollment token exhausted"
    };
  }
  return {
    token: row
  };
}
function sendEnrollmentValidationError(res, validation, status = 400) {
  if (validation.retryAfter) res.setHeader("Retry-After", String(validation.retryAfter));
  return res.status(validation.status || status).json({
    error: validation.error,
    ...(validation.status === 429 ? { code: "RATE_LIMITED" } : {})
  });
}
async function upsertRmmEquipment(agent, inventory = {}, meta = {}) {
  const family = getAgentEquipmentFamily(agent);
  if (family === "serveurs") {
    return upsertServeur(agent, inventory, meta);
  }
  return upsertOrdinateur(agent, inventory, meta);
}
async function upsertOrdinateur(agent, inventory = {}, meta = {}) {
  const settings = await fetchRmmSettingsForAgent(agent);
  const netbios = inventory.hostname || meta.hostname || agent.hostname || inventory.computerName || agent.machine_id;
  let existingRow = null;
  let linkMatchType = null;
  if (agent.ordinateur_id) {
    const byId = await pool.query(`SELECT id, name, data FROM v_b_clients_m_ordinateurs
       WHERE id = $1 AND client_id = $2
       LIMIT 1`, [agent.ordinateur_id, agent.client_id]);
    existingRow = byId.rows[0] || null;
  }
  if (!existingRow) {
    const byAgent = await pool.query(`SELECT id, name, data FROM v_b_clients_m_ordinateurs
       WHERE agent_id = $1
       LIMIT 1`, [agent.id]);
    existingRow = byAgent.rows[0] || null;
  }
  if (!existingRow) {
    const byKey = await pool.query(`SELECT id, name, data FROM v_b_clients_m_ordinateurs
       WHERE client_id = $1 AND item_key = $2
       LIMIT 1`, [agent.client_id, agent.machine_id]);
    existingRow = byKey.rows[0] || null;
  }
  if (!existingRow) {
    const manualMatch = await findUnlinkedManualEquipment(pool, {
      clientId: agent.client_id,
      table: "v_b_clients_m_ordinateurs",
      inventory,
      meta: {
        ...meta,
        hostname: netbios
      }
    });
    if (manualMatch) {
      existingRow = manualMatch;
      linkMatchType = manualMatch.matchType || "manual";
    }
  }
  const previousDataRaw = existingRow?.data || {};
  let previousData = previousDataRaw;
  if (previousData && typeof previousData === "string") {
    try {
      previousData = JSON.parse(previousData);
    } catch {
      previousData = {};
    }
  }
  if (!previousData || typeof previousData !== "object") {
    previousData = {};
  }
  const veritasName = String(previousData.nom || existingRow?.name || netbios || "").trim() || netbios;
  const data = mergeRmmInventoryData(previousData, inventory, {
    hostname: netbios,
    machineId: agent.machine_id,
    agentId: agent.id,
    agentVersion: meta.agentVersion || inventory.agentVersion || null
  }, settings.collectors || {});
  data.nom = data.nom || veritasName;
  // The equipment page picks scripts / shells / package managers from it.
  if (agent.platform) data.platform = agent.platform;
  if (agent.os_arch) data.arch = agent.os_arch;
  if (linkMatchType) {
    data.rmmLinkMatch = linkMatchType;
  }
  let ordinateurId;
  if (existingRow) {
    const result = await pool.query(`UPDATE v_b_clients_m_ordinateurs
       SET item_key = $1,
           name = $2,
           data = $3,
           agent_id = $4,
           is_active = true,
           updated_at = NOW()
       WHERE id = $5
       RETURNING id`, [agent.machine_id, veritasName, data, agent.id, existingRow.id]);
    ordinateurId = result.rows[0]?.id;
  } else {
    const result = await pool.query(`INSERT INTO v_b_clients_m_ordinateurs (client_id, item_key, name, data, agent_id, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id`, [agent.client_id, agent.machine_id, veritasName, data, agent.id]);
    ordinateurId = result.rows[0]?.id;
  }
  if (ordinateurId) {
    await pool.query(`UPDATE v_b_rmm_agents SET ordinateur_id = $1, updated_at = NOW() WHERE id = $2`, [ordinateurId, agent.id]);
  }
  return {
    id: ordinateurId,
    veritasName,
    netbios,
    equipmentFamily: "ordinateurs",
    linkMatchType
  };
}
async function upsertServeur(agent, inventory = {}, meta = {}) {
  const settings = await fetchRmmSettingsForAgent(agent);
  const netbios = inventory.hostname || meta.hostname || agent.hostname || inventory.computerName || agent.machine_id;
  let existingRow = null;
  let linkMatchType = null;
  if (agent.serveur_id) {
    const byId = await pool.query(`SELECT id, name, data FROM v_b_clients_m_servers
       WHERE id = $1 AND client_id = $2
       LIMIT 1`, [agent.serveur_id, agent.client_id]);
    existingRow = byId.rows[0] || null;
  }
  if (!existingRow) {
    const byAgent = await pool.query(`SELECT id, name, data FROM v_b_clients_m_servers
       WHERE agent_id = $1
       LIMIT 1`, [agent.id]);
    existingRow = byAgent.rows[0] || null;
  }
  if (!existingRow) {
    const byKey = await pool.query(`SELECT id, name, data FROM v_b_clients_m_servers
       WHERE client_id = $1 AND item_key = $2
       LIMIT 1`, [agent.client_id, agent.machine_id]);
    existingRow = byKey.rows[0] || null;
  }
  if (!existingRow) {
    const manualMatch = await findUnlinkedManualEquipment(pool, {
      clientId: agent.client_id,
      table: "v_b_clients_m_servers",
      inventory,
      meta: {
        ...meta,
        hostname: netbios
      }
    });
    if (manualMatch) {
      existingRow = manualMatch;
      linkMatchType = manualMatch.matchType || "manual";
    }
  }
  const previousDataRaw = existingRow?.data || {};
  let previousData = previousDataRaw;
  if (previousData && typeof previousData === "string") {
    try {
      previousData = JSON.parse(previousData);
    } catch {
      previousData = {};
    }
  }
  if (!previousData || typeof previousData !== "object") {
    previousData = {};
  }
  const veritasName = String(previousData.nom || existingRow?.name || netbios || "").trim() || netbios;
  const data = mergeRmmInventoryData(previousData, inventory, {
    hostname: netbios,
    machineId: agent.machine_id,
    agentId: agent.id,
    agentVersion: meta.agentVersion || inventory.agentVersion || null
  }, settings.collectors || {});
  data.nom = data.nom || veritasName;
  // The equipment page picks scripts / shells / package managers from it.
  if (agent.platform) data.platform = agent.platform;
  if (agent.os_arch) data.arch = agent.os_arch;
  if (linkMatchType) {
    data.rmmLinkMatch = linkMatchType;
  }
  let serveurId;
  if (existingRow) {
    const result = await pool.query(`UPDATE v_b_clients_m_servers
       SET item_key = $1,
           name = $2,
           data = $3,
           agent_id = $4,
           is_active = true,
           updated_at = NOW()
       WHERE id = $5
       RETURNING id`, [agent.machine_id, veritasName, data, agent.id, existingRow.id]);
    serveurId = result.rows[0]?.id;
  } else {
    const result = await pool.query(`INSERT INTO v_b_clients_m_servers (client_id, item_key, name, data, agent_id, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id`, [agent.client_id, agent.machine_id, veritasName, data, agent.id]);
    serveurId = result.rows[0]?.id;
  }
  if (serveurId) {
    await pool.query(`UPDATE v_b_rmm_agents SET serveur_id = $1, updated_at = NOW() WHERE id = $2`, [serveurId, agent.id]);
  }
  return {
    id: serveurId,
    veritasName,
    netbios,
    equipmentFamily: "serveurs",
    linkMatchType
  };
}
/** Preview enrollment token: connectivity + company stats (does not consume uses). */
router.post("/enroll/preview", rmmEnrollRateLimit, async (req, res) => {
  try {
    const enrollmentToken = String(req.body?.enrollmentToken || "").trim();
    if (!enrollmentToken) {
      return res.status(400).json({
        error: "enrollmentToken required"
      });
    }
    const validation = await validateEnrollmentToken(enrollmentToken, req);
    if (validation.error) {
      return sendEnrollmentValidationError(res, validation);
    }
    const {
      token
    } = validation;
    const clientId = token.client_id;
    const [agents, workstations, servers] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'active')::int AS active,
           COUNT(*) FILTER (WHERE status = 'revoked')::int AS revoked
         FROM v_b_rmm_agents WHERE client_id = $1`,
        [clientId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM v_b_clients_m_ordinateurs WHERE client_id = $1`,
        [clientId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM v_b_clients_m_servers WHERE client_id = $1`,
        [clientId]
      )
    ]);
    const agentStats = agents.rows[0] || {};
    const usesRemaining =
      token.max_uses == null ? null : Math.max(0, Number(token.max_uses) - Number(token.uses_count || 0));
    return res.json({
      ok: true,
      clientId: clientId == null ? null : String(clientId),
      clientName: token.client_name || null,
      tokenLabel: token.label || null,
      maxUses: token.max_uses ?? null,
      usesCount: token.uses_count ?? 0,
      usesRemaining,
      agentsTotal: agentStats.total ?? 0,
      agentsActive: agentStats.active ?? 0,
      agentsRevoked: agentStats.revoked ?? 0,
      workstationsTotal: workstations.rows[0]?.total ?? 0,
      serversTotal: servers.rows[0]?.total ?? 0,
      devicesTotal: (workstations.rows[0]?.total ?? 0) + (servers.rows[0]?.total ?? 0)
    });
  } catch (err) {
    console.error("[rmm] enroll/preview:", err.message);
    return res.status(500).json({
      error: "Error during enrollment preview",
      detail: process.env.NODE_ENV === "production" ? undefined : err.message
    });
  }
});
router.post("/enroll", rmmEnrollRateLimit, async (req, res) => {
  try {
    const {
      enrollmentToken,
      machineId,
      hostname,
      agentVersion,
      equipmentFamily: rawFamily,
      platform: rawPlatform,
      arch: rawArch
    } = req.body || {};
    const platform = normalizePlatform(rawPlatform);
    const osArch = normalizeArch(rawArch, platform);
    if (!enrollmentToken || !machineId) {
      return res.status(400).json({
        error: "enrollmentToken et machineId required"
      });
    }
    const equipmentFamily = normalizeEquipmentFamily(rawFamily);
    const validation = await validateEnrollmentToken(enrollmentToken, req);
    if (validation.error) {
      return sendEnrollmentValidationError(res, validation);
    }
    const {
      token
    } = validation;
    const settings = await fetchRmmSettings({
      enrollmentTokenId: token.id
    });
    const agentSecret = generateRmmToken(32);
    const secretHash = hashRmmSecret(agentSecret);
    const existing = await pool.query(`SELECT id, client_id, status, agent_version, enrollment_token_id FROM v_b_rmm_agents WHERE machine_id = $1 LIMIT 1`, [String(machineId)]);
    // A code only enrolls machines for its own client: re-enrolling a machine known under
    // another client (or revoked by an administrator) would hand that agent, its queued
    // jobs and its equipment record to whoever holds any valid code.
    const known = existing.rows[0];
    const otherClient = known?.client_id != null && String(known.client_id) !== String(token.client_id ?? "");
    if (known && (otherClient || known.status === "revoked")) {
      return res.status(409).json({
        error: known.status === "revoked" ? "This machine was revoked. An administrator must reactivate or delete it first." : "This machine is already enrolled for another client. An administrator must delete it first.",
        code: "RMM_MACHINE_ALREADY_ENROLLED"
      });
    }
    let agentRow;
    // Request an immediate full sync after enroll so chassis / serial / software land ASAP.
    const familyConfig = JSON.stringify({
      equipmentFamily,
      syncRequestedAt: new Date().toISOString()
    });
    if (existing.rows.length) {
      const updated = await pool.query(`UPDATE v_b_rmm_agents
         SET client_id = $1,
             enrollment_token_id = $2,
             hostname = $3,
             secret_hash = $4,
             agent_version = $5,
             status = 'active',
             last_seen_at = NOW(),
             config = COALESCE(config, '{}'::jsonb) || $6::jsonb,
             platform = $8,
             os_arch = $9,
             updated_at = NOW()
         WHERE machine_id = $7
         RETURNING *`, [token.client_id, token.id, hostname || null, secretHash, agentVersion || null, familyConfig, String(machineId), platform, osArch]);
      agentRow = updated.rows[0];
    } else {
      await assertCommunityRmmAgentLimit(1);
      const inserted = await pool.query(`INSERT INTO v_b_rmm_agents (client_id, enrollment_token_id, machine_id, hostname, secret_hash, agent_version, last_seen_at, config, platform, os_arch)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7::jsonb, $8, $9)
         RETURNING *`, [token.client_id, token.id, String(machineId), hostname || null, secretHash, agentVersion || null, familyConfig, platform, osArch]);
      agentRow = inserted.rows[0];
    }
    const equipmentName = hostname || agentRow.hostname || agentRow.machine_id;
    const upsertResult = await upsertRmmEquipment(agentRow, {
      hostname
    }, {
      agentVersion
    });
    // Count a use only once enrollment succeeded, and not when the same machine re-enrolls
    // with the same token (revoked secret, reinstall): failed attempts used to exhaust tokens.
    const sameMachineSameToken = existing.rows.length && String(existing.rows[0].enrollment_token_id || "") === String(token.id);
    if (!sameMachineSameToken) {
      await pool.query(`UPDATE v_b_rmm_enrollment_tokens SET uses_count = uses_count + 1 WHERE id = $1`, [token.id]);
    }
    const equipmentId = upsertResult?.id || null;
    try {
      await maybeLogRmmAgentVersionChange(pool, {
        clientId: agentRow.client_id,
        equipmentName: upsertResult?.veritasName || equipmentName,
        equipmentId: equipmentId,
        previousVersion: existing.rows.length ? existing.rows[0]?.agent_version : null,
        newVersion: agentVersion,
        event: existing.rows.length ? "re_enroll" : "install",
        source: "enroll",
        hostname: equipmentName,
        machineId: agentRow.machine_id,
        equipmentFamily: upsertResult?.equipmentFamily || equipmentFamily,
        linkMatchType: upsertResult?.linkMatchType || null
      });
    } catch (logErr) {
      console.error("[rmm] enroll log:", logErr.message);
    }
    try {
      if (settings.alertsEnabledOnEnroll !== false && equipmentId) {
        await enableMonitoringAlertsForEquipment({
          clientId: agentRow.client_id,
          equipmentId,
          equipmentFamily: upsertResult?.equipmentFamily || equipmentFamily,
          equipmentName: upsertResult?.veritasName || equipmentName
        });
      }
    } catch (alertErr) {
      console.error("[rmm] enroll alerts enable:", alertErr.message);
    }
    const enrollPackage = latestPackageForAgent(agentRow);
    res.status(201).json({
      agentId: agentRow.id,
      clientId: agentRow.client_id,
      agentSecret,
      equipmentFamily: upsertResult?.equipmentFamily || equipmentFamily,
      equipmentId,
      linkMatchType: upsertResult?.linkMatchType || null,
      config: {
        heartbeatIntervalMinutes: settings.heartbeatIntervalMinutes,
        collectors: settings.collectors,
        equipmentFamily: upsertResult?.equipmentFamily || equipmentFamily,
        latestAgentVersion: enrollPackage?.version || null,
        latestPackageSha256: enrollPackage?.sha256 || null,
        commandPollSeconds: COMMAND_POLL_SECONDS,
        updatesScanIntervalHours: settings.updatesScanIntervalHours,
        autoUpdateEnabled: settings.autoUpdateEnabled !== false
      }
    });
  } catch (err) {
    if (err?.code?.startsWith("COMMUNITY_")) {
      return sendCommunityLimitError(res, err);
    }
    console.error("[rmm] enroll:", err.message);
    res.status(500).json({
      error: "Error during enrollment"
    });
  }
});
router.get("/agent/commands", verifyAgentAuth, async (req, res) => {
  try {
    const agent = req.agent;
    const config = agent?.config || {};
    const syncRequestedAt = config.syncRequestedAt || null;
    const updateRequestedAt = config.updateRequestedAt || null;
    const heartbeatRequestedAt = config.heartbeatRequestedAt || null;
    // Polled every ~20 s per agent: write last_seen at most once a minute.
    pool.query(`UPDATE v_b_rmm_agents
       SET last_seen_at = NOW()
       WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '60 seconds')`, [agent.id]).catch(err => {
      console.error("[rmm] command poll last_seen:", err.message);
    });
    const settings = await cachedSettingsForAgent(agent);
    const pkg = latestPackageForAgent(agent);
    const latest = pkg?.version || null;
    const updateNeeded = Boolean(latest) && isAgentVersionOlderThan(agent?.agent_version || null, latest);
    const forceUpdateRequested = Boolean(updateRequestedAt) && updateNeeded;
    let jobs = [];
    try {
      jobs = await claimJobsForAgent(agent);
    } catch (jobErr) {
      console.error("[rmm] claim jobs:", jobErr.message);
    }
    res.json({
      jobs,
      fullSyncRequested: syncDue(config),
      syncRequestedAt,
      forceUpdateRequested,
      updateRequestedAt,
      immediateHeartbeatRequested: Boolean(heartbeatRequestedAt) || forceUpdateRequested,
      heartbeatRequestedAt,
      latestAgentVersion: latest,
      latestPackageSha256: pkg?.sha256 || null,
      heartbeatIntervalMinutes: settings.heartbeatIntervalMinutes,
      commandPollSeconds: COMMAND_POLL_SECONDS
    });
  } catch (err) {
    console.error("[rmm] agent commands:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/heartbeat", verifyAgentAuth, async (req, res) => {
  let releaseSlot = null;
  try {
    const agent = req.agent;
    const {
      inventory,
      agentVersion,
      hostname,
      platform: rawPlatform,
      arch: rawArch,
      syncRequestedAt: echoedSyncRequestedAt,
      updateStatus
    } = req.body || {};
    const inventoryMode = readRmmInventoryMode(inventory);
    const acceptedFullSync = inventoryMode === "full";

    // Full inventories are heavy (software, services, updates…): a few at a time per backend.
    if (acceptedFullSync) {
      releaseSlot = tryAcquireFullSyncSlot();
      if (!releaseSlot) {
        const retryAfter = busyRetryAfterSeconds();
        await postponeAgentSync(agent.id, retryAfter).catch(() => {});
        res.setHeader("Retry-After", String(retryAfter));
        return res.status(503).json({
          error: "Server busy with other inventories, retry later",
          code: "RMM_FULL_SYNC_BUSY",
          retryAfterSeconds: retryAfter
        });
      }
    }

    const settings = await cachedSettingsForAgent(agent);
    const previousVersion = agent.agent_version;
    const resolvedHostname = inventory?.hostname || hostname || agent.hostname || agent.machine_id;
    const platformHint = rawPlatform || inventory?.platform || null;
    const archHint = rawArch || inventory?.arch || null;
    const reportedPlatform = platformHint ? normalizePlatform(platformHint) : null;
    const reportedArch = archHint ? normalizeArch(archHint, reportedPlatform || agent.platform) : null;
    await pool.query(`UPDATE v_b_rmm_agents
       SET last_seen_at = NOW(),
           agent_version = COALESCE($1, agent_version),
           hostname = COALESCE($2, hostname),
           platform = COALESCE($4, platform),
           os_arch = COALESCE($5, os_arch),
           updated_at = NOW()
       WHERE id = $3`, [agentVersion || null, hostname || null, agent.id, reportedPlatform, reportedArch]);
    if (reportedPlatform) agent.platform = reportedPlatform;
    if (reportedArch) agent.os_arch = reportedArch;
    let equipmentId = agent.ordinateur_id || agent.serveur_id || null;
    let logEquipmentName = resolvedHostname;
    const syncRequested = Boolean(agent.config?.syncRequestedAt);
    const updateRequested = Boolean(agent.config?.updateRequestedAt);
    const heartbeatRequested = Boolean(agent.config?.heartbeatRequestedAt);
    if (inventory && typeof inventory === "object") {
      const upsertResult = await upsertRmmEquipment(agent, inventory, {
        agentVersion
      });
      equipmentId = upsertResult?.id || equipmentId;
      logEquipmentName = upsertResult?.veritasName || resolvedHostname;
      try {
        await logRmmHeartbeatActivity(pool, {
          clientId: agent.client_id,
          equipmentName: logEquipmentName,
          equipmentId: equipmentId,
          inventory,
          agentVersion: agentVersion || previousVersion,
          hostname: resolvedHostname,
          machineId: agent.machine_id,
          syncRequested
        });
      } catch (logErr) {
        console.error("[rmm] heartbeat activity log:", logErr.message);
      }
      try {
        await maybeLogRmmAgentVersionChange(pool, {
          clientId: agent.client_id,
          equipmentName: logEquipmentName,
          equipmentId: equipmentId,
          previousVersion,
          newVersion: agentVersion || previousVersion,
          event: "update",
          source: "heartbeat",
          hostname: resolvedHostname,
          machineId: agent.machine_id
        });
      } catch (logErr) {
        console.error("[rmm] heartbeat log:", logErr.message);
      }
      try {
        await recordRmmMetricsFromHeartbeat(agent, inventory, settings);
      } catch (metricsErr) {
        console.error("[rmm] metrics:", metricsErr.message);
      }
      if (acceptedFullSync) {
        await acknowledgeFullSync(agent.id, {
          echoedRequestAt: echoedSyncRequestedAt || null,
          collectedAt: inventory.collectedAt || null
        });
      }
    }
    // Any successful heartbeat clears an explicit wake request.
    if (heartbeatRequested) {
      await pool.query(`UPDATE v_b_rmm_agents
         SET config = COALESCE(config, '{}'::jsonb) - 'heartbeatRequestedAt',
             updated_at = NOW()
         WHERE id = $1 AND (config ? 'heartbeatRequestedAt')`, [agent.id]);
    }

    const pkg = latestPackageForAgent(agent);
    const latest = pkg?.version || null;
    const runningVersion = agentVersion || previousVersion;
    const updateNeeded = Boolean(latest) && isAgentVersionOlderThan(runningVersion, latest);
    if (updateRequested && !updateNeeded) {
      await pool.query(`UPDATE v_b_rmm_agents
         SET config = COALESCE(config, '{}'::jsonb) - 'updateRequestedAt' - 'updateDeliveredAt' - 'heartbeatRequestedAt' - 'updateProgress',
             updated_at = NOW()
         WHERE id = $1 AND (config ? 'updateRequestedAt')`, [agent.id]);
    }

    // Outcome of the agent's last self-update (sent until we acknowledge it).
    let updateStatusAck = false;
    let stopForcing = false;
    if (updateStatus && typeof updateStatus === "object" && updateStatus.state) {
      const status = {
        state: String(updateStatus.state).slice(0, 20),
        fromVersion: updateStatus.fromVersion ? String(updateStatus.fromVersion).slice(0, 40) : null,
        targetVersion: updateStatus.targetVersion ? String(updateStatus.targetVersion).slice(0, 40) : null,
        error: updateStatus.error ? String(updateStatus.error).slice(0, 1500) : null,
        at: updateStatus.at ? String(updateStatus.at).slice(0, 40) : new Date().toISOString(),
        receivedAt: new Date().toISOString()
      };
      // A failed update stops the console "force" flag: the admin decides whether to retry.
      stopForcing = status.state === "failed";
      const mismatch = status.state === "failed" ? diagnoseChecksumMismatch(status.error, pkg) : null;
      if (mismatch) {
        console.warn(`[rmm] ${resolvedHostname}: update to ${status.targetVersion || "?"} refused (checksum) — ${CHECKSUM_MISMATCH_CAUSES[mismatch]}`);
      }
      await pool.query(`UPDATE v_b_rmm_agents
         SET config = (CASE WHEN $3::boolean
                            THEN COALESCE(config, '{}'::jsonb) - 'updateRequestedAt' - 'updateDeliveredAt'
                            ELSE COALESCE(config, '{}'::jsonb) END)
                      - 'updateProgress'
                      || jsonb_build_object('updateStatus', $2::jsonb),
             updated_at = NOW()
         WHERE id = $1`, [agent.id, JSON.stringify(status), stopForcing]);
      updateStatusAck = true;
      if (status.state === "failed" || status.state === "succeeded") {
        try {
          await logRmmAgentEquipmentActivity(pool, {
            clientId: agent.client_id,
            equipmentName: logEquipmentName,
            equipmentId: equipmentId,
            action: status.state === "failed"
              ? `RMM agent update failed — ${status.targetVersion || "?"}: ${status.error || "unknown error"}`
              : `RMM agent updated — ${status.fromVersion || "?"} → ${status.targetVersion || runningVersion || "?"}`,
            userId: null,
            userName: "RMM agent",
            details: {
              kind: status.state === "failed" ? "rmm_agent_update_failed" : "rmm_agent_update_succeeded",
              event: status.state,
              source: "agent",
              previousVersion: status.fromVersion,
              newVersion: status.targetVersion,
              error: status.error,
              hostname: resolvedHostname,
              machineId: agent.machine_id
            }
          });
        } catch (logErr) {
          console.error("[rmm] update status log:", logErr.message);
        }
      }
    }

    const pendingConfig = {
      ...(agent.config || {})
    };
    if (acceptedFullSync) {
      delete pendingConfig.syncRequestedAt;
    }
    const fullSyncRequested = !acceptedFullSync && syncDue(pendingConfig);
    const forceUpdateRequested = updateRequested && updateNeeded && !stopForcing;
    // First time the order reaches the agent: the console shows it as "received, installing".
    if (forceUpdateRequested && !agent.config?.updateDeliveredAt) {
      await pool.query(`UPDATE v_b_rmm_agents
         SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('updateDeliveredAt', to_jsonb(NOW()::text))
         WHERE id = $1 AND (config ? 'updateRequestedAt')`, [agent.id]);
    }
    res.json({
      ok: true,
      updateStatusAck,
      config: {
        heartbeatIntervalMinutes: settings.heartbeatIntervalMinutes,
        commandPollSeconds: COMMAND_POLL_SECONDS,
        collectors: settings.collectors,
        fullSyncRequested,
        syncRequestedAt: fullSyncRequested ? pendingConfig.syncRequestedAt : null,
        immediateHeartbeatRequested: false,
        latestAgentVersion: latest,
        latestPackageSha256: pkg?.sha256 || null,
        updateAvailable: updateNeeded,
        forceUpdateRequested,
        updateRequestedAt: forceUpdateRequested ? agent.config?.updateRequestedAt || null : null,
        updatesScanIntervalHours: settings.updatesScanIntervalHours,
        // Force auto-update for this cycle when an admin pushed an update.
        autoUpdateEnabled: settings.autoUpdateEnabled !== false || forceUpdateRequested
      }
    });
  } catch (err) {
    console.error("[rmm] heartbeat:", err.message);
    if (!res.headersSent) {
      res.status(500).json({
        error: "Error heartbeat"
      });
    }
  } finally {
    if (releaseSlot) releaseSlot();
  }
});
router.get("/settings", verifyJWT, requireAdmin, async (_req, res) => {
  try {
    const settings = await fetchGlobalRmmSettings();
    res.json(settings);
  } catch (err) {
    console.error("[rmm] get settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.put("/settings", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const payload = {
      ...(req.body || {})
    };
    if (isCommunity() && payload.collectors) {
      delete payload.collectors;
    }
    const before = await fetchGlobalRmmSettings();
    const settings = await saveRmmSettings(payload);
    invalidateRmmSettingsCache();
    // Only a collector change needs fresh full inventories (staggered across the fleet).
    const collectorsChanged = JSON.stringify(before?.collectors || {}) !== JSON.stringify(settings?.collectors || {});
    if (collectorsChanged) {
      try {
        await requestFullSyncForAgents(null);
      } catch (syncErr) {
        console.error("[rmm] settings sync flag:", syncErr.message);
      }
    }
    res.json(settings);
  } catch (err) {
    console.error("[rmm] put settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/settings/metrics-storage", verifyJWT, requireAdmin, async (_req, res) => {
  try {
    const [stats, global] = await Promise.all([fetchRmmMetricsStorageStats(), fetchGlobalRmmSettings()]);
    const estimate = estimateRmmMetricsStorage({
      agentCount: stats.activeAgents || stats.agentCountWithData,
      retentionDays: global.metrics?.retentionDays,
      collectors: global.collectors,
      avgDisksPerAgent: stats.avgDisksPerAgent
    });
    res.json({
      stats,
      estimate,
      settings: {
        metrics: global.metrics,
        collectors: global.collectors
      }
    });
  } catch (err) {
    console.error("[rmm] metrics storage:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/settings/tokens", verifyJWT, requireAdmin, requirePro, async (_req, res) => {
  try {
    const items = await listTokenRmmSettings();
    res.json(items);
  } catch (err) {
    console.error("[rmm] list token settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/settings/tokens/:tokenId", verifyJWT, requireAdmin, requirePro, async (req, res) => {
  try {
    const tokenId = String(req.params.tokenId || "").trim();
    if (!tokenId) return res.status(400).json({
      error: "Invalid tokenId"
    });
    const tokenCheck = await pool.query(`SELECT t.id, t.client_id, t.label, c.name AS client_name
       FROM v_b_rmm_enrollment_tokens t
       JOIN v_b_clients c ON c.id = t.client_id
       WHERE t.id = $1
       LIMIT 1`, [tokenId]);
    if (!tokenCheck.rows.length) {
      return res.status(404).json({
        error: "Token not found"
      });
    }
    const tokenRow = tokenCheck.rows[0];
    const global = await fetchGlobalRmmSettings();
    const overrides = await fetchTokenRmmOverrides(tokenId);
    const effective = mergeRmmSettings(global, overrides, "token");
    res.json({
      enrollmentTokenId: tokenId,
      clientId: tokenRow.client_id,
      clientName: tokenRow.client_name,
      tokenLabel: tokenRow.label,
      global,
      overrides,
      effective,
      hasCustomConfig: Boolean(overrides && Object.keys(overrides).length > 0)
    });
  } catch (err) {
    console.error("[rmm] get token settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.put("/settings/tokens/:tokenId", verifyJWT, requireAdmin, requirePro, async (req, res) => {
  try {
    const tokenId = String(req.params.tokenId || "").trim();
    if (!tokenId) return res.status(400).json({
      error: "Invalid tokenId"
    });
    const tokenCheck = await pool.query(`SELECT id, client_id, label FROM v_b_rmm_enrollment_tokens WHERE id = $1 LIMIT 1`, [tokenId]);
    if (!tokenCheck.rows.length) {
      return res.status(404).json({
        error: "Token not found"
      });
    }
    const {
      overrides,
      useCustom
    } = req.body || {};
    if (useCustom === false) {
      await deleteTokenRmmSettings(tokenId);
    } else {
      await saveTokenRmmSettings(tokenId, overrides || {}, req.user?.id || null);
    }
    try {
      await requestFullSyncForAgents({
        tokenId
      });
    } catch (syncErr) {
      console.error("[rmm] token settings sync flag:", syncErr.message);
    }
    const global = await fetchGlobalRmmSettings();
    const savedOverrides = await fetchTokenRmmOverrides(tokenId);
    res.json({
      enrollmentTokenId: tokenId,
      clientId: tokenCheck.rows[0].client_id,
      tokenLabel: tokenCheck.rows[0].label,
      global,
      overrides: savedOverrides,
      effective: mergeRmmSettings(global, savedOverrides, "token"),
      hasCustomConfig: Boolean(savedOverrides && Object.keys(savedOverrides).length > 0)
    });
  } catch (err) {
    console.error("[rmm] put token settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.delete("/settings/tokens/:tokenId", verifyJWT, requireAdmin, requirePro, async (req, res) => {
  try {
    const tokenId = String(req.params.tokenId || "").trim();
    if (!tokenId) return res.status(400).json({
      error: "Invalid tokenId"
    });
    await deleteTokenRmmSettings(tokenId);
    try {
      await requestFullSyncForAgents({
        tokenId
      });
    } catch (syncErr) {
      console.error("[rmm] token settings delete sync flag:", syncErr.message);
    }
    res.json({
      success: true
    });
  } catch (err) {
    console.error("[rmm] delete token settings:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
// Legacy client-settings routes — gone (token model).
function goneClientSettings(_req, res) {
  res.status(410).json({
    error: "RMM client settings replaced by token settings. Use /rmm/settings/tokens."
  });
}
router.all("/settings/clients", verifyJWT, requireAdmin, goneClientSettings);
router.all("/settings/clients/:clientId", verifyJWT, requireAdmin, goneClientSettings);
router.get("/enrollment-tokens", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const {
      clientId,
      status = "active"
    } = req.query;
    const params = [];
    let where = status === "revoked" ? "WHERE t.revoked_at IS NOT NULL" : "WHERE t.revoked_at IS NULL";
    if (clientId) {
      params.push(clientId);
      where += ` AND t.client_id = $${params.length}`;
    }
    const orderBy = status === "revoked" ? "ORDER BY t.revoked_at DESC NULLS LAST" : "ORDER BY t.created_at DESC";
    const result = await pool.query(`SELECT t.id, t.client_id, t.label, t.expires_at, t.max_uses, t.uses_count,
              t.created_at, t.revoked_at, t.token_encrypted, c.name AS client_name
       FROM v_b_rmm_enrollment_tokens t
       JOIN v_b_clients c ON c.id = t.client_id
       ${where}
       ${orderBy}`, params);
    res.json(result.rows.map(mapEnrollmentTokenRow));
  } catch (err) {
    console.error("[rmm] list tokens:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/enrollment-tokens", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const {
      clientId,
      label,
      expiresAt,
      maxUses
    } = req.body || {};
    if (!clientId) {
      return res.status(400).json({
        error: "clientId required"
      });
    }
    const expires = parseEnrollmentExpiresAt(expiresAt ?? null, {
      requireFuture: true
    });
    if (expires.error) {
      return res.status(400).json({
        error: enrollmentExpiresAtError(expires.error)
      });
    }
    // Short code typed by hand on each machine (`ABCD-EFGH-JKLM`); legacy hex tokens stay valid.
    const plainToken = generateEnrollmentCode();
    const tokenHash = hashEnrollmentCode(plainToken);
    const tokenEncrypted = encryptRmmToken(plainToken);
    const result = await pool.query(`INSERT INTO v_b_rmm_enrollment_tokens (client_id, token_hash, token_encrypted, label, expires_at, max_uses, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, client_id, label, expires_at, max_uses, uses_count, created_at, token_encrypted`, [clientId, tokenHash, tokenEncrypted, label || null, expires.value, maxUses ?? null, req.user?.id || null]);
    res.status(201).json({
      ...mapEnrollmentTokenRow(result.rows[0]),
      token: plainToken
    });
  } catch (err) {
    console.error("[rmm] create token:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.patch("/enrollment-tokens/:id", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const {
      label,
      expiresAt
    } = req.body || {};
    const updates = [];
    const params = [];
    if (label !== undefined) {
      params.push(String(label || "").trim() || null);
      updates.push(`label = $${params.length}`);
    }
    if (expiresAt !== undefined) {
      const expires = parseEnrollmentExpiresAt(expiresAt);
      if (expires.error) {
        return res.status(400).json({
          error: enrollmentExpiresAtError(expires.error)
        });
      }
      params.push(expires.value);
      updates.push(`expires_at = $${params.length}`);
    }
    if (!updates.length) {
      return res.status(400).json({
        error: "No fields to update"
      });
    }
    params.push(req.params.id);
    const result = await pool.query(`UPDATE v_b_rmm_enrollment_tokens
       SET ${updates.join(", ")}
       WHERE id = $${params.length} AND revoked_at IS NULL
       RETURNING id, client_id, label, expires_at, max_uses, uses_count, created_at, revoked_at, token_encrypted`, params);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Token not found or already revoked"
      });
    }
    res.json(mapEnrollmentTokenRow(result.rows[0]));
  } catch (err) {
    console.error("[rmm] update token:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/enrollment-tokens/:id/restore", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`UPDATE v_b_rmm_enrollment_tokens
       SET revoked_at = NULL
       WHERE id = $1 AND revoked_at IS NOT NULL
       RETURNING id`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Tokin not found or already active"
      });
    }
    res.json({
      success: true
    });
  } catch (err) {
    console.error("[rmm] restore token:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.delete("/enrollment-tokens/:id/permanent", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`DELETE FROM v_b_rmm_enrollment_tokens
       WHERE id = $1 AND revoked_at IS NOT NULL
       RETURNING id`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Tokin not found or not in the trash"
      });
    }
    res.json({
      success: true
    });
  } catch (err) {
    console.error("[rmm] delete token permanently:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.delete("/enrollment-tokens/:id", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`UPDATE v_b_rmm_enrollment_tokens
       SET revoked_at = NOW()
       WHERE id = $1 AND revoked_at IS NULL
       RETURNING id`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Tokin not found or already revoked"
      });
    }
    res.json({
      success: true
    });
  } catch (err) {
    console.error("[rmm] revoke token:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/agents", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const {
      clientId
    } = req.query;
    const params = [];
    let where = "WHERE a.status = 'active'";
    if (clientId) {
      params.push(clientId);
      where += ` AND a.client_id = $${params.length}`;
    }
    const result = await pool.query(`SELECT a.id, a.client_id, a.enrollment_token_id, a.machine_id, a.hostname, a.status,
              a.agent_version, a.last_seen_at, a.created_at, a.updated_at, a.config, a.platform, a.os_arch,
              c.name AS client_name,
              t.label AS enrollment_token_label
       FROM v_b_rmm_agents a
       JOIN v_b_clients c ON c.id = a.client_id
       LEFT JOIN v_b_rmm_enrollment_tokens t ON t.id = a.enrollment_token_id
       ${where}
       ORDER BY a.last_seen_at DESC NULLS LAST`, params);
    const settingsCache = new Map();
    const agents = [];
    for (const row of result.rows) {
      const cacheKey = row.enrollment_token_id || "__global__";
      let settings = settingsCache.get(cacheKey);
      if (!settings) {
        settings = await fetchRmmSettings({
          enrollmentTokenId: row.enrollment_token_id || null
        });
        settingsCache.set(cacheKey, settings);
      }
      const offlineMinutes = effectiveOfflineThresholdMinutes(
        settings.heartbeatIntervalMinutes,
        settings.offlineThresholdMinutes
      );
      agents.push({
        ...row,
        online: isAgentOnline(row.last_seen_at, offlineMinutes),
        platform: agentPlatform(row),
        os_arch: agentArch(row),
        sync_requested_at: row.config?.syncRequestedAt || null,
        sync_not_before: row.config?.syncNotBefore || null,
        last_full_sync_at: row.config?.lastFullSyncAt || null,
        update_requested_at: row.config?.updateRequestedAt || null,
        update_status: row.config?.updateStatus || null,
        update_delivered_at: row.config?.updateDeliveredAt || null,
        update_progress: row.config?.updateProgress || null,
        equipment_family: getAgentEquipmentFamily(row),
        latest_agent_version: latestVersionForAgent(row),
        settings_scope: settings.scope || "global",
        heartbeat_interval_minutes: settings.heartbeatIntervalMinutes,
        offline_threshold_minutes: settings.offlineThresholdMinutes,
        offline_threshold_effective_minutes: offlineMinutes,
        auto_update_enabled: settings.autoUpdateEnabled !== false
      });
    }
    res.json(agents);
  } catch (err) {
    console.error("[rmm] list agents:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/agents/:id/metrics/history", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const metricId = resolveMetricId(req.query.metric || "disk_used_pct");
    if (!metricId) {
      return res.status(400).json({
        error: "Invalid metric"
      });
    }
    const dimId = resolveDimId(req.query.dim);
    const days = req.query.days;
    const agentCheck = await pool.query(`SELECT id FROM v_b_rmm_agents WHERE id = $1 AND status = 'active' LIMIT 1`, [req.params.id]);
    if (!agentCheck.rows.length) {
      return res.status(404).json({
        error: "Agent not found"
      });
    }
    const points = await fetchRmmMetricHistory(agentCheck.rows[0].id, {
      metricId,
      dimId,
      days
    });
    res.json({
      agentId: agentCheck.rows[0].id,
      metric: metricIdToName(metricId),
      dim: dimId ? dimIdToDrive(dimId) : null,
      dimId,
      days: Math.min(730, Math.max(1, Number.parseInt(String(days), 10) || 90)),
      points
    });
  } catch (err) {
    console.error("[rmm] metrics history:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/agents/:id/request-sync", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const agent = await resolveAgentEquipmentLogTarget(req.params.id);
    if (!agent) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const result = await pool.query(`UPDATE v_b_rmm_agents
       SET config = (COALESCE(config, '{}'::jsonb) - 'syncNotBefore') || jsonb_build_object('syncRequestedAt', to_jsonb(NOW()::text)),
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, config`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const syncRequestedAt = result.rows[0].config?.syncRequestedAt || new Date().toISOString();
    try {
      const actor = await resolveRmmActor(req);
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent.client_id,
        equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
        equipmentId: agent.ordinateur_id || null,
        action: "Full RMM sync requested",
        userId: actor.userId,
        userName: actor.userName,
        details: {
          kind: "rmm_sync_request",
          event: "request",
          source: "console",
          hostname: agent.hostname || null,
          machineId: agent.machine_id || null,
          requestedAt: syncRequestedAt
        }
      });
    } catch (logErr) {
      console.error("[rmm] request-sync log:", logErr.message);
    }
    res.json({
      ok: true,
      sync_requested_at: syncRequestedAt
    });
  } catch (err) {
    console.error("[rmm] request-sync:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/agents/:id/request-heartbeat", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const agent = await resolveAgentEquipmentLogTarget(req.params.id);
    if (!agent) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const result = await pool.query(`UPDATE v_b_rmm_agents
       SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('heartbeatRequestedAt', to_jsonb(NOW()::text)),
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, config`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const heartbeatRequestedAt = result.rows[0].config?.heartbeatRequestedAt || new Date().toISOString();
    try {
      const actor = await resolveRmmActor(req);
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent.client_id,
        equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
        equipmentId: agent.ordinateur_id || null,
        action: "RMM heartbeat requested",
        userId: actor.userId,
        userName: actor.userName,
        details: {
          kind: "rmm_heartbeat_request",
          event: "request",
          source: "console",
          hostname: agent.hostname || null,
          machineId: agent.machine_id || null,
          requestedAt: heartbeatRequestedAt
        }
      });
    } catch (logErr) {
      console.error("[rmm] request-heartbeat log:", logErr.message);
    }
    res.json({
      ok: true,
      heartbeat_requested_at: heartbeatRequestedAt
    });
  } catch (err) {
    console.error("[rmm] request-heartbeat:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/agents/:id/request-update", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const agent = await resolveAgentEquipmentLogTarget(req.params.id);
    if (!agent) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const agentVersion = agent.agent_version || null;
    const pkg = latestPackageForAgent(agent);
    if (!pkg) {
      return res.status(404).json({
        error: `No ${agentPlatform(agent)} agent package published on this server`,
        code: "PACKAGE_UNAVAILABLE",
        platform: agentPlatform(agent)
      });
    }
    const latestVersion = pkg.version;
    if (!isAgentVersionOlderThan(agentVersion, latestVersion)) {
      return res.status(409).json({
        error: "Agent already on latest version",
        code: "ALREADY_UP_TO_DATE",
        agent_version: agentVersion,
        latest_agent_version: latestVersion
      });
    }
    const result = await pool.query(`UPDATE v_b_rmm_agents
       SET config = (COALESCE(config, '{}'::jsonb) - 'updateStatus' - 'updateDeliveredAt' - 'updateProgress') || jsonb_build_object(
             'updateRequestedAt', to_jsonb(NOW()::text),
             'heartbeatRequestedAt', to_jsonb(NOW()::text)
           ),
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, config, agent_version`, [req.params.id]);
    const updateRequestedAt = result.rows[0].config?.updateRequestedAt || new Date().toISOString();
    try {
      const actor = await resolveRmmActor(req);
      const previous = agentVersion || "—";
      const next = latestVersion;
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent.client_id,
        equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
        equipmentId: agent.ordinateur_id || null,
        action: `RMM agent update requested — ${previous} → ${next}`,
        userId: actor.userId,
        userName: actor.userName,
        details: {
          kind: "rmm_agent_update_request",
          event: "request",
          source: "console",
          previousVersion: agentVersion,
          newVersion: latestVersion,
          hostname: agent.hostname || null,
          machineId: agent.machine_id || null,
          requestedAt: updateRequestedAt
        }
      });
    } catch (logErr) {
      console.error("[rmm] request-update log:", logErr.message);
    }
    res.json({
      ok: true,
      update_requested_at: updateRequestedAt,
      agent_version: result.rows[0].agent_version || agentVersion,
      latest_agent_version: latestVersion
    });
  } catch (err) {
    console.error("[rmm] request-update:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/agents/:id/cancel-update", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const agent = await resolveAgentEquipmentLogTarget(req.params.id);
    if (!agent) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const result = await pool.query(`UPDATE v_b_rmm_agents
       SET config = COALESCE(config, '{}'::jsonb) - 'updateRequestedAt' - 'updateDeliveredAt' - 'updateProgress',
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, config`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    try {
      const actor = await resolveRmmActor(req);
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent.client_id,
        equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
        equipmentId: agent.ordinateur_id || null,
        action: "RMM agent update cancelled",
        userId: actor.userId,
        userName: actor.userName,
        details: {
          kind: "rmm_agent_update_cancel",
          event: "cancel",
          source: "console",
          previousVersion: agent.agent_version || null,
          newVersion: latestVersionForAgent(agent),
          hostname: agent.hostname || null,
          machineId: agent.machine_id || null
        }
      });
    } catch (logErr) {
      console.error("[rmm] cancel-update log:", logErr.message);
    }
    res.json({
      ok: true,
      update_requested_at: null
    });
  } catch (err) {
    console.error("[rmm] cancel-update:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.post("/agents/:id/cancel-sync", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const agent = await resolveAgentEquipmentLogTarget(req.params.id);
    const result = await pool.query(`UPDATE v_b_rmm_agents
       SET config = COALESCE(config, '{}'::jsonb) - 'syncRequestedAt',
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING id, config, ordinateur_id, client_id, hostname, machine_id`, [req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Agent not found or inactive"
      });
    }
    const ordinateurId = result.rows[0].ordinateur_id;
    if (ordinateurId) {
      await pool.query(`UPDATE v_b_clients_m_ordinateurs
         SET data = COALESCE(data, '{}'::jsonb)
           - 'syncRequestedAt'
           - 'sync_requested_at'
           - 'Sync_requested_at'
           - 'SyncRequestedAt',
             updated_at = NOW()
         WHERE id = $1`, [ordinateurId]);
    }
    try {
      const actor = await resolveRmmActor(req);
      const row = result.rows[0];
      await logRmmAgentEquipmentActivity(pool, {
        clientId: agent?.client_id || row.client_id,
        equipmentName: agent?.equipment_name || row.hostname || row.machine_id,
        equipmentId: ordinateurId || agent?.ordinateur_id || null,
        action: "Full RMM sync cancelled",
        userId: actor.userId,
        userName: actor.userName,
        details: {
          kind: "rmm_sync_cancel",
          event: "cancel",
          source: "console",
          hostname: row.hostname || agent?.hostname || null,
          machineId: row.machine_id || agent?.machine_id || null
        }
      });
    } catch (logErr) {
      console.error("[rmm] cancel-sync log:", logErr.message);
    }
    res.json({
      ok: true,
      sync_requested_at: null
    });
  } catch (err) {
    console.error("[rmm] cancel-sync:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.patch("/agents/:id", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const {
      status
    } = req.body || {};
    if (!["active", "revoked"].includes(status)) {
      return res.status(400).json({
        error: "status invalid (active|revoked)"
      });
    }
    if (status === "active") {
      const existing = await pool.query(`SELECT status FROM v_b_rmm_agents WHERE id = $1 LIMIT 1`, [req.params.id]);
      if (existing.rows[0]?.status !== "active") {
        await assertCommunityRmmAgentLimit(1);
      }
    }
    const result = await pool.query(`UPDATE v_b_rmm_agents SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [status, req.params.id]);
    if (!result.rows.length) {
      return res.status(404).json({
        error: "Agent not found"
      });
    }
    if (status === "revoked") {
      await pool.query(`UPDATE v_b_clients_m_ordinateurs
         SET is_active = false, agent_id = NULL, updated_at = NOW()
         WHERE agent_id = $1`, [req.params.id]);
      await pool.query(`UPDATE v_b_clients_m_servers
         SET agent_id = NULL, updated_at = NOW()
         WHERE agent_id = $1`, [req.params.id]);
      await pool.query(`UPDATE v_b_rmm_agents
         SET ordinateur_id = NULL, serveur_id = NULL, updated_at = NOW()
         WHERE id = $1`, [req.params.id]);
    }
    res.json(result.rows[0]);
  } catch (err) {
    if (err?.code?.startsWith("COMMUNITY_")) {
      return sendCommunityLimitError(res, err);
    }
    console.error("[rmm] patch agent:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/agent/installer-info", verifyJWT, requireAdmin, (_req, res) => {
  try {
    const names = getWindowsInstallerFilenames();
    const packages = listAgentPackages();
    const windows = packages.find(p => p.platform === "windows") || null;
    const available = Boolean(windows);
    res.json({
      version: windows?.version || null,
      filenames: names,
      msiAvailable: available,
      canBuild: !available && process.platform === "win32",
      format: "msi",
      packages,
      installScriptAvailable: Boolean(getUnixInstallScriptPath())
    });
  } catch (err) {
    console.error("[rmm] installer-info:", err.message);
    res.status(500).json({
      error: "Server error"
    });
  }
});
router.get("/agent/download/windows", verifyJWT, requireAdmin, (_req, res) => {
  res.status(410).json({
    error: "CMD installer removed — use /rmm/agent/download/windows/msi"
  });
});
router.get("/agent/download/windows/zip", verifyJWT, requireAdmin, (_req, res) => {
  res.status(410).json({
    error: "ZIP installer removed — use /rmm/agent/download/windows/msi"
  });
});
router.get("/agent/download/windows/msi", verifyJWT, requireAdmin, (req, res) => {
  try {
    streamWindowsSetupMsi(res);
  } catch (err) {
    if (!res.headersSent) {
      const status = err.message?.includes("unavailable") || err.message?.includes("WiX") || err.message?.includes("not found") ? 404 : 500;
      console.error("[rmm] download windows msi:", err.message);
      return res.status(status).json({
        error: err.message || "Error during download"
      });
    }
    res.end();
  }
});
router.get("/agent/update/windows/msi", verifyAgentAuth, (req, res) => {
  try {
    streamWindowsAgentUpdateMsi(res);
  } catch (err) {
    if (!res.headersSent) {
      const status = err.message?.includes("unavailable") || err.message?.includes("not found") ? 404 : 500;
      console.error("[rmm] agent self-update msi:", err.message);
      return res.status(status).json({
        error: err.message || "Error during download"
      });
    }
    res.end();
  }
});
registerRmmJobRoutes(router, {
  verifyJWT,
  verifyAgentAuth,
  resolveAgentEquipmentLogTarget,
  resolveRmmActor
});

// ---------- Fleet actions (one request for many agents) ----------

const BULK_ACTIONS = new Set(["sync", "update", "heartbeat", "cancel-sync", "cancel-update"]);
const BULK_LOG_LIMIT = 200;

/**
 * POST /rmm/agents/bulk-action
 * { action: "sync"|"update"|"heartbeat"|"cancel-sync"|"cancel-update",
 *   agentIds?: string[], clientId?: number, all?: boolean }
 * Syncs are staggered server-side; updates only target agents that are behind
 * the package published for their own platform.
 */
router.post("/agents/bulk-action", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const { action, agentIds, clientId, all } = req.body || {};
    if (!BULK_ACTIONS.has(action)) {
      return res.status(400).json({ error: "Invalid action", code: "INVALID_ACTION" });
    }
    let where;
    let params;
    if (Array.isArray(agentIds) && agentIds.length) {
      const ids = [...new Set(agentIds.map(id => String(id)).filter(Boolean))].slice(0, 10000);
      where = "a.id::text = ANY($1::text[])";
      params = [ids];
    } else if (clientId != null && clientId !== "") {
      where = "a.client_id = $1";
      params = [clientId];
    } else if (all === true) {
      where = "TRUE";
      params = [];
    } else {
      return res.status(400).json({ error: "agentIds, clientId or all required", code: "NO_TARGET" });
    }

    const actor = await resolveRmmActor(req);
    let result;
    if (action === "sync") {
      const r = await requestStaggeredFullSync(where, params);
      result = { ok: r.count, skipped: 0, unavailable: 0, spreadSeconds: r.spreadSeconds, ids: r.ids };
    } else if (action === "heartbeat") {
      const r = await pool.query(`UPDATE v_b_rmm_agents a
         SET config = COALESCE(a.config, '{}'::jsonb) || jsonb_build_object('heartbeatRequestedAt', to_jsonb(NOW()::text)),
             updated_at = NOW()
         WHERE a.status = 'active' AND (${where})
         RETURNING a.id`, params);
      result = { ok: r.rowCount || 0, skipped: 0, unavailable: 0, ids: r.rows.map(row => row.id) };
    } else if (action === "cancel-sync" || action === "cancel-update") {
      const keys = action === "cancel-sync" ? ["syncRequestedAt", "syncNotBefore"] : ["updateRequestedAt", "updateDeliveredAt", "updateProgress"];
      const r = await pool.query(`UPDATE v_b_rmm_agents a
         SET config = COALESCE(a.config, '{}'::jsonb) - $${params.length + 1}::text[],
             updated_at = NOW()
         WHERE a.status = 'active' AND (${where})
         RETURNING a.id`, [...params, keys]);
      result = { ok: r.rowCount || 0, skipped: 0, unavailable: 0, ids: r.rows.map(row => row.id) };
    } else {
      // update: decide per agent against its own platform package.
      const candidates = await pool.query(`SELECT a.id, a.agent_version, a.platform, a.os_arch
         FROM v_b_rmm_agents a
         WHERE a.status = 'active' AND (${where})`, params);
      const toUpdate = [];
      let skipped = 0;
      let unavailable = 0;
      for (const row of candidates.rows) {
        const pkg = latestPackageForAgent(row);
        if (!pkg) {
          unavailable += 1;
          continue;
        }
        if (!isAgentVersionOlderThan(row.agent_version, pkg.version)) {
          skipped += 1;
          continue;
        }
        toUpdate.push(String(row.id));
      }
      let ids = [];
      if (toUpdate.length) {
        const r = await pool.query(`UPDATE v_b_rmm_agents
           SET config = (COALESCE(config, '{}'::jsonb) - 'updateStatus' - 'updateDeliveredAt' - 'updateProgress') || jsonb_build_object(
                 'updateRequestedAt', to_jsonb(NOW()::text),
                 'heartbeatRequestedAt', to_jsonb(NOW()::text)
               ),
               updated_at = NOW()
           WHERE status = 'active' AND id::text = ANY($1::text[])
           RETURNING id`, [toUpdate]);
        ids = r.rows.map(row => row.id);
      }
      result = { ok: ids.length, skipped, unavailable, ids };
    }

    // Activity log on each equipment (bounded, in the background).
    const logIds = result.ids.slice(0, BULK_LOG_LIMIT);
    if (logIds.length) {
      const labels = {
        sync: ["Full RMM sync requested", "rmm_sync_request"],
        update: ["RMM agent update requested", "rmm_agent_update_request"],
        heartbeat: ["RMM heartbeat requested", "rmm_heartbeat_request"],
        "cancel-sync": ["Full RMM sync cancelled", "rmm_sync_cancel"],
        "cancel-update": ["RMM agent update cancelled", "rmm_agent_update_cancel"]
      };
      const [label, kind] = labels[action];
      (async () => {
        for (const id of logIds) {
          try {
            const agent = await resolveAgentEquipmentLogTarget(id);
            if (!agent) continue;
            await logRmmAgentEquipmentActivity(pool, {
              clientId: agent.client_id,
              equipmentName: agent.equipment_name || agent.hostname || agent.machine_id,
              equipmentId: agent.ordinateur_id || agent.serveur_id || null,
              action: action === "update" ? `${label} — ${agent.agent_version || "—"} → ${latestVersionForAgent(agent) || "?"}` : label,
              userId: actor.userId,
              userName: actor.userName,
              details: {
                kind,
                event: action.startsWith("cancel") ? "cancel" : "request",
                source: "console-bulk",
                hostname: agent.hostname || null,
                machineId: agent.machine_id || null
              }
            });
          } catch (logErr) {
            console.error("[rmm] bulk-action log:", logErr.message);
          }
        }
      })();
    }

    res.json({
      ok: true,
      action,
      requested: result.ok,
      skipped: result.skipped,
      unavailable: result.unavailable,
      spreadSeconds: result.spreadSeconds ?? 0,
      agentIds: result.ids
    });
  } catch (err) {
    console.error("[rmm] bulk-action:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- Packages: Linux / macOS installer, downloads, self-update ----------

function sendPackageError(res, err, label) {
  if (res.headersSent) return res.end();
  const status = err?.status || (/(unavailable|not found)/i.test(err?.message || "") ? 404 : 500);
  if (status >= 500) console.error(`[rmm] ${label}:`, err?.message);
  return res.status(status).json({ error: err?.message || "Error during download" });
}

/** Public: the shell installer itself holds no secret (the token is passed by the admin). */
router.get("/agent/install.sh", rmmEnrollRateLimit, (_req, res) => {
  const scriptPath = getUnixInstallScriptPath();
  if (!scriptPath) {
    return res.status(404).type("text/plain").send("echo 'Veritas: install.sh unavailable on this server' >&2; exit 1\n");
  }
  res.setHeader("Content-Type", "text/x-shellscript; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.send(fs.readFileSync(scriptPath, "utf8").replace(/\r\n/g, "\n"));
});

/** Install-time download, authorised by a valid enrollment token (header, never in the URL). */
router.get("/agent/package/:platform/:arch", rmmEnrollRateLimit, async (req, res) => {
  try {
    const token = String(req.headers["x-veritas-enrollment-token"] || "").trim();
    const validation = await validateEnrollmentToken(token, req);
    if (validation.error) {
      return sendEnrollmentValidationError(res, validation, 401);
    }
    const platform = normalizePlatform(req.params.platform);
    if (platform === "windows" && String(req.params.platform).toLowerCase() !== "windows") {
      return res.status(400).json({ error: "Unknown platform" });
    }
    const pkg = getAgentPackage(platform, normalizeArch(req.params.arch, platform));
    if (!pkg) {
      return res.status(404).json({ error: `No ${platform}/${req.params.arch} agent package published on this server` });
    }
    streamAgentPackage(res, pkg);
  } catch (err) {
    sendPackageError(res, err, "agent package");
  }
});

/** Admin download (Administration → RMM → Deployment). */
router.get("/agent/download/:platform/:arch", verifyJWT, requireAdmin, (req, res) => {
  try {
    const platform = normalizePlatform(req.params.platform);
    if (!AGENT_PLATFORMS.includes(String(req.params.platform).toLowerCase())) {
      return res.status(400).json({ error: "Unknown platform" });
    }
    streamAgentPackage(res, getAgentPackage(platform, normalizeArch(req.params.arch, platform)));
  } catch (err) {
    sendPackageError(res, err, "agent download");
  }
});

/** Agent self-update for its own platform/arch (agents ≥ 1.1.0). */
router.get("/agent/update/:platform/:arch", verifyAgentAuth, (req, res) => {
  try {
    const platform = normalizePlatform(req.params.platform);
    const pkg = getAgentPackage(platform, normalizeArch(req.params.arch, platform));
    streamAgentPackage(res, pkg, { forAgentUpdate: true });
  } catch (err) {
    sendPackageError(res, err, "agent self-update");
  }
});

const UPDATE_PROGRESS_STAGES = new Set(["downloading", "verifying", "installing", "restarting"]);

/**
 * POST /rmm/agent/update-progress — live stage of a self-update, sent by the agent
 * between receiving the order and restarting (agents ≥ 1.2.1).
 * { stage: "downloading"|"verifying"|"installing"|"restarting", percent?, targetVersion?, message? }
 * The final outcome still comes with the next heartbeat (updateStatus).
 */
router.post("/agent/update-progress", verifyAgentAuth, async (req, res) => {
  try {
    const stage = String(req.body?.stage || "").toLowerCase();
    if (!UPDATE_PROGRESS_STAGES.has(stage)) {
      return res.status(400).json({ error: "Invalid stage", code: "INVALID_STAGE" });
    }
    const rawPercent = Number(req.body?.percent);
    const progress = {
      stage,
      percent: Number.isFinite(rawPercent) ? Math.max(0, Math.min(100, Math.round(rawPercent))) : null,
      targetVersion: req.body?.targetVersion ? String(req.body.targetVersion).slice(0, 40) : null,
      message: req.body?.message ? String(req.body.message).slice(0, 300) : null,
      at: new Date().toISOString()
    };
    await pool.query(`UPDATE v_b_rmm_agents
       SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('updateProgress', $2::jsonb),
           last_seen_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`, [req.agent.id, JSON.stringify(progress)]);
    res.json({ ok: true });
  } catch (err) {
    console.error("[rmm] update-progress:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
