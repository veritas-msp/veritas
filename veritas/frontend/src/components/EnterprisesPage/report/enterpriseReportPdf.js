import { buildCyberExportPdf } from "../solutions/cyberExport/cyberExportPdf";
import { formatExportDate } from "../solutions/cyberExport/cyberExportFormat";
import { REPORT_LEVEL_LABELS, REPORT_STATUS_LABELS } from "./enterpriseReportModel";

/** Pastille d'état d'un domaine ou du rapport. */
function statusPill(status) {
  if (!status || status === "empty") return { label: REPORT_STATUS_LABELS.empty, tone: "info" };
  return { label: REPORT_STATUS_LABELS[status] || status, tone: status };
}

function domainCardValue(domain) {
  const critical = domain.findings.filter((f) => f.level === "critical").length;
  const warning = domain.findings.filter((f) => f.level === "warning").length;
  if (domain.status === "empty") return REPORT_STATUS_LABELS.empty;
  if (critical) return `${critical} ${critical > 1 ? "critiques" : "critique"}`;
  if (warning) return `${warning} à surveiller`;
  return REPORT_STATUS_LABELS.ok;
}

function toFinding(finding, domainsById) {
  const domainTitle = domainsById.get(finding.domain)?.title;
  return {
    level: finding.level,
    badge: REPORT_LEVEL_LABELS[finding.level],
    title: domainTitle ? `${domainTitle} · ${finding.title}` : finding.title,
    detail: finding.detail,
  };
}

/** Section « Synthèse » : état de chaque domaine, synthèse IA, points de vigilance, actions. */
function buildSynthesisSection(report) {
  const domainsById = new Map(report.domains.map((domain) => [domain.id, domain]));
  const comments = [];
  if (report.ai?.summary) comments.push({ label: "Synthèse", text: report.ai.summary });
  if (report.ai?.strengths?.length) {
    comments.push({ label: "Points forts", text: report.ai.strengths.join(" • ") });
  }
  if (report.ai?.nextActions?.length) {
    comments.push({ label: "Prochaines actions", text: report.ai.nextActions.join(" • ") });
  }
  const aiFindings = (report.ai?.watchpoints || []).map((point) => toFinding(point, domainsById));
  const autoFindings = report.findings.map((finding) => toFinding(finding, domainsById));
  const counts = report.counts;
  return {
    title: "Synthèse",
    status: statusPill(report.status),
    subtitle:
      `${counts.critical} point(s) critique(s), ${counts.warning} à surveiller, ` +
      `${counts.info} pour information.`,
    pageBreak: true,
    kpis: report.domains.map((domain) => ({
      label: domain.title,
      value: domainCardValue(domain),
      hint: domain.headline,
      tone: domain.status === "empty" ? null : domain.status,
    })),
    comments,
    findings: aiFindings.length ? aiFindings : autoFindings,
    findingsTitle: aiFindings.length ? "Points d'attention" : "Points de vigilance",
    tables: [],
    // Les points calculés restent listés quand l'IA a reformulé les siens.
    extraFindings: aiFindings.length ? autoFindings : [],
  };
}

/** Une section par domaine : chiffres, commentaire IA, points de vigilance, tableaux. */
function buildDomainSection(domain, report) {
  const comment = report.ai?.sectionComments?.[domain.id];
  return {
    title: domain.title,
    status: statusPill(domain.status),
    subtitle: domain.headline,
    notes: domain.notes || [],
    kpis: domain.kpis,
    comments: comment ? [{ label: "Commentaire", text: comment }] : [],
    findings: domain.findings.map((finding) => ({
      level: finding.level,
      badge: REPORT_LEVEL_LABELS[finding.level],
      title: finding.title,
      detail: finding.detail,
    })),
    findingsTitle: "Points de vigilance",
    tables: domain.tables || [],
    pageBreak: Boolean(domain.tables?.some((table) => table.rows?.length)),
  };
}

/** Sections PDF du rapport d'entreprise, dans l'ordre : synthèse, domaines, annexes. */
export function buildEnterpriseReportSections(report) {
  const synthesis = buildSynthesisSection(report);
  const sections = [synthesis];
  if (synthesis.extraFindings.length) {
    sections.push({
      title: "Points de vigilance calculés",
      subtitle: "Règles appliquées automatiquement aux données de la période.",
      findings: synthesis.extraFindings,
      tables: [],
    });
  }
  report.domains.forEach((domain) => sections.push(buildDomainSection(domain, report)));
  (report.annexes || []).forEach((annex) =>
    sections.push({ ...annex, title: `Annexe · ${annex.title}` }),
  );
  return sections;
}

export function buildEnterpriseReportPdf(report) {
  const coverLines = [
    `Statut global : ${statusPill(report.status).label}`,
    report.ai?.provider
      ? `Commentaires rédigés par l'IA (${[report.ai.provider, report.ai.model].filter(Boolean).join(" · ")}), à relire avant diffusion.`
      : "",
  ];
  return buildCyberExportPdf({
    title: "Rapport d'entreprise",
    clientName: report.client?.name || "",
    scopeLabel: `Période du ${formatExportDate(report.period.start)} au ${formatExportDate(report.period.end)}`,
    sections: buildEnterpriseReportSections(report),
    generatedAt: report.generatedAt,
    stampLabel: "Généré le",
    coverLines,
  });
}
