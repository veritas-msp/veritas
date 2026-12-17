import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePro } from "../../middleware/edition.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { sendRouteError } from "../../utils/routeErrors.js";
import {
  addSupervisionAlertStreamClient,
  getSupervisionAlertEvents,
  listActiveSupervisionAlerts,
  listRecentEquipmentAlerts,
  listSupervisionAlertHistory,
  getSupervisionAlertDiagnostic,
  listSupervisionAlertsByQueueItemIds,
  removeSupervisionAlertStreamClient,
  upsertAndActOnSupervisionAlert,
} from "../../utils/supervision/supervisionAlerts.js";
import {
  onSupervisionAlertsClosed,
  takeSupervisionAlert,
} from "../../utils/supervision/supervisionInterventions.js";
import { userBypassesMatrix } from "../../services/auth/permissionService.ts";
import { isCheckmkIntegrationEnabled } from "../../utils/integrations/checkmkIntegrationStatus.js";
import { getCheckmkMonitoringSettings } from "../../utils/integrations/checkmkMonitoringSettings.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../../utils/supervision/equipmentLifecycleSupervisionReconcile.js";
import { closeOrphanSupervisionAlerts } from "../../utils/supervision/supervisionAlertOrphans.js";
import {
  clearMonitoringExclusion,
  listActiveMonitoringExclusions,
  listEquipmentMonitoringExclusionHistory,
  upsertMonitoringExclusion,
} from "../../utils/supervision/equipmentMonitoringExclusions.js";
import { listMutedClients } from "../../utils/supervision/clientMonitoringAlerts.js";

const router = express.Router();

/**
 * Centre de supervision : une alerte appartient à l'outil de supervision, elle s'ouvre et se
 * résout d'elle-même. Avec « voir », on consulte ; toute action (prendre, lier, mettre en pause)
 * demande « gérer ». Une alerte n'est jamais créée depuis le navigateur.
 */
const canView = requireAnyPermission("supervision.view", "supervision.manage");
const canAct = requireAnyPermission("supervision.manage");

router.get("/active", verifyJWT, canView, async (_req, res) => {
  try {
    const [enabled, mkSettings] = await Promise.all([
      isCheckmkIntegrationEnabled(),
      getCheckmkMonitoringSettings(),
    ]);
    await reconcileEquipmentLifecycleSupervisionAlerts().catch((err) => {
      console.warn("[supervision-alerts] lifecycle reconcile:", err?.message || err);
    });
    // Périphérique supprimé : plus aucune synchro ne fermera ses alertes.
    await closeOrphanSupervisionAlerts().catch((err) => {
      console.warn("[supervision-alerts] orphan sweep:", err?.message || err);
    });
    // Les échéances (contrats, licences) ne font plus partie du centre de supervision.
    const alerts = (await listActiveSupervisionAlerts()).filter(
      (alert) => String(alert.domain || "").toLowerCase() !== "contracts",
    );
    const surveillanceSuspended = Boolean(mkSettings.surveillanceSuspended);
    const monitoringActive = Boolean(enabled && !surveillanceSuspended);
    const visible = (
      monitoringActive
        ? alerts
        : alerts.filter((alert) => {
            const key = String(alert.meta?.criterionKey || "").trim();
            return [
              "warranty_expired",
              "warranty_soon",
              "maintenance_expired",
              "maintenance_soon",
              "battery_expired",
              "battery_soon",
            ].includes(key);
          })
    ).filter(
      // Règle coupée, ou outil coupé / réglé sur « critiques seulement » (Par provenance).
      (alert) => alert.ruleEnabled !== false && alert.sourceAllowed !== false,
    );
    res.json({
      alerts: visible,
      meta: {
        integrationEnabled: enabled,
        surveillanceSuspended,
      },
    });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /active", err);
  }
});

router.get("/states", verifyJWT, canView, async (req, res) => {
  try {
    const raw = req.query.ids || req.query.queueItemIds || "";
    const ids = String(raw)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const alerts = await listSupervisionAlertsByQueueItemIds(ids);
    res.json({ alerts });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /states", err);
  }
});

router.get("/history", verifyJWT, canView, async (req, res) => {
  try {
    const alerts = await listSupervisionAlertHistory({
      limit: req.query.limit,
      offset: req.query.offset,
      domain: req.query.domain || null,
      status: req.query.status || null,
      query: req.query.q || req.query.query || null,
      equipmentId: req.query.equipmentId || req.query.equipment_id || null,
      clientId: req.query.clientId || req.query.client_id || null,
      trash: req.query.trash === "1" || req.query.trash === "true" || req.query.trash === true,
    });
    res.json({ alerts, total: alerts.total ?? alerts.length });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /history", err);
  }
});

