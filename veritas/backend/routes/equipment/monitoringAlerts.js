import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { pool } from "../../database/db.js";
import {
  areMonitoringAlertsEnabled,
  applyEquipmentAlertSettings,
  isAlertSuspensionActive,
  resolveEquipmentFamilyKey,
  getEquipmentAlertSettings,
} from "../../utils/supervision/equipmentMonitoringAlerts.js";
import { enableMonitoringAlertsForClient } from "../../utils/equipment/equipmentInventoryScan.js";
import {
  clearClientMonitoringAlertSuspension,
  getClientMonitoringAlertPolicy,
  setClientMonitoringAlertSuspension,
} from "../../utils/supervision/clientMonitoringAlerts.js";
import {
  clearClientPriority,
  getClientPriority,
  listActiveClientPriorities,
  parsePriorityInput,
  setClientPriority,
} from "../../utils/clients/clientPriority.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { broadcastSupervisionAlertUpdate } from "../../utils/supervision/supervisionAlerts.js";
import { refreshClientMonitoring } from "../../services/supervision/clientMonitoringRefresh.js";
const router = express.Router();
/** Le centre de supervision masque ou réaffiche aussitôt les alertes de l'entreprise. */
function announceClientMute(clientId, suspended) {
  broadcastSupervisionAlertUpdate({
    type: "client_mute",
    clientId,
    suspended: Boolean(suspended),
    at: new Date().toISOString(),
  });
}
function parseDurationMinutes(value) {
  const n = Number.parseInt(String(value), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}
router.get("/client-policy/:clientId", verifyJWT, async (req, res) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!clientId)
      return res.status(400).json({
        error: "clientId required",
      });
    const policy = await getClientMonitoringAlertPolicy(clientId);
    if (!policy)
      return res.status(404).json({
        error: "Client not found",
      });
    res.json({
      policy,
      suspended: Boolean(policy.suspended),
    });
  } catch (err) {
    console.error("[equipment-monitoring-alerts] GET client-policy:", err.message);
    res.status(500).json({
      error: "Server error",
    });
  }
});
router.put(
  "/client-policy/:clientId",
  verifyJWT,
  requireAnyPermission("supervision.manage", "clients.edit"),
  async (req, res) => {
    try {
      const clientId = Number(req.params.clientId);
      if (!clientId)
        return res.status(400).json({
          error: "clientId required",
        });
      const { suspensionType, suspendedUntil, durationMinutes, reason } = req.body || {};
      if (
        suspensionType === "none" ||
        suspensionType === null ||
        suspensionType === "" ||
        suspensionType === "active"
      ) {
        const policy = await clearClientMonitoringAlertSuspension(clientId);
        if (!policy)
          return res.status(404).json({
            error: "Client not found",
          });
        announceClientMute(clientId, false);
        // Un problème encore présent à la fin de la sourdine doit alerter tout de suite.
        refreshClientMonitoring(clientId)
          .then(() => announceClientMute(clientId, false))
          .catch((err) => console.warn("[client-unmute] refresh:", err?.message || err));
        return res.json({
          policy,
          suspended: false,
        });
      }
      if (suspensionType !== "temporary" && suspensionType !== "permanent") {
        return res.status(400).json({
          error: "Invalid suspensionType (temporary|permanent|none)",
        });
      }
      let untilIso = suspendedUntil || null;
      if (suspensionType === "temporary" && !untilIso) {
        const minutes = parseDurationMinutes(durationMinutes) || 1440;
        untilIso = new Date(Date.now() + minutes * 60 * 1000).toISOString();
      }
      const policy = await setClientMonitoringAlertSuspension({
        clientId,
        suspensionType,
        suspendedUntil: suspensionType === "temporary" ? untilIso : null,
        suspendedBy: req.user?.id || null,
        suspensionReason: reason || null,
      });
      if (!policy)
        return res.status(404).json({
          error: "Client not found",
        });
      announceClientMute(clientId, policy.suspended);
      res.json({
        policy,
        suspended: Boolean(policy.suspended),
      });
    } catch (err) {
      console.error("[equipment-monitoring-alerts] PUT client-policy:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
/** Le centre de supervision recharge ses alertes : tri, badge et bandeau suivent aussitôt. */
function announceClientPriority(clientId) {
  broadcastSupervisionAlertUpdate({
    type: "client_priority",
    clientId,
    at: new Date().toISOString(),
  });
}
/** Clients en période de priorité aujourd'hui (bandeau du centre et du mode TV). */
router.get(
  "/client-priorities/active",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage"),
  async (_req, res) => {
    try {
      res.json({ priorities: await listActiveClientPriorities() });
    } catch (err) {
      console.error("[equipment-monitoring-alerts] GET client-priorities/active:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);
router.get("/client-priority/:clientId", verifyJWT, async (req, res) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!clientId) return res.status(400).json({ error: "clientId required" });
    const priority = await getClientPriority(clientId);
    if (!priority) return res.status(404).json({ error: "Client not found" });
    res.json({ priority });
  } catch (err) {
    console.error("[equipment-monitoring-alerts] GET client-priority:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});
router.put(
  "/client-priority/:clientId",
  verifyJWT,
  requireAnyPermission("supervision.manage", "clients.edit"),
  async (req, res) => {
    try {
      const clientId = Number(req.params.clientId);
      if (!clientId) return res.status(400).json({ error: "clientId required" });
      const parsed = parsePriorityInput(req.body || {});
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      const priority = await setClientPriority(clientId, parsed.value, req.user?.id);
      if (!priority) return res.status(404).json({ error: "Client not found" });
      announceClientPriority(clientId);
      res.json({ priority });
    } catch (err) {
      console.error("[equipment-monitoring-alerts] PUT client-priority:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);
router.delete(
  "/client-priority/:clientId",
  verifyJWT,
  requireAnyPermission("supervision.manage", "clients.edit"),
  async (req, res) => {
    try {
      const clientId = Number(req.params.clientId);
      if (!clientId) return res.status(400).json({ error: "clientId required" });
      const priority = await clearClientPriority(clientId, req.user?.id);
      if (!priority) return res.status(404).json({ error: "Client not found" });
      announceClientPriority(clientId);
      res.json({ priority });
    } catch (err) {
      console.error("[equipment-monitoring-alerts] DELETE client-priority:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);
router.post(
  "/by-client/:clientId/enable-all",
  verifyJWT,
  requireAnyPermission("supervision.manage", "clients.edit"),
  async (req, res) => {
    try {
      const clientId = Number(req.params.clientId);
      if (!clientId)
        return res.status(400).json({
          error: "clientId required",
        });
      const families = Array.isArray(req.body?.families) ? req.body.families : null;
      const result = await enableMonitoringAlertsForClient(clientId, {
        equipmentFamilies: families,
      });
      res.json(result);
    } catch (err) {
      console.error("[equipment-monitoring-alerts] enable-all:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
router.get("/by-client/:clientId", verifyJWT, async (req, res) => {
  try {
    const clientId = Number(req.params.clientId);
    if (!clientId)
      return res.status(400).json({
        error: "clientId required",
      });
    const result = await pool.query(
      `SELECT * FROM v_b_equipment_monitoring_alerts WHERE client_id = $1`,
      [clientId],
    );
    const map = {};
    for (const row of result.rows) {
      const key = `${row.equipment_id}:${row.equipment_family}`;
      const settings = {
        alertsEnabled: Boolean(row.alerts_enabled),
        suspensionType: row.suspension_type,
        suspendedUntil: row.suspended_until,
      };
      map[key] = {
        alertsEnabled: settings.alertsEnabled,
        suspended: isAlertSuspensionActive(settings),
        blocked: !areMonitoringAlertsEnabled({
          alertsEnabled: settings.alertsEnabled,
          suspensionType: settings.suspensionType,
          suspendedUntil: settings.suspendedUntil,
        }),
        suspensionType: row.suspension_type,
        suspendedUntil: row.suspended_until,
        lastKnownStatus: row.last_known_status,
        lastTicketId: row.last_ticket_id,
      };
    }
    res.json({
      alerts: map,
    });
  } catch (err) {
    console.error("[equipment-monitoring-alerts] GET by-client:", err.message);
    res.status(500).json({
      error: "Server error",
    });
  }
});
router.get("/:clientId/:equipmentId", verifyJWT, async (req, res) => {
  try {
    const clientId = Number(req.params.clientId);
    const equipmentId = String(req.params.equipmentId || "").trim();
    const family =
      resolveEquipmentFamilyKey(req.query.family || req.query.type) ||
      String(req.query.family || "").trim();
    if (!clientId || !equipmentId || !family) {
      return res.status(400).json({
        error: "clientId, equipmentId et family required",
      });
    }
    const settings = await getEquipmentAlertSettings(clientId, equipmentId, family);
    res.json({
      settings: settings || null,
      suspended: isAlertSuspensionActive(settings),
      alertsEnabled: settings == null ? true : Boolean(settings.alertsEnabled),
    });
  } catch (err) {
    console.error("[equipment-monitoring-alerts] GET:", err.message);
    res.status(500).json({
      error: "Server error",
    });
  }
});
router.put("/:clientId/:equipmentId", verifyJWT, async (req, res) => {
  try {
    const clientId = Number(req.params.clientId);
    const equipmentId = String(req.params.equipmentId || "").trim();
    const {
      family,
      type,
      equipmentName,
      suspensionType,
      suspendedUntil,
      durationMinutes,
      reason,
      alertsEnabled,
    } = req.body || {};
    const equipmentFamily = resolveEquipmentFamilyKey(family || type);
    if (!clientId || !equipmentId || !equipmentFamily) {
      return res.status(400).json({
        error: "clientId, equipmentId et family required",
      });
    }
    const result = await applyEquipmentAlertSettings({
      clientId,
      equipmentId,
      equipmentFamily,
      equipmentName,
      suspensionType,
      alertsEnabled,
      durationMinutes,
      suspendedUntil,
      reason,
      suspendedBy: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    console.error("[equipment-monitoring-alerts] PUT:", err.message);
    const status = err.status || (/required|Invalid |not monitored/i.test(err.message) ? 400 : 500);
    res.status(status).json({
      error: err.message || "Server error",
      code: err.code || undefined,
    });
  }
});
export default router;
