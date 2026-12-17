/**
 * Campagnes de déploiement de la double authentification (Microsoft 365).
 *
 * Cycle de vie : préparation (cadrage + diagnostic) → lancement (instantané de départ)
 * → suivi (relevés quotidiens, relances) → clôture (instantané final + bilan) → rapport.
 */
import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission, requireAnyPermission } from "../../middleware/permissions.js";
import { requirePro } from "../../middleware/edition.js";
import { dispatchNotificationEvent } from "../../services/notifications/notificationDispatcher.js";
import { sendMail } from "../../utils/mail/sendMail.js";
import { CampaignCaptureError } from "../../services/integrations/mfaCampaignCapture.js";
import {
  EXCLUSION_REASONS,
  buildInsights,
  compareUsers,
  evaluateObjectives,
  isV3Snapshot,
  levelTransitions,
  mergeConfig,
  normalizeClosing,
  normalizeConfig,
  normalizeDurationHours,
  normalizeExternalCommunication,
  parseSnapshotData,
  summarizePosture,
  summarizeSnapshotRow,
} from "../../services/integrations/mfaCampaignModel.js";
import {
  actorFromRequest,
  campaignConfig,
  loadCampaign,
  loadEvents,
  loadListSummaries,
  loadPoints,
  loadSnapshots,
  logCampaignEvent,
  promoteCurrentSnapshot,
  recordCampaignCapture,
} from "../../services/integrations/mfaCampaignService.js";

const router = express.Router();
const CAN_VIEW = requireAnyPermission("campaigns.view", "cybersecurite.view", "clients.view");
const CAN_MANAGE = requirePermission("clients_detail.campaigns");
const CAMPAIGN_TYPE = "microsoft_security";
const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const MAX_RECIPIENTS = 300;
const MANUAL_EVENT_TYPES = new Set(["note", "report_published", "report_sent"]);

const DEFAULT_STEPS = {
  fr: [
    ["diagnostic", "Diagnostic initial et cadrage"],
    ["breakGlass", "Comptes d'urgence et exclusions"],
    ["communication", "Annonce aux utilisateurs"],
    ["enrollment", "Accompagnement à l'enregistrement"],
    ["reminder", "Relance des comptes restants"],
    ["enforcement", "Activation de l'obligation"],
    ["report", "Bilan et rapport"],
  ],
  en: [
    ["diagnostic", "Initial assessment and scoping"],
    ["breakGlass", "Emergency accounts and exclusions"],
    ["communication", "Announcement to users"],
    ["enrollment", "Registration support"],
    ["reminder", "Follow-up with remaining accounts"],
    ["enforcement", "Turn on enforcement"],
    ["report", "Review and report"],
  ],
};

// Ce routeur est monté sur /api/clients : il ne traite que ses propres chemins.
function isCampaignApiPath(pathname) {
  const path = String(pathname || "").split("?")[0];
  if (path === "/all-campaigns") return true;
  const segments = path.split("/").filter(Boolean);
  if (segments[0] === "campaigns") return true;
  return segments.length >= 2 && segments[1] === "campaigns";
}
router.use((req, res, next) => (isCampaignApiPath(req.path) ? next() : next("router")));
router.use(verifyJWT, requirePro);

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function sendError(res, status, code, message) {
  return res.status(status).json({ error: message || code, code });
}

