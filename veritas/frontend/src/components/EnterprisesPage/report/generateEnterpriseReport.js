import { generateEnterpriseSummaryAi } from "../../../api/ai";
import { fetchEvents } from "../../../api/planning/events";
import { getProjects } from "../../../api/projects";
import {
  fetchSupervisionAlertsActive,
  fetchSupervisionAlertsHistory,
} from "../../../api/supervision/supervisionAlerts";
import { fetchTickets } from "../../../api/tickets/tickets";
import { hasLiveCyberIntegration } from "../solutions/cyberExport/cyberExportLoaders";
import {
  CYBER_LIVE_LOADERS,
  buildCyberCloudSections,
} from "../solutions/cyberExport/useCyberCloudExport";
import { buildBackupDomain } from "./domains/backupDomain";
import { buildCyberDomain } from "./domains/cyberDomain";
import { buildEventsDomain } from "./domains/eventsDomain";
import { buildInfrastructureDomain } from "./domains/infrastructureDomain";
import { buildProjectsDomain } from "./domains/projectsDomain";
import { buildSupervisionDomain } from "./domains/supervisionDomain";
import { buildSupportDomain } from "./domains/supportDomain";
import {
  assembleEnterpriseReport,
  buildReportAiProfile,
  resolveReportPeriod,
  toDate,
} from "./enterpriseReportModel";

/** Domaines du rapport, dans l'ordre du document. */
export const REPORT_DOMAIN_IDS = [
  "support",
  "infrastructure",
  "supervision",
  "backup",
  "cyber",
  "events",
  "projects",
];

/** Domaines réservés à l'édition Pro (planning et projets). */
export const PRO_ONLY_REPORT_DOMAINS = new Set(["events", "projects"]);

const TICKET_PAGE = 200;
const TICKET_MAX = 1000;
const LIVE_CYBER_TYPES = ["Antivirus", "Antispam", "TenantMicrosoft"];

