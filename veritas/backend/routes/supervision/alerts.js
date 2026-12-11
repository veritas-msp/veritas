import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import {
  addSupervisionAlertStreamClient,
  ensureSupervisionAlertsSeen,
  getSupervisionAlertEvents,
  listActiveSupervisionAlerts,
  listRecentEquipmentAlerts,
  listSupervisionAlertHistory,
  getSupervisionAlertDiagnostic,
  listSupervisionAlertsByQueueItemIds,
  bulkActOnSupervisionAlerts,
  mergeSupervisionAlerts,
  purgeSupervisionAlert,
  removeSupervisionAlertStreamClient,
  restoreSupervisionAlert,
  trashSupervisionAlert,
  unmergeSupervisionAlert,
  upsertAndActOnSupervisionAlert,
} from "../../utils/supervisionAlerts.js";
import { isCheckmkIntegrationEnabled } from "../../utils/checkmkIntegrationStatus.js";
import { getCheckmkMonitoringSettings } from "../../utils/checkmkMonitoringSettings.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../../utils/equipmentLifecycleSupervisionReconcile.js";
import {
  clearMonitoringExclusion,
  listActiveMonitoringExclusions,
  listEquipmentMonitoringExclusionHistory,
  upsertMonitoringExclusion,
} from "../../utils/equipmentMonitoringExclusions.js";
import { listMutedClients } from "../../utils/clientMonitoringAlerts.js";

const router = express.Router();

/**
 * Centre de supervision simplifié : une alerte se ferme uniquement d'elle-même (retour OK de
 * la supervision). On peut la prendre en charge, la lier à un ticket, mettre le service ou le
 * périphérique en maintenance — rien d'autre. Les anciennes actions répondent 410.
 */
function removedAction(_req, res) {
  res.status(410).json({
    error: "Action retirée : une alerte se ferme uniquement automatiquement.",
    code: "ACTION_REMOVED",
  });
}
router.post(
  [
    "/bulk",
    "/merge",
    "/unmerge",
    "/item/:alertId/trash",
    "/item/:alertId/restore",
    "/:queueItemId/unack",
    "/:queueItemId/resolve",
    "/:queueItemId/dismiss",
    "/:queueItemId/reopen",
  ],
  verifyJWT,
  removedAction,
);
router.delete("/item/:alertId", verifyJWT, removedAction);

function payloadFromBody(body = {}) {
  const clientName = String(
    body.clientName || body.client_name || body.meta?.clientName || "",
  ).trim();
  const meta = body.meta && typeof body.meta === "object" ? { ...body.meta } : {};
  if (clientName) meta.clientName = clientName;
  const ignoreReason = body.ignoreReason ?? body.ignore_reason ?? meta.ignoreReason ?? null;
  const closureDetail = body.closureDetail ?? body.closure_detail ?? meta.closureDetail ?? null;
  if (ignoreReason) meta.ignoreReason = String(ignoreReason).trim();
  if (closureDetail) meta.closureDetail = String(closureDetail).trim();
  const noteParts = [body.note, ignoreReason ? `ignore:${ignoreReason}` : null, closureDetail]
    .map((part) => (part == null ? "" : String(part).trim()))
    .filter(Boolean);
  return {
    queueItemId: body.queueItemId || body.queue_item_id,
    domain: body.domain,
    severity: body.severity,
    clientId: body.clientId ?? body.client_id ?? null,
    equipmentId: body.equipmentId ?? body.equipment_id ?? null,
    refKey: body.refKey ?? body.ref_key ?? null,
    title: body.title,
    subtitle: body.subtitle,
    label: body.label,
    meta,
    note: noteParts.length ? noteParts.join(" · ") : null,
    linkedTicketId: body.linkedTicketId ?? body.linked_ticket_id ?? null,
    linkedTicketKind: body.linkedTicketKind ?? body.linked_ticket_kind ?? null,
    linkedEventId: body.linkedEventId ?? body.linked_event_id ?? null,
    closedReason: body.closedReason ?? body.closed_reason ?? null,
  };
}

