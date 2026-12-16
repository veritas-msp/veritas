/**
 * Modèle du rapport d'entreprise : périodes, niveaux de vigilance, assemblage des domaines
 * (support, infrastructure, supervision, sauvegarde, cyber, événements, projets) et profil
 * compact transmis à l'IA. Fonctions pures, sans appel réseau.
 */

export const REPORT_LEVELS = ["critical", "warning", "info"];

export const REPORT_LEVEL_LABELS = {
  critical: "Critique",
  warning: "Attention",
  info: "Info",
};

export const REPORT_STATUS_LABELS = {
  critical: "Critique",
  warning: "À surveiller",
  ok: "OK",
  empty: "Pas de données",
};

export const REPORT_PERIODS = [
  { id: "30d", days: 30, label: "30 derniers jours" },
  { id: "90d", days: 90, label: "3 derniers mois" },
  { id: "180d", days: 180, label: "6 derniers mois" },
  { id: "365d", days: 365, label: "12 derniers mois" },
];

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Période glissante qui se termine maintenant. */
export function resolveReportPeriod(periodId = "90d", now = new Date()) {
  const preset = REPORT_PERIODS.find((entry) => entry.id === periodId) || REPORT_PERIODS[1];
  const end = new Date(now);
  const start = new Date(end.getTime() - preset.days * DAY_MS);
  return { id: preset.id, days: preset.days, label: preset.label, start, end };
}

export function toDate(value) {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function isWithinPeriod(value, period) {
  const date = toDate(value);
  if (!date || !period) return false;
  return date >= period.start && date <= period.end;
}

/** Jours entiers entre maintenant et la date (négatif si dépassée), ou null. */
export function daysFromNow(value, now = new Date()) {
  const date = toDate(value);
  if (!date) return null;
  return Math.floor((date.getTime() - now.getTime()) / DAY_MS);
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count > 1 ? plural : singular}`;
}

export function percent(part, total) {
  if (!total) return null;
  return Math.round((Number(part) / Number(total)) * 100);
}

/** Point de vigilance d'un domaine. */
export function finding(level, domain, title, detail = "") {
  return { level, domain, title, detail: detail || "" };
}

const LEVEL_RANK = { critical: 0, warning: 1, info: 2 };

export function sortFindings(list = []) {
  return [...list].sort((a, b) => (LEVEL_RANK[a.level] ?? 3) - (LEVEL_RANK[b.level] ?? 3));
}

/** État d'un domaine : le point le plus grave, « OK » sinon, « Pas de données » s'il est vide. */
export function domainStatus(findings = [], hasData = true) {
  if (findings.some((entry) => entry.level === "critical")) return "critical";
  if (findings.some((entry) => entry.level === "warning")) return "warning";
  return hasData ? "ok" : "empty";
}

/** Domaine prêt pour le rapport : points triés et état calculé. */
export function makeDomain({
  id,
  title,
  headline = "",
  kpis = [],
  findings = [],
  tables = [],
  notes = [],
  hasData = true,
  facts = {},
}) {
  const sorted = sortFindings(findings);
  return {
    id,
    title,
    headline,
    kpis,
    findings: sorted,
    tables,
    notes,
    facts,
    status: domainStatus(sorted, hasData),
  };
}

/** Rapport complet : domaines, points de vigilance triés, compteurs et état global. */
export function assembleEnterpriseReport({
  client,
  period,
  domains = [],
  generatedAt = new Date(),
  ai = null,
  annexes = [],
}) {
  const findings = sortFindings(domains.flatMap((domain) => domain.findings));
  const counts = { critical: 0, warning: 0, info: 0 };
  findings.forEach((entry) => {
    if (counts[entry.level] != null) counts[entry.level] += 1;
  });
  const withData = domains.filter((domain) => domain.status !== "empty");
  return {
    client: { id: client?.id ?? null, name: client?.name || client?.nom || "" },
    period,
    generatedAt,
    domains,
    findings,
    counts,
    status: domainStatus(findings, withData.length > 0),
    ai,
    annexes,
  };
}

/**
 * Profil transmis à l'IA : chiffres et points calculés, sans tableaux détaillés ni données
 * personnelles superflues (pas d'adresses e-mail, pas de noms de contacts).
 */
export function buildReportAiProfile(report) {
  return {
    client: report.client?.name || "",
    period: {
      start: report.period?.start?.toISOString?.() || null,
      end: report.period?.end?.toISOString?.() || null,
      days: report.period?.days || null,
    },
    overallStatus: report.status,
    domains: report.domains.map((domain) => ({
      id: domain.id,
      title: domain.title,
      status: domain.status,
      headline: domain.headline,
      figures: domain.kpis.map((kpi) => ({
        label: kpi.label,
        value: kpi.value,
        ...(kpi.hint ? { hint: kpi.hint } : {}),
      })),
      computedWatchpoints: domain.findings.map((entry) => ({
        level: entry.level,
        title: entry.title,
        ...(entry.detail ? { detail: entry.detail } : {}),
      })),
      ...(domain.facts && Object.keys(domain.facts).length ? { facts: domain.facts } : {}),
    })),
  };
}
