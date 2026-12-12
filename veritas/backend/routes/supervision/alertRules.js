import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission, requireAnyPermission } from "../../middleware/permissions.js";
import {
  buildDefaultSupervisionAlertRules,
  getSupervisionAlertRules,
  getSupervisionAlertRulesPayload,
  listUnmonitoredSupervisionFamilies,
  saveSupervisionAlertRules,
} from "../../utils/supervisionAlertRules.js";
import { pool } from "../../database/db.js";
import { autoResolveSupervisionAlertsByQueueItemIds } from "../../utils/supervisionAlerts.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../../utils/equipmentLifecycleSupervisionReconcile.js";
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
      console.error("[supervision-alert-rules] PUT:", err.message);
      const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
      res.status(status).json({
        error: err.message || "Server error",
      });
    }
  },
);
router.get("/defaults", verifyJWT, requirePermission("supervision.view"), (_req, res) => {
  res.json(getSupervisionAlertRulesPayload(buildDefaultSupervisionAlertRules()));
});
export default router;
