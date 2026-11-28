import { isBackupJobActive } from "../EnterprisesPage/backupJobUtils";
export const BACKUP_JOB_H24_MS = 24 * 60 * 60 * 1000;
export const BACKUP_JOB_H48_MS = 48 * 60 * 60 * 1000;
const STATUS_ORDER = {
  critical: 0,
  warning: 1,
  ok: 2,
  pending: 3,
  unmapped: 4,
  hycu: 5,
  inactive: 6,
};
export function isBackupJobMapped(job) {
  if (!job) return false;
  if (job.isMapped) return true;
  const hycu = job.hycuMapping;
  if (hycu?.hycu_job_uuid || job.hycu_job_uuid) return true;
  const mapping = job.checkmkMapping;
  if (mapping?.checkmk_host_name || mapping?.checkmk_service_name) return true;
  const raw = job.rawData;
  return !!(
    job.checkmk_host_name ||
    job.checkmk_service_name ||
    job.hycu_job_uuid ||
    raw?.checkmk_host_name ||
    raw?.checkmk_service_name ||
    raw?.hycu_job_uuid
  );
}

/** Shape a raw instance job so getBackupJobStatus can evaluate it. */
export function normalizeBackupJobForStatus(job, instance = {}) {
  if (!job || typeof job !== "object") return null;
  const mapping =
    job.checkmkMapping && typeof job.checkmkMapping === "object"
      ? job.checkmkMapping
      : job.checkmk_host_name || job.checkmk_service_name
        ? {
            checkmk_host_name: job.checkmk_host_name || null,
            checkmk_site: job.checkmk_site || null,
            checkmk_service_name: job.checkmk_service_name || null,
            is_active: true,
          }
        : null;
  const hycuMapping =
    job.hycuMapping && typeof job.hycuMapping === "object"
      ? job.hycuMapping
      : job.hycu_job_uuid
        ? {
            hycu_job_uuid: job.hycu_job_uuid || null,
            hycu_job_name: job.hycu_job_name || null,
            is_active: true,
          }
        : null;
  const mappedHost =
    mapping?.checkmk_host_name || mapping?.checkmk_service_name || hycuMapping?.hycu_job_uuid;
  return {
    ...job,
    type: "job",
    instanceLogiciel: instance.logiciel || job.instanceLogiciel || job._instanceLogiciel || "",
    isMapped: Boolean(job.isMapped || mappedHost),
    checkmkMapping: mapping?.checkmk_host_name || mapping?.checkmk_service_name ? mapping : null,
    hycuMapping: hycuMapping?.hycu_job_uuid ? hycuMapping : null,
    hycu_job_uuid: job.hycu_job_uuid ?? hycuMapping?.hycu_job_uuid ?? null,
    hycu_job_name: job.hycu_job_name ?? hycuMapping?.hycu_job_name ?? null,
    last_backup_start:
      job.last_backup_start ?? job.lastBackupStart ?? job.rawData?.last_backup_start ?? null,
    last_backup_date:
      job.last_backup_date ?? job.lastBackupDate ?? job.rawData?.last_backup_date ?? null,
    last_backup_duration:
      job.last_backup_duration ??
      job.lastBackupDuration ??
      job.rawData?.last_backup_duration ??
      null,
    rawData: job.rawData && typeof job.rawData === "object" ? job.rawData : job,
  };
}
export function getBackupJobStatus(job) {
  if (!job || job.type !== "job") return "ok";
  if (!isBackupJobActive(job)) return "inactive";
  // HYCU instances without a HYCU (or other) mapping stay unmapped — no frozen "hycu" status.
  if (!isBackupJobMapped(job)) return "unmapped";
  const lastBackupStart =
    job.last_backup_start ??
    job.rawData?.last_backup_start ??
    job.last_backup_date ??
    job.rawData?.last_backup_date;
  const lastBackupMs = lastBackupStart ? new Date(lastBackupStart).getTime() : null;
  // No last-backup date yet (not synced / never ran) — not an error.
  if (lastBackupMs == null || Number.isNaN(lastBackupMs)) return "pending";
  const age = Date.now() - lastBackupMs;
  if (age > BACKUP_JOB_H48_MS) return "critical";
  if (age > BACKUP_JOB_H24_MS) return "warning";
  return "ok";
}
export function getBackupJobStatusLabel(status) {
  switch (status) {
    case "critical":
      return "Erreur";
    case "warning":
      return "Retard";
    case "ok":
      return "OK";
    case "pending":
      return "En attente";
    case "hycu":
      return "HYCU";
    case "unmapped":
      return "Non mappé";
    case "inactive":
      return "Inactif";
    default:
      return "-";
  }
}
export function getBackupJobStatusTitle(status) {
  switch (status) {
    case "critical":
      return "Dernière sauvegarde il y a plus de 48 h";
    case "warning":
      return "Dernière sauvegarde il y a plus de 24 h";
    case "ok":
      return "Dernière sauvegarde il y a moins de 24 h";
    case "pending":
      return "Pas encore de données · en attente de synchronisation";
    case "hycu":
      return "Job HYCU · mappez HYCU pour synchroniser le statut";
    case "unmapped":
      return "Job non mappé · aucune alerte tant que le mapping n’est pas configuré";
    case "inactive":
      return "Job inactif · exclu des alertes de sauvegarde";
    default:
      return "";
  }
}
/** Classe CSS thématisée (clair / sombre) — préférer à getBackupJobRowStyle. */
export function getBackupJobRowClassName(status) {
  switch (status) {
    case "critical":
      return "backupJobRowCritical";
    case "warning":
      return "backupJobRowWarning";
    case "ok":
      return "backupJobRowOk";
    case "pending":
      return "backupJobRowPending";
    case "inactive":
      return "backupJobRowInactive";
    default:
      return "";
  }
}

/**
 * Styles inline legacy — ne force plus de fonds clairs (cassait le dark mode + hover).
 * Préférer getBackupJobRowClassName + CSS.
 */
export function getBackupJobRowStyle(status) {
  switch (status) {
    case "critical":
    case "warning":
      return { fontWeight: "bold" };
    case "inactive":
      return { opacity: 0.78 };
    default:
      return {};
  }
}
export function compareBackupJobsByStatus(a, b) {
  const sa = STATUS_ORDER[getBackupJobStatus(a)] ?? 9;
  const sb = STATUS_ORDER[getBackupJobStatus(b)] ?? 9;
  return sa - sb;
}
export function computeBackupJobStats(jobs) {
  const stats = {
    total: 0,
    critical: 0,
    warning: 0,
    ok: 0,
    pending: 0,
    unmapped: 0,
    hycu: 0,
    inactive: 0,
    issues: 0,
    monitored: 0,
  };
  (jobs || []).forEach((job) => {
    if (job?.type !== "job") return;
    stats.total += 1;
    const status = getBackupJobStatus(job);
    if (status === "critical") stats.critical += 1;
    else if (status === "warning") stats.warning += 1;
    else if (status === "ok") stats.ok += 1;
    else if (status === "pending") stats.pending += 1;
    else if (status === "unmapped") stats.unmapped += 1;
    else if (status === "hycu") stats.hycu += 1;
    else if (status === "inactive") stats.inactive += 1;
    if (status === "critical" || status === "warning" || status === "ok") stats.monitored += 1;
  });
  stats.issues = stats.critical + stats.warning;
  return stats;
}
