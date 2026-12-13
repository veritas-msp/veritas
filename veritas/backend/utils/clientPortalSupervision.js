/**
 * Alertes de supervision vues depuis le portail client.
 *
 * Le client voit l'alerte, sa gravité, l'équipement concerné et l'état de son traitement
 * (détectée, prise en charge, en attente, en observation, résolue) avec les dates de chaque
 * étape. Il ne voit JAMAIS : les notes et actions du suivi, le temps passé, l'intervenant,
 * la sortie brute de la sonde, les noms d'hôte techniques ni les adresses IP.
 */
import { pool } from "../database/db.js";

/** Domaines d'alerte montrés au client (les échéances de contrat restent internes). */
const PORTAL_ALERT_EXCLUDED_DOMAINS = ["contracts"];
const RESOLVED_HISTORY_DAYS = 90;

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi;
const SEVERITY_PREFIX = /^\s*(critical|crit|warning|warn|unknown|info|ok)\s*[-–—:]\s*/i;

/** Retire IP et ponctuation orpheline d'un libellé. */
export function scrubPortalText(value) {
  const text = String(value || "")
    .replace(IPV4, "")
    .replace(IPV6, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s*·\s*(?=·|$)/g, "")
    .replace(/^\s*·\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return text.replace(/[\s·,;:-]+$/, "").trim();
}

function enrichServiceLabel(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (raw === "/" || /^\/[\w./-]*$/.test(raw) || /^[A-Za-z]:([\\/].*)?$/.test(raw)) {
    return `Filesystem ${raw}`;
  }
  return raw;
}

/**
 * Libellé client d'une alerte. Pour les alertes de sonde, le titre peut reprendre la sortie
 * brute du plugin : on ne garde alors que le nom du service (ou un type générique).
 */
export function portalAlertLabel(row) {
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  const fromProbe = meta.source === "monitoring_reconcile" || meta.source === "monitoring";
  if (fromProbe) {
    if (meta.criterionKey === "no_data") return { title: null, kind: "no_data" };
    const service = scrubPortalText(enrichServiceLabel(meta.serviceName));
    if (service) return { title: service, kind: "service" };
    return { title: null, kind: "probe" };
  }
  const title = scrubPortalText(String(row?.title || "").replace(SEVERITY_PREFIX, ""));
  return title ? { title, kind: "generic" } : { title: null, kind: "probe" };
}

function portalEquipmentName(row) {
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  const name = meta.equipmentName || String(row?.subtitle || "").split("·")[0];
  return scrubPortalText(name) || null;
}

/** État du traitement vu par le client. */
export function portalAlertStatus(row) {
  if (row.status === "closed") return "resolved";
  if (row.recovering_since) return "recovering";
  if (row.intervention_status === "waiting") return "waiting";
  if (row.intervention_status === "open" || row.status === "acked" || row.status === "linked") {
    return "in_progress";
  }
  return "detected";
}

function iso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function mapPortalAlert(row) {
  const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
  const label = portalAlertLabel(row);
  const status = portalAlertStatus(row);
  const raisedAt = iso(meta.checkmkAlertAt) || iso(row.created_at);
  const takenAt = iso(row.intervention_created_at) || iso(row.acked_at);
  return {
    id: String(row.id),
    severity: ["critical", "warning", "info"].includes(row.severity) ? row.severity : "info",
    title: label.title,
    kind: label.kind,
    domain: row.domain || null,
    equipmentId: row.equipment_id ? String(row.equipment_id) : null,
    equipmentName: portalEquipmentName(row),
    status,
    raisedAt,
    takenAt: status === "detected" ? null : takenAt,
    resolvedAt: status === "resolved" ? iso(row.closed_at) : null,
    recoveringSince: status === "recovering" ? iso(row.recovering_since) : null,
    occurrences: Math.max(1, Number(row.occurrences) || 1),
    followNumber: row.intervention_seq != null ? Number(row.intervention_seq) : null,
    ticket:
      row.ticket_id && row.ticket_number != null
        ? { id: String(row.ticket_id), number: Number(row.ticket_number) }
        : null,
  };
}

const BASE_SELECT = `
  SELECT a.id, a.domain, a.severity, a.title, a.subtitle, a.status, a.closed_reason,
         a.created_at, a.acked_at, a.closed_at, a.recovering_since, a.equipment_id,
         a.meta, a.occurrences,
         i.seq AS intervention_seq, i.status AS intervention_status,
         i.created_at AS intervention_created_at,
         t.id AS ticket_id, t.ticket_number
    FROM v_b_supervision_alerts a
    LEFT JOIN v_b_supervision_interventions i ON i.id = a.intervention_id
    LEFT JOIN v_b_tickets t ON t.id::text = a.linked_ticket_id::text AND t.client_id::text = a.client_id::text
   WHERE a.client_id::text = $1::text
     AND a.deleted_at IS NULL
     AND a.parent_alert_id IS NULL
     AND COALESCE(a.meta->>'isTest', 'false') <> 'true'
     AND NOT (a.domain = ANY($2::text[]))`;

/**
 * Alertes du client : en cours, ou résolues (90 derniers jours). Les alertes écartées par
 * l'équipe (faux positif, critère retiré) ne sont pas montrées.
 */
export async function listPortalSupervisionAlerts(
  clientId,
  { scope = "active", limit = 200 } = {},
) {
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const params = [String(clientId), PORTAL_ALERT_EXCLUDED_DOMAINS];
  let where;
  let order;
  if (scope === "resolved") {
    params.push(RESOLVED_HISTORY_DAYS);
    where = `AND a.status = 'closed'
             AND COALESCE(a.closed_reason, 'resolved') = 'resolved'
             AND a.closed_at >= NOW() - ($3::int * INTERVAL '1 day')`;
    order = "ORDER BY a.closed_at DESC NULLS LAST";
  } else {
    where = "AND a.status <> 'closed'";
    order = `ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
                      COALESCE((a.meta->>'checkmkAlertAt')::timestamptz, a.created_at) DESC`;
  }
  params.push(safeLimit);
  try {
    const { rows } = await pool.query(
      `${BASE_SELECT} ${where} ${order} LIMIT $${params.length}`,
      params,
    );
    return rows.map(mapPortalAlert);
  } catch (err) {
    // Base sans le module de supervision (ou sans suivis) : rien à montrer.
    if (err.code === "42P01" || err.code === "42703") return [];
    throw err;
  }
}

/** Synthèse pour le tableau de bord et le menu. */
export function summarizePortalAlerts(active = []) {
  const summary = { active: active.length, critical: 0, warning: 0, info: 0, inProgress: 0 };
  for (const alert of active) {
    summary[alert.severity] = (summary[alert.severity] || 0) + 1;
    if (alert.status !== "detected") summary.inProgress += 1;
  }
  summary.state = summary.critical > 0 ? "critical" : summary.warning > 0 ? "warning" : "ok";
  return summary;
}
