import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { requirePro } from "../../middleware/edition.js";
import { sendRouteError } from "../../utils/routeErrors.js";
import {
  SUPERVISION_ALERT_SOURCES,
  buildDefaultSupervisionAlertRules,
  getSupervisionAlertRules,
  getSupervisionAlertRulesPayload,
  isSupervisionAlertAllowedBySource,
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
/**
 * Outil coupé, ou réglé sur « critiques seulement » (Par provenance) : ses alertes ouvertes
 * (ou ses warnings) se ferment tout de suite, sans attendre la prochaine synchro de l'outil.
 */
async function resolveAlertsBlockedBySource(rules) {
  const restricted = SUPERVISION_ALERT_SOURCES.some(({ key }) => {
    const rule = rules?.__sources?.[key];
    return rule && (rule.enabled === false || rule.minSeverity === "critical");
  });
  if (!restricted) return 0;
  const { rows } = await pool.query(
    `SELECT queue_item_id, domain, severity, meta FROM v_b_supervision_alerts
      WHERE status = ANY($1::text[]) AND deleted_at IS NULL`,
    [["open", "acked", "linked"]],
  );
  const blocked = rows
    .filter(
      (row) =>
        !isSupervisionAlertAllowedBySource(
          {
            queueItemId: row.queue_item_id,
            domain: row.domain,
            severity: row.severity,
            meta: row.meta,
          },
          rules,
        ),
    )
    .map((row) => row.queue_item_id);
  if (!blocked.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(blocked, {
    reason: "source_disabled",
    immediate: true,
  });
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
  // Alert rules are read by everyone (supervision runs on the defaults) but set up in Veritas Pro.
  requirePro,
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
      resolveAlertsBlockedBySource(saved).catch((err) => {
        console.warn("[supervision-alert-rules] blocked sources:", err?.message || err);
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
  // Alert rules are read by everyone (supervision runs on the defaults) but set up in Veritas Pro.
  requirePro,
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