router.get(
  "/equipment/:equipmentId",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage", "infrastructure.view"),
  async (req, res) => {
    try {
      const alerts = await listRecentEquipmentAlerts({
        equipmentId: req.params.equipmentId,
        limit: req.query.limit || 50,
        days: req.query.days || 30,
      });
      res.json({ alerts });
    } catch (err) {
      sendRouteError(res, "[supervision-alerts] GET /equipment/:id", err);
    }
  },
);

router.get("/exclusions", verifyJWT, canView, async (req, res) => {
  try {
    const exclusions = await listActiveMonitoringExclusions({
      clientId: req.query.clientId || req.query.client_id || null,
      equipmentId: req.query.equipmentId || req.query.equipment_id || null,
      family: req.query.family || null,
      limit: req.query.limit || 200,
    });
    res.json({ exclusions });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /exclusions", err);
  }
});

router.get("/muted-clients", verifyJWT, canView, async (_req, res) => {
  try {
    res.json({ clients: await listMutedClients() });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /muted-clients", err);
  }
});

router.get("/exclusions/history", verifyJWT, canView, async (req, res) => {
  try {
    const equipmentId = req.query.equipmentId || req.query.equipment_id || null;
    if (!equipmentId) {
      return res.status(400).json({ error: "equipmentId required" });
    }
    const exclusions = await listEquipmentMonitoringExclusionHistory({
      equipmentId,
      clientId: req.query.clientId || req.query.client_id || null,
      kind: req.query.kind || "maintenance",
      limit: req.query.limit || 50,
    });
    res.json({ exclusions });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /exclusions/history", err);
  }
});

router.post("/exclusions", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const exclusion = await upsertMonitoringExclusion({
      clientId: body.clientId ?? body.client_id,
      equipmentId: body.equipmentId ?? body.equipment_id,
      equipmentFamily: body.equipmentFamily || body.family || body.equipment_family,
      equipmentName: body.equipmentName || body.equipment_name || null,
      scope: body.scope || "service",
      kind: body.kind || "maintenance",
      serviceKey: body.serviceKey || body.service_key || null,
      serviceName: body.serviceName || body.service_name || null,
      reason: body.reason || null,
      excludedUntil: body.excludedUntil || body.excluded_until || null,
      excludedBy: req.user?.id || null,
    });
    res.json({ exclusion });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] POST /exclusions", err);
  }
});

router.delete("/exclusions/:id", verifyJWT, canAct, async (req, res) => {
  try {
    const exclusion = await clearMonitoringExclusion(req.params.id, req.user?.id || null);
    if (!exclusion) return res.status(404).json({ error: "Exclusion not found" });
    res.json({ exclusion });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] DELETE /exclusions", err);
  }
});

router.get("/stream", verifyJWT, canView, async (req, res) => {
  try {
    // Trop de navigateurs branchés sur ce serveur : la page se rabat sur le rechargement périodique.
    if (!addSupervisionAlertStreamClient(res)) {
      return res.status(503).json({ error: "Too many realtime connections." });
    }
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);
    const heartbeat = setInterval(() => {
      try {
        res.write(
          `data: ${JSON.stringify({
            type: "heartbeat",
            at: new Date().toISOString(),
          })}\n\n`,
        );
      } catch {
        clearInterval(heartbeat);
        removeSupervisionAlertStreamClient(res);
      }
    }, 25000);
    req.on("close", () => {
      clearInterval(heartbeat);
      removeSupervisionAlertStreamClient(res);
    });
  } catch (err) {
    if (!res.headersSent) sendRouteError(res, "[supervision-alerts] GET /stream", err);
  }
});

router.get(
  "/item/:alertId/diagnostic",
  verifyJWT,
  requireAnyPermission("supervision.manage", "admin_panel.supervision_alerts"),
  async (req, res) => {
    try {
      const payload = await getSupervisionAlertDiagnostic(req.params.alertId);
      if (!payload) {
        return res.status(404).json({ error: "Alert not found" });
      }
      res.json(payload);
    } catch (err) {
      sendRouteError(res, "[supervision-alerts] GET diagnostic", err);
    }
  },
);

router.get("/:alertId/events", verifyJWT, canView, async (req, res) => {
  try {
    const events = await getSupervisionAlertEvents(req.params.alertId);
    res.json({ events });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] GET /:id/events", err);
  }
});

function cleanText(value, max = 255) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
}

/** « Je prends » : l'alerte (déjà enregistrée par l'outil de supervision) rejoint une intervention. */
router.post(["/:queueItemId/take", "/:queueItemId/ack"], verifyJWT, canAct, async (req, res) => {
  try {
    const result = await takeSupervisionAlert({
      queueItemId: req.params.queueItemId,
      actorUserId: req.user?.id || null,
      note: cleanText(req.body?.note, 2000),
    });
    res.json(result);
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] POST take", err);
  }
});

/**
 * Lien vers un ticket : seuls les champs du lien sont acceptés. Le titre, le client, la gravité
 * restent ceux de l'outil de supervision, et une alerte inconnue répond 404.
 */