function parseDate(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function parseTimestamp(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeAssignedUserIds(raw) {
  let ids = [];
  if (Array.isArray(raw)) ids = raw;
  else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      ids = Array.isArray(parsed) ? parsed : [raw.trim()];
    } catch {
      ids = [raw.trim()];
    }
  }
  return [...new Set(ids.map((id) => String(id || "").trim()).filter(Boolean))];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function captureErrorResponse(res, err) {
  if (err instanceof CampaignCaptureError) {
    const status = err.code === "no_credentials" ? 409 : 502;
    return sendError(res, status, `capture_${err.code}`, err.message);
  }
  console.error("[mfa-campaign] capture failed:", err);
  return sendError(res, 500, "capture_failed", "Capture failed");
}

function notifyCampaign(req, campaign) {
  dispatchNotificationEvent({
    source: "cyber",
    element: "campaign_updated",
    enterpriseId: String(campaign.client_id || ""),
    user: req.user,
    context: { campaign, entreprise: { id: String(campaign.client_id || "") } },
  }).catch(() => {});
}

/** Charge la campagne de `:campaignId` dans req.campaign (404 sinon). */
async function withCampaign(req, res, next) {
  try {
    const campaign = await loadCampaign(req.params.campaignId);
    if (!campaign) return sendError(res, 404, "not_found", "Campaign not found");
    req.campaign = campaign;
    next();
  } catch (err) {
    next(err);
  }
}

function serializeCampaign(campaign) {
  return {
    id: campaign.id,
    client_id: campaign.client_id,
    client_name: campaign.client_name || null,
    name: campaign.name,
    description: campaign.description || "",
    type: campaign.type,
    status: campaign.status,
    start_date: campaign.start_date,
    end_date: campaign.end_date,
    created_at: campaign.created_at,
    updated_at: campaign.updated_at,
    created_by: campaign.created_by,
    launched_at: campaign.launched_at || null,
    finished_at: campaign.finished_at || null,
    last_capture_at: campaign.last_capture_at || null,
    tenant_id: campaign.tenant_id || null,
    azure_credential_id: campaign.azure_credential_id || null,
    config: campaignConfig(campaign),
    closing: normalizeClosing(campaign.closing),
  };
}

async function loadSteps(campaignId) {
  const result = await pool.query(
    `SELECT * FROM v_b_clients_c_campaign_steps WHERE campaign_id = $1
      ORDER BY order_index ASC NULLS LAST, created_at ASC`,
    [campaignId],
  );
  const allIds = [
    ...new Set(result.rows.flatMap((row) => normalizeAssignedUserIds(row.assigned_user_ids))),
  ];
  const users = allIds.length
    ? (
        await pool.query(
          `SELECT id, username, email FROM v_b_users WHERE id::text = ANY($1::text[])`,
          [allIds],
        )
      ).rows
    : [];
  const byId = new Map(users.map((user) => [String(user.id), user]));
  return result.rows.map((row) => {
    const ids = normalizeAssignedUserIds(row.assigned_user_ids);
    return {
      id: row.id,
      name: row.name,
      kind: row.kind || null,
      notes: row.notes || "",
      completed: Boolean(row.completed),
      order_index: row.order_index,
      start_at: row.start_at || null,
      end_at: row.end_at || null,
      due_date: row.due_date || null,
      duration_hours: row.duration_hours != null ? Number(row.duration_hours) : null,
      updated_at: row.updated_at,
      assignees: ids.map((id) => {
        const user = byId.get(id);
        return { id, label: user?.username || user?.email || id, email: user?.email || null };
      }),
    };
  });
}

async function buildDetail(campaign) {
  const config = campaignConfig(campaign);
  const [snapshots, points, steps, events] = await Promise.all([
    loadSnapshots(campaign.id),
    loadPoints(campaign.id),
    loadSteps(campaign.id),
    loadEvents(campaign.id),
  ]);
  const summaries = {
    start: summarizeSnapshotRow(snapshots.start, config),
    current: summarizeSnapshotRow(snapshots.current, config),
    end: summarizeSnapshotRow(snapshots.end, config),
  };
  const latestRow = snapshots.end || snapshots.current || snapshots.start || null;
  const latestData = parseSnapshotData(latestRow);
  const startData = parseSnapshotData(snapshots.start);
  const latestSummary = summaries.end || summaries.current || summaries.start;
  const comparison = isV3Snapshot(latestData) ? compareUsers(startData, latestData, config) : null;
  const objectives = latestSummary ? evaluateObjectives(latestSummary, config) : null;
  const posture = isV3Snapshot(latestData) ? latestData.posture : null;
  const startPosture = isV3Snapshot(startData) ? startData.posture : null;
  return {
    campaign: serializeCampaign(campaign),
    tenant: (isV3Snapshot(latestData) && latestData.tenant) || startData?.tenant || null,
    sources: isV3Snapshot(latestData) ? latestData.sources : null,
    summaries,
    objectives,
    comparison: comparison
      ? {
          hasStart: comparison.hasStart,
          totals: comparison.totals,
          transitions: comparison.hasStart ? levelTransitions(comparison.rows) : null,
        }
      : null,
    posture,
    postureSummary: summarizePosture(posture),
    startPostureSummary: summarizePosture(startPosture),
    insights: buildInsights({ summary: latestSummary, posture, config, objectives, comparison }),
    points,
    steps,
    events,
  };
}

async function setStatus(campaignId, status, extraSql = "", params = []) {
  const result = await pool.query(
    `UPDATE v_b_clients_c_campaign SET status = $2, updated_at = NOW()${extraSql}
      WHERE id = $1 RETURNING *`,
    [campaignId, status, ...params],
  );
  return result.rows[0];
}

async function respondWithDetail(res, campaignId, status = 200) {
  const campaign = await loadCampaign(campaignId);
  return res.status(status).json(await buildDetail(campaign));
}

// ---------------------------------------------------------------------------
// Listes et création
// ---------------------------------------------------------------------------

async function listCampaigns({ clientId = null, status = null } = {}) {
  const conditions = [];
  const params = [];
  if (clientId) {
    params.push(String(clientId));
    conditions.push(`c.client_id::text = $${params.length}`);
  }
  if (status) {
    params.push(String(status));
    conditions.push(`c.status = $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const result = await pool.query(
    `SELECT c.id, c.client_id, c.name, c.description, c.type, c.status, c.start_date, c.end_date,
            c.created_at, c.updated_at, c.created_by, c.tenant_id, c.azure_credential_id,
            c.objectif_adoption, c.global_progress, c.config, c.launched_at, c.finished_at,
            c.last_capture_at, cl.name AS client_name
       FROM v_b_clients_c_campaign c
       LEFT JOIN v_b_clients cl ON c.client_id::text = cl.id::text
       ${where}
      ORDER BY c.created_at DESC`,
    params,
  );
  const summaries = await loadListSummaries(result.rows.map((row) => row.id));
  return result.rows.map((row) => {
    const config = campaignConfig(row);
    const progress = summaries.get(row.id) || {};
    return {
      ...row,
      config: undefined,
      objective: config.objectives.usersRate,
      adminObjective: config.objectives.adminsRate,
      enforcementMode: config.enforcement.mode,
      progress: {
        start: progress.start || null,
        current: progress.end || progress.current || null,
      },
    };
  });
}

router.get("/all-campaigns", CAN_VIEW, async (req, res) => {
  try {
    res.json(await listCampaigns({ clientId: req.query.client_id, status: req.query.status }));
  } catch (error) {
    if (error.code === "42P01") return res.json([]);
    console.error("[mfa-campaign] list failed:", error);
    sendError(res, 500, "list_failed", "Error retrieving campaigns");
  }
});

router.get("/:id/campaigns", CAN_VIEW, async (req, res) => {
  try {
    res.json(await listCampaigns({ clientId: req.params.id, status: req.query.status }));
  } catch (error) {
    if (error.code === "42P01") return res.json([]);
    console.error("[mfa-campaign] client list failed:", error);
    sendError(res, 500, "list_failed", "Error retrieving campaigns");
  }
});

/** Identifiants Microsoft 365 du client à utiliser (tenant choisi ou premier configuré). */
async function resolveAzureBinding(clientId, { tenant_id, azure_credential_id } = {}) {
  const result = await pool.query(
    `SELECT id, tenant_id FROM v_b_clients_azure WHERE client_id::text = $1::text ORDER BY id ASC`,
    [clientId],
  );
  if (!result.rows.length) return { error: "no_credentials" };
  if (azure_credential_id != null && String(azure_credential_id).trim() !== "") {
    const match = result.rows.find((row) => String(row.id) === String(azure_credential_id));
    return match
      ? { tenant_id: match.tenant_id, azure_credential_id: match.id }
      : { error: "invalid_credential" };
  }
  if (tenant_id) {
    const match = result.rows.find((row) => String(row.tenant_id) === String(tenant_id));
    return match
      ? { tenant_id: match.tenant_id, azure_credential_id: match.id }
      : { error: "invalid_tenant" };
  }
  return { tenant_id: result.rows[0].tenant_id, azure_credential_id: result.rows[0].id };
}

router.post("/:id/campaigns", CAN_MANAGE, async (req, res) => {
  try {
    const clientId = String(req.params.id);
    const body = req.body || {};
    const name = String(body.name || "").trim();
    if (!name) return sendError(res, 400, "name_required", "Name is required");
    const clientExists = await pool.query(`SELECT id FROM v_b_clients WHERE id::text = $1`, [
      clientId,
    ]);
    if (!clientExists.rows.length) return sendError(res, 404, "client_not_found");
    const binding = await resolveAzureBinding(clientId, body);
    if (binding.error) return sendError(res, 400, binding.error);
    const config = normalizeConfig(body.config || {}, {
      legacyObjective: body.objectif_adoption,
    });
    const actor = actorFromRequest(req);
    const inserted = await pool.query(
      `INSERT INTO v_b_clients_c_campaign
         (client_id, name, type, status, start_date, end_date, global_progress, description,
          objectif_adoption, created_by, updated_by, provider, tenant_id, azure_credential_id, config)
       VALUES ($1, $2, $3, 'en_preparation', $4, $5, 0, $6, $7, $8, $8, 'microsoft', $9, $10, $11::jsonb)
       RETURNING id`,
      [
        clientId,
        name.slice(0, 255),
        CAMPAIGN_TYPE,
        parseDate(body.start_date) ?? null,
        parseDate(body.end_date) ?? null,
        String(body.description || "").slice(0, 4000),
        config.objectives.usersRate,
        actor.name || "—",
        binding.tenant_id,
        binding.azure_credential_id,
        JSON.stringify(config),
      ],
    );
    const campaignId = inserted.rows[0].id;
    const locale = String(body.locale || "fr").slice(0, 2) === "en" ? "en" : "fr";
    for (const [index, [kind, stepName]] of DEFAULT_STEPS[locale].entries()) {
      await pool.query(
        `INSERT INTO v_b_clients_c_campaign_steps (campaign_id, name, kind, order_index)
         VALUES ($1, $2, $3, $4)`,
        [campaignId, stepName, kind, index + 1],
      );
    }
    await logCampaignEvent(campaignId, "created", actor, { name });
    const campaign = await loadCampaign(campaignId);
    notifyCampaign(req, campaign);
    res.status(201).json(serializeCampaign(campaign));
  } catch (error) {
    console.error("[mfa-campaign] create failed:", error);
    sendError(res, 500, "create_failed", "Error creating campaign");
  }
});

// ---------------------------------------------------------------------------
// Détail, cadrage, suppression
// ---------------------------------------------------------------------------

router.get("/campaigns/:campaignId", CAN_VIEW, withCampaign, async (req, res) => {
  try {
    res.json(await buildDetail(req.campaign));
  } catch (error) {
    console.error("[mfa-campaign] detail failed:", error);
    sendError(res, 500, "detail_failed", "Error retrieving campaign");
  }
});

router.put("/campaigns/:campaignId", CAN_MANAGE, withCampaign, async (req, res) => {
  try {
    const campaign = req.campaign;
    const body = req.body || {};
    const sets = [];
    const params = [campaign.id];
    const changed = [];
    const push = (column, value, label = column) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
      changed.push(label);
    };
    if (body.name !== undefined) {
      const name = String(body.name || "").trim();
      if (!name) return sendError(res, 400, "name_required");
      push("name", name.slice(0, 255));
    }
    if (body.description !== undefined) {
      push("description", String(body.description || "").slice(0, 4000));
    }
    if (body.start_date !== undefined) push("start_date", parseDate(body.start_date));
    if (body.end_date !== undefined) push("end_date", parseDate(body.end_date));
    if (body.azure_credential_id !== undefined || body.tenant_id !== undefined) {
      if (campaign.launched_at) return sendError(res, 409, "tenant_locked");
      const binding = await resolveAzureBinding(campaign.client_id, body);
      if (binding.error) return sendError(res, 400, binding.error);
      push("tenant_id", binding.tenant_id, "tenant");
      push("azure_credential_id", binding.azure_credential_id, "tenant");
    }
    if (body.config && typeof body.config === "object") {
      const config = mergeConfig(campaign.config, body.config);
      push("config", JSON.stringify(config), "config");
      sets[sets.length - 1] += "::jsonb";
      push("objectif_adoption", config.objectives.usersRate, "config");
    }
    if (body.closing && typeof body.closing === "object") {
      const closing = normalizeClosing({ ...normalizeClosing(campaign.closing), ...body.closing });
      push("closing", JSON.stringify(closing), "closing");
      sets[sets.length - 1] += "::jsonb";
    }
    if (!sets.length) return respondWithDetail(res, campaign.id);
    const actor = actorFromRequest(req);
    push("updated_by", actor.name || campaign.updated_by, "updated_by");
    await pool.query(
      `UPDATE v_b_clients_c_campaign SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $1`,
      params,
    );
    const fields = [...new Set(changed.filter((field) => field !== "updated_by"))];
    await logCampaignEvent(campaign.id, "updated", actor, { fields });
    return respondWithDetail(res, campaign.id);
  } catch (error) {
    console.error("[mfa-campaign] update failed:", error);
    sendError(res, 500, "update_failed", "Error updating campaign");
  }
});

router.delete("/campaigns/:campaignId", CAN_MANAGE, withCampaign, async (req, res) => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    for (const table of [
      "v_b_clients_c_campaign_events",
      "v_b_clients_c_campaign_points",
      "v_b_clients_c_campaign_snapshot",
      "v_b_clients_c_campaign_steps",
    ]) {
      await db.query(`DELETE FROM ${table} WHERE campaign_id = $1`, [req.campaign.id]);
    }
    await db.query(`DELETE FROM v_b_clients_c_campaign WHERE id = $1`, [req.campaign.id]);
    await db.query("COMMIT");
    res.json({ success: true });
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[mfa-campaign] delete failed:", error);
    sendError(res, 500, "delete_failed", "Error deleting campaign");
  } finally {
    db.release();
  }
});

// ---------------------------------------------------------------------------
// Cycle de vie
// ---------------------------------------------------------------------------

router.post("/campaigns/:campaignId/capture", CAN_MANAGE, withCampaign, async (req, res) => {
  const campaign = req.campaign;
  const running = campaign.status === "active" || campaign.status === "suspendue";
  try {
    const { summary } = await recordCampaignCapture(campaign, { point: running, source: "manual" });
    await logCampaignEvent(campaign.id, running ? "synced" : "diagnostic", actorFromRequest(req), {
      rate: summary.rate,
      covered: summary.covered,
      population: summary.population,
    });
  } catch (err) {
    return captureErrorResponse(res, err);
  }
  return respondWithDetail(res, campaign.id);
});

router.post("/campaigns/:campaignId/launch", CAN_MANAGE, withCampaign, async (req, res) => {
  const campaign = req.campaign;
  if (campaign.status !== "en_preparation") return sendError(res, 409, "invalid_status");
  try {
    const { summary } = await recordCampaignCapture(campaign, { as: "start", source: "launch" });
    await pool.query(
      `UPDATE v_b_clients_c_campaign
          SET status = 'active', launched_at = NOW(), finished_at = NULL,
              start_date = COALESCE(start_date, CURRENT_DATE), updated_at = NOW()
        WHERE id = $1`,
      [campaign.id],
    );
    await logCampaignEvent(campaign.id, "launched", actorFromRequest(req), {
      rate: summary.rate,
      covered: summary.covered,
      population: summary.population,
      admins: summary.admins,
      adminsCovered: summary.adminsCovered,
    });
  } catch (err) {
    return captureErrorResponse(res, err);
  }
  notifyCampaign(req, await loadCampaign(campaign.id));
  return respondWithDetail(res, campaign.id);
});

router.post("/campaigns/:campaignId/pause", CAN_MANAGE, withCampaign, async (req, res) => {
  if (req.campaign.status !== "active") return sendError(res, 409, "invalid_status");
  await setStatus(req.campaign.id, "suspendue");
  await logCampaignEvent(req.campaign.id, "paused", actorFromRequest(req), {
    reason: String(req.body?.reason || "").slice(0, 500),
  });
  return respondWithDetail(res, req.campaign.id);
});

router.post("/campaigns/:campaignId/resume", CAN_MANAGE, withCampaign, async (req, res) => {
  if (req.campaign.status !== "suspendue") return sendError(res, 409, "invalid_status");
  await setStatus(req.campaign.id, "active");
  await logCampaignEvent(req.campaign.id, "resumed", actorFromRequest(req));
  return respondWithDetail(res, req.campaign.id);
});

router.post("/campaigns/:campaignId/finish", CAN_MANAGE, withCampaign, async (req, res) => {
  const campaign = req.campaign;
  if (campaign.status !== "active" && campaign.status !== "suspendue") {
    return sendError(res, 409, "invalid_status");
  }
  let summary;
  let fromLatest = false;
  try {
    ({ summary } = await recordCampaignCapture(campaign, { as: "end", source: "finish" }));
  } catch (err) {
    // Tenant injoignable : on peut clôturer sur le dernier relevé si l'utilisateur l'accepte.
    if (!req.body?.useLatest) return captureErrorResponse(res, err);
    const promoted = await promoteCurrentSnapshot(campaign, "end");
    if (!promoted) return captureErrorResponse(res, err);
    summary = promoted.summary;
    fromLatest = true;
  }
  const closing =
    req.body?.closing && typeof req.body.closing === "object"
      ? normalizeClosing({ ...normalizeClosing(campaign.closing), ...req.body.closing })
      : normalizeClosing(campaign.closing);
  await pool.query(
    `UPDATE v_b_clients_c_campaign
        SET status = 'inactive', finished_at = NOW(), closing = $2::jsonb,
            end_date = COALESCE(end_date, CURRENT_DATE), updated_at = NOW()
      WHERE id = $1`,
    [campaign.id, JSON.stringify(closing)],
  );
  await logCampaignEvent(campaign.id, "finished", actorFromRequest(req), {
    rate: summary.rate,
    covered: summary.covered,
    population: summary.population,
    admins: summary.admins,
    adminsCovered: summary.adminsCovered,
    fromLatest,
  });
  notifyCampaign(req, await loadCampaign(campaign.id));
  return respondWithDetail(res, campaign.id);
});

router.post("/campaigns/:campaignId/reopen", CAN_MANAGE, withCampaign, async (req, res) => {
  if (req.campaign.status !== "inactive") return sendError(res, 409, "invalid_status");
  await pool.query(
    `DELETE FROM v_b_clients_c_campaign_snapshot WHERE campaign_id = $1 AND snapshot_type = 'end'`,
    [req.campaign.id],
  );
  await setStatus(req.campaign.id, "active", ", finished_at = NULL");
  await logCampaignEvent(req.campaign.id, "reopened", actorFromRequest(req));
  return respondWithDetail(res, req.campaign.id);
});

router.post("/campaigns/:campaignId/reset", CAN_MANAGE, withCampaign, async (req, res) => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(
      `DELETE FROM v_b_clients_c_campaign_snapshot
        WHERE campaign_id = $1 AND snapshot_type IN ('start', 'end')`,
      [req.campaign.id],
    );
    await db.query(`DELETE FROM v_b_clients_c_campaign_points WHERE campaign_id = $1`, [
      req.campaign.id,
    ]);
    await db.query(
      `UPDATE v_b_clients_c_campaign
          SET status = 'en_preparation', launched_at = NULL, finished_at = NULL,
              global_progress = 0, updated_at = NOW()
        WHERE id = $1`,
      [req.campaign.id],
    );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[mfa-campaign] reset failed:", error);
    return sendError(res, 500, "reset_failed");
  } finally {
    db.release();
  }
  await logCampaignEvent(req.campaign.id, "reset", actorFromRequest(req));
  return respondWithDetail(res, req.campaign.id);
});

// ---------------------------------------------------------------------------
// Comptes et exclusions
// ---------------------------------------------------------------------------

router.get("/campaigns/:campaignId/users", CAN_VIEW, withCampaign, async (req, res) => {
  try {
    const config = campaignConfig(req.campaign);
    const snapshots = await loadSnapshots(req.campaign.id);
    const latest = parseSnapshotData(snapshots.end || snapshots.current || null);
    if (!isV3Snapshot(latest)) {
      return res.json({ available: false, rows: [], totals: null, hasStart: false });
    }
    const startData = parseSnapshotData(snapshots.start);
    const comparison = compareUsers(startData, latest, config);
    res.json({
      available: true,
      capturedAt: latest.capturedAt,
      startCapturedAt: isV3Snapshot(startData) ? startData.capturedAt : null,
      hasStart: comparison.hasStart,
      totals: comparison.totals,
      rows: comparison.rows,
    });
  } catch (error) {
    console.error("[mfa-campaign] users failed:", error);
    sendError(res, 500, "users_failed");
  }
});

router.put("/campaigns/:campaignId/exclusions", CAN_MANAGE, withCampaign, async (req, res) => {
  try {
    const campaign = req.campaign;
    const config = campaignConfig(campaign);
    const exclusions = { ...config.scope.exclusions };
    const actor = actorFromRequest(req);
    const add = Array.isArray(req.body?.add) ? req.body.add.slice(0, 500) : [];
    const remove = Array.isArray(req.body?.remove) ? req.body.remove.slice(0, 500) : [];
    const reason = EXCLUSION_REASONS.includes(req.body?.reason) ? req.body.reason : "other";
    const note = String(req.body?.note || "").slice(0, 500);
    for (const entry of add) {
      const id = String(entry?.id || "").trim();
      if (!id) continue;
      exclusions[id] = {
        reason,
        note,
        upn: String(entry.upn || "").slice(0, 320),
        name: String(entry.name || "").slice(0, 320),
        by: actor.name || "",
        at: new Date().toISOString(),
      };
    }
    for (const rawId of remove) delete exclusions[String(rawId)];
    const next = mergeConfig(campaign.config, { scope: { ...config.scope, exclusions } });
    await pool.query(
      `UPDATE v_b_clients_c_campaign SET config = $2::jsonb, updated_at = NOW() WHERE id = $1`,
      [campaign.id, JSON.stringify(next)],
    );
    if (add.length) {
      await logCampaignEvent(campaign.id, "excluded", actor, {
        reason,
        note,
        accounts: add.slice(0, 20).map((entry) => entry.upn || entry.name || entry.id),
        count: add.length,
      });
    }
    if (remove.length) {
      await logCampaignEvent(campaign.id, "included", actor, {
        accounts: remove
          .slice(0, 20)
          .map((id) => config.scope.exclusions[id]?.upn || config.scope.exclusions[id]?.name || id),
        count: remove.length,
      });
    }
    return respondWithDetail(res, campaign.id);
  } catch (error) {
    console.error("[mfa-campaign] exclusions failed:", error);
    sendError(res, 500, "exclusions_failed");
  }
});

// ---------------------------------------------------------------------------
// Journal et communications
// ---------------------------------------------------------------------------

router.post("/campaigns/:campaignId/events", CAN_MANAGE, withCampaign, async (req, res) => {
  const type = String(req.body?.type || "note");
  if (!MANUAL_EVENT_TYPES.has(type)) return sendError(res, 400, "invalid_type");
  const payload = req.body?.payload && typeof req.body.payload === "object" ? req.body.payload : {};
  const text = String(req.body?.text || payload.text || "").slice(0, 4000);
  if (type === "note" && !text.trim()) return sendError(res, 400, "text_required");
  await logCampaignEvent(req.campaign.id, type, actorFromRequest(req), {
    ...Object.fromEntries(
      Object.entries(payload)
        .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
        .map(([key, value]) => [key, typeof value === "string" ? value.slice(0, 500) : value]),
    ),
    text,
  });
  res.status(201).json({ events: await loadEvents(req.campaign.id) });
});

router.post("/campaigns/:campaignId/communications", CAN_MANAGE, withCampaign, async (req, res) => {
  const body = req.body || {};
  const subject = String(body.subject || "")
    .trim()
    .slice(0, 200);
  const text = String(body.body || "").slice(0, 20000);
  const recipients = [
    ...new Set(
      (Array.isArray(body.recipients) ? body.recipients : [])
        .map((value) =>
          String(value || "")
            .trim()
            .toLowerCase(),
        )
        .filter((value) => EMAIL_PATTERN.test(value)),
    ),
  ];
  if (!subject || !text.trim()) return sendError(res, 400, "content_required");
  if (!recipients.length) return sendError(res, 400, "recipients_required");
  if (recipients.length > MAX_RECIPIENTS) return sendError(res, 400, "too_many_recipients");
  const htmlContent = escapeHtml(text).replace(/\r?\n/g, "<br>");
  const failed = [];
  for (const to of recipients) {
    try {
      // Un envoi par destinataire : personne ne voit la liste des autres.
      await sendMail({ to, subject, title: subject, htmlContent });
    } catch (err) {
      failed.push({ to, error: String(err?.message || err).slice(0, 200) });
      if (failed.length === 1 && /smtp|exp[ée]diteur|transport/i.test(String(err?.message))) break;
    }
  }
  const sent = recipients.length - failed.length;
  await logCampaignEvent(req.campaign.id, "communication", actorFromRequest(req), {
    template: String(body.template || "custom").slice(0, 40),
    audience: String(body.audience || "").slice(0, 40),
    subject,
    // Texte gardé pour le relire depuis l'historique (les adresses, elles, ne sont pas gardées).
    body: text,
    sent: Math.max(0, sent),
    failed: failed.length,
  });
  if (!sent) return sendError(res, 502, "send_failed", failed[0]?.error || "Send failed");
  res.json({ sent, failed, events: await loadEvents(req.campaign.id) });
});

// Communication faite hors de Veritas (messagerie du client, Teams, réunion…), datée par
// l'intervenant. Seules celles-ci se modifient ou se suppriment : un envoi fait depuis
// Veritas reste tel qu'il a été envoyé.
const EXTERNAL_COMMUNICATION = `type = 'communication' AND payload->>'external' = 'true'`;

function eventIdParam(req) {
  const id = Number(req.params.eventId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

router.post(
  "/campaigns/:campaignId/communications/external",
  CAN_MANAGE,
  withCampaign,
  async (req, res) => {
    const { payload, error } = normalizeExternalCommunication(req.body);
    if (error) return sendError(res, 400, error);
    const actor = actorFromRequest(req);
    try {
      await pool.query(
        `INSERT INTO v_b_clients_c_campaign_events (campaign_id, type, actor_id, actor_name, payload)
         VALUES ($1, 'communication', $2, $3, $4::jsonb)`,
        [req.campaign.id, actor.id ? String(actor.id) : null, actor.name, JSON.stringify(payload)],
      );
      res.status(201).json({ events: await loadEvents(req.campaign.id) });
    } catch (err) {
      console.error("[mfa-campaign] external communication failed:", err);
      sendError(res, 500, "communication_failed");
    }
  },
);

router.put(
  "/campaigns/:campaignId/communications/:eventId",
  CAN_MANAGE,
  withCampaign,
  async (req, res) => {
    const eventId = eventIdParam(req);
    if (!eventId) return sendError(res, 404, "communication_not_found");
    const { payload, error } = normalizeExternalCommunication(req.body);
    if (error) return sendError(res, 400, error);
    const actor = actorFromRequest(req);
    try {
      const result = await pool.query(
        `UPDATE v_b_clients_c_campaign_events
            SET payload = $3::jsonb
          WHERE id = $1 AND campaign_id = $2 AND ${EXTERNAL_COMMUNICATION}`,
        [
          eventId,
          req.campaign.id,
          JSON.stringify({
            ...payload,
            updatedAt: new Date().toISOString(),
            updatedBy: actor.name,
          }),
        ],
      );
      if (!result.rowCount) return sendError(res, 404, "communication_not_found");
      res.json({ events: await loadEvents(req.campaign.id) });
    } catch (err) {
      console.error("[mfa-campaign] external communication update failed:", err);
      sendError(res, 500, "communication_failed");
    }
  },
);

router.delete(
  "/campaigns/:campaignId/communications/:eventId",
  CAN_MANAGE,
  withCampaign,
  async (req, res) => {
    const eventId = eventIdParam(req);
    if (!eventId) return sendError(res, 404, "communication_not_found");
    try {
      const result = await pool.query(
        `DELETE FROM v_b_clients_c_campaign_events
          WHERE id = $1 AND campaign_id = $2 AND ${EXTERNAL_COMMUNICATION}`,
        [eventId, req.campaign.id],
      );
      if (!result.rowCount) return sendError(res, 404, "communication_not_found");
      res.json({ events: await loadEvents(req.campaign.id) });
    } catch (err) {
      console.error("[mfa-campaign] external communication delete failed:", err);
      sendError(res, 500, "communication_failed");
    }
  },
);

// ---------------------------------------------------------------------------
// Étapes du plan d'action
// ---------------------------------------------------------------------------

function stepValues(body) {
  const values = {};
  if (body.name !== undefined)
    values.name = String(body.name || "")
      .trim()
      .slice(0, 255);
  if (body.kind !== undefined) values.kind = body.kind ? String(body.kind).slice(0, 30) : null;
  if (body.notes !== undefined) values.notes = String(body.notes || "").slice(0, 4000);
  if (body.completed !== undefined) values.completed = Boolean(body.completed);
  if (body.start_at !== undefined) values.start_at = parseTimestamp(body.start_at);
  if (body.end_at !== undefined) {
    values.end_at = parseTimestamp(body.end_at);
    values.due_date = values.end_at ? values.end_at.slice(0, 10) : null;
  }
  if (body.duration_hours !== undefined) {
    values.duration_hours = normalizeDurationHours(body.duration_hours);
  }
  if (body.assigned_user_ids !== undefined) {
    const ids = normalizeAssignedUserIds(body.assigned_user_ids);
    values.assigned_user_ids = JSON.stringify(ids);
    values.assigned_user_id = ids[0] || null;
  }
  return values;
}

router.post("/campaigns/:campaignId/steps", CAN_MANAGE, withCampaign, async (req, res) => {
  try {
    const values = stepValues(req.body || {});
    if (!values.name) return sendError(res, 400, "name_required");
    const order = await pool.query(
      `SELECT COALESCE(MAX(order_index), 0) + 1 AS next FROM v_b_clients_c_campaign_steps WHERE campaign_id = $1`,
      [req.campaign.id],
    );
    const columns = ["campaign_id", "order_index", ...Object.keys(values)];
    const params = [req.campaign.id, order.rows[0].next, ...Object.values(values)];
    await pool.query(
      `INSERT INTO v_b_clients_c_campaign_steps (${columns.join(", ")})
       VALUES (${columns.map((column, i) => `$${i + 1}${column === "assigned_user_ids" ? "::jsonb" : ""}`).join(", ")})`,
      params,
    );
    res.status(201).json({ steps: await loadSteps(req.campaign.id) });
  } catch (error) {
    console.error("[mfa-campaign] step create failed:", error);
    sendError(res, 500, "step_failed");
  }
});

router.put("/campaigns/:campaignId/steps/reorder", CAN_MANAGE, withCampaign, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    for (const [index, id] of ids.entries()) {
      await db.query(
        `UPDATE v_b_clients_c_campaign_steps SET order_index = $3, updated_at = NOW()
          WHERE id::text = $1 AND campaign_id = $2`,
        [id, req.campaign.id, index + 1],
      );
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[mfa-campaign] reorder failed:", error);
    return sendError(res, 500, "reorder_failed");
  } finally {
    db.release();
  }
  res.json({ steps: await loadSteps(req.campaign.id) });
});

router.put("/campaigns/:campaignId/steps/:stepId", CAN_MANAGE, withCampaign, async (req, res) => {
  try {
    const values = stepValues(req.body || {});
    if (values.name === "") return sendError(res, 400, "name_required");
    const entries = Object.entries(values);
    if (!entries.length) return res.json({ steps: await loadSteps(req.campaign.id) });
    const before = await pool.query(
      `SELECT name, completed FROM v_b_clients_c_campaign_steps WHERE id::text = $1 AND campaign_id = $2`,
      [req.params.stepId, req.campaign.id],
    );
    if (!before.rows.length) return sendError(res, 404, "step_not_found");
    const sets = entries.map(
      ([column], i) => `${column} = $${i + 3}${column === "assigned_user_ids" ? "::jsonb" : ""}`,
    );
    await pool.query(
      `UPDATE v_b_clients_c_campaign_steps SET ${sets.join(", ")}, updated_at = NOW()
        WHERE id::text = $1 AND campaign_id = $2`,
      [req.params.stepId, req.campaign.id, ...entries.map(([, value]) => value)],
    );
    if (values.completed === true && !before.rows[0].completed) {
      await logCampaignEvent(req.campaign.id, "step_completed", actorFromRequest(req), {
        step: values.name || before.rows[0].name,
      });
    }
    res.json({ steps: await loadSteps(req.campaign.id) });
  } catch (error) {
    console.error("[mfa-campaign] step update failed:", error);
    sendError(res, 500, "step_failed");
  }
});

router.delete(
  "/campaigns/:campaignId/steps/:stepId",
  CAN_MANAGE,
  withCampaign,
  async (req, res) => {
    try {
      await pool.query(
        `DELETE FROM v_b_clients_c_campaign_steps WHERE id::text = $1 AND campaign_id = $2`,
        [req.params.stepId, req.campaign.id],
      );
      res.json({ steps: await loadSteps(req.campaign.id) });
    } catch (error) {
      console.error("[mfa-campaign] step delete failed:", error);
      sendError(res, 500, "step_failed");
    }
  },
);

export default router;
