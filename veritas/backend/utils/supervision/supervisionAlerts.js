import { pool } from "../../database/db.js";
import { broadcastSupervisionAlertUpdate } from "./supervisionAlertStream.js";
import { dedupeSupervisionAlertsForEquipment } from "./supervisionAlertDedup.js";
import { listCheckmkHistoryItems } from "../../routes/integrations/checkmk/equipmentMonitoringSync.js";
import { ensureSupervisionAlertsSchema } from "../../services/schema/ensureSupervisionAlertsSchema.js";
import { formatMonitorIssueLabel } from "./monitorIssueLabel.js";
import {
  SUPERVISION_ALERT_CRITERIA,
  getSupervisionAlertRules,
  isRetiredSupervisionCriterion,
  isSupervisionCriterionEnabled,
  isSupervisionSourceAlertAllowed,
  isSupervisionSourceNotifying,
  resolveSupervisionAlertSourceKey,
} from "./supervisionAlertRules.js";
import {
  getCheckmkMonitoringSettings,
  isCheckmkSyncStale,
} from "../integrations/checkmkMonitoringSettings.js";
import {
  areMonitoringAlertsEnabled,
  isAlertSuspensionActive,
  resolveAlertStatusFromSettings,
} from "./equipmentMonitoringAlerts.js";
import { isClientMonitoringAlertsSuspended } from "./clientMonitoringAlerts.js";
import { loadActivePrioritiesByClientIds, toAlertPriority } from "../clients/clientPriority.js";
import { notifyPriorityAlertsArrivedInBackground } from "../../services/supervision/supervisionPriorityNotifier.js";
import {
  getTicketStatus,
  isTicketOpenStatus,
  noteTicketOfRecurringAlert,
  noteTicketsOfResolvedAlerts,
} from "./supervisionTicketFollowUp.js";
import {
  interventionForNewAlert,
  interventionForRecurringAlert,
  mapInterventionsById,
  onSupervisionAlertsClosed,
} from "./supervisionInterventions.js";

const ACTIVE_STATUSES = new Set(["open", "acked", "linked"]);
const CLOSE_REASONS = new Set(["resolved", "dismissed"]);
/** Avoid reopening the same resolved alert when a sync runs again too soon. */
const ALERT_REOPEN_COOLDOWN_MS = 5 * 60 * 1000;
/**
 * Période d'observation : l'outil ne signale plus le problème, l'alerte passe « en
 * observation » et ne se résout qu'après ce délai sans rechute (anti-clignotement).
 */
const ALERT_OBSERVATION_MS = (() => {
  const minutes = Number(process.env.SUPERVISION_OBSERVATION_MINUTES);
  return (Number.isFinite(minutes) && minutes >= 0 ? minutes : 10) * 60 * 1000;
})();
/** Raisons de fermeture qui ne passent pas par l'observation. */
const IMMEDIATE_RESOLVE_REASONS = new Set(["criterion_retired"]);
const CRITERION_LABEL_BY_KEY = new Map(SUPERVISION_ALERT_CRITERIA.map((c) => [c.key, c.label]));

/**
 * Alerts owned by a monitoring reconcile (Checkmk "mk:", Proxmox "pve:"): they open and
 * close with the monitored state.
 */
/** An integration alert not seen by its sync for this long is shown as stale. */
const INTEGRATION_STALE_MS = 2 * 60 * 60 * 1000;

/** Préfixes des alertes tenues par une synchro d'intégration (Proxmox, virtualisation, sources tierces). */
const INTEGRATION_QUEUE_PREFIXES = ["pve:", "virt:", "bd:", "hycu:", "unifi:", "mib:", "ovh:"];

function isIntegrationQueueItemId(queueItemId) {
  const id = String(queueItemId || "");
  return INTEGRATION_QUEUE_PREFIXES.some((prefix) => id.startsWith(prefix));
}

export function isMonitoringQueueItemId(queueItemId) {
  const id = String(queueItemId || "");
  return id.startsWith("mk:") || isIntegrationQueueItemId(id);
}

function msSince(value) {
  if (!value) return Number.POSITIVE_INFINITY;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return Date.now() - t;
}

/**
 * Meta d'une alerte déjà ouverte qu'un relevé vient rafraîchir. La provenance (webhook,
 * synchro…) reste celle de l'ouverture : un relevé par un autre canal ne la réécrit pas.
 */
export function metaForRefresh(currentMeta, incomingMeta) {
  const next = { ...(incomingMeta || {}) };
  if (currentMeta?.channel) delete next.channel;
  return next;
}

function sameAlertFingerprint(existingMeta, nextMeta) {
  const a = String(existingMeta?.fingerprint || "").trim();
  const b = String(nextMeta?.fingerprint || "").trim();
  if (!a || !b) return false;
  return a === b;
}

function isBareAlertText(value) {
  return /^(warning|critical|crit|warn|info|monitor_warning|monitor_critical)$/i.test(
    String(value || "").trim(),
  );
}

function isCrypticMonitorTitle(value) {
  // e.g. "Critical - /" left after mangling "Filesystem E:/"
  return /[-–—]\s*\/\s*$/.test(String(value || "").trim());
}

function isRicherAlertText(next, prev) {
  const a = String(next || "").trim();
  const b = String(prev || "").trim();
  if (!a) return false;
  if (!b) return true;
  if (a === b) return false;
  // Correct known mangled labels (e.g. "expirede", "Since le …").
  if (/\bexpirede\b/i.test(b) && !/\bexpirede\b/i.test(a)) return true;
  if (/\bsince\s+le\b/i.test(b) && !/\bsince\s+le\b/i.test(a)) return true;
  if (isBareAlertText(b) && !isBareAlertText(a)) return true;
  if (isCrypticMonitorTitle(b) && !isCrypticMonitorTitle(a)) return true;
  if ((a.includes(" - ") || a.includes(" — ")) && !(b.includes(" - ") || b.includes(" — ")))
    return true;
  if (a.length >= b.length + 4) return true;
  return false;
}

function criterionDisplayLabel(criterionKey) {
  const key = String(criterionKey || "").trim();
  if (!key) return null;
  return CRITERION_LABEL_BY_KEY.get(key) || key;
}

