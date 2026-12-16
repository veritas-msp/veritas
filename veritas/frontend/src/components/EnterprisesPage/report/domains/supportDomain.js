import { formatExportDate } from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable } from "../../solutions/cyberExport/cyberExportSections";
import { isSalesTicket } from "../../../../utils/tickets/salesTicketUtils";
import {
  DAY_MS,
  daysFromNow,
  finding,
  isWithinPeriod,
  makeDomain,
  pluralize,
  toDate,
} from "../enterpriseReportModel";

const DOMAIN = "support";
const CLOSED = new Set(["resolved", "closed"]);
const STALE_DAYS = 14;
const OPEN_TABLE_LIMIT = 20;

export const TICKET_STATUS_LABELS = {
  open: "Nouveau",
  new: "Nouveau",
  in_progress: "En cours",
  pending: "En attente",
  resolved: "Résolu",
  closed: "Fermé",
};

export const TICKET_PRIORITY_LABELS = {
  low: "Basse",
  normal: "Normale",
  high: "Haute",
  urgent: "Urgente",
};

const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 };

export function isTicketClosed(ticket) {
  return CLOSED.has(String(ticket?.status || "").toLowerCase());
}

function ticketLabel(ticket) {
  const number = ticket?.ticket_number ? `#${ticket.ticket_number}` : "";
  return [number, ticket?.title].filter(Boolean).join(" ");
}

function satisfactionScore(ticket) {
  const s = ticket?.satisfaction;
  if (!s) return null;
  const value = Number(s.averageRating ?? s.rating);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function contractFindings(contrat, findings, now) {
  if (!contrat || typeof contrat !== "object") return null;
  if (contrat.suspendu === true || contrat.suspendu === "true") {
    findings.push(finding("critical", DOMAIN, "Contrat suspendu"));
    return "Suspendu";
  }
  const days = daysFromNow(contrat.expiration, now);
  if (days == null) return null;
  if (days < 0) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        "Contrat expiré",
        `Fin du contrat le ${formatExportDate(contrat.expiration)}.`,
      ),
    );
    return "Expiré";
  }
  if (days <= 60) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Contrat à renouveler sous ${days} j`,
        `Fin du contrat le ${formatExportDate(contrat.expiration)}.`,
      ),
    );
    return `Expire le ${formatExportDate(contrat.expiration)}`;
  }
  return `Jusqu'au ${formatExportDate(contrat.expiration)}`;
}

function creditFindings(credits, findings, now) {
  const packs = Array.isArray(credits?.packs) ? credits.packs : [];
  if (!packs.length) return null;
  const balance = Number(credits?.balance ?? 0);
  if (balance <= 0) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        "Crédit support épuisé",
        "Plus aucun ticket disponible sur les packs actifs : proposer un nouveau pack.",
      ),
    );
  } else if (balance <= 2) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Crédit support presque épuisé (${pluralize(balance, "ticket restant", "tickets restants")})`,
      ),
    );
  }
  packs
    .filter((pack) => pack?.status === "active" && Number(pack?.remaining_amount) > 0)
    .forEach((pack) => {
      const days = daysFromNow(pack.valid_until, now);
      if (days != null && days >= 0 && days <= 30) {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Pack « ${pack.label || "Crédit support"} » expire sous ${days} j`,
            `${pluralize(Number(pack.remaining_amount), "ticket non consommé", "tickets non consommés")} au ${formatExportDate(pack.valid_until)}.`,
          ),
        );
      }
    });
  return balance;
}

/**
 * Domaine Support & contrat : tickets créés et résolus sur la période, tickets ouverts,
 * SLA, satisfaction, sujets récurrents, crédit support et échéance du contrat.
 */
