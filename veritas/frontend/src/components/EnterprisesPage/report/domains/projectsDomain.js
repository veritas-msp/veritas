import {
  clampProgress,
  daysUntil,
  formatHours,
  isProjectClosed,
  isProjectOverdue,
} from "../../../ProjectsPage/projectUtils";
import { formatExportDate } from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable } from "../../solutions/cyberExport/cyberExportSections";
import { finding, isWithinPeriod, makeDomain, pluralize } from "../enterpriseReportModel";

const DOMAIN = "projects";

const STATUS_LABELS = {
  en_preparation: "En préparation",
  en_cours: "En cours",
  en_pause: "En pause",
  termine: "Terminé",
  annule: "Annulé",
};

const STATUS_ORDER = ["en_cours", "en_preparation", "en_pause", "termine", "annule"];

/**
 * Domaine Projets : projets en cours, retards (échéance ou étapes), budgets d'heures dépassés,
 * projets en pause et échéances proches peu avancées.
 */
export function buildProjectsDomain({ projects = [], period, now = new Date(), unavailable = "" }) {
  const findings = [];
  const list = Array.isArray(projects) ? projects : [];
  const open = list.filter((project) => !isProjectClosed(project));
  const finishedInPeriod = list.filter(
    (project) =>
      project.status === "termine" &&
      isWithinPeriod(project.end_date || project.updated_at, period),
  );

  open.forEach((project) => {
    const name = project.name || "Projet";
    if (isProjectOverdue(project, now)) {
      const days = daysUntil(project.end_date, now);
      const detail = [
        days != null && days < 0
          ? `Échéance dépassée depuis le ${formatExportDate(project.end_date)}`
          : "",
        Number(project.steps_overdue) > 0
          ? `${pluralize(Number(project.steps_overdue), "étape en retard", "étapes en retard")}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
      findings.push(finding("warning", DOMAIN, `Projet en retard : ${name}`, detail));
    } else {
      const days = daysUntil(project.end_date, now);
      const progress = clampProgress(project.global_progress);
      if (days != null && days <= 14 && progress < 70 && project.status !== "en_pause") {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Échéance proche : ${name}`,
            `${progress} % d'avancement, fin prévue le ${formatExportDate(project.end_date)}.`,
          ),
        );
      }
    }
    const budget = Number(project.budget_hours) || 0;
    const spent = Number(project.spent_hours) || 0;
    if (budget > 0 && spent > budget) {
      findings.push(
        finding(
          "warning",
          DOMAIN,
          `Budget d'heures dépassé : ${name}`,
          `${formatHours(spent)} h consommées pour ${formatHours(budget)} h prévues.`,
        ),
      );
    } else if (budget > 0 && spent / budget >= 0.9) {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `Budget d'heures presque consommé : ${name}`,
          `${formatHours(spent)} h sur ${formatHours(budget)} h.`,
        ),
      );
    }
    if (project.status === "en_pause") {
      findings.push(finding("info", DOMAIN, `Projet en pause : ${name}`));
    }
  });

  const inProgress = open.filter((project) => project.status === "en_cours");
  const overdue = open.filter((project) => isProjectOverdue(project, now));
  const avgProgress = inProgress.length
    ? Math.round(
        inProgress.reduce((sum, project) => sum + clampProgress(project.global_progress), 0) /
          inProgress.length,
      )
    : null;

  const kpis = [
    { label: "En cours", value: inProgress.length, hint: `${open.length} projet(s) ouverts` },
    {
      label: "En retard",
      value: overdue.length,
      hint: "Échéance ou étapes",
      tone: overdue.length ? "warning" : null,
    },
    { label: "Terminés", value: finishedInPeriod.length, hint: "Sur la période" },
    {
      label: "Avancement moyen",
      value: avgProgress != null ? `${avgProgress} %` : "—",
      hint: "Projets en cours",
    },
  ];

  const tableRows = [...open, ...finishedInPeriod].sort(
    (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
  );
  const tables = [
    buildExportTable(
      "projects-list",
      "Projets",
      [
        { label: "Projet", get: (p) => p.name },
        { label: "Statut", get: (p) => STATUS_LABELS[p.status] || p.status },
        { label: "Avancement", get: (p) => `${clampProgress(p.global_progress)} %` },
        { label: "Début", get: (p) => formatExportDate(p.start_date) },
        { label: "Échéance", get: (p) => formatExportDate(p.end_date) },
        {
          label: "Étapes",
          get: (p) => (p.steps_total ? `${Number(p.steps_done) || 0}/${p.steps_total}` : ""),
        },
        {
          label: "Heures",
          get: (p) =>
            Number(p.budget_hours)
              ? `${formatHours(p.spent_hours)} / ${formatHours(p.budget_hours)}`
              : Number(p.spent_hours)
                ? formatHours(p.spent_hours)
                : "",
        },
        { label: "Référent", get: (p) => p.referent_name || p.referent_username || "" },
      ],
      tableRows,
      { emptyLabel: "Aucun projet ouvert ni terminé sur la période" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Projets",
    headline: list.length
      ? `${pluralize(open.length, "projet ouvert", "projets ouverts")}, ${pluralize(overdue.length, "en retard", "en retard")}`
      : "Aucun projet",
    kpis,
    findings,
    tables,
    notes: unavailable ? [unavailable] : [],
    hasData: !unavailable && list.length > 0,
    facts: {
      openProjects: open.length,
      inProgress: inProgress.length,
      overdue: overdue.length,
      finishedInPeriod: finishedInPeriod.length,
      avgProgress,
    },
  });
}
