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

const DOMAIN = "events";
const UPCOMING_DAYS = 30;
const UPCOMING_TABLE_LIMIT = 12;

const TYPE_LABELS = {
  intervention: "Intervention",
  presentation: "Présentation",
  maintenance_preventive: "Maintenance préventive",
  maintenance: "Maintenance",
  mise_a_jour: "Mise à jour",
  integration_monitoring: "Intégration supervision",
  campagne: "Campagne",
  other: "Autre",
};

/** Types qui correspondent à un passage ou à une action technique chez le client. */
const ON_SITE_TYPES = new Set([
  "intervention",
  "maintenance_preventive",
  "maintenance",
  "mise_a_jour",
  "integration_monitoring",
]);

function eventStart(event) {
  return event?.event_start ?? event?.start ?? null;
}

function eventType(event) {
  return String(event?.type || "other").toLowerCase();
}

function eventTitle(event) {
  if (event?.privacy_redacted) return "Créneau réservé";
  return event?.title || TYPE_LABELS[eventType(event)] || "Événement";
}

/** Domaine Événements : interventions de la période par type et rendez-vous à venir. */
export function buildEventsDomain({
  periodEvents = [],
  upcomingEvents = [],
  period,
  now = new Date(),
}) {
  const findings = [];
  const relevant = (list) =>
    (Array.isArray(list) ? list : []).filter((event) => eventType(event) !== "conge");
  const inPeriod = relevant(periodEvents).filter(
    (event) => isWithinPeriod(eventStart(event), period) && toDate(eventStart(event)) <= now,
  );
  const horizon = new Date(now.getTime() + UPCOMING_DAYS * DAY_MS);
  const upcomingById = new Map();
  [...relevant(upcomingEvents), ...relevant(periodEvents)].forEach((event) => {
    const start = toDate(eventStart(event));
    if (!start || start < now) return;
    upcomingById.set(String(event.id ?? `${event.title}-${eventStart(event)}`), event);
  });
  const upcoming = [...upcomingById.values()].sort(
    (a, b) => toDate(eventStart(a)) - toDate(eventStart(b)),
  );
  const upcomingSoon = upcoming.filter((event) => toDate(eventStart(event)) <= horizon);

  const byType = new Map();
  inPeriod.forEach((event) => {
    const type = eventType(event);
    byType.set(type, (byType.get(type) || 0) + 1);
  });
  const onSite = inPeriod.filter((event) => ON_SITE_TYPES.has(eventType(event)));
  const preventive = inPeriod.filter((event) => eventType(event) === "maintenance_preventive");

  if (period?.days >= 90 && !onSite.length) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        "Aucune intervention ni maintenance sur la période",
        "Un passage de contrôle ou une maintenance préventive peut être proposé au client.",
      ),
    );
  }
  if (period?.days >= 365 && onSite.length && !preventive.length) {
    findings.push(
      finding("info", DOMAIN, "Aucune maintenance préventive sur les 12 derniers mois"),
    );
  }

  const kpis = [
    { label: "Sur la période", value: inPeriod.length, hint: "Événements passés" },
    { label: "Interventions", value: onSite.length, hint: "Techniques et maintenance" },
    { label: "Maintenances prév.", value: preventive.length, hint: "Sur la période" },
    {
      label: `À venir (${UPCOMING_DAYS} j)`,
      value: upcomingSoon.length,
      hint: upcoming[0]
        ? `Prochain : ${formatExportDateTime(eventStart(upcoming[0]))}`
        : "Rien de prévu",
    },
  ];

  const tables = [
    buildExportTable(
      "events-types",
      "Événements de la période par type",
      [
        { label: "Type", get: (row) => TYPE_LABELS[row[0]] || row[0] },
        { label: "Nombre", get: (row) => String(row[1]) },
      ],
      [...byType.entries()].sort((a, b) => b[1] - a[1]),
      { emptyLabel: "Aucun événement sur la période" },
    ),
    buildExportTable(
      "events-upcoming",
      "Prochains événements",
      [
        { label: "Date", get: (event) => formatExportDateTime(eventStart(event)) },
        { label: "Événement", get: eventTitle },
        { label: "Type", get: (event) => TYPE_LABELS[eventType(event)] || eventType(event) },
      ],
      upcoming.slice(0, UPCOMING_TABLE_LIMIT),
      { emptyLabel: "Aucun événement prévu" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Événements",
    headline: `${pluralize(inPeriod.length, "événement", "événements")} sur la période, ${pluralize(upcomingSoon.length, "prévu", "prévus")} sous ${UPCOMING_DAYS} jours`,
    kpis,
    findings,
    tables,
    hasData: inPeriod.length > 0 || upcoming.length > 0,
    facts: {
      eventsInPeriod: inPeriod.length,
      interventions: onSite.length,
      preventiveMaintenance: preventive.length,
      upcoming30d: upcomingSoon.length,
      byType: Object.fromEntries(byType),
    },
  });
}
