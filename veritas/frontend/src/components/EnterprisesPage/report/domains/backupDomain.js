import {
  getBackupJobStatus,
  getBackupJobStatusLabel,
  normalizeBackupJobForStatus,
} from "../../../CybersecurityPage/backupJobStatusUtils";
import {
  formatExportDate,
  formatExportDateTime,
} from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable } from "../../solutions/cyberExport/cyberExportSections";
import { daysFromNow, finding, makeDomain, pluralize } from "../enterpriseReportModel";

const DOMAIN = "backup";
const STATUS_RANK = { critical: 0, warning: 1, pending: 2, unmapped: 3, ok: 4, inactive: 5 };

function jobName(job) {
  return job?.nom || job?.name || job?.hycu_job_name || "Job";
}

function describe(jobs, max = 4) {
  const names = jobs.map(jobName);
  const head = names.slice(0, max).join(", ");
  return names.length > max ? `${head}… (+${names.length - max})` : head;
}

/**
 * Domaine Sauvegarde : état de chaque job (dernière sauvegarde de plus de 24 h / 48 h,
 * jobs non supervisés), licences des logiciels de sauvegarde.
 */
export function buildBackupDomain({ backupInstances = [], backupJobs = [], now = new Date() }) {
  const findings = [];
  const instances = Array.isArray(backupInstances) ? backupInstances : [];
  const instanceById = new Map(instances.map((instance) => [String(instance.id), instance]));
  const jobs = (Array.isArray(backupJobs) ? backupJobs : [])
    .map((job) => {
      const instance = instanceById.get(String(job.instanceId)) || {};
      const normalized = normalizeBackupJobForStatus(job, instance);
      const status = normalized ? getBackupJobStatus(normalized) : "pending";
      return {
        job,
        instance,
        status,
        lastBackup: job.last_backup_start || job.last_backup_date || null,
      };
    })
    .sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9));

  const byStatus = (status) => jobs.filter((row) => row.status === status).map((row) => row.job);
  const critical = byStatus("critical");
  const warning = byStatus("warning");
  const unmapped = byStatus("unmapped");
  const pending = byStatus("pending");
  const active = jobs.filter((row) => row.status !== "inactive");
  const evaluated = active.filter((row) => row.status !== "unmapped" && row.status !== "pending");
  const okCount = evaluated.filter((row) => row.status === "ok").length;

  if (!instances.length && !jobs.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        "Aucune sauvegarde déclarée",
        "Aucun logiciel ni job de sauvegarde n'est renseigné sur la fiche entreprise.",
      ),
    );
  }
  if (critical.length) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        `${pluralize(critical.length, "job de sauvegarde", "jobs de sauvegarde")} sans sauvegarde depuis plus de 48 h`,
        describe(critical),
      ),
    );
  }
  if (warning.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(warning.length, "job de sauvegarde", "jobs de sauvegarde")} en retard (plus de 24 h)`,
        describe(warning),
      ),
    );
  }
  if (unmapped.length) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        `${pluralize(unmapped.length, "job non supervisé", "jobs non supervisés")}`,
        `${describe(unmapped)} : aucun suivi automatique du résultat.`,
      ),
    );
  }
  if (pending.length) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        `${pluralize(pending.length, "job sans résultat connu", "jobs sans résultat connu")}`,
        describe(pending),
      ),
    );
  }
  instances.forEach((instance) => {
    const days = daysFromNow(instance.expiration, now);
    if (days == null) return;
    const name = [instance.logiciel, instance.server].filter(Boolean).join(" · ") || "Sauvegarde";
    if (days < 0) {
      findings.push(
        finding(
          "critical",
          DOMAIN,
          `Licence de sauvegarde expirée : ${name}`,
          `Depuis le ${formatExportDate(instance.expiration)}.`,
        ),
      );
    } else if (days <= 30) {
      findings.push(
        finding(
          "warning",
          DOMAIN,
          `Licence de sauvegarde à renouveler sous ${days} j : ${name}`,
          `Échéance le ${formatExportDate(instance.expiration)}.`,
        ),
      );
    }
  });

  const successPct = evaluated.length ? Math.round((okCount / evaluated.length) * 100) : null;
  const kpis = [
    { label: "Logiciels", value: instances.length, hint: "Instances déclarées" },
    { label: "Jobs actifs", value: active.length, hint: `${evaluated.length} supervisé(s)` },
    {
      label: "À jour",
      value: successPct != null ? `${successPct} %` : "—",
      hint: "Sauvegarde de moins de 24 h",
      tone: critical.length
        ? "critical"
        : warning.length
          ? "warning"
          : successPct != null
            ? "ok"
            : null,
    },
    {
      label: "En erreur",
      value: critical.length,
      hint: "Plus de 48 h",
      tone: critical.length ? "critical" : null,
    },
    {
      label: "En retard",
      value: warning.length,
      hint: "Plus de 24 h",
      tone: warning.length ? "warning" : null,
    },
  ];

  const tables = [
    buildExportTable(
      "backup-jobs",
      "Jobs de sauvegarde",
      [
        { label: "Job", get: (row) => jobName(row.job) },
        {
          label: "Logiciel",
          get: (row) => row.job.instanceLogiciel || row.instance.logiciel || "",
        },
        { label: "Type", get: (row) => row.job.typeBackup || "" },
        { label: "Destination", get: (row) => row.job.destination || "" },
        { label: "Dernière sauvegarde", get: (row) => formatExportDateTime(row.lastBackup) },
        { label: "État", get: (row) => getBackupJobStatusLabel(row.status) },
      ],
      jobs.filter((row) => row.status !== "inactive"),
      { emptyLabel: "Aucun job de sauvegarde actif" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Sauvegarde",
    headline: jobs.length
      ? `${pluralize(active.length, "job actif", "jobs actifs")}, ${pluralize(critical.length + warning.length, "en défaut", "en défaut")}`
      : "Aucune sauvegarde déclarée",
    kpis,
    findings,
    tables,
    hasData: instances.length > 0 || jobs.length > 0,
    facts: {
      instances: instances.length,
      activeJobs: active.length,
      monitoredJobs: evaluated.length,
      jobsOk: okCount,
      jobsLate: warning.length,
      jobsFailed: critical.length,
      jobsUnmonitored: unmapped.length,
    },
  });
}
