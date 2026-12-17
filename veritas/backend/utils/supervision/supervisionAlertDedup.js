/**
 * Doublons entre sources : un même périphérique peut remonter le même sujet deux fois,
 * une fois mesuré par un outil (Checkmk, Proxmox, UniFi…) et une fois déduit par Veritas
 * (dates de la fiche, agent RMM). Exemple : « Battery status » critique dans Checkmk et
 * « Batterie à remplacer » d'après la date saisie sur l'onduleur.
 *
 * L'alerte mesurée devient la principale ; celle de Veritas lui est rattachée
 * (`parent_alert_id`, marquée `autoMerged`) : elle sort de la file et reste lisible dans
 * le volet de la principale. Quand la principale se ferme, le rattachement est défait au
 * passage suivant et l'alerte de Veritas réapparaît seule si son motif tient toujours.
 */
import { pool } from "../../database/db.js";

const ACTIVE = ["open", "acked", "linked"];
const MONITORING_PREFIXES = ["mk:", "pve:", "virt:", "bd:", "hycu:", "unifi:", "mib:", "ovh:"];

/** Sujet d'une alerte de Veritas, d'après son critère. */
const TOPIC_BY_CRITERION = {
  battery_expired: "battery",
  battery_soon: "battery",
  maintenance_expired: "license",
  maintenance_soon: "license",
  license_expired: "license",
  license_expiring: "license",
  warranty_expired: "warranty",
  warranty_soon: "warranty",
  disk_critical: "disk",
  disk_warn: "disk",
  agent_offline: "offline",
  updates_pending: "updates",
  updates_security_overdue: "updates",
  updates_scan_stale: "updates",
  updates_reboot_pending: "updates",
  updates_install_failed: "updates",
};

/** Sujet d'une alerte mesurée, d'après le nom du service et le titre. */
const TOPIC_PATTERNS = [
  ["battery", /batter|\bups\b|onduleur/i],
  ["license", /licen[cs]e|fortiguard|subscription|abonnement|support contract|contrat de support/i],
  ["warranty", /warrant|garantie/i],
  ["disk", /\bdisks?\b|disque|filesystem|file system|\bdf\b/i],
  ["offline", /host (is )?down|unreachable|injoignable|\bping\b|\bicmp\b|hors ligne|offline/i],
  ["updates", /windows update|mises? à jour|\bpatch(es)?\b|pending updates/i],
];

export function isMeasuredQueueItemId(queueItemId) {
  const id = String(queueItemId || "");
  return MONITORING_PREFIXES.some((prefix) => id.startsWith(prefix));
}

export function topicOfAlert(row) {
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  if (!isMeasuredQueueItemId(row?.queue_item_id)) {
    return TOPIC_BY_CRITERION[String(meta.criterionKey || "")] || null;
  }
  const text = `${meta.serviceName || ""} ${row?.title || ""}`;
  for (const [topic, pattern] of TOPIC_PATTERNS) {
    if (pattern.test(text)) return topic;
  }
  return null;
}

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

/**
 * Rattache (ou détache) les doublons des périphériques donnés. Renvoie le nombre de
 * rattachements modifiés. Ne lève pas d'erreur bloquante pour l'appelant.
 */
export async function dedupeSupervisionAlertsForEquipment(equipmentIds = []) {
  const ids = [
    ...new Set(
      (Array.isArray(equipmentIds) ? equipmentIds : [])
        .map((id) => String(id || "").trim())
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
    ),
  ];
  if (!ids.length) return 0;

  const { rows } = await pool.query(
    `SELECT id, queue_item_id, equipment_id, status, severity, title, meta, parent_alert_id
       FROM v_b_supervision_alerts
      WHERE equipment_id::text = ANY($1::text[])
        AND deleted_at IS NULL
        AND (status = ANY($2::text[]) OR parent_alert_id IS NOT NULL)`,
    [ids, ACTIVE],
  );

  const activeIds = new Set(rows.filter((r) => ACTIVE.includes(r.status)).map((r) => String(r.id)));
  const byEquipment = new Map();
  for (const row of rows) {
    const key = String(row.equipment_id);
    if (!byEquipment.has(key)) byEquipment.set(key, []);
    byEquipment.get(key).push(row);
  }

  const attach = [];
  const detach = [];
  for (const list of byEquipment.values()) {
    // Alertes mesurées encore actives, par sujet (la plus grave d'abord).
    const measuredByTopic = new Map();
    for (const row of list) {
      if (!ACTIVE.includes(row.status) || row.parent_alert_id) continue;
      if (!isMeasuredQueueItemId(row.queue_item_id)) continue;
      const topic = topicOfAlert(row);
      if (!topic) continue;
      const prev = measuredByTopic.get(topic);
      if (!prev || (SEVERITY_RANK[row.severity] ?? 9) < (SEVERITY_RANK[prev.severity] ?? 9)) {
        measuredByTopic.set(topic, row);
      }
    }
    for (const row of list) {
      if (isMeasuredQueueItemId(row.queue_item_id)) continue;
      const autoMerged = Boolean(row.meta?.autoMerged);
      const currentParent = row.parent_alert_id ? String(row.parent_alert_id) : null;
      // Rattachement fait à la main (ancienne fusion) : on n'y touche pas.
      if (currentParent && !autoMerged) continue;
      const parent = ACTIVE.includes(row.status) ? measuredByTopic.get(topicOfAlert(row)) : null;
      if (parent) {
        if (currentParent !== String(parent.id)) attach.push([row.id, parent.id]);
      } else if (currentParent && (autoMerged || !activeIds.has(currentParent))) {
        detach.push(row.id);
      }
    }
  }

  for (const [childId, parentId] of attach) {
    await pool.query(
      `UPDATE v_b_supervision_alerts
          SET parent_alert_id = $2::uuid,
              merged_at = NOW(),
              merged_by = NULL,
              meta = COALESCE(meta, '{}'::jsonb) || '{"autoMerged": true}'::jsonb,
              updated_at = NOW()
        WHERE id = $1::uuid`,
      [childId, parentId],
    );
  }
  if (detach.length) {
    await pool.query(
      `UPDATE v_b_supervision_alerts
          SET parent_alert_id = NULL,
              merged_at = NULL,
              merged_by = NULL,
              meta = COALESCE(meta, '{}'::jsonb) - 'autoMerged',
              updated_at = NOW()
        WHERE id = ANY($1::uuid[])`,
      [detach],
    );
  }
  return attach.length + detach.length;
}

/** Passe complète (tous les périphériques ayant une alerte active) : au démarrage du poller. */
export async function dedupeAllSupervisionAlerts() {
  const { rows } = await pool.query(
    `SELECT DISTINCT equipment_id::text AS equipment_id
       FROM v_b_supervision_alerts
      WHERE equipment_id IS NOT NULL
        AND deleted_at IS NULL
        AND (status = ANY($1::text[]) OR parent_alert_id IS NOT NULL)`,
    [ACTIVE],
  );
  return dedupeSupervisionAlertsForEquipment(rows.map((row) => row.equipment_id));
}
