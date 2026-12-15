/**
 * Socle commun des sources tierces (Bitdefender, HYCU, UniFi, Mailinblack, OVH) :
 * chaque source construit la liste des alertes voulues pour un périmètre (un client),
 * ce module les ouvre dans le centre de supervision et résout celles qui ont disparu.
 *
 * Le centre ne fait aucun appel aux API : il lit la table des alertes. Seuls les
 * pollers de `services/integrationAlertsPoller.js` interrogent les outils, à cadence lente.
 */
import { pool } from "../../../database/db.js";
import {
  isSupervisionAlertAllowedBySource,
  isSupervisionFamilyMonitored,
} from "../supervisionAlertRules.js";

function slugKey(value, max = 80) {
  return (
    String(value ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max) || "x"
  );
}

/**
 * Construit une alerte au format attendu par `ensureSupervisionAlertsSeen`.
 * `queueItemId` = `<prefix><clientId>:<scope>:<key>` : stable d'un relevé à l'autre.
 */
export function buildIntegrationAlert({
  prefix,
  source,
  clientId,
  clientName = null,
  scope,
  key,
  severity = "warning",
  service,
  output,
  equipmentId = null,
  equipmentName = null,
  family = null,
  criterionKey = null,
  domain = "devices",
  staleAfterMinutes = null,
  meta = {},
}) {
  const queueItemId = `${prefix}${clientId}:${slugKey(scope, 60)}:${slugKey(key, 80)}`;
  const label = severity === "critical" ? "Critical" : severity === "info" ? "Info" : "Warning";
  const title = `${label} - ${service}`;
  return {
    id: queueItemId,
    queueItemId,
    domain,
    severity,
    clientId,
    equipmentId,
    title,
    label: title,
    subtitle: equipmentName || null,
    raisedAt: null,
    meta: {
      criterionKey:
        criterionKey || (severity === "critical" ? "monitor_critical" : "monitor_warning"),
      family,
      serviceName: service,
      serviceKey: key,
      fingerprint: `${severity}|${source}|${key}`,
      pluginOutput: output,
      clientName,
      equipmentName,
      source,
      ...(staleAfterMinutes ? { staleAfterMinutes } : {}),
      ...meta,
    },
  };
}

/**
 * Règles d'alerte : type de matériel non surveillé (toutes sources) et réglage
 * « Par provenance » de l'outil (coupé, ou critiques seulement).
 */
export function filterIntegrationAlertsByRules(alerts, rules) {
  return (Array.isArray(alerts) ? alerts : []).filter(
    (alert) =>
      (!alert.meta?.family || isSupervisionFamilyMonitored(alert.meta.family, rules)) &&
      isSupervisionAlertAllowedBySource(alert, rules),
  );
}

async function filterMuted(clientId, alerts) {
  const { getClientMonitoringAlertPolicy, isClientMonitoringAlertsSuspended } =
    await import("../clientMonitoringAlerts.js");
  const { areMonitoringAlertsEnabled, getEquipmentAlertSettings } =
    await import("../equipmentMonitoringAlerts.js");
  const { getSupervisionAlertRules } = await import("../supervisionAlertRules.js");
  const policy = await getClientMonitoringAlertPolicy(clientId).catch(() => null);
  if (policy && isClientMonitoringAlertsSuspended(policy)) return [];
  const rules = await getSupervisionAlertRules().catch(() => null);
  if (rules) alerts = filterIntegrationAlertsByRules(alerts, rules);
  const muted = new Set();
  const byEquipment = new Map();
  for (const alert of alerts) {
    if (alert.equipmentId && !byEquipment.has(alert.equipmentId)) {
      byEquipment.set(alert.equipmentId, alert.meta?.family || null);
    }
  }
  for (const [equipmentId, family] of byEquipment) {
    const settings = await getEquipmentAlertSettings(clientId, equipmentId, family).catch(
      () => null,
    );
    if (settings && !areMonitoringAlertsEnabled(settings)) muted.add(equipmentId);
  }
  return alerts.filter((alert) => !alert.equipmentId || !muted.has(alert.equipmentId));
}

/**
 * Applique le résultat d'un relevé : ouvre les alertes voulues, résout celles du même
 * périmètre (`prefix` + `clientId` [+ `scopes`]) que l'outil ne signale plus.
 * `scopes` limite la résolution aux sous-périmètres réellement relus : un tenant en
 * erreur ne doit pas fermer ses alertes.
 */
export async function reconcileIntegrationAlerts({ prefix, clientId, desired, reason, scopes }) {
  const { autoResolveSupervisionAlertsByQueueItemIds, ensureSupervisionAlertsSeen } =
    await import("../supervisionAlerts.js");
  const wanted = await filterMuted(clientId, Array.isArray(desired) ? desired : []);
  if (wanted.length) await ensureSupervisionAlertsSeen(wanted);
  const wantedIds = new Set(wanted.map((alert) => alert.queueItemId));
  const patterns = (scopes && scopes.length ? scopes.map((s) => slugKey(s, 60)) : [null]).map(
    (scope) => (scope ? `${prefix}${clientId}:${scope}:%` : `${prefix}${clientId}:%`),
  );
  const { rows } = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE queue_item_id LIKE ANY($1::text[]) AND status = ANY($2) AND deleted_at IS NULL`,
    [patterns, ["open", "acked", "linked"]],
  );
  const stale = rows.map((row) => row.queue_item_id).filter((id) => !wantedIds.has(id));
  const resolved = stale.length
    ? await autoResolveSupervisionAlertsByQueueItemIds(stale, { reason })
    : 0;
  return { open: wanted.length, resolved };
}

/** Jours restants avant une date (négatif si dépassée), null si illisible. */
export function daysUntil(value, now = Date.now()) {
  if (!value) return null;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((t - now) / 86400000);
}

/** Alerte d'échéance : critique si dépassée ou < `criticalDays`, avertissement si < `warnDays`. */
export function expirySeverity(days, { warnDays = 30, criticalDays = 7 } = {}) {
  if (days == null) return null;
  if (days < criticalDays) return "critical";
  if (days < warnDays) return "warning";
  return null;
}

/**
 * Drapeau `INTEGRATION_<X>_ENABLED` : "false" coupe la source ; sinon active si les
 * identifiants requis sont renseignés.
 */
export async function isIntegrationConfigured(flagKey, requiredKeys = []) {
  const { getSettingsMap } = await import("../../platform/settingsHelper.js");
  try {
    const map = await getSettingsMap([flagKey, ...requiredKeys]);
    const raw = `${map[flagKey] ?? ""}`.toLowerCase();
    if (raw === "false") return false;
    if (raw === "true" && !requiredKeys.length) return true;
    return requiredKeys.every((key) => `${map[key] ?? ""}`.trim().length > 0);
  } catch {
    return false;
  }
}