router.get(
  "/active",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (_req, res) => {
    try {
      const [enabled, mkSettings] = await Promise.all([
        isCheckmkIntegrationEnabled(),
        getCheckmkMonitoringSettings(),
      ]);
      await reconcileEquipmentLifecycleSupervisionAlerts().catch((err) => {
        console.warn("[supervision-alerts] lifecycle reconcile:", err?.message || err);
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
      ).filter((alert) => alert.ruleEnabled !== false);
      res.json({
        alerts: visible,
        meta: {
          integrationEnabled: enabled,
          surveillanceSuspended,
        },
      });
    } catch (err) {
      console.error("[supervision-alerts] GET /active:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/states",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    try {
      const raw = req.query.ids || req.query.queueItemIds || "";
      const ids = String(raw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const alerts = await listSupervisionAlertsByQueueItemIds(ids);
      res.json({ alerts });
    } catch (err) {
      console.error("[supervision-alerts] GET /states:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.post(
  "/seen",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const alerts = await ensureSupervisionAlertsSeen(items);
      res.json({ alerts });
    } catch (err) {
      console.error("[supervision-alerts] POST /seen:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/history",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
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
      res.json({ alerts });
    } catch (err) {
      console.error("[supervision-alerts] GET /history:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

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
      console.error("[supervision-alerts] GET /equipment/:id:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/exclusions",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    try {
      const exclusions = await listActiveMonitoringExclusions({
        clientId: req.query.clientId || req.query.client_id || null,
        equipmentId: req.query.equipmentId || req.query.equipment_id || null,
        family: req.query.family || null,
        limit: req.query.limit || 200,
      });
      res.json({ exclusions });
    } catch (err) {
      console.error("[supervision-alerts] GET /exclusions:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/muted-clients",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (_req, res) => {
    try {
      res.json({ clients: await listMutedClients() });
    } catch (err) {
      console.error("[supervision-alerts] GET /muted-clients:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/exclusions/history",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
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
      console.error("[supervision-alerts] GET /exclusions/history:", err.message);
      res.status(500).json({ error: err.message || "Server error" });
    }
  },
);

router.post(
  "/exclusions",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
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
      console.error("[supervision-alerts] POST /exclusions:", err.message);
      const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 400;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.delete(
  "/exclusions/:id",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const exclusion = await clearMonitoringExclusion(req.params.id, req.user?.id || null);
      if (!exclusion) return res.status(404).json({ error: "Exclusion not found" });
      res.json({ exclusion });
    } catch (err) {
      console.error("[supervision-alerts] DELETE /exclusions:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.get(
  "/stream",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    try {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
      res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);
      addSupervisionAlertStreamClient(res);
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
      console.error("[supervision-alerts] GET /stream:", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: "Realtime stream unavailable." });
      }
    }
  },
);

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
      console.error("[supervision-alerts] GET diagnostic:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.post(
  "/bulk",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const result = await bulkActOnSupervisionAlerts({
        action: req.body?.action,
        alertIds: req.body?.alertIds || req.body?.ids,
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] POST bulk:", err.message);
      const status =
        err.status && err.status >= 400 && err.status < 600
          ? err.status
          : /required|Unknown bulk/i.test(err.message)
            ? 400
            : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.post(
  "/merge",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await mergeSupervisionAlerts({
        parentAlertId: body.parentAlertId || body.parent_alert_id || null,
        parentQueueItemId: body.parentQueueItemId || body.parent_queue_item_id || null,
        childAlertIds: body.childAlertIds || body.child_alert_ids || body.alertIds || [],
        childQueueItemIds: body.childQueueItemIds || body.child_queue_item_ids || [],
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] POST merge:", err.message);
      const status =
        err.status && err.status >= 400 && err.status < 600
          ? err.status
          : /required|Cannot merge|not found|not active/i.test(err.message)
            ? 400
            : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.post(
  "/unmerge",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await unmergeSupervisionAlert({
        alertId: body.alertId || body.alert_id || body.id || null,
        queueItemId: body.queueItemId || body.queue_item_id || null,
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] POST unmerge:", err.message);
      const status =
        err.status && err.status >= 400 && err.status < 600
          ? err.status
          : /not found|not merged/i.test(err.message)
            ? 400
            : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.post(
  "/item/:alertId/trash",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const result = await trashSupervisionAlert({
        alertId: req.params.alertId,
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] POST trash:", err.message);
      const status = /not found/i.test(err.message) ? 404 : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.post(
  "/item/:alertId/restore",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const result = await restoreSupervisionAlert({
        alertId: req.params.alertId,
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] POST restore:", err.message);
      const status = /not found/i.test(err.message) ? 404 : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.delete(
  "/item/:alertId",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  async (req, res) => {
    try {
      const result = await purgeSupervisionAlert({
        alertId: req.params.alertId,
        actorUserId: req.user?.id || null,
      });
      res.json(result);
    } catch (err) {
      console.error("[supervision-alerts] DELETE purge:", err.message);
      const status = /not found|Only trashed/i.test(err.message) ? 400 : 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  },
);

router.get(
  "/:alertId/events",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (req, res) => {
    try {
      const events = await getSupervisionAlertEvents(req.params.alertId);
      res.json({ events });
    } catch (err) {
      console.error("[supervision-alerts] GET /:id/events:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

async function handleAction(req, res, action) {
  try {
    const fromBody = payloadFromBody(req.body);
    const queueItemId = req.params.queueItemId || fromBody.queueItemId;
    if (!queueItemId) {
      return res.status(400).json({ error: "queueItemId required" });
    }
    if (!fromBody.domain && action !== "reopen" && action !== "unack" && action !== "note") {
      // domain required on first upsert; reopen/unack need existing row
    }
    const result = await upsertAndActOnSupervisionAlert({
      ...fromBody,
      queueItemId,
      action,
      actorUserId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    console.error(`[supervision-alerts] POST ${action}:`, err.message);
    const status = /required|Unknown action|Cannot /.test(err.message) ? 400 : 500;
    res.status(status).json({ error: err.message || "Server error" });
  }
}

router.post(
  "/:queueItemId/ack",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "ack"),
);
router.post(
  "/:queueItemId/unack",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "unack"),
);
router.post(
  "/:queueItemId/link",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "link"),
);
router.post(
  "/:queueItemId/resolve",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "resolve"),
);
router.post(
  "/:queueItemId/dismiss",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "dismiss"),
);
router.post(
  "/:queueItemId/reopen",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "reopen"),
);

export default router;
