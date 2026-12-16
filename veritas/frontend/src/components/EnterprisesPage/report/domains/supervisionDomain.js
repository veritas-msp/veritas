import { formatExportDateTime } from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable } from "../../solutions/cyberExport/cyberExportSections";
import {
  DAY_MS,
  finding,
  isWithinPeriod,
  makeDomain,
  pluralize,
  toDate,
} from "../enterpriseReportModel";

const DOMAIN = "supervision";
const LONG_RUNNING_DAYS = 7;
const ACTIVE_TABLE_LIMIT = 20;

const SEVERITY_LABELS = { critical: "Critique", warning: "Avertissement", info: "Info" };
const STATUS_LABELS = {
  open: "Ouverte",
  acked: "Prise en compte",
  linked: "Liée à un ticket",
  closed: "Fermée",
};
const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

function alertEquipment(alert) {
  return (
    alert?.meta?.equipmentName ||
    alert?.meta?.hostName ||
    alert?.subtitle ||
    (alert?.equipmentId ? `Équipement ${alert.equipmentId}` : "")
  );
}

function alertTitle(alert) {
  return alert?.title || alert?.label || "Alerte";
}

function describe(alerts, max = 3) {
  return alerts
    .slice(0, max)
    .map((alert) => [alertTitle(alert), alertEquipment(alert)].filter(Boolean).join(" — "))
    .join(" · ");
}

/** Alertes de premier niveau (les alertes fusionnées sous une autre ne comptent qu'une fois). */
function topLevel(alerts) {
  return (Array.isArray(alerts) ? alerts : []).filter((alert) => !alert?.parentAlertId);
}

/**
 * Domaine Supervision : alertes en cours (critiques, avertissements, anciennes) et volume
 * d'alertes de la période par équipement.
 */
export function buildSupervisionDomain({
  activeAlerts = [],
  historyAlerts = [],
  period,
  now = new Date(),
  unavailable = "",
}) {
  const findings = [];
  const active = topLevel(activeAlerts).sort(
    (a, b) =>
      (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3) ||
      (toDate(a.createdAt) || 0) - (toDate(b.createdAt) || 0),
  );
  const critical = active.filter((alert) => alert.severity === "critical");
  const warning = active.filter((alert) => alert.severity === "warning");
  const longRunning = active.filter((alert) => {
    const since = toDate(alert.createdAt);
    return since && now - since > LONG_RUNNING_DAYS * DAY_MS;
  });

  // Une alerte critique ancienne reste dans le point critique (pas de doublon).
  const criticalOld = critical.filter((alert) => longRunning.includes(alert));
  if (critical.length) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        `${pluralize(critical.length, "alerte critique", "alertes critiques")} en cours`,
        [
          describe(critical),
          criticalOld.length
            ? `${criticalOld.length} ouverte(s) depuis plus de ${LONG_RUNNING_DAYS} jours`
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
  }
  if (warning.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(warning.length, "avertissement", "avertissements")} de supervision en cours`,
        describe(warning),
      ),
    );
  }
  const longRunningOther = longRunning.filter((alert) => alert.severity !== "critical");
  if (longRunningOther.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(longRunningOther.length, "alerte ouverte", "alertes ouvertes")} depuis plus de ${LONG_RUNNING_DAYS} jours`,
        describe(longRunningOther),
      ),
    );
  }

  // Volume de la période, par équipement.
  const inPeriod = topLevel(historyAlerts).filter((alert) =>
    isWithinPeriod(alert.createdAt, period),
  );
  active
    .filter((alert) => isWithinPeriod(alert.createdAt, period))
    .forEach((alert) => {
      if (!inPeriod.some((entry) => String(entry.id) === String(alert.id))) inPeriod.push(alert);
    });
  const byEquipment = new Map();
  inPeriod.forEach((alert) => {
    const name = alertEquipment(alert) || "Sans équipement";
    const row = byEquipment.get(name) || { name, total: 0, critical: 0, occurrences: 0 };
    row.total += 1;
    if (alert.severity === "critical") row.critical += 1;
    row.occurrences += Number(alert.occurrences) || 1;
    byEquipment.set(name, row);
  });
  const noisy = [...byEquipment.values()]
    .filter((row) => row.name !== "Sans équipement")
    .sort((a, b) => b.total - a.total || b.critical - a.critical);
  noisy
    .filter((row) => row.total >= 5)
    .slice(0, 3)
    .forEach((row) => {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `${row.name} : ${row.total} alertes sur la période`,
          row.critical
            ? `Dont ${row.critical} critique(s) : un incident de fond est possible.`
            : "Équipement instable ou seuils à revoir.",
        ),
      );
    });

  const kpis = [
    {
      label: "Alertes en cours",
      value: active.length,
      hint: "À ce jour",
      tone: critical.length ? "critical" : warning.length ? "warning" : null,
    },
    {
      label: "Critiques",
      value: critical.length,
      hint: "En cours",
      tone: critical.length ? "critical" : null,
    },
    { label: "Sur la période", value: inPeriod.length, hint: "Alertes ouvertes" },
    { label: "Équipements", value: noisy.length, hint: "Concernés sur la période" },
  ];

  const tables = [
    buildExportTable(
      "supervision-active",
      active.length > ACTIVE_TABLE_LIMIT
        ? `Alertes en cours (${ACTIVE_TABLE_LIMIT} plus graves)`
        : "Alertes en cours",
      [
        { label: "Sévérité", get: (a) => SEVERITY_LABELS[a.severity] || a.severity },
        { label: "Alerte", get: alertTitle },
        { label: "Équipement", get: alertEquipment },
        { label: "Depuis", get: (a) => formatExportDateTime(a.createdAt) },
        { label: "Statut", get: (a) => STATUS_LABELS[a.status] || a.status },
        {
          label: "Ticket",
          // Alerte reliée à un projet : son nom tient lieu de numéro.
          get: (a) =>
            !a.linkedTicketNumber
              ? ""
              : a.linkedTicketKind === "project"
                ? `Projet : ${a.linkedTicketNumber}`
                : `#${a.linkedTicketNumber}`,
        },
      ],
      active.slice(0, ACTIVE_TABLE_LIMIT),
      { emptyLabel: "Aucune alerte en cours" },
    ),
    buildExportTable(
      "supervision-equipment",
      "Équipements les plus alertés sur la période",
      [
        { label: "Équipement", get: (row) => row.name },
        { label: "Alertes", get: (row) => String(row.total) },
        { label: "Critiques", get: (row) => String(row.critical) },
        {
          label: "En cours",
          get: (row) => String(active.filter((alert) => alertEquipment(alert) === row.name).length),
        },
      ],
      noisy.slice(0, 10),
      { emptyLabel: "Aucune alerte sur la période" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Supervision",
    headline: `${pluralize(active.length, "alerte en cours", "alertes en cours")}, ${pluralize(inPeriod.length, "alerte", "alertes")} sur la période`,
    kpis,
    findings,
    tables,
    notes: unavailable ? [unavailable] : [],
    hasData: !unavailable,
    facts: {
      activeAlerts: active.length,
      activeCritical: critical.length,
      activeWarning: warning.length,
      longRunning: longRunning.length,
      alertsInPeriod: inPeriod.length,
      noisyEquipment: noisy.slice(0, 5).map((row) => ({ name: row.name, alerts: row.total })),
    },
  });
}