function abortError() {
  if (typeof DOMException === "function") return new DOMException("Aborted", "AbortError");
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

function parseContrat(source) {
  let contrat = source?.contrat || null;
  if (typeof contrat === "string") {
    try {
      contrat = JSON.parse(contrat);
    } catch {
      contrat = null;
    }
  }
  return contrat && typeof contrat === "object" ? contrat : null;
}

/**
 * Tickets de l'entreprise touchés depuis le début de la période. L'API trie par dernière mise à
 * jour : on s'arrête dès qu'une page passe sous le début de la période.
 */
async function fetchPeriodTickets(clientId, period, signal) {
  const all = [];
  for (let offset = 0; offset < TICKET_MAX; offset += TICKET_PAGE) {
    const page = await fetchTickets({ clientId, limit: TICKET_PAGE, offset }, { signal });
    const rows = Array.isArray(page) ? page : [];
    all.push(...rows);
    const last = rows[rows.length - 1];
    const lastUpdate = toDate(last?.updated_at || last?.created_at);
    if (rows.length < TICKET_PAGE || (lastUpdate && lastUpdate < period.start)) break;
  }
  return all;
}

function settledValue(result, fallback) {
  return result.status === "fulfilled" ? result.value : fallback;
}

function unavailableNote(result, label) {
  if (result.status !== "rejected") return "";
  if (result.reason?.name === "AbortError") throw result.reason;
  const reason = result.reason?.message || "erreur inconnue";
  return `${label} indisponible : ${reason}.`;
}

/** Lecture en direct des antivirus, antispam et tenants reliés à une intégration. */
async function loadLiveCyberData({ client, bricksByType, isCommunity, signal }) {
  const jobs = [];
  LIVE_CYBER_TYPES.forEach((type) => {
    const brick = bricksByType?.[type];
    if (!brick || brick.comingSoon || (isCommunity && brick.proOnly)) return;
    (Array.isArray(brick.items) ? brick.items : []).forEach((item) => {
      if (!hasLiveCyberIntegration(type, item)) return;
      jobs.push(
        CYBER_LIVE_LOADERS[type](client, item, { signal })
          .then((data) => ({ type, item, data }))
          .catch((err) => {
            if (err?.name === "AbortError") throw err;
            return { type, item, data: { error: err?.message || "erreur inconnue" } };
          }),
      );
    });
  });
  return Promise.all(jobs);
}

/** Données propres au rapport : tickets de la période, alertes, projets, événements. */
async function collectReportData({ client, period, domains, isCommunity, signal }) {
  const clientId = client.id;
  const wants = (id) => domains.includes(id);
  const skip = (fallback) => Promise.resolve(fallback);
  const [tickets, openTickets, activeAlerts, historyAlerts, projects, periodEvents] =
    await Promise.allSettled([
      wants("support") ? fetchPeriodTickets(clientId, period, signal) : skip([]),
      wants("support")
        ? fetchTickets({ clientId, includeClosed: false, limit: TICKET_PAGE }, { signal })
        : skip([]),
      wants("supervision") ? fetchSupervisionAlertsActive({ signal }) : skip([]),
      wants("supervision")
        ? fetchSupervisionAlertsHistory({ clientId, limit: 500, status: "all", signal })
        : skip([]),
      wants("projects") && !isCommunity ? getProjects({ clientId }, { signal }) : skip([]),
      wants("events") && !isCommunity
        ? fetchEvents({
            clientId,
            startDate: isoDay(period.start),
            endDate: isoDay(period.end),
            limit: 200,
            signal,
          })
        : skip([]),
    ]);
  throwIfAborted(signal);
  const sameClient = (alert) => String(alert?.clientId ?? "") === String(clientId);
  return {
    tickets: settledValue(tickets, []),
    openTickets: settledValue(openTickets, []),
    ticketsNote: unavailableNote(tickets, "Historique des tickets"),
    activeAlerts: (settledValue(activeAlerts, []) || []).filter(sameClient),
    historyAlerts: (settledValue(historyAlerts, []) || []).filter(sameClient),
    supervisionNote:
      unavailableNote(activeAlerts, "Supervision") ||
      unavailableNote(historyAlerts, "Historique de supervision"),
    projects: settledValue(projects, []),
    projectsNote: unavailableNote(projects, "Projets"),
    periodEvents: settledValue(periodEvents, []),
  };
}

/**
 * Rapport complet d'une entreprise : lit les données manquantes, calcule chaque domaine et ses
 * points de vigilance, puis, si demandé, fait rédiger la synthèse et les commentaires par l'IA.
 * Renvoie `{ report, aiError }` : un échec de l'IA n'empêche pas le rapport.
 */
export async function generateEnterpriseReport({
  client,
  pageData = {},
  options = {},
  onStep = () => {},
  signal,
  now = new Date(),
}) {
  if (!client?.id) throw new Error("Entreprise introuvable");
  const {
    periodId = "90d",
    domains: requested = REPORT_DOMAIN_IDS,
    useAi = false,
    withAnnexes = false,
    isCommunity = false,
    locale = "fr",
  } = options;
  const domains = REPORT_DOMAIN_IDS.filter(
    (id) => requested.includes(id) && !(isCommunity && PRO_ONLY_REPORT_DOMAINS.has(id)),
  );
  const period = resolveReportPeriod(periodId, now);
  const bricksByType = pageData.bricksByType || {};

  onStep("collect");
  const data = await collectReportData({ client, period, domains, isCommunity, signal });

  let live = [];
  if (domains.includes("cyber")) {
    onStep("cyber");
    live = await loadLiveCyberData({ client, bricksByType, isCommunity, signal });
    throwIfAborted(signal);
  }

  onStep("analyse");
  const builders = {
    support: () => {
      const domain = buildSupportDomain({
        tickets: data.tickets,
        openTickets: data.openTickets,
        credits: {
          balance: pageData.supportCreditBalance,
          packs: pageData.supportCreditPacks,
        },
        contrat: parseContrat(client),
        period,
        now,
      });
      if (data.ticketsNote) domain.notes = [...domain.notes, data.ticketsNote];
      return domain;
    },
    infrastructure: () =>
      buildInfrastructureDomain({
        client: { ...client, equipements: pageData.equipements || client.equipements },
        now,
      }),
    supervision: () =>
      buildSupervisionDomain({
        activeAlerts: data.activeAlerts,
        historyAlerts: data.historyAlerts,
        period,
        now,
        unavailable: data.supervisionNote,
      }),
    backup: () =>
      buildBackupDomain({
        backupInstances: pageData.backupInstances,
        backupJobs: pageData.backupJobs,
        now,
      }),
    cyber: () =>
      buildCyberDomain({
        bricksByType,
        live,
        campaigns: pageData.campaigns,
        isCommunity,
        now,
      }),
    events: () =>
      buildEventsDomain({
        periodEvents: data.periodEvents,
        upcomingEvents: pageData.upcomingEvents,
        period,
        now,
      }),
    projects: () =>
      buildProjectsDomain({
        projects: data.projects,
        period,
        now,
        unavailable: data.projectsNote,
      }),
  };
  const domainList = domains.map((id) => builders[id]());

  let annexes = [];
  if (withAnnexes && domains.includes("cyber")) {
    const liveData = new Map(live.map((entry) => [entry.item, entry.data]));
    annexes = await buildCyberCloudSections({
      client,
      bricksByType,
      isCommunity,
      signal,
      liveData,
    });
    throwIfAborted(signal);
  }

  let report = assembleEnterpriseReport({
    client,
    period,
    domains: domainList,
    generatedAt: now,
    annexes,
  });

  let aiError = "";
  if (useAi) {
    onStep("ai");
    try {
      const result = await generateEnterpriseSummaryAi({
        profile: buildReportAiProfile(report),
        locale,
        scopeKey: `enterprise-report:${client.id}`,
      });
      throwIfAborted(signal);
      report = {
        ...report,
        ai: {
          summary: result?.summary || "",
          strengths: Array.isArray(result?.strengths) ? result.strengths : [],
          risks: Array.isArray(result?.risks) ? result.risks : [],
          watchpoints: Array.isArray(result?.watchpoints) ? result.watchpoints : [],
          sectionComments:
            result?.sectionComments && typeof result.sectionComments === "object"
              ? result.sectionComments
              : {},
          nextActions: Array.isArray(result?.nextActions) ? result.nextActions : [],
          provider: result?.provider || "",
          model: result?.model || "",
        },
      };
    } catch (err) {
      if (err?.name === "AbortError" || signal?.aborted) throw err;
      aiError = err?.message || "erreur inconnue";
    }
  }

  return { report, aiError };
}
