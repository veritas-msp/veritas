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
  removeSupervisionAlertStreamClient,
  upsertAndActOnSupervisionAlert,
} from "../../utils/supervisionAlerts.js";
import { takeSupervisionAlert } from "../../utils/supervisionInterventions.js";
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
 * Centre de supervision : une alerte appartient à l'outil de supervision, elle s'ouvre et se
 * résout d'elle-même (après une période d'observation). On la prend (« Je prends » crée ou
 * rejoint une intervention) ou on la met en pause. Les anciennes actions (résoudre, ignorer,
 * corbeille, fusion) répondent 410.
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
      res.json({ alerts, total: alerts.total ?? alerts.length });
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

/** « Je prends » : l'alerte rejoint une intervention (créée si besoin). */
async function handleTake(req, res) {
  try {
    const queueItemId = req.params.queueItemId;
    const actorUserId = req.user?.id || null;
    let result;
    try {
      result = await takeSupervisionAlert({ queueItemId, actorUserId, note: req.body?.note });
    } catch (err) {
      // Alerte encore jamais enregistrée (vue en direct) : on l'enregistre puis on la prend.
      if (err.status !== 404 || !req.body?.domain) throw err;
      await upsertAndActOnSupervisionAlert({
        ...payloadFromBody(req.body),
        queueItemId,
        action: "note",
        actorUserId,
      });
      result = await takeSupervisionAlert({ queueItemId, actorUserId, note: req.body?.note });
    }
    res.json(result);
  } catch (err) {
    console.error("[supervision-alerts] POST take:", err.message);
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(status).json({ error: err.message || "Server error" });
  }
}
router.post(
  ["/:queueItemId/take", "/:queueItemId/ack"],
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  handleTake,
);
router.post(
  "/:queueItemId/link",
  verifyJWT,
  requireAnyPermission("supervision.manage", "supervision.view"),
  (req, res) => handleAction(req, res, "link"),
);
export default router;
