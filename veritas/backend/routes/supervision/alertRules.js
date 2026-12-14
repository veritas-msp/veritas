import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { sendRouteError } from "../../utils/routeErrors.js";
import {
  buildDefaultSupervisionAlertRules,
  getSupervisionAlertRules,
  getSupervisionAlertRulesPayload,
  listUnmonitoredSupervisionFamilies,
  saveSupervisionAlertRules,
} from "../../utils/supervision/supervisionAlertRules.js";
import {
  getSupervisionDisplaySettings,
  saveSupervisionDisplaySettings,
} from "../../utils/supervision/supervisionDisplaySettings.js";
import { pool } from "../../database/db.js";
import { autoResolveSupervisionAlertsByQueueItemIds } from "../../utils/supervision/supervisionAlerts.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../../utils/supervision/equipmentLifecycleSupervisionReconcile.js";
const router = express.Router();

/**
 * Type de matériel qu'on ne surveille plus : ses alertes ouvertes se ferment tout de suite,
 * quelle que soit leur source (sans attendre la prochaine synchro de chaque outil).
 */
async function resolveAlertsOfUnmonitoredFamilies(rules) {
  const families = listUnmonitoredSupervisionFamilies(rules);
  if (!families.length) return 0;
  const { rows } = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE status = ANY($1::text[])
        AND deleted_at IS NULL
        AND LOWER(COALESCE(meta->>'family', '')) = ANY($2::text[])`,
    [["open", "acked", "linked"], families],
  );
  if (!rows.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(
    rows.map((row) => row.queue_item_id),
    { reason: "family_unmonitored", immediate: true },
  );
}
router.get(
  "/",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage", "admin_panel.supervision_alerts"),
  async (_req, res) => {
    try {
      const rules = await getSupervisionAlertRules({
        fresh: true,
      });
      res.json(getSupervisionAlertRulesPayload(rules));
    } catch (err) {
      console.error("[supervision-alert-rules] GET:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
router.put(
  "/",
  verifyJWT,
  requireAnyPermission("supervision.manage", "admin_panel.supervision_alerts"),
  async (req, res) => {
    try {
      const incoming = req.body?.rules;
      if (!incoming || typeof incoming !== "object") {
        return res.status(400).json({
          error: "rules required (object per family)",
        });
      }
      const saved = await saveSupervisionAlertRules(incoming);
      resolveAlertsOfUnmonitoredFamilies(saved).catch((err) => {
        console.warn("[supervision-alert-rules] unmonitored families:", err?.message || err);
      });
      reconcileEquipmentLifecycleSupervisionAlerts({ force: true }).catch((err) => {
        console.warn(
          "[supervision-alert-rules] lifecycle reconcile after save:",
          err?.message || err,
        );
      });
      res.json(getSupervisionAlertRulesPayload(saved));
    } catch (err) {
      sendRouteError(res, "[supervision-alert-rules] PUT", err);
    }
  },
);
router.get(
  "/defaults",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage", "admin_panel.supervision_alerts"),
  (_req, res) => {
    res.json(getSupervisionAlertRulesPayload(buildDefaultSupervisionAlertRules()));
  },
);
/** Affichage du centre (vitesse du bandeau « clients prioritaires », écran mural compris). */
router.get(
  "/display",
  verifyJWT,
  requireAnyPermission("supervision.view", "supervision.manage", "admin_panel.supervision_alerts"),
  async (_req, res) => {
    try {
      res.json(await getSupervisionDisplaySettings());
    } catch (err) {
      sendRouteError(res, "[supervision-alert-rules] GET display", err);
    }
  },
);
router.put(
  "/display",
  verifyJWT,
  requireAnyPermission("supervision.manage", "admin_panel.supervision_alerts"),
  async (req, res) => {
    try {
      res.json(await saveSupervisionDisplaySettings(req.body || {}));
    } catch (err) {
      sendRouteError(res, "[supervision-alert-rules] PUT display", err);
    }
  },
);
export default router;