router.post("/:queueItemId/link", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const linkedTicketNumber = cleanText(
      body.meta?.linkedTicketNumber ?? body.linkedTicketNumber,
      64,
    );
    const result = await upsertAndActOnSupervisionAlert({
      queueItemId: req.params.queueItemId,
      action: "link",
      createIfMissing: false,
      actorUserId: req.user?.id || null,
      note: cleanText(body.note, 2000),
      linkedTicketId: cleanText(body.linkedTicketId ?? body.linked_ticket_id, 64),
      linkedTicketKind: cleanText(body.linkedTicketKind ?? body.linked_ticket_kind, 32),
      linkedEventId: cleanText(body.linkedEventId ?? body.linked_event_id, 64),
      meta: linkedTicketNumber ? { linkedTicketNumber } : undefined,
    });
    res.json(result);
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] POST link", err);
  }
});

/** Administrateurs seulement : rôle admin ou profil Super Admin (comme /permissions/me). */
async function requireAdmin(req, res, next) {
  try {
    if (await userBypassesMatrix(req.user)) return next();
  } catch (err) {
    return sendRouteError(res, "[supervision-alerts] admin check", err);
  }
  return res.status(403).json({
    error: "Only administrators can close an alert by hand.",
    code: "PERMISSION_DENIED",
  });
}

/**
 * « Clore l'alerte » (administrateurs) : pour une alerte qu'aucun outil ne fermera plus, par
 * exemple un périphérique sorti de Checkmk. Ce n'est pas un silence : si l'outil signale
 * toujours le problème, l'alerte revient d'elle-même à la synchro suivante (après 5 minutes).
 */
router.post("/:queueItemId/close", verifyJWT, requireAdmin, async (req, res) => {
  try {
    const queueItemId = String(req.params.queueItemId || "");
    const [alert] = await listSupervisionAlertsByQueueItemIds([queueItemId]);
    if (!alert) return res.status(404).json({ error: "Alert not found", code: "not_found" });
    if (alert.status === "closed") {
      return res.status(409).json({ error: "Alert already closed", code: "already_closed" });
    }
    const result = await upsertAndActOnSupervisionAlert({
      queueItemId,
      action: "resolve",
      closedReason: "resolved",
      createIfMissing: false,
      actorUserId: req.user?.id || null,
      note: cleanText(req.body?.note, 2000) || "Fermée à la main par un administrateur.",
      meta: { manualClose: true, manualCloseAt: new Date().toISOString() },
    });
    // Intervention dont plus aucune alerte n'est active : elle se ferme comme d'habitude.
    await onSupervisionAlertsClosed([result.alert]).catch((err) =>
      console.warn("[supervision-alerts] close intervention:", err?.message || err),
    );
    res.json(result);
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] POST close", err);
  }
});

/** Why a Checkmk re-check failed, as the browser shows it (codes of CheckmkSyncError). */
const REFRESH_ERROR_CODES = new Set([
  "host_not_found",
  "checkmk_timeout",
  "checkmk_unreachable",
  "checkmk_error",
]);

/**
 * « Rafraîchir le statut » : relit tout de suite dans Checkmk l'équipement de l'alerte, sans
 * attendre la synchro de tout le parc. L'alerte n'est pas touchée à la main : c'est Checkmk qui
 * dit si le problème est toujours là. Renvoie l'alerte telle qu'elle est après la relecture.
 * Checkmk est une intégration Pro : en Community, 403 PRO_FEATURE_REQUIRED.
 */
router.post("/:queueItemId/refresh", verifyJWT, canAct, requirePro, async (req, res) => {
  try {
    const queueItemId = String(req.params.queueItemId || "");
    if (!queueItemId.startsWith("mk:")) {
      return res
        .status(400)
        .json({ error: "Only Checkmk alerts can be refreshed.", code: "not_checkmk" });
    }
    const [alert] = await listSupervisionAlertsByQueueItemIds([queueItemId]);
    if (!alert) return res.status(404).json({ error: "Alert not found", code: "not_found" });
    // Chargé à la demande : la synchro Checkmk tire tout le client Checkmk avec elle.
    const { refreshEquipmentMonitoring } =
      await import("../../services/supervision/clientMonitoringRefresh.js");
    let target = null;
    try {
      target = await refreshEquipmentMonitoring({
        equipmentId: alert.equipmentId,
        clientId: alert.clientId,
      });
    } catch (err) {
      if (err?.code === "not_mapped") target = null;
      else if (REFRESH_ERROR_CODES.has(err?.code)) {
        return res.status(502).json({ error: err.message, code: err.code });
      } else throw err;
    }
    if (!target) {
      return res.status(409).json({
        error: "This device is no longer linked to a Checkmk host.",
        code: "not_linked",
      });
    }
    const [after] = await listSupervisionAlertsByQueueItemIds([queueItemId]);
    res.json({ alert: after || null, hostName: target.hostName });
  } catch (err) {
    sendRouteError(res, "[supervision-alerts] POST refresh", err);
  }
});

export default router;