/** Corrige les titres mangled persistés (expirede / Since le / Maintenance license…). */
function sanitizeSupervisionAlertTitle(raw) {
  let t = String(raw || "").trim();
  if (!t) return t;
  t = t.replace(/\bexpirede\b/gi, "expirée");
  t = t.replace(/\bSince\s+le\b/g, "depuis le");
  t = t.replace(/\bMaintenance license\b/gi, "Licence de maintenance");
  t = t.replace(/\bLicence maintenance\b/gi, "Licence de maintenance");
  t = t.replace(/\bIP not set\b/gi, "IP non renseignée");
  t = t.replace(/\bNot mapped to (?:CheckMK|supervision)\b/gi, "Non mappé à une supervision");
  t = t.replace(/\bNo monitoring data\b/gi, "Sans données supervision");
  t = t.replace(/\bBattery to replace\b/gi, "Batterie à remplacer");
  t = t.replace(/\bBattery to monitor\b/gi, "Batterie à surveiller");
  t = t.replace(/\s*[—–-]\s*(depuis le)\s+/gi, " $1 ");
  t = t.replace(/\s+[—–-]\s+/g, " - ");
  t = t.replace(/\s{2,}/g, " ").trim();
  if (t) t = t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

function buildMonitoringEventTitle(event) {
  const criterionKey = event?.criterion_key || null;
  const payload = event?.payload && typeof event.payload === "object" ? event.payload : {};
  const detail = payload.detail && typeof payload.detail === "object" ? payload.detail : payload;
  const baseLabel = criterionDisplayLabel(criterionKey);
  if (criterionKey === "monitor_warning" || criterionKey === "monitor_critical") {
    return formatMonitorIssueLabel(baseLabel || criterionKey, detail);
  }
  if (baseLabel) return baseLabel;
  return event?.event_type || "alert";
}

const ALERT_SELECT_WITH_ACTORS = `
  a.*,
  NULLIF(TRIM(COALESCE(c.name, '')), '') AS client_name,
  COALESCE(NULLIF(TRIM(ack_u.username), ''), NULLIF(TRIM(ack_u.email), '')) AS acked_by_name,
  COALESCE(NULLIF(TRIM(cls_u.username), ''), NULLIF(TRIM(cls_u.email), '')) AS closed_by_name
`;

/**
 * Provenance en toutes lettres (outil, canal), pour retrouver « checkmk webhook » ou
 * « bitdefender api » dans l'historique. Même lecture que l'écran (préfixe + meta.channel).
 */
const HISTORY_SOURCE_TEXT = `CASE
    WHEN a.queue_item_id LIKE 'mk:%' THEN CONCAT('checkmk ',
      CASE WHEN a.meta->>'channel' = 'webhook' THEN 'webhook' ELSE 'synchronisation sync' END)
    WHEN a.queue_item_id LIKE 'pve:%' THEN 'proxmox synchronisation sync'
    WHEN a.queue_item_id LIKE 'virt:%' THEN CONCAT(
      REPLACE(COALESCE(NULLIF(a.meta->>'source', ''), 'hyperv'), 'hyperv', 'hyperv hyper-v'),
      ' synchronisation sync')
    WHEN a.queue_item_id LIKE 'bd:%' THEN 'bitdefender api'
    WHEN a.queue_item_id LIKE 'hycu:%' THEN 'hycu api'
    WHEN a.queue_item_id LIKE 'unifi:%' THEN 'unifi ubiquiti api'
    WHEN a.queue_item_id LIKE 'mib:%' THEN 'mailinblack api'
    WHEN a.queue_item_id LIKE 'ovh:%' THEN 'ovh ovhcloud api'
    WHEN a.queue_item_id LIKE 'life:%' THEN 'veritas inventaire inventory'
    WHEN a.queue_item_id LIKE 'rmm-%' OR a.domain = 'rmm' THEN 'veritas agent rmm'
    ELSE 'veritas'
  END`;

/** Texte où chercher dans l'historique (alerte, client, intervenants, équipement, Checkmk). */
const HISTORY_SEARCH_TEXT = `LOWER(CONCAT_WS(' ',
  a.title, a.subtitle, a.label, a.queue_item_id, a.equipment_id, a.ref_key, a.note,
  a.severity, a.status, a.linked_ticket_id::text, a.linked_ticket_kind,
  c.name, ack_u.username, ack_u.email, cls_u.username, cls_u.email,
  a.meta->>'clientName', a.meta->>'equipmentName', a.meta->>'hostName',
  a.meta->>'serviceName', a.meta->>'serviceKey', a.meta->>'pluginOutput',
  a.meta->>'criterionKey', a.meta->>'family', a.meta->>'fingerprint', a.meta->>'ip',
  ce.name, ce.item_key, ce.data->>'ip', ce.data->>'nom', ce.data->>'name',
  ce.data->>'numeroSerie', ce.data->>'serial', ce.data->>'adresseMac', ce.data->>'mac',
  ce.data->>'modele', ce.data->>'model', mk.checkmk_host_name, mk.checkmk_site,
  ${HISTORY_SOURCE_TEXT}
))`;

const ALERT_ACTOR_JOINS = `
  LEFT JOIN v_b_clients c ON c.id = a.client_id
  LEFT JOIN v_b_users ack_u ON ack_u.id = a.acked_by
  LEFT JOIN v_b_users cls_u ON cls_u.id = a.closed_by
`;

function resolveAlertClientName(row) {
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  return String(row?.client_name || meta.clientName || meta.client_name || "").trim() || null;
}

function mapAlert(row) {
  if (!row) return null;
  return {
    id: row.id,
    queueItemId: row.queue_item_id,
    domain: row.domain,
    severity: row.severity,
    clientId: row.client_id,
    clientName: resolveAlertClientName(row),
    equipmentId: row.equipment_id,
    refKey: row.ref_key,
    title: sanitizeSupervisionAlertTitle(row.title),
    subtitle: row.subtitle,
    label: sanitizeSupervisionAlertTitle(row.label || row.title),
    status: row.status,
    ackedAt: row.acked_at,
    ackedBy: row.acked_by,
    ackedByName: row.acked_by_name || null,
    closedAt: row.closed_at,
    closedBy: row.closed_by,
    closedByName: row.closed_by_name || null,
    closedReason: row.closed_reason,
    linkedTicketId: row.linked_ticket_id,
    linkedTicketKind: row.linked_ticket_kind,
    linkedTicketNumber:
      row.linked_ticket_number != null && String(row.linked_ticket_number).trim()
        ? String(row.linked_ticket_number).trim()
        : row.meta && typeof row.meta === "object" && row.meta.linkedTicketNumber != null
          ? String(row.meta.linkedTicketNumber).trim() || null
          : null,
    linkedEventId: row.linked_event_id,
    parentAlertId: row.parent_alert_id || null,
    parentQueueItemId: row.parent_queue_item_id || null,
    parentTitle: row.parent_title ? sanitizeSupervisionAlertTitle(row.parent_title) : null,
    childCount: Number(row.child_count) || 0,
    mergedAt: row.merged_at || null,
    mergedBy: row.merged_by || null,
    note: row.note,
    meta: row.meta || {},
    deletedAt: row.deleted_at || null,
    deletedBy: row.deleted_by || null,
    lastSeenAt: row.last_seen_at,
    interventionId: row.intervention_id || null,
    recoveringSince: row.recovering_since || null,
    occurrences: Number(row.occurrences) || 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Joint le résumé de l'intervention (intervenant, journal, suites) à chaque alerte. */
async function attachInterventions(alerts = []) {
  const list = Array.isArray(alerts) ? alerts : [];
  const ids = list.map((alert) => alert?.interventionId).filter(Boolean);
  if (!ids.length) return list.map((alert) => ({ ...alert, intervention: null }));
  const byId = await mapInterventionsById(ids).catch(() => new Map());
  return list.map((alert) => ({
    ...alert,
    intervention: alert?.interventionId ? byId.get(String(alert.interventionId)) || null : null,
  }));
}

/** Alertes rattachées à des interventions (actives ou résolues). */
export async function listSupervisionAlertsByInterventionIds(interventionIds = []) {
  await ensureSupervisionAlertsSchema();
  const ids = [...new Set((interventionIds || []).map((id) => String(id || "")).filter(Boolean))];
  if (!ids.length) return [];
  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.intervention_id = ANY($1::uuid[])
       AND a.deleted_at IS NULL
     ORDER BY CASE WHEN a.status = 'closed' THEN 1 ELSE 0 END, a.created_at DESC`,
    [ids],
  );
  return result.rows.map(mapAlert);
}

/** Enrichit une liste d’alertes mappées avec parent / nombre d’enfants (actifs). */
function attachMergeRelations(alerts = []) {
  const list = Array.isArray(alerts) ? alerts.filter(Boolean) : [];
  if (!list.length) return list;
  const byId = new Map(list.map((alert) => [String(alert.id), alert]));
  const childCountByParent = new Map();
  for (const alert of list) {
    const parentId = String(alert.parentAlertId || "").trim();
    if (!parentId) continue;
    childCountByParent.set(parentId, (childCountByParent.get(parentId) || 0) + 1);
  }
  return list.map((alert) => {
    const id = String(alert.id);
    const parentId = String(alert.parentAlertId || "").trim() || null;
    const parent = parentId ? byId.get(parentId) : null;
    return {
      ...alert,
      parentAlertId: parentId,
      parentQueueItemId: parent?.queueItemId || alert.parentQueueItemId || null,
      parentTitle: parent?.title || alert.parentTitle || null,
      childCount: childCountByParent.get(id) || Number(alert.childCount) || 0,
    };
  });
}

function clip(value, max) {
  if (value == null) return null;
  const text = String(value);
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function mapEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertId: row.alert_id,
    action: row.action,
    actorUserId: row.actor_user_id,
    actorName: row.actor_name || null,
    oldStatus: row.old_status,
    newStatus: row.new_status,
    note: row.note,
    meta: row.meta || {},
    createdAt: row.created_at,
  };
}

async function insertEvent(
  client,
  { alertId, action, actorUserId, oldStatus, newStatus, note, meta },
) {
  const result = await client.query(
    `INSERT INTO v_b_supervision_alert_events
      (alert_id, action, actor_user_id, old_status, new_status, note, meta)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING *`,
    [
      alertId,
      action,
      actorUserId || null,
      oldStatus || null,
      newStatus || null,
      note || null,
      JSON.stringify(meta || {}),
    ],
  );
  return mapEvent(result.rows[0]);
}

async function getAlertByQueueItemId(client, queueItemId) {
  const result = await client.query(
    `SELECT * FROM v_b_supervision_alerts WHERE queue_item_id = $1 LIMIT 1`,
    [queueItemId],
  );
  return result.rows[0] || null;
}

function isRetiredIpAlertTitle(title) {
  const t = String(title || "")
    .trim()
    .toLowerCase();
  if (!t) return false;
  return (
    t === "ip not set" ||
    t === "ip non renseignée" ||
    t === "missing ip" ||
    /\bip not set\b/i.test(t) ||
    /\bip non renseignée\b/i.test(t)
  );
}

function isRetiredCentreAlert(alert) {
  if (!alert) return false;
  if (isRetiredSupervisionCriterion(alert.meta?.criterionKey)) return true;
  // Anciennes lignes device-… sans meta.criterionKey (titre seul).
  if (isRetiredIpAlertTitle(alert.title) || isRetiredIpAlertTitle(alert.label)) return true;
  return false;
}

/** Ferme les alertes dont le critère a été retiré du catalogue (ex. missing_ip). */
async function autoResolveRetiredSupervisionAlerts(alerts = []) {
  const ids = (Array.isArray(alerts) ? alerts : [])
    .filter(isRetiredCentreAlert)
    .map((a) => a.queueItemId)
    .filter(Boolean);
  if (!ids.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(ids, {
    reason: "criterion_retired",
    meta: { source: "criterion_retired" },
  });
}

export async function listActiveSupervisionAlerts() {
  await ensureSupervisionAlertsSchema();
  await closeObservedSupervisionAlerts().catch((err) =>
    console.warn("[supervision-alerts] observation sweep:", err?.message || err),
  );
  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.status = ANY($1)
       AND a.deleted_at IS NULL
     ORDER BY
       CASE a.severity
         WHEN 'critical' THEN 0
         WHEN 'warning' THEN 1
         ELSE 2
       END,
       COALESCE(a.created_at, a.last_seen_at) ASC`,
    [["open", "acked", "linked"]],
  );
  const mapped = result.rows.map(mapAlert).filter(Boolean);
  const retired = mapped.filter(isRetiredCentreAlert);
  if (retired.length) {
    await autoResolveRetiredSupervisionAlerts(retired).catch(() => 0);
  }
  const active = mapped.filter((a) => !isRetiredCentreAlert(a));
  const enriched = await enrichSupervisionAlertsLiveContext(active);
  return attachInterventions(attachMergeRelations(enriched));
}

/**
 * Ferme les alertes restées « en observation » assez longtemps sans rechute. Appelée à chaque
 * lecture de la file et par le poller, pour ne pas attendre la synchro suivante.
 */
export async function closeObservedSupervisionAlerts() {
  if (!ALERT_OBSERVATION_MS) return 0;
  const result = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE recovering_since IS NOT NULL
        AND recovering_since < NOW() - ($1::bigint * INTERVAL '1 millisecond')
        AND status = ANY($2::text[])
        AND deleted_at IS NULL
      LIMIT 500`,
    [ALERT_OBSERVATION_MS, ["open", "acked", "linked"]],
  );
  const ids = result.rows.map((row) => row.queue_item_id);
  if (!ids.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(ids, { reason: "observation_elapsed" });
}

function inferLifecycleCriterionKey(alert) {
  const existing = String(alert?.meta?.criterionKey || "").trim();
  if (existing) return existing;
  const t = `${alert?.title || ""} ${alert?.label || ""}`.toLowerCase();
  if (
    /\bgarantie\b/.test(t) &&
    (/\bbientôt\b/.test(t) || /\bsoon\b/.test(t) || /\bexpire le\b/.test(t))
  )
    return "warranty_soon";
  if (/\bgarantie\b/.test(t) && /\bexpir/.test(t)) return "warranty_expired";
  if (
    /licence de maintenance|maintenance license/.test(t) &&
    (/\bbientôt\b/.test(t) || /\bsoon\b/.test(t) || /\bexpire le\b/.test(t))
  ) {
    return "maintenance_soon";
  }
  if (/licence de maintenance|maintenance license/.test(t)) return "maintenance_expired";
  if (/\bbatterie\b/.test(t) && /\bsurveiller\b/.test(t)) return "battery_soon";
  if (/\bbatterie\b/.test(t) && (/\bremplacer\b/.test(t) || /\bexpir/.test(t)))
    return "battery_expired";
  return null;
}

function emaSettingsFromRow(row) {
  if (!row) return null;
  return {
    alertsEnabled: row.alerts_enabled !== false,
    suspensionType: row.suspension_type || null,
    suspendedUntil: row.suspended_until || null,
    suspensionReason: row.suspension_reason || null,
  };
}

async function enrichSupervisionAlertsLiveContext(alerts = []) {
  const list = Array.isArray(alerts) ? alerts.filter(Boolean) : [];
  if (!list.length) return list;

  const equipmentIds = [
    ...new Set(list.map((a) => String(a.equipmentId || "").trim()).filter(isUuid)),
  ];
  const clientIds = [
    ...new Set(list.map((a) => Number(a.clientId)).filter((id) => Number.isFinite(id) && id > 0)),
  ];
  const linkedTicketIds = [
    ...new Set(list.map((a) => String(a.linkedTicketId || "").trim()).filter(isUuid)),
  ];

  // Période de priorité du client (vendanges…) : à part, pour ne pas dépendre du correctif.
  const prioritiesPromise = loadActivePrioritiesByClientIds(clientIds).catch(() => new Map());
  const [mkSettings, rules, mkRes, emaRes, clientRes, eqRes, ticketNumberById] = await Promise.all([
    getCheckmkMonitoringSettings().catch(() => null),
    getSupervisionAlertRules().catch(() => null),
    equipmentIds.length
      ? queryOrEmpty(
          `SELECT equipment_id, last_synced_at, checkmk_host_name, checkmk_site
             FROM v_b_equipment_checkmk_monitoring
            WHERE equipment_id = ANY($1::uuid[])`,
          [equipmentIds],
        )
      : { rows: [] },
    equipmentIds.length
      ? queryOrEmpty(
          `SELECT client_id, equipment_id, equipment_family, alerts_enabled,
                  suspension_type, suspended_until, suspension_reason
             FROM v_b_equipment_monitoring_alerts
            WHERE equipment_id = ANY($1::uuid[])`,
          [equipmentIds],
        )
      : { rows: [] },
    clientIds.length
      ? queryOrEmpty(
          `SELECT id,
                  monitoring_alerts_suspension_type,
                  monitoring_alerts_suspended_until,
                  monitoring_alerts_suspension_reason
             FROM v_b_clients
            WHERE id = ANY($1::bigint[])`,
          [clientIds],
        )
      : { rows: [] },
    equipmentIds.length
      ? queryOrEmpty(
          `SELECT id,
                  COALESCE(NULLIF(TRIM(data->>'ip'), ''), '') AS ip,
                  COALESCE(
                    NULLIF(TRIM(data->>'nom'), ''),
                    NULLIF(TRIM(data->>'name'), ''),
                    NULLIF(TRIM(name), ''),
                    NULLIF(TRIM(item_key), ''),
                    ''
                  ) AS display_name,
                  COALESCE(
                    NULLIF(TRIM(data->>'numeroSerie'), ''),
                    NULLIF(TRIM(data->>'serial'), ''),
                    NULLIF(TRIM(data->>'sn'), ''),
                    ''
                  ) AS serial,
                  COALESCE(
                    NULLIF(TRIM(data->>'adresseMac'), ''),
                    NULLIF(TRIM(data->>'mac'), ''),
                    ''
                  ) AS mac,
                  COALESCE(
                    NULLIF(TRIM(data->>'modele'), ''),
                    NULLIF(TRIM(data->>'model'), ''),
                    ''
                  ) AS model
             FROM v_b_clients_m_custom_equipment
            WHERE id = ANY($1::uuid[])`,
          [equipmentIds],
        )
      : { rows: [] },
    lookupTicketNumbersByIds(linkedTicketIds),
  ]);

  const mkByEq = new Map((mkRes.rows || []).map((row) => [String(row.equipment_id), row]));
  const emaByEqClient = new Map();
  for (const row of emaRes.rows || []) {
    emaByEqClient.set(`${row.client_id}:${row.equipment_id}`, row);
  }
  const clientById = new Map((clientRes.rows || []).map((row) => [Number(row.id), row]));
  const prioritiesByClient = await prioritiesPromise;
  const eqById = new Map((eqRes.rows || []).map((row) => [String(row.id), row]));

  return list.map((alert) => {
    const eqId = String(alert.equipmentId || "").trim();
    const mk = mkByEq.get(eqId);
    const eq = eqById.get(eqId);
    const ema = emaByEqClient.get(`${alert.clientId}:${eqId}`) || null;
    const clientRow = clientById.get(Number(alert.clientId));
    const eqSettings = emaSettingsFromRow(ema);
    const clientSuspended = isClientMonitoringAlertsSuspended({
      suspensionType: clientRow?.monitoring_alerts_suspension_type || null,
      suspendedUntil: clientRow?.monitoring_alerts_suspended_until || null,
    });
    const eqMuted = eqSettings ? !areMonitoringAlertsEnabled(eqSettings) : false;
    const muted = Boolean(clientSuspended || eqMuted);
    let muteStatus = "active";
    if (clientSuspended) muteStatus = "client_suspended";
    else if (eqSettings) muteStatus = resolveAlertStatusFromSettings(eqSettings);
    const lastSyncedAt = mk?.last_synced_at || alert.meta?.lastSyncedAt || null;
    // Proxmox / Hyper-V / AWS / Azure alerts are refreshed by their own sync (every
    // 30 min by default), not by Checkmk: stale when that sync has not seen them for 2 h.
    const qid = String(alert.queueItemId || "");
    const integrationAlert = isIntegrationQueueItemId(qid);
    const stale = integrationAlert
      ? !alert.lastSeenAt ||
        Date.now() - new Date(alert.lastSeenAt).getTime() >
          (Number(alert.meta?.staleAfterMinutes) > 0
            ? Number(alert.meta.staleAfterMinutes) * 60 * 1000
            : INTEGRATION_STALE_MS)
      : lastSyncedAt
        ? isCheckmkSyncStale(lastSyncedAt, mkSettings?.staleAfterMs)
        : true;
    const family = String(alert.meta?.family || ema?.equipment_family || "").trim() || null;
    const criterionKey = inferLifecycleCriterionKey(alert);
    const ruleEnabled =
      family && criterionKey && rules
        ? isSupervisionCriterionEnabled(family, criterionKey, rules)
        : null;
    // Règles d'alerte › Par provenance : outil coupé (ou critiques seulement), sans popup ni son.
    const sourceKey = resolveSupervisionAlertSourceKey(alert);
    const sourceAllowed =
      sourceKey && rules ? isSupervisionSourceAlertAllowed(sourceKey, alert.severity, rules) : null;
    const sourceNotify = sourceKey && rules ? isSupervisionSourceNotifying(sourceKey, rules) : true;
    const ip = eq?.ip || alert.meta?.ip || null;
    const serial = eq?.serial || alert.meta?.serial || null;
    const mac = eq?.mac || alert.meta?.mac || null;
    const model = eq?.model || alert.meta?.model || null;
    const equipmentName = alert.meta?.equipmentName || eq?.display_name || null;
    const linkedTicketId = String(alert.linkedTicketId || "").trim() || null;
    const linkedTicketNumber =
      (linkedTicketId && ticketNumberById.get(linkedTicketId)) ||
      alert.linkedTicketNumber ||
      alert.meta?.linkedTicketNumber ||
      null;
    return {
      ...alert,
      lastSyncedAt,
      stale,
      freshnessMinutes: lastSyncedAt
        ? Math.max(0, Math.round((Date.now() - new Date(lastSyncedAt).getTime()) / 60000))
        : null,
      hostName: alert.meta?.hostName || mk?.checkmk_host_name || null,
      checkmkSite: mk?.checkmk_site || null,
      ip: ip || null,
      serial: serial || null,
      mac: mac || null,
      model: model || null,
      muted,
      muteStatus,
      mutedUntil:
        eqSettings?.suspendedUntil || clientRow?.monitoring_alerts_suspended_until || null,
      muteReason:
        eqSettings?.suspensionReason || clientRow?.monitoring_alerts_suspension_reason || null,
      clientPriority: toAlertPriority(prioritiesByClient.get(String(alert.clientId))),
      family,
      ruleEnabled,
      sourceKey,
      sourceAllowed,
      sourceNotify,
      eqAlertsEnabled: eqSettings == null ? true : eqSettings.alertsEnabled !== false,
      eqSuspended: isAlertSuspensionActive(eqSettings),
      linkedTicketNumber: linkedTicketNumber ? String(linkedTicketNumber) : null,
      meta: {
        ...(alert.meta && typeof alert.meta === "object" ? alert.meta : {}),
        ...(equipmentName && !alert.meta?.equipmentName ? { equipmentName } : {}),
        ...(ip && !alert.meta?.ip ? { ip } : {}),
        ...(linkedTicketNumber && !alert.meta?.linkedTicketNumber
          ? { linkedTicketNumber: String(linkedTicketNumber) }
          : {}),
      },
    };
  });
}

async function getSupervisionAlertById(alertId) {
  await ensureSupervisionAlertsSchema();
  const id = String(alertId || "").trim();
  if (!isUuid(id)) return null;
  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.id = $1::uuid
     LIMIT 1`,
    [id],
  );
  const mapped = mapAlert(result.rows[0]);
  if (!mapped) return null;
  const [enriched] = await enrichSupervisionAlertsLiveContext([mapped]);
  return enriched || mapped;
}

export async function getSupervisionAlertDiagnostic(alertId) {
  const alert = await getSupervisionAlertById(alertId);
  if (!alert) return null;
  const events = await getSupervisionAlertEvents(alertId);
  const criterionKey = alert.meta?.criterionKey || null;
  const serviceName = alert.meta?.serviceName || alert.meta?.primaryService || null;
  const lastAction = events[0] || null;
  const whyOpen = [
    serviceName
      ? `Service CheckMK « ${serviceName} » en ${alert.severity || "alerte"}`
      : `Alerte ${alert.severity || ""}`.trim(),
    criterionKey ? `règle ${criterionKey}` : null,
    alert.ruleEnabled === false ? "règle actuellement désactivée" : null,
    alert.stale ? "snapshot CheckMK périmé" : null,
    alert.muted ? `alertes fiche : ${alert.muteStatus}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const whyClosed =
    alert.status === "closed"
      ? [
          lastAction?.action || alert.closedReason || "closed",
          lastAction?.note || null,
          alert.meta?.autoResolved && alert.closedReason !== "equipment_deleted"
            ? "auto-resolve (retour OK)"
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;
  return {
    alert,
    events,
    diagnostic: {
      serviceName,
      hostName: alert.hostName || alert.meta?.hostName || null,
      checkmkSite: alert.checkmkSite || null,
      family: alert.family || alert.meta?.family || null,
      criterionKey,
      fingerprint: alert.meta?.fingerprint || null,
      lastSyncedAt: alert.lastSyncedAt || null,
      stale: Boolean(alert.stale),
      ruleEnabled: alert.ruleEnabled,
      muteStatus: alert.muteStatus,
      mutedUntil: alert.mutedUntil,
      muteReason: alert.muteReason,
      pluginOutput: alert.meta?.pluginOutput || null,
      source: alert.meta?.source || null,
      whyOpen,
      whyClosed,
      lastAction: lastAction
        ? {
            action: lastAction.action,
            at: lastAction.createdAt,
            actor: lastAction.actorName || null,
            note: lastAction.note || null,
          }
        : null,
    },
  };
}

export async function listOpenSupervisionAlertsForEquipment(equipmentId) {
  await ensureSupervisionAlertsSchema();
  const id = String(equipmentId || "").trim();
  if (!id) return [];
  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.equipment_id = $1
       AND a.status = ANY($2)
       AND a.deleted_at IS NULL
     ORDER BY a.updated_at DESC`,
    [id, ["open", "acked", "linked"]],
  );
  return result.rows.map(mapAlert);
}

/**
 * Ferme automatiquement des alertes encore actives (retour OK côté monitoring).
 * Ne touche pas aux alertes dismiss manuellement déjà closed.
 */
export async function autoResolveSupervisionAlertsByQueueItemIds(
  queueItemIds = [],
  {
    reason = "monitoring_ok",
    meta = {},
    immediate = false,
    /** Motif de fermeture enregistré (« resolved » = retour à la normale). */
    closedReason = "resolved",
    /**
     * Action diffusée au centre : « resolved » déclenche l'avis « Alerte résolue » et son son ;
     * une fermeture qui n'est pas un retour à la normale passe « dismissed ».
     */
    broadcastAction = "resolved",
    /** Note « alerte résolue » sur les tickets liés encore ouverts. */
    noteTickets = true,
    /** Événement du journal de l'alerte (« resolved » = « Résolue »). */
    eventAction = "resolved",
    /** Texte de l'événement ; par défaut « Auto-resolved (motif) ». */
    eventNote = null,
  } = {},
) {
  await ensureSupervisionAlertsSchema();
  const ids = [
    ...new Set(
      (Array.isArray(queueItemIds) ? queueItemIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
  if (!ids.length) return 0;

  const client = await pool.connect();
  let resolved = 0;
  const resolvedRows = [];
  try {
    await client.query("BEGIN");
    const open = await client.query(
      `SELECT * FROM v_b_supervision_alerts
        WHERE queue_item_id = ANY($1::text[])
          AND status = ANY($2::text[])
          AND deleted_at IS NULL`,
      [ids, ["open", "acked", "linked"]],
    );
    const recovering = [];
    for (const row of open.rows) {
      const observe =
        !immediate &&
        ALERT_OBSERVATION_MS > 0 &&
        !IMMEDIATE_RESOLVE_REASONS.has(reason) &&
        isMonitoringQueueItemId(row.queue_item_id);
      if (observe) {
        if (!row.recovering_since) {
          const marked = await client.query(
            `UPDATE v_b_supervision_alerts
                SET recovering_since = NOW(), updated_at = NOW()
              WHERE id = $1::uuid
              RETURNING *`,
            [row.id],
          );
          if (marked.rows[0]) {
            await insertEvent(client, {
              alertId: row.id,
              action: "recovering",
              actorUserId: null,
              oldStatus: row.status,
              newStatus: row.status,
              note: `En observation (${reason})`,
              meta: { source: "auto_resolve", reason },
            });
            recovering.push(marked.rows[0]);
          }
          continue;
        }
        if (msSince(row.recovering_since) < ALERT_OBSERVATION_MS) continue;
      }
      const updated = await client.query(
        `UPDATE v_b_supervision_alerts
            SET status = 'closed',
                recovering_since = NULL,
                closed_at = NOW(),
                closed_by = NULL,
                closed_reason = $4,
                note = COALESCE(note, $2),
                meta = COALESCE(meta, '{}'::jsonb) || $3::jsonb,
                updated_at = NOW()
          WHERE id = $1::uuid
          RETURNING *`,
        [
          row.id,
          `Auto-resolved (${reason})`,
          JSON.stringify({
            ...(meta && typeof meta === "object" ? meta : {}),
            autoResolved: true,
            autoResolveReason: reason,
          }),
          String(closedReason || "resolved").slice(0, 32),
        ],
      );
      const next = updated.rows[0];
      if (!next) continue;
      await insertEvent(client, {
        alertId: next.id,
        action: eventAction,
        actorUserId: null,
        oldStatus: row.status,
        newStatus: "closed",
        note: eventNote || `Auto-resolved (${reason})`,
        meta: { source: "auto_resolve", reason },
      });
      resolved += 1;
      resolvedRows.push(next);
      broadcastSupervisionAlertUpdate({
        type: "alert",
        action: broadcastAction,
        alert: mapAlert(next),
        event: null,
        actorUserId: null,
      });
    }
    await client.query("COMMIT");
    for (const row of recovering) {
      broadcastSupervisionAlertUpdate({
        type: "alert",
        action: "recovering",
        alert: mapAlert(row),
        event: null,
        actorUserId: null,
      });
    }
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  // Après le COMMIT : les tickets liés encore ouverts reçoivent une note, et les interventions
  // dont plus aucune alerte n'est active se ferment.
  if (resolvedRows.length) {
    if (noteTickets) noteTicketsOfResolvedAlerts(resolvedRows).catch(() => {});
    await onSupervisionAlertsClosed(resolvedRows).catch(() => {});
    // Une alerte mesurée fermée libère les doublons de Veritas qui lui étaient rattachés.
    await dedupeSupervisionAlertsForEquipment(resolvedRows.map((row) => row.equipment_id)).catch(
      (err) => console.warn("[supervision-alerts] dedupe:", err?.message || err),
    );
  }
  return resolved;
}

const ACTIVE_ALERT_STATUSES = ["open", "acked", "linked"];
const DB_EQUIPMENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ferme tout de suite les alertes encore actives d'un matériel supprimé du parc : plus
 * aucune synchro ne les relira, elles resteraient ouvertes (« Données périmées ») et
 * ouvriraient une fiche introuvable. Pas d'avis « Alerte résolue » : ce n'est pas un
 * retour à la normale. `prefixes` limite aux alertes de ces sources (ex. ["mk:"]).
 */
export async function closeSupervisionAlertsOfDeletedEquipment(
  equipmentIds = [],
  { prefixes = null } = {},
) {
  await ensureSupervisionAlertsSchema();
  const ids = [
    ...new Set(
      (Array.isArray(equipmentIds) ? equipmentIds : [equipmentIds])
        .map((id) => String(id ?? "").trim())
        .filter(Boolean),
    ),
  ];
  if (!ids.length) return 0;
  const result = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE equipment_id = ANY($1::text[])
        AND status = ANY($2::text[])
        AND deleted_at IS NULL`,
    [ids, ACTIVE_ALERT_STATUSES],
  );
  const queueItemIds = result.rows
    .map((row) => String(row.queue_item_id || ""))
    .filter((qid) => !prefixes || prefixes.some((prefix) => qid.startsWith(prefix)));
  if (!queueItemIds.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(queueItemIds, {
    reason: "equipment_deleted",
    immediate: true,
    closedReason: "equipment_deleted",
    broadcastAction: "dismissed",
    noteTickets: false,
    eventAction: "equipment_deleted",
    eventNote: "Fermée automatiquement : équipement supprimé du parc",
    meta: { source: "equipment_deleted" },
  });
}

/**
 * Ids (texte, en minuscules) de `ids` qui existent encore dans le parc : toutes les tables
 * `v_b_clients_m_*` ayant une colonne id (familles standard, personnalisées, caméras…), pour
 * ne jamais fermer l'alerte d'un matériel rangé ailleurs que dans les familles Checkmk.
 */
async function findExistingEquipmentIds(ids) {
  const wanted = ids.map((id) => String(id).toLowerCase());
  const present = await pool.query(
    `SELECT table_name AS t FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name = 'id'
        AND table_name LIKE 'v\\_b\\_clients\\_m\\_%'`,
  );
  const tables = present.rows.map((row) => String(row.t || ""));
  // Sans la table des serveurs, la liste est incomplète : tout passerait pour supprimé.
  if (!tables.includes("v_b_clients_m_servers")) {
    throw new Error("equipment tables unavailable");
  }
  const existing = new Set();
  for (const table of tables) {
    if (!/^v_b_clients_m_[a-z_]+$/.test(table)) continue;
    const rows = await pool.query(
      `SELECT id::text AS id FROM ${table} WHERE id::text = ANY($1::text[])`,
      [wanted],
    );
    for (const row of rows.rows) existing.add(String(row.id).toLowerCase());
  }
  return existing;
}

const MISSING_EQUIPMENT_SWEEP_MS = 10 * 60 * 1000;
/** Alertes Checkmk : « mk: » et l'ancienne forme « device- » (même matériel du parc). */
const CHECKMK_ALERT_PREFIXES = ["mk:", "device-"];
let lastMissingEquipmentSweepAt = 0;

/**
 * Balayage : alertes Checkmk (« mk: », ancien « device- ») encore actives dont le matériel n'existe plus
 * (supprimé, ou remplacé par une nouvelle fiche). Rattrape aussi les suppressions faites
 * sans passer par la route de suppression (import, synchro de liste…). Au plus toutes les
 * 10 min ; en cas d'erreur de lecture du parc, rien n'est fermé.
 */
export async function closeAlertsOfMissingEquipment({ force = false } = {}) {
  if (!force && Date.now() - lastMissingEquipmentSweepAt < MISSING_EQUIPMENT_SWEEP_MS) return 0;
  lastMissingEquipmentSweepAt = Date.now();
  await ensureSupervisionAlertsSchema();
  const open = await pool.query(
    `SELECT DISTINCT equipment_id FROM v_b_supervision_alerts
      WHERE equipment_id IS NOT NULL
        AND (queue_item_id LIKE 'mk:%' OR queue_item_id LIKE 'device-%')
        AND status = ANY($1::text[])
        AND deleted_at IS NULL
      LIMIT 2000`,
    [ACTIVE_ALERT_STATUSES],
  );
  const ids = open.rows
    .map((row) => String(row.equipment_id || "").trim())
    .filter((id) => DB_EQUIPMENT_ID_RE.test(id));
  if (!ids.length) return 0;
  const existing = await findExistingEquipmentIds(ids);
  const missing = ids.filter((id) => !existing.has(id.toLowerCase()));
  if (!missing.length) return 0;
  return closeSupervisionAlertsOfDeletedEquipment(missing, { prefixes: CHECKMK_ALERT_PREFIXES });
}

/**
 * Persist live queue items the first time they appear in the centre.
 * created_at stays the raise time; existing rows (incl. closed) are left untouched.
 */
export async function ensureSupervisionAlertsSeen(items = []) {
  await ensureSupervisionAlertsSchema();
  const normalized = [];
  const seenIds = new Set();
  for (const raw of Array.isArray(items) ? items : []) {
    const queueItemId = String(raw?.queueItemId || raw?.queue_item_id || raw?.id || "").trim();
    const domain = String(raw?.domain || "").trim();
    if (!queueItemId || !domain || seenIds.has(queueItemId)) continue;
    const probeMeta = raw?.meta && typeof raw.meta === "object" ? raw.meta : {};
    if (
      isRetiredSupervisionCriterion(probeMeta.criterionKey) ||
      isRetiredIpAlertTitle(raw?.title) ||
      isRetiredIpAlertTitle(raw?.label)
    ) {
      continue;
    }
    seenIds.add(queueItemId);
    const clientName = String(
      raw?.clientName ||
        raw?.client_name ||
        raw?.equipment?.clientName ||
        raw?.meta?.clientName ||
        "",
    ).trim();
    const baseMeta = raw?.meta && typeof raw.meta === "object" ? { ...raw.meta } : {};
    if (clientName && !baseMeta.clientName) baseMeta.clientName = clientName;
    const raisedAtRaw =
      raw?.raisedAt || raw?.raised_at || baseMeta.checkmkAlertAt || baseMeta.raisedAt || null;
    let raisedAt = null;
    if (raisedAtRaw) {
      const ms =
        typeof raisedAtRaw === "number"
          ? raisedAtRaw < 1e12
            ? raisedAtRaw * 1000
            : raisedAtRaw
          : new Date(raisedAtRaw).getTime();
      if (Number.isFinite(ms) && ms > 0) {
        raisedAt = new Date(ms).toISOString();
        if (!baseMeta.checkmkAlertAt) baseMeta.checkmkAlertAt = raisedAt;
      }
    }
    normalized.push({
      queueItemId,
      domain,
      severity: raw?.severity || null,
      clientId: raw?.clientId ?? raw?.client_id ?? raw?.equipment?.clientId ?? null,
      equipmentId: raw?.equipmentId ?? raw?.equipment_id ?? null,
      refKey: raw?.refKey ?? raw?.ref_key ?? null,
      title: clip(raw?.title, 255),
      subtitle: raw?.subtitle || null,
      label: clip(raw?.label, 255),
      raisedAt,
      meta: baseMeta,
    });
    if (normalized.length >= 500) break;
  }
  if (!normalized.length) return [];

  const ids = normalized.map((item) => item.queueItemId);
  const existing = await listSupervisionAlertsByQueueItemIds(ids, { includeDeleted: true });
  const existingById = new Map(existing.map((alert) => [alert.queueItemId, alert]));
  const missing = normalized.filter((item) => !existingById.has(item.queueItemId));
  const reopenable = normalized.filter((item) => {
    const alert = existingById.get(item.queueItemId);
    if (!alert) return false;
    if (alert.deletedAt) {
      return msSince(alert.deletedAt) >= ALERT_REOPEN_COOLDOWN_MS;
    }
    // Supervision alerts (mk:…) never stay silenced for good: a pause is an exclusion with an
    // end date, and while it runs the reconcile does not offer the alert here. Once offered
    // again, the problem is still there → reopen, whether it was resolved or dismissed.
    const reopensWhenSeen =
      alert?.closedReason === "resolved" ||
      (alert?.closedReason === "dismissed" && isMonitoringQueueItemId(item.queueItemId));
    if (alert?.status === "closed" && reopensWhenSeen) {
      // Same issue coming back immediately after resolve/sync → keep it closed.
      if (
        sameAlertFingerprint(alert.meta, item.meta) &&
        msSince(alert.closedAt || alert.lastSeenAt) < ALERT_REOPEN_COOLDOWN_MS
      ) {
        return false;
      }
      return msSince(alert.closedAt) >= ALERT_REOPEN_COOLDOWN_MS;
    }
    return false;
  });
  const enrichable = normalized.filter((item) => {
    const alert = existingById.get(item.queueItemId);
    if (!alert || alert.deletedAt || !ACTIVE_STATUSES.has(alert.status)) return false;
    // L'outil signale de nouveau le problème pendant l'observation : l'alerte reste active.
    if (alert.recoveringSince) return true;
    const incomingAlertAt = String(item.raisedAt || item.meta?.checkmkAlertAt || "").trim();
    const existingAlertAt = String(alert.meta?.checkmkAlertAt || "").trim();
    const alertAtChanged = Boolean(incomingAlertAt && incomingAlertAt !== existingAlertAt);
    // Touch last_seen even when text is identical so the row stays warm.
    if (
      sameAlertFingerprint(alert.meta, item.meta) &&
      !alertAtChanged &&
      msSince(alert.lastSeenAt) < 30 * 1000
    ) {
      return false;
    }
    return (
      alertAtChanged ||
      isRicherAlertText(item.title, alert.title) ||
      isRicherAlertText(item.label, alert.label) ||
      isRicherAlertText(item.subtitle, alert.subtitle) ||
      String(item.severity || "") !== String(alert.severity || "") ||
      String(item.meta?.fingerprint || "") !== String(alert.meta?.fingerprint || "") ||
      msSince(alert.lastSeenAt) >= 30 * 1000
    );
  });

  if (!missing.length && !reopenable.length && !enrichable.length) {
    return existing.filter((alert) => !alert.deletedAt);
  }

  const client = await pool.connect();
  // New or recurring alerts are pushed to open centres (TV wall) once committed.
  const arrived = [];
  const recurringOnTicket = [];
  const relapsed = [];
  try {
    await client.query("BEGIN");
    for (const item of missing) {
      const insert = await client.query(
        `INSERT INTO v_b_supervision_alerts
          (queue_item_id, domain, severity, client_id, equipment_id, ref_key, title, subtitle, label, status, meta, last_seen_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10::jsonb, NOW(), COALESCE($11::timestamptz, NOW()))
         ON CONFLICT (queue_item_id) DO NOTHING
         RETURNING *`,
        [
          item.queueItemId,
          item.domain,
          item.severity,
          item.clientId || null,
          item.equipmentId ? String(item.equipmentId) : null,
          item.refKey || null,
          item.title,
          item.subtitle,
          item.label,
          JSON.stringify(item.meta || {}),
          item.raisedAt || null,
        ],
      );
      let row = insert.rows[0];
      if (!row) continue;
      await insertEvent(client, {
        alertId: row.id,
        action: "opened",
        actorUserId: null,
        oldStatus: null,
        newStatus: "open",
        note: null,
        meta: { source: "seen" },
      });
      // Équipement déjà en intervention : la nouvelle alerte la rejoint.
      const joined = await interventionForNewAlert(client, row);
      if (joined) {
        const attached = await client.query(
          `UPDATE v_b_supervision_alerts
              SET status = 'acked', intervention_id = $2, acked_at = NOW(), acked_by = $3,
                  updated_at = NOW()
            WHERE id = $1
            RETURNING *`,
          [row.id, joined.id, joined.assigneeUserId || null],
        );
        row = attached.rows[0] || row;
      }
      arrived.push({ row, action: "opened" });
    }
    for (const item of reopenable) {
      const current = existingById.get(item.queueItemId);
      if (!current?.id) continue;
      // L'alerte revient : elle retrouve son intervention si elle est encore ouverte ou close
      // depuis moins de 24 h (rouverte), sinon celle ouverte sur l'équipement, sinon « à prendre ».
      const hold = current.deletedAt
        ? null
        : await interventionForRecurringAlert(client, {
            intervention_id: current.interventionId,
            equipment_id: current.equipmentId,
            title: item.title || current.title,
            label: current.label,
            meta: current.meta,
          });
      const keepTicket =
        Boolean(hold) &&
        Boolean(current.linkedTicketId) &&
        isTicketOpenStatus(await getTicketStatus(current.linkedTicketId, client).catch(() => null));
      const updated = await client.query(
        `UPDATE v_b_supervision_alerts
         SET status = CASE WHEN $9::uuid IS NOT NULL THEN 'acked' ELSE 'open' END,
             intervention_id = $9::uuid,
             occurrences = COALESCE(occurrences, 1) + 1,
             recovering_since = NULL,
             linked_ticket_id = CASE WHEN $8::boolean THEN linked_ticket_id ELSE NULL END,
             severity = COALESCE($2, severity),
             title = COALESCE($3, title),
             subtitle = COALESCE($4, subtitle),
             label = COALESCE($5, label),
             meta = COALESCE(meta, '{}'::jsonb) || COALESCE($6::jsonb, '{}'::jsonb),
             created_at = COALESCE($7::timestamptz, created_at),
             closed_at = NULL,
             closed_by = NULL,
             closed_reason = NULL,
             acked_at = CASE WHEN $9::uuid IS NOT NULL THEN NOW() ELSE NULL END,
             acked_by = CASE WHEN $9::uuid IS NOT NULL THEN $10::uuid ELSE NULL END,
             deleted_at = NULL,
             deleted_by = NULL,
             last_seen_at = NOW(),
             updated_at = NOW()
         WHERE id = $1::uuid
         RETURNING *`,
        [
          current.id,
          item.severity,
          item.title,
          item.subtitle,
          item.label,
          JSON.stringify(item.meta || {}),
          item.raisedAt || null,
          keepTicket,
          hold?.id || null,
          hold?.assigneeUserId || null,
        ],
      );
      const row = updated.rows[0];
      if (!row) continue;
      if (keepTicket) recurringOnTicket.push(row);
      await insertEvent(client, {
        alertId: row.id,
        action: "reopened",
        actorUserId: null,
        oldStatus: current.status,
        newStatus: row.status,
        note: null,
        meta: {
          source: "seen",
          reason: current.deletedAt ? "restored_from_trash" : "issue_recurring",
          interventionId: hold?.id || null,
          interventionReopened: Boolean(hold?.reopened),
        },
      });
      arrived.push({ row, action: "reopen" });
    }
    for (const item of enrichable) {
      const current = existingById.get(item.queueItemId);
      if (!current?.id) continue;
      if (current.recoveringSince) {
        await insertEvent(client, {
          alertId: current.id,
          action: "relapsed",
          actorUserId: null,
          oldStatus: current.status,
          newStatus: current.status,
          note: "Signalée de nouveau pendant l'observation",
          meta: { source: "seen" },
        });
        relapsed.push(current.queueItemId);
      }
      const nextTitle = isRicherAlertText(item.title, current.title) ? item.title : current.title;
      const nextLabel = isRicherAlertText(item.label, current.label) ? item.label : current.label;
      const nextSubtitle = isRicherAlertText(item.subtitle, current.subtitle)
        ? item.subtitle
        : current.subtitle;
      await client.query(
        `UPDATE v_b_supervision_alerts
         SET title = COALESCE($2, title),
             subtitle = COALESCE($3, subtitle),
             label = COALESCE($4, label),
             severity = COALESCE($5, severity),
             meta = COALESCE(meta, '{}'::jsonb) || COALESCE($6::jsonb, '{}'::jsonb),
             created_at = COALESCE($8::timestamptz, created_at),
             recovering_since = NULL,
             last_seen_at = NOW(),
             updated_at = NOW()
         WHERE id = $1::uuid
           AND status = ANY($7::text[])`,
        [
          current.id,
          nextTitle,
          nextSubtitle,
          nextLabel,
          item.severity,
          JSON.stringify(metaForRefresh(current.meta, item.meta)),
          [...ACTIVE_STATUSES],
          item.raisedAt || null,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  for (const row of recurringOnTicket) noteTicketOfRecurringAlert(row).catch(() => {});

  // Même sujet remonté par un outil et par Veritas sur ce périphérique : une seule alerte.
  await dedupeSupervisionAlertsForEquipment(normalized.map((item) => item.equipmentId)).catch(
    (err) => console.warn("[supervision-alerts] dedupe:", err?.message || err),
  );

  // Relecture complète (nom de l'entreprise joint, etc.) : la popup « Nouvelle alerte » des
  // écrans de supervision s'affiche avec ce qui arrive ici, avant tout rechargement.
  const alerts = await listSupervisionAlertsByQueueItemIds(ids);
  const byQueueItemId = new Map(alerts.map((alert) => [alert.queueItemId, alert]));
  for (const queueItemId of relapsed) {
    const alert = byQueueItemId.get(queueItemId);
    if (alert) {
      broadcastSupervisionAlertUpdate({
        type: "alert",
        action: "relapsed",
        alert,
        event: null,
        actorUserId: null,
      });
    }
  }
  const opened = [];
  for (const { row, action } of arrived) {
    const mapped = mapAlert(row);
    const alert = byQueueItemId.get(mapped.queueItemId) || mapped;
    broadcastSupervisionAlertUpdate({
      type: "alert",
      action,
      alert,
      event: null,
      actorUserId: null,
    });
    if (action === "opened") opened.push(alert);
  }
  if (opened.length) notifyPriorityAlertsArrivedInBackground(opened);

  return alerts;
}

/** All persisted states (incl. closed) for the given queue item ids — used to hide dismissed/resolved alerts. */
export async function listSupervisionAlertsByQueueItemIds(
  queueItemIds = [],
  { includeDeleted = false } = {},
) {
  await ensureSupervisionAlertsSchema();
  const ids = [
    ...new Set(
      (Array.isArray(queueItemIds) ? queueItemIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
  if (!ids.length) return [];
  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.queue_item_id = ANY($1::text[])
       ${includeDeleted ? "" : "AND a.deleted_at IS NULL"}
     ORDER BY a.updated_at DESC`,
    [ids],
  );
  return result.rows.map(mapAlert);
}

export async function listSupervisionAlertHistory({
  limit = 100,
  offset = 0,
  domain = null,
  status = null,
  query = null,
  equipmentId = null,
  clientId = null,
  trash = false,
} = {}) {
  await ensureSupervisionAlertsSchema();
  const params = [];
  const where = [];

  const inTrash = trash === true || trash === "1" || trash === "true";
  // La corbeille a été retirée : l'historique ne montre que les alertes non supprimées.
  where.push("a.deleted_at IS NULL");
  // Les échéances (contrats, licences) ne font plus partie du centre de supervision.
  where.push("a.domain <> 'contracts'");

  const statusRaw = status == null ? "" : String(status).trim().toLowerCase();
  if (statusRaw && statusRaw !== "all" && statusRaw !== "*") {
    params.push(statusRaw);
    where.push(`a.status = $${params.length}`);
  } else if (!statusRaw && !inTrash) {
    // Default history: closed + currently handled (acked/linked)
    params.push(["acked", "linked", "closed"]);
    where.push(`a.status = ANY($${params.length})`);
  }

  if (domain) {
    params.push(domain);
    where.push(`a.domain = $${params.length}`);
  }
  if (equipmentId) {
    params.push(String(equipmentId));
    where.push(`(
      LOWER(TRIM(a.equipment_id)) = LOWER(TRIM($${params.length}))
      OR LOWER(TRIM(a.equipment_id)) LIKE '%:' || LOWER(TRIM($${params.length}))
      OR LOWER(TRIM(COALESCE(a.ref_key, ''))) = LOWER(TRIM($${params.length}))
    )`);
  }
  if (clientId != null && clientId !== "") {
    params.push(Number(clientId));
    where.push(`a.client_id = $${params.length}`);
  }
  // Recherche : chaque mot (2 caractères minimum, 6 mots au plus) doit apparaître quelque part
  // dans l'alerte, son client, ses intervenants ou son équipement. Une seule chaîne par ligne au
  // lieu d'une quarantaine de comparaisons.
  const searchTokens = String(query || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length >= 2)
    .slice(0, 6);
  for (const token of searchTokens) {
    params.push(`%${token.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    where.push(`${HISTORY_SEARCH_TEXT} LIKE $${params.length}`);
  }

  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const off = Math.max(Number(offset) || 0, 0);
  const fromSql = `FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     LEFT JOIN v_b_clients_m_custom_equipment ce
       ON a.equipment_id IS NOT NULL
      AND ce.id::text = TRIM(a.equipment_id)
     LEFT JOIN v_b_equipment_checkmk_monitoring mk
       ON a.equipment_id IS NOT NULL
      AND mk.equipment_id::text = TRIM(a.equipment_id)
     WHERE ${where.join(" AND ")}`;

  const result = await pool.query(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     ${fromSql}
     ORDER BY COALESCE(a.deleted_at, a.closed_at, a.updated_at, a.created_at) DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, lim, off],
  );
  // Nombre total du filtre, pour la pagination : compté à part (sans construire les lignes),
  // et seulement quand la page ne suffit pas à le connaître.
  let total = off + result.rows.length;
  if (result.rows.length === lim || (off > 0 && result.rows.length === 0)) {
    const counted = await pool.query(`SELECT COUNT(*)::int AS n ${fromSql}`, params);
    total = Number(counted.rows[0]?.n) || 0;
  }
  const alerts = await attachInterventions(
    await attachLinkedTicketNumbers(result.rows.map(mapAlert)),
  );
  return Object.assign(alerts, { total });
}

function inferCriterionSeverity(criterionKey) {
  const key = String(criterionKey || "")
    .trim()
    .toLowerCase();
  if (
    [
      "monitor_critical",
      "agent_offline",
      "disk_critical",
      "maintenance_expired",
      "battery_expired",
      "warranty_expired",
    ].includes(key)
  ) {
    return "critical";
  }
  if (
    [
      "monitor_warning",
      "disk_warn",
      "updates_pending",
      "warranty_soon",
      "maintenance_soon",
      "battery_soon",
      "unmapped",
      "no_data",
    ].includes(key)
  ) {
    return "warning";
  }
  return "info";
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || "").trim(),
  );
}

async function lookupTicketNumbersByIds(ticketIds = []) {
  const ids = [
    ...new Set(
      (Array.isArray(ticketIds) ? ticketIds : [])
        .map((id) => String(id || "").trim())
        .filter(isUuid),
    ),
  ];
  if (!ids.length) return new Map();
  const result = await queryOrEmpty(
    `SELECT id::text AS id, ticket_number
       FROM v_b_tickets
      WHERE id = ANY($1::uuid[])`,
    [ids],
  );
  return new Map(
    (result.rows || []).map((row) => [
      String(row.id),
      row.ticket_number != null ? String(row.ticket_number) : null,
    ]),
  );
}

async function attachLinkedTicketNumbers(alerts = []) {
  const list = Array.isArray(alerts) ? alerts.filter(Boolean) : [];
  if (!list.length) return list;
  const ticketIds = list.map((a) => String(a.linkedTicketId || "").trim()).filter(isUuid);
  const byId = await lookupTicketNumbersByIds(ticketIds);
  return list.map((alert) => {
    const linkedTicketId = String(alert.linkedTicketId || "").trim() || null;
    const linkedTicketNumber =
      (linkedTicketId && byId.get(linkedTicketId)) ||
      alert.linkedTicketNumber ||
      alert.meta?.linkedTicketNumber ||
      null;
    if (!linkedTicketNumber) return alert;
    return {
      ...alert,
      linkedTicketNumber: String(linkedTicketNumber),
      meta: {
        ...(alert.meta && typeof alert.meta === "object" ? alert.meta : {}),
        ...(alert.meta?.linkedTicketNumber
          ? {}
          : { linkedTicketNumber: String(linkedTicketNumber) }),
      },
    };
  });
}

async function queryOrEmpty(sql, params) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err?.code === "42P01") return { rows: [] };
    throw err;
  }
}

/**
 * Unified recent alerts for an equipment detail history (same sources as inventory 30-day count).
 */
export async function listRecentEquipmentAlerts({ equipmentId, limit = 50, days = 30 } = {}) {
  const id = String(equipmentId || "").trim();
  if (!id) return [];

  const token = id.toLowerCase();
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const sinceDays = Math.min(Math.max(Number(days) || 30, 1), 365);
  await ensureSupervisionAlertsSchema();

  const supervision = await queryOrEmpty(
    `SELECT ${ALERT_SELECT_WITH_ACTORS}
     FROM v_b_supervision_alerts a
     ${ALERT_ACTOR_JOINS}
     WHERE a.created_at >= NOW() - ($2::int * INTERVAL '1 day')
       AND a.deleted_at IS NULL
       AND NULLIF(TRIM(a.equipment_id), '') IS NOT NULL
       AND (
         LOWER(TRIM(a.equipment_id)) = $1
         OR LOWER(TRIM(a.equipment_id)) LIKE '%:' || $1
         OR LOWER(TRIM(COALESCE(a.ref_key, ''))) = $1
       )
     ORDER BY a.created_at DESC
     LIMIT $3`,
    [token, sinceDays, lim],
  );

  let monitoringRows = [];
  if (isUuid(token)) {
    const monitoring = await queryOrEmpty(
      `SELECT *
       FROM v_b_monitoring_events
       WHERE created_at >= NOW() - ($2::int * INTERVAL '1 day')
         AND equipment_id IS NOT NULL
         AND LOWER(equipment_id::text) = $1
       ORDER BY created_at DESC
       LIMIT $3`,
      [token, sinceDays, lim],
    );
    monitoringRows = monitoring.rows || [];
  }

  const items = [];

  for (const row of supervision.rows || []) {
    const alert = mapAlert(row);
    items.push({
      id: `sup-${alert.id}`,
      source: "supervision",
      title: alert.title || alert.label || alert.queueItemId,
      subtitle: alert.subtitle || null,
      typeKey: alert.label || alert.domain || null,
      typeKind: "label",
      domain: alert.domain || null,
      criterionKey: null,
      eventType: null,
      severity: alert.severity || "warning",
      status: alert.status || "open",
      at: alert.createdAt || alert.updatedAt || alert.closedAt || null,
      ticketId: alert.linkedTicketId || null,
    });
  }

  for (const event of monitoringRows) {
    const criterionKey = event.criterion_key || null;
    const eventType = event.event_type || null;
    const resolved = String(eventType || "").includes("resolved");
    const explicitTitle = buildMonitoringEventTitle(event);
    items.push({
      id: `mon-${event.id}`,
      source: "monitoring",
      title: explicitTitle,
      subtitle: null,
      typeKey: criterionKey || eventType,
      typeKind: criterionKey ? "criterion" : "event",
      domain: "devices",
      criterionKey,
      eventType,
      severity: inferCriterionSeverity(criterionKey),
      status: resolved ? "closed" : event.status === "pending" ? "open" : event.status || "open",
      at: event.created_at || null,
      ticketId: event.ticket_id || null,
    });
  }

  if (isUuid(token)) {
    const mk = await queryOrEmpty(
      `SELECT monitoring_data
       FROM v_b_equipment_checkmk_monitoring
       WHERE equipment_id = $1::uuid
       LIMIT 1`,
      [token],
    );
    const monitoringData = mk.rows?.[0]?.monitoring_data || null;
    for (const row of listCheckmkHistoryItems(monitoringData, { days: sinceDays, limit: lim })) {
      items.push(row);
    }
  }

  items.sort((a, b) => {
    const ta = a.at ? new Date(a.at).getTime() : 0;
    const tb = b.at ? new Date(b.at).getTime() : 0;
    return tb - ta;
  });

  return items.slice(0, lim);
}

export async function getSupervisionAlertEvents(alertId) {
  await ensureSupervisionAlertsSchema();
  const result = await pool.query(
    `SELECT e.*,
            COALESCE(NULLIF(TRIM(u.username), ''), NULLIF(TRIM(u.email), '')) AS actor_name
     FROM v_b_supervision_alert_events e
     LEFT JOIN v_b_users u ON u.id = e.actor_user_id
     WHERE e.alert_id = $1
     ORDER BY e.created_at DESC`,
    [alertId],
  );
  const events = result.rows.map(mapEvent).filter(Boolean);
  const ticketIds = events.map((ev) => String(ev.meta?.linkedTicketId || "").trim()).filter(isUuid);
  const byId = await lookupTicketNumbersByIds(ticketIds);
  return events.map((ev) => {
    const linkedTicketId = String(ev.meta?.linkedTicketId || "").trim() || null;
    const linkedTicketNumber =
      (linkedTicketId && byId.get(linkedTicketId)) ||
      (ev.meta?.linkedTicketNumber != null ? String(ev.meta.linkedTicketNumber).trim() : null) ||
      null;
    if (!linkedTicketId && !linkedTicketNumber) return ev;
    return {
      ...ev,
      linkedTicketId,
      linkedTicketKind: ev.meta?.linkedTicketKind || null,
      linkedTicketNumber,
      linkedEventId: ev.meta?.linkedEventId || null,
      meta: {
        ...(ev.meta && typeof ev.meta === "object" ? ev.meta : {}),
        ...(linkedTicketNumber ? { linkedTicketNumber } : {}),
      },
    };
  });
}

export async function upsertAndActOnSupervisionAlert({
  queueItemId,
  domain,
  severity,
  clientId,
  equipmentId,
  refKey,
  title,
  subtitle,
  label,
  meta,
  action,
  note,
  actorUserId,
  linkedTicketId,
  linkedTicketKind,
  linkedEventId,
  closedReason,
  createIfMissing = true,
}) {
  await ensureSupervisionAlertsSchema();
  if (!queueItemId) throw new Error("queueItemId required");
  if (!action) throw new Error("action required");

  // Nouvelle alerte : l'équipe est prévenue si le client est en période de priorité.
  let createdNow = false;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let row = await getAlertByQueueItemId(client, queueItemId);
    if (!row && !createIfMissing) {
      const err = new Error("Alert not found");
      err.status = 404;
      throw err;
    }
    const now = new Date();
    const resolvedDomain = domain || row?.domain || null;
    if (!resolvedDomain) throw new Error("domain required");

    const incomingMeta = meta && typeof meta === "object" ? { ...meta } : {};
    const clientNameFromMeta = String(
      incomingMeta.clientName || incomingMeta.client_name || "",
    ).trim();
    if (clientNameFromMeta) incomingMeta.clientName = clientNameFromMeta;
    const metaJson = Object.keys(incomingMeta).length ? JSON.stringify(incomingMeta) : null;

    if (!row) {
      const insert = await client.query(
        `INSERT INTO v_b_supervision_alerts
          (queue_item_id, domain, severity, client_id, equipment_id, ref_key, title, subtitle, label, status, meta, last_seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10::jsonb, NOW())
         RETURNING *`,
        [
          queueItemId,
          resolvedDomain,
          severity || null,
          clientId || null,
          equipmentId ? String(equipmentId) : null,
          refKey || null,
          title || null,
          subtitle || null,
          label || null,
          JSON.stringify(incomingMeta),
        ],
      );
      row = insert.rows[0];
      createdNow = true;
      await insertEvent(client, {
        alertId: row.id,
        action: "opened",
        actorUserId,
        oldStatus: null,
        newStatus: "open",
        note: null,
        meta: { source: "upsert" },
      });
    } else {
      const existingMeta = row.meta && typeof row.meta === "object" ? row.meta : {};
      const mergedMeta = {
        ...existingMeta,
        ...incomingMeta,
      };
      if (clientNameFromMeta) mergedMeta.clientName = clientNameFromMeta;
      else if (existingMeta.clientName && !mergedMeta.clientName)
        mergedMeta.clientName = existingMeta.clientName;
      await client.query(
        `UPDATE v_b_supervision_alerts SET
          severity = COALESCE($2, severity),
          client_id = COALESCE($3, client_id),
          equipment_id = COALESCE($4, equipment_id),
          ref_key = COALESCE($5, ref_key),
          title = COALESCE($6, title),
          subtitle = COALESCE($7, subtitle),
          label = COALESCE($8, label),
          meta = CASE WHEN $9::text IS NULL THEN meta ELSE $9::jsonb END,
          last_seen_at = NOW(),
          updated_at = NOW()
         WHERE id = $1`,
        [
          row.id,
          severity || null,
          clientId || null,
          equipmentId ? String(equipmentId) : null,
          refKey || null,
          title || null,
          subtitle || null,
          label || null,
          metaJson ? JSON.stringify(mergedMeta) : null,
        ],
      );
      const refreshed = await client.query(`SELECT * FROM v_b_supervision_alerts WHERE id = $1`, [
        row.id,
      ]);
      row = refreshed.rows[0];
    }

    const oldStatus = row.status;
    let newStatus = oldStatus;
    let eventAction = action;
    const patch = {
      updated_at: now,
    };

    if (action === "ack") {
      newStatus = oldStatus === "linked" ? "linked" : "acked";
      patch.status = newStatus;
      patch.acked_at = now;
      patch.acked_by = actorUserId || null;
      if (note) patch.note = note;
    } else if (action === "unack") {
      if (oldStatus === "closed") throw new Error("Cannot unack a closed alert");
      newStatus = "open";
      patch.status = newStatus;
      patch.acked_at = null;
      patch.acked_by = null;
    } else if (action === "link") {
      newStatus = "linked";
      patch.status = newStatus;
      if (!row.acked_at) {
        patch.acked_at = now;
        patch.acked_by = actorUserId || null;
      }
      if (linkedTicketId) patch.linked_ticket_id = String(linkedTicketId);
      if (linkedTicketKind) patch.linked_ticket_kind = String(linkedTicketKind);
      if (linkedEventId) patch.linked_event_id = String(linkedEventId);
      if (note) patch.note = note;
    } else if (action === "resolve" || action === "dismiss") {
      newStatus = "closed";
      patch.status = newStatus;
      patch.closed_at = now;
      patch.closed_by = actorUserId || null;
      patch.closed_reason = CLOSE_REASONS.has(closedReason)
        ? closedReason
        : action === "dismiss"
          ? "dismissed"
          : "resolved";
      if (note) patch.note = note;
      eventAction = action === "dismiss" ? "dismissed" : "resolved";
    } else if (action === "reopen") {
      newStatus = "open";
      patch.status = newStatus;
      patch.closed_at = null;
      patch.closed_by = null;
      patch.closed_reason = null;
      patch.acked_at = null;
      patch.acked_by = null;
      patch.deleted_at = null;
      patch.deleted_by = null;
    } else if (action === "note") {
      if (note) patch.note = note;
      eventAction = "note";
    } else {
      throw new Error(`Unknown action: ${action}`);
    }

    const sets = [];
    const values = [row.id];
    const add = (col, val) => {
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    };
    Object.entries(patch).forEach(([key, val]) => {
      if (key === "updated_at") {
        sets.push("updated_at = NOW()");
        return;
      }
      add(key, val);
    });

    const updated = await client.query(
      `UPDATE v_b_supervision_alerts SET ${sets.join(", ")} WHERE id = $1 RETURNING *`,
      values,
    );
    row = updated.rows[0];

    let resolvedLinkedTicketNumber = null;
    const eventTicketId = linkedTicketId || (action === "link" ? row.linked_ticket_id : null);
    if (eventTicketId && isUuid(String(eventTicketId))) {
      try {
        const tn = await client.query(
          `SELECT ticket_number FROM v_b_tickets WHERE id = $1::uuid LIMIT 1`,
          [String(eventTicketId).trim()],
        );
        if (tn.rows[0]?.ticket_number != null && String(tn.rows[0].ticket_number).trim()) {
          resolvedLinkedTicketNumber = String(tn.rows[0].ticket_number).trim();
        }
      } catch {
        /* ignore lookup failures */
      }
    }

    const event = await insertEvent(client, {
      alertId: row.id,
      action: eventAction,
      actorUserId,
      oldStatus,
      newStatus: row.status,
      note: note || null,
      meta: {
        linkedTicketId: linkedTicketId || null,
        linkedTicketKind: linkedTicketKind || null,
        linkedTicketNumber: resolvedLinkedTicketNumber,
        linkedEventId: linkedEventId || null,
        closedReason: patch.closed_reason || null,
      },
    });

    if (action === "link" && resolvedLinkedTicketNumber) {
      const existingMeta = row.meta && typeof row.meta === "object" ? row.meta : {};
      await client.query(
        `UPDATE v_b_supervision_alerts
            SET meta = $2::jsonb, updated_at = NOW()
          WHERE id = $1`,
        [
          row.id,
          JSON.stringify({
            ...existingMeta,
            linkedTicketNumber: resolvedLinkedTicketNumber,
          }),
        ],
      );
    }

    const enriched = await client.query(
      `SELECT ${ALERT_SELECT_WITH_ACTORS}
       FROM v_b_supervision_alerts a
       ${ALERT_ACTOR_JOINS}
       WHERE a.id = $1`,
      [row.id],
    );
    row = enriched.rows[0] || row;

    await client.query("COMMIT");
    let mappedAlert = mapAlert(row);
    if (
      action === "link" &&
      mappedAlert?.linkedTicketId &&
      !mappedAlert.linkedTicketNumber &&
      resolvedLinkedTicketNumber
    ) {
      mappedAlert = {
        ...mappedAlert,
        linkedTicketNumber: resolvedLinkedTicketNumber,
        meta: {
          ...(mappedAlert.meta && typeof mappedAlert.meta === "object" ? mappedAlert.meta : {}),
          linkedTicketNumber: resolvedLinkedTicketNumber,
        },
      };
    }
    const result = {
      alert: mappedAlert,
      event,
    };
    broadcastSupervisionAlertUpdate({
      type: "alert",
      action: eventAction,
      alert: result.alert,
      event: result.event,
      actorUserId: actorUserId || null,
    });
    if (createdNow) notifyPriorityAlertsArrivedInBackground([result.alert]);

    // Cascade link / resolve / dismiss to merged children (outside the parent transaction).
    if ((action === "link" || action === "resolve" || action === "dismiss") && mappedAlert?.id) {
      try {
        const children = await pool.query(
          `SELECT queue_item_id, domain, status
             FROM v_b_supervision_alerts
            WHERE parent_alert_id = $1
              AND deleted_at IS NULL
              AND status = ANY($2)`,
          [mappedAlert.id, ["open", "acked", "linked"]],
        );
        for (const child of children.rows) {
          try {
            await upsertAndActOnSupervisionAlert({
              queueItemId: child.queue_item_id,
              domain: child.domain,
              action,
              actorUserId,
              note: note || null,
              closedReason: patch.closed_reason || closedReason || null,
              linkedTicketId:
                action === "link" ? linkedTicketId || mappedAlert.linkedTicketId : null,
              linkedTicketKind:
                action === "link" ? linkedTicketKind || mappedAlert.linkedTicketKind : null,
              linkedEventId: action === "link" ? linkedEventId || mappedAlert.linkedEventId : null,
              meta:
                action === "link" && resolvedLinkedTicketNumber
                  ? { linkedTicketNumber: resolvedLinkedTicketNumber }
                  : undefined,
            });
          } catch {
            /* keep going for remaining children */
          }
        }
      } catch {
        /* ignore cascade lookup failures */
      }
    }

    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// Flux temps réel : voir supervisionAlertStream.js (réexporté pour les appelants existants).
export {
  addSupervisionAlertStreamClient,
  broadcastSupervisionAlertUpdate,
  removeSupervisionAlertStreamClient,
} from "./supervisionAlertStream.js";