export function buildSupportDomain({
  tickets = [],
  openTickets = [],
  credits = null,
  contrat = null,
  period,
  now = new Date(),
}) {
  const findings = [];
  const support = tickets.filter((ticket) => !isSalesTicket(ticket));
  const prestations = tickets.filter((ticket) => isSalesTicket(ticket));
  const created = support.filter((ticket) => isWithinPeriod(ticket.created_at, period));
  const resolved = support.filter((ticket) => isWithinPeriod(ticket.resolved_at, period));
  const openList = openTickets.filter(
    (ticket) => !isSalesTicket(ticket) && !isTicketClosed(ticket),
  );
  const prestationsInPeriod = prestations.filter((ticket) =>
    isWithinPeriod(ticket.created_at, period),
  );

  // Délai moyen de résolution (tickets résolus sur la période).
  const durations = resolved
    .map((ticket) => {
      const start = toDate(ticket.created_at);
      const end = toDate(ticket.resolved_at);
      return start && end && end >= start ? (end - start) / (60 * 60 * 1000) : null;
    })
    .filter((value) => value != null);
  const avgResolutionHours = durations.length
    ? Math.round(durations.reduce((sum, h) => sum + h, 0) / durations.length)
    : null;

  const breached = created.filter((ticket) => ticket.sla_status === "breached");
  const urgentOpen = openList.filter((ticket) => ticket.priority === "urgent");
  const highOpen = openList.filter((ticket) => ticket.priority === "high");
  const stale = openList.filter((ticket) => {
    const last = toDate(ticket.updated_at || ticket.created_at);
    return last && now - last > STALE_DAYS * DAY_MS;
  });
  const majors = created.filter((ticket) => ticket.is_major_incident);
  const scores = created.map(satisfactionScore).filter((value) => value != null);
  const avgSatisfaction = scores.length
    ? Math.round((scores.reduce((sum, v) => sum + v, 0) / scores.length) * 10) / 10
    : null;

  if (urgentOpen.length) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        `${pluralize(urgentOpen.length, "ticket urgent ouvert", "tickets urgents ouverts")}`,
        urgentOpen.slice(0, 3).map(ticketLabel).join(" · "),
      ),
    );
  }
  if (highOpen.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(highOpen.length, "ticket de priorité haute ouvert", "tickets de priorité haute ouverts")}`,
        highOpen.slice(0, 3).map(ticketLabel).join(" · "),
      ),
    );
  }
  if (breached.length) {
    findings.push(
      finding(
        breached.length >= 3 ? "critical" : "warning",
        DOMAIN,
        `${pluralize(breached.length, "ticket hors SLA", "tickets hors SLA")} sur la période`,
        `${Math.round((breached.length / Math.max(1, created.length)) * 100)} % des tickets créés.`,
      ),
    );
  }
  if (stale.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(stale.length, "ticket ouvert", "tickets ouverts")} sans activité depuis plus de ${STALE_DAYS} jours`,
        stale.slice(0, 3).map(ticketLabel).join(" · "),
      ),
    );
  }
  if (majors.length) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(majors.length, "incident majeur", "incidents majeurs")} sur la période`,
        majors.slice(0, 3).map(ticketLabel).join(" · "),
      ),
    );
  }
  if (avgSatisfaction != null && avgSatisfaction < 3) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Satisfaction moyenne basse (${avgSatisfaction} / 5)`,
        `${pluralize(scores.length, "avis", "avis")} sur la période.`,
      ),
    );
  }

  // Sujets récurrents : une catégorie qui concentre au moins 30 % des tickets (5 minimum).
  const categoryCounts = new Map();
  created.forEach((ticket) => {
    const key = String(ticket.category || "").trim() || "Sans catégorie";
    categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
  });
  const topCategories = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]);
  topCategories
    .filter(([name, count]) => name !== "Sans catégorie" && count >= 5)
    .filter(([, count]) => count / Math.max(1, created.length) >= 0.3)
    .slice(0, 2)
    .forEach(([name, count]) => {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `Sujet récurrent : ${name} (${count} tickets)`,
          "Un problème de fond ou un besoin de formation peut se cacher derrière ces demandes.",
        ),
      );
    });

  const balance = creditFindings(credits, findings, now);
  const contractState = contractFindings(contrat, findings, now);

  const sortedOpen = [...openList].sort((a, b) => {
    const rank = (PRIORITY_RANK[a.priority] ?? 4) - (PRIORITY_RANK[b.priority] ?? 4);
    if (rank) return rank;
    return (toDate(a.created_at) || 0) - (toDate(b.created_at) || 0);
  });

  const kpis = [
    { label: "Créés", value: created.length, hint: "Tickets sur la période" },
    { label: "Résolus", value: resolved.length, hint: "Sur la période" },
    {
      label: "Ouverts",
      value: openList.length,
      hint: urgentOpen.length ? `${urgentOpen.length} urgent(s)` : "À ce jour",
      tone: urgentOpen.length ? "critical" : highOpen.length || stale.length ? "warning" : null,
    },
    {
      label: "Résolution moy.",
      value: avgResolutionHours != null ? formatHoursLabel(avgResolutionHours) : "—",
      hint: "Création → résolution",
    },
    {
      label: "Hors SLA",
      value: breached.length,
      hint: "Tickets créés sur la période",
      tone: breached.length ? "warning" : null,
    },
  ];
  if (avgSatisfaction != null) {
    kpis.push({
      label: "Satisfaction",
      value: `${avgSatisfaction} / 5`,
      hint: `${scores.length} avis`,
      tone: avgSatisfaction < 3 ? "warning" : null,
    });
  }
  if (balance != null) {
    kpis.push({
      label: "Crédit support",
      value: balance,
      hint: "Tickets restants",
      tone: balance <= 0 ? "critical" : balance <= 2 ? "warning" : null,
    });
  }
  if (prestationsInPeriod.length) {
    kpis.push({ label: "Prestations", value: prestationsInPeriod.length, hint: "Sur la période" });
  }
  if (contractState) {
    kpis.push({
      label: "Contrat",
      value: contractState,
      hint: contrat?.type || "Contrat de service",
    });
  }

  const tables = [
    buildExportTable(
      "support-open",
      openList.length > OPEN_TABLE_LIMIT
        ? `Tickets ouverts (${OPEN_TABLE_LIMIT} plus prioritaires)`
        : "Tickets ouverts",
      [
        { label: "N°", get: (t) => (t.ticket_number ? `#${t.ticket_number}` : "") },
        { label: "Titre", get: (t) => t.title },
        { label: "Priorité", get: (t) => TICKET_PRIORITY_LABELS[t.priority] || t.priority },
        { label: "Statut", get: (t) => TICKET_STATUS_LABELS[t.status] || t.status },
        { label: "Ouvert le", get: (t) => formatExportDate(t.created_at) },
        { label: "Dernière activité", get: (t) => formatExportDate(t.updated_at) },
        { label: "SLA", get: (t) => t.sla_label || "" },
      ],
      sortedOpen.slice(0, OPEN_TABLE_LIMIT),
      { emptyLabel: "Aucun ticket ouvert" },
    ),
    buildExportTable(
      "support-topics",
      "Principaux sujets de la période",
      [
        { label: "Catégorie", get: (row) => row[0] },
        { label: "Tickets", get: (row) => String(row[1]) },
        {
          label: "Part",
          get: (row) => `${Math.round((row[1] / Math.max(1, created.length)) * 100)} %`,
        },
      ],
      topCategories.slice(0, 6),
      { emptyLabel: "Aucun ticket créé sur la période" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Support & contrat",
    headline: `${pluralize(created.length, "ticket créé", "tickets créés")}, ${pluralize(openList.length, "ouvert", "ouverts")} à ce jour`,
    kpis,
    findings,
    tables,
    hasData:
      tickets.length > 0 || openTickets.length > 0 || balance != null || Boolean(contractState),
    facts: {
      ticketsCreated: created.length,
      ticketsResolved: resolved.length,
      ticketsOpen: openList.length,
      urgentOpen: urgentOpen.length,
      highOpen: highOpen.length,
      slaBreached: breached.length,
      staleOpen: stale.length,
      avgResolutionHours,
      avgSatisfaction,
      prestations: prestationsInPeriod.length,
      creditBalance: balance,
      topCategories: topCategories.slice(0, 5).map(([name, count]) => ({ name, count })),
    },
  });
}

function formatHoursLabel(hours) {
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} j`;
}
