import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assembleEnterpriseReport,
  buildReportAiProfile,
  domainStatus,
  finding,
  makeDomain,
  resolveReportPeriod,
} from "../enterpriseReportModel";
import { buildSupportDomain } from "../domains/supportDomain";
import { buildBackupDomain } from "../domains/backupDomain";
import { buildSupervisionDomain } from "../domains/supervisionDomain";
import { buildInfrastructureDomain } from "../domains/infrastructureDomain";
import { buildEventsDomain } from "../domains/eventsDomain";
import { buildProjectsDomain } from "../domains/projectsDomain";
import { buildCyberDomain } from "../domains/cyberDomain";
import { buildEnterpriseReportPdf, buildEnterpriseReportSections } from "../enterpriseReportPdf";
import { enterpriseReportFileName } from "../downloadEnterpriseReport";

const api = vi.hoisted(() => ({
  fetchTickets: vi.fn(),
  fetchSupervisionAlertsActive: vi.fn(),
  fetchSupervisionAlertsHistory: vi.fn(),
  getProjects: vi.fn(),
  fetchEvents: vi.fn(),
  generateEnterpriseSummaryAi: vi.fn(),
}));

vi.mock("../../../../api/tickets/tickets", () => ({ fetchTickets: api.fetchTickets }));
vi.mock("../../../../api/supervision/supervisionAlerts", () => ({
  fetchSupervisionAlertsActive: api.fetchSupervisionAlertsActive,
  fetchSupervisionAlertsHistory: api.fetchSupervisionAlertsHistory,
}));
vi.mock("../../../../api/projects", () => ({ getProjects: api.getProjects }));
vi.mock("../../../../api/planning/events", () => ({ fetchEvents: api.fetchEvents }));
vi.mock("../../../../api/ai", () => ({
  generateEnterpriseSummaryAi: api.generateEnterpriseSummaryAi,
}));

const { generateEnterpriseReport, REPORT_DOMAIN_IDS } = await import("../generateEnterpriseReport");

const NOW = new Date("2026-12-16T10:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY).toISOString();
const inDays = (days) => new Date(NOW.getTime() + days * DAY).toISOString();
const period = resolveReportPeriod("90d", NOW);
const levels = (domain) => domain.findings.map((entry) => `${entry.level}:${entry.title}`);

describe("Modèle du rapport d'entreprise", () => {
  it("calcule une période glissante qui finit maintenant", () => {
    const p = resolveReportPeriod("30d", NOW);
    expect(p.days).toBe(30);
    expect(p.end.getTime()).toBe(NOW.getTime());
    expect(NOW.getTime() - p.start.getTime()).toBe(30 * DAY);
    expect(resolveReportPeriod("inconnu", NOW).id).toBe("90d");
  });

  it("donne l'état du point le plus grave, « Pas de données » sans données", () => {
    expect(domainStatus([finding("info", "x", "a"), finding("warning", "x", "b")])).toBe("warning");
    expect(domainStatus([finding("critical", "x", "a")])).toBe("critical");
    expect(domainStatus([], true)).toBe("ok");
    expect(domainStatus([], false)).toBe("empty");
  });

  it("assemble les domaines, trie et compte les points", () => {
    const a = makeDomain({
      id: "support",
      title: "Support",
      findings: [finding("info", "support", "i"), finding("critical", "support", "c")],
    });
    const b = makeDomain({ id: "backup", title: "Sauvegarde", hasData: false });
    const report = assembleEnterpriseReport({
      client: { id: 7, name: "Mairie" },
      period,
      domains: [a, b],
      generatedAt: NOW,
    });
    expect(report.counts).toEqual({ critical: 1, warning: 0, info: 1 });
    expect(report.findings[0].level).toBe("critical");
    expect(report.status).toBe("critical");
    expect(b.status).toBe("empty");
  });

  it("transmet à l'IA des chiffres et des points, sans tableaux", () => {
    const domain = makeDomain({
      id: "support",
      title: "Support",
      kpis: [{ label: "Ouverts", value: 3 }],
      findings: [finding("warning", "support", "Tickets en retard", "2 tickets")],
      tables: [{ id: "t", rows: [["secret@example.com"]] }],
      facts: { ticketsOpen: 3 },
    });
    const profile = buildReportAiProfile(
      assembleEnterpriseReport({ client: { id: 1, name: "ACME" }, period, domains: [domain] }),
    );
    expect(profile.client).toBe("ACME");
    expect(profile.domains[0].figures).toEqual([{ label: "Ouverts", value: 3 }]);
    expect(profile.domains[0].computedWatchpoints[0]).toEqual({
      level: "warning",
      title: "Tickets en retard",
      detail: "2 tickets",
    });
    expect(JSON.stringify(profile)).not.toContain("secret@example.com");
  });
});

describe("Domaine Support & contrat", () => {
  const ticket = (over) => ({
    id: Math.random(),
    status: "in_progress",
    priority: "normal",
    type: "incident",
    created_at: daysAgo(10),
    updated_at: daysAgo(1),
    ...over,
  });

  it("signale tickets urgents, hors SLA, sans activité, crédit épuisé et contrat proche", () => {
    const tickets = [
      ticket({ ticket_number: 1, priority: "urgent", title: "Serveur arrêté" }),
      ticket({
        ticket_number: 2,
        sla_status: "breached",
        status: "resolved",
        resolved_at: daysAgo(5),
      }),
      ticket({ ticket_number: 3, updated_at: daysAgo(30), created_at: daysAgo(40) }),
      ticket({ ticket_number: 4, type: "prestation", priority: "urgent" }),
    ];
    const domain = buildSupportDomain({
      tickets,
      openTickets: tickets.filter((t) => t.status !== "resolved"),
      credits: { balance: 0, packs: [{ status: "depleted", remaining_amount: 0 }] },
      contrat: { expiration: inDays(20) },
      period,
      now: NOW,
    });
    const list = levels(domain);
    expect(list).toContain("critical:1 ticket urgent ouvert");
    expect(list).toContain("warning:1 ticket hors SLA sur la période");
    expect(list).toContain("warning:1 ticket ouvert sans activité depuis plus de 14 jours");
    expect(list).toContain("critical:Crédit support épuisé");
    expect(list.some((entry) => entry.startsWith("warning:Contrat à renouveler"))).toBe(true);
    expect(domain.status).toBe("critical");
    // La prestation urgente n'est pas comptée dans le support.
    expect(domain.facts.urgentOpen).toBe(1);
    expect(domain.facts.prestations).toBe(1);
  });

  it("reste OK avec un support calme", () => {
    const domain = buildSupportDomain({
      tickets: [
        { status: "closed", priority: "low", created_at: daysAgo(20), resolved_at: daysAgo(19) },
      ],
      openTickets: [],
      period,
      now: NOW,
    });
    expect(domain.findings).toEqual([]);
    expect(domain.status).toBe("ok");
    expect(domain.facts.avgResolutionHours).toBe(24);
  });
});

describe("Domaine Sauvegarde", () => {
  const instance = { id: "i1", logiciel: "Veeam", server: "SRV-BKP", expiration: inDays(15) };
  const job = (over) => ({
    id: Math.random(),
    instanceId: "i1",
    nom: "Job",
    isMapped: true,
    ...over,
  });

  it("alerte quand rien n'est déclaré", () => {
    const domain = buildBackupDomain({ backupInstances: [], backupJobs: [], now: NOW });
    expect(levels(domain)).toEqual(["warning:Aucune sauvegarde déclarée"]);
    expect(domain.status).toBe("warning");
  });

  it("classe les jobs en erreur, en retard, non supervisés et la licence proche", () => {
    const recent = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const late = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    const failed = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    const domain = buildBackupDomain({
      backupInstances: [instance],
      backupJobs: [
        job({ nom: "Quotidien", last_backup_date: recent }),
        job({ nom: "Fichiers", last_backup_date: late }),
        job({ nom: "SQL", last_backup_date: failed }),
        job({ nom: "Manuel", isMapped: false }),
      ],
      now: NOW,
    });
    const list = levels(domain);
    expect(list[0]).toBe("critical:1 job de sauvegarde sans sauvegarde depuis plus de 48 h");
    expect(list).toContain("warning:1 job de sauvegarde en retard (plus de 24 h)");
    expect(list).toContain("info:1 job non supervisé");
    expect(list.some((entry) => entry.includes("Licence de sauvegarde à renouveler"))).toBe(true);
    expect(domain.facts.jobsOk).toBe(1);
    expect(domain.tables[0].rows).toHaveLength(4);
  });
});

describe("Domaine Supervision", () => {
  it("compte les alertes en cours sans les alertes fusionnées", () => {
    const domain = buildSupervisionDomain({
      activeAlerts: [
        {
          id: 1,
          severity: "critical",
          title: "Disque plein",
          createdAt: daysAgo(10),
          meta: { equipmentName: "SRV-01" },
        },
        {
          id: 2,
          severity: "warning",
          title: "CPU",
          createdAt: daysAgo(1),
          meta: { equipmentName: "SRV-02" },
        },
        { id: 3, severity: "critical", title: "Enfant", parentAlertId: 1, createdAt: daysAgo(1) },
      ],
      historyAlerts: [],
      period,
      now: NOW,
    });
    expect(domain.facts.activeAlerts).toBe(2);
    expect(levels(domain)).toEqual([
      "critical:1 alerte critique en cours",
      "warning:1 avertissement de supervision en cours",
    ]);
    // L'alerte critique ancienne est signalée dans le point critique, sans doublon.
    expect(domain.findings[0].detail).toContain("1 ouverte(s) depuis plus de 7 jours");
  });

  it("indique une supervision indisponible plutôt qu'un état OK", () => {
    const domain = buildSupervisionDomain({
      unavailable: "Supervision indisponible : 403.",
      period,
      now: NOW,
    });
    expect(domain.status).toBe("empty");
    expect(domain.notes).toEqual(["Supervision indisponible : 403."]);
  });
});

describe("Domaine Infrastructure", () => {
  it("relève garanties, fin de support serveur et équipements cœur non supervisés", () => {
    const domain = buildInfrastructureDomain({
      client: {
        id: 1,
        equipements: {
          Serveurs: [
            {
              id: 1,
              nom: "SRV-AD",
              systeme: "Windows Server 2012 R2",
              expirationGarantie: daysAgo(100),
            },
            {
              id: 2,
              nom: "VM-APP",
              typeServer: "virtuel",
              expirationGarantie: daysAgo(100),
              checkmkMapping: { checkmk_host_name: "vm-app" },
            },
          ],
          Firewalls: [
            {
              id: 3,
              nom: "FW-01",
              checkmkMapping: { checkmk_host_name: "fw" },
              licences: [{ nom: "UTM", expiration: inDays(10) }],
            },
          ],
        },
      },
      now: NOW,
    });
    const list = levels(domain);
    expect(list).toContain("warning:1 équipement hors garantie");
    expect(list).toContain("warning:Serveur SRV-AD sous Windows Server 2012, hors support");
    expect(list).toContain("warning:Pare-feu FW-01 : licence « UTM » à renouveler sous 10 j");
    expect(list).toContain("info:1 équipement cœur non supervisé");
    // La VM n'a pas de garantie suivie.
    expect(domain.facts.warrantyExpired).toBe(1);
    expect(domain.facts.equipmentTotal).toBe(3);
  });

  it("n'a pas de données sans équipement", () => {
    const domain = buildInfrastructureDomain({ client: { id: 1, equipements: {} }, now: NOW });
    expect(domain.status).toBe("empty");
  });
});

describe("Domaines Événements et Projets", () => {
  it("suggère un passage quand aucune intervention n'a eu lieu", () => {
    const domain = buildEventsDomain({
      periodEvents: [{ id: 1, type: "conge", start: daysAgo(5) }],
      upcomingEvents: [{ id: 2, type: "intervention", start: inDays(3), title: "Visite" }],
      period,
      now: NOW,
    });
    expect(levels(domain)).toEqual(["info:Aucune intervention ni maintenance sur la période"]);
    expect(domain.facts.upcoming30d).toBe(1);
  });

  it("signale projets en retard et budget dépassé", () => {
    const domain = buildProjectsDomain({
      projects: [
        {
          id: 1,
          name: "Migration",
          status: "en_cours",
          end_date: daysAgo(3).slice(0, 10),
          global_progress: 60,
        },
        {
          id: 2,
          name: "Wi-Fi",
          status: "en_cours",
          end_date: inDays(60).slice(0, 10),
          budget_hours: 10,
          spent_hours: 14,
        },
        { id: 3, name: "Ancien", status: "termine", end_date: daysAgo(400).slice(0, 10) },
      ],
      period,
      now: NOW,
    });
    expect(levels(domain)).toEqual([
      "warning:Projet en retard : Migration",
      "warning:Budget d'heures dépassé : Wi-Fi",
    ]);
    expect(domain.tables[0].rows).toHaveLength(2);
  });
});

describe("Domaine Cyber & Cloud", () => {
  it("relève l'absence d'antivirus et les certificats expirés", () => {
    const domain = buildCyberDomain({
      bricksByType: {
        Antivirus: { items: [] },
        CertificatsSSL: { items: [{ id: 1, domain: "intranet.local", expiration: daysAgo(2) }] },
      },
      campaigns: [
        { name: "MFA 2026", status: "active", objective: 90, progress: { current: { rate: 40 } } },
      ],
      now: NOW,
    });
    const list = levels(domain);
    expect(list[0].startsWith("critical:")).toBe(true);
    expect(list).toContain("warning:Aucun antivirus déclaré");
    expect(list.some((entry) => entry.includes("Campagne MFA « MFA 2026 »"))).toBe(true);
  });
});

describe("Génération du rapport", () => {
  const client = {
    id: 42,
    name: "Mairie d'Yvrac",
    contrat: '{"expiration":"2030-01-01"}',
    equipements: {},
  };
  const pageData = {
    bricksByType: {},
    supportCreditBalance: null,
    supportCreditPacks: [],
    upcomingEvents: [],
    backupInstances: [],
    backupJobs: [],
    campaigns: [],
  };

  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset());
    api.fetchTickets.mockImplementation(async (filters) =>
      filters.includeClosed === false
        ? [
            {
              id: 1,
              status: "open",
              priority: "urgent",
              created_at: daysAgo(2),
              updated_at: daysAgo(1),
            },
          ]
        : [
            {
              id: 1,
              status: "open",
              priority: "urgent",
              created_at: daysAgo(2),
              updated_at: daysAgo(1),
            },
          ],
    );
    api.fetchSupervisionAlertsActive.mockResolvedValue([
      {
        id: 9,
        clientId: 42,
        severity: "critical",
        title: "Hôte injoignable",
        createdAt: daysAgo(1),
      },
      { id: 10, clientId: 7, severity: "critical", title: "Autre client", createdAt: daysAgo(1) },
    ]);
    api.fetchSupervisionAlertsHistory.mockResolvedValue([]);
    api.getProjects.mockRejectedValue(new Error("Forbidden"));
    api.fetchEvents.mockResolvedValue([]);
  });

  it("construit tous les domaines et garde le rapport si l'IA échoue", async () => {
    api.generateEnterpriseSummaryAi.mockRejectedValue(new Error("Quota IA atteint"));
    const steps = [];
    const { report, aiError } = await generateEnterpriseReport({
      client,
      pageData,
      options: { periodId: "90d", domains: REPORT_DOMAIN_IDS, useAi: true },
      onStep: (step) => steps.push(step),
      now: NOW,
    });
    expect(report.domains.map((d) => d.id)).toEqual(REPORT_DOMAIN_IDS);
    expect(steps).toEqual(["collect", "cyber", "analyse", "ai"]);
    expect(aiError).toBe("Quota IA atteint");
    expect(report.ai).toBeNull();
    const supervision = report.domains.find((d) => d.id === "supervision");
    expect(supervision.facts.activeAlerts).toBe(1);
    const projects = report.domains.find((d) => d.id === "projects");
    expect(projects.notes[0]).toContain("Forbidden");
    expect(report.status).toBe("critical");
    const profile = api.generateEnterpriseSummaryAi.mock.calls[0][0];
    expect(profile.scopeKey).toBe("enterprise-report:42");
  });

  it("intègre la synthèse et les commentaires de l'IA", async () => {
    api.generateEnterpriseSummaryAi.mockResolvedValue({
      summary: "Situation globalement saine.",
      strengths: ["Sauvegardes suivies"],
      watchpoints: [
        { level: "critical", domain: "supervision", title: "Hôte injoignable", detail: "" },
      ],
      sectionComments: { support: "Un ticket urgent à traiter." },
      nextActions: ["Relancer le client"],
      provider: "anthropic",
      model: "claude",
    });
    const { report, aiError } = await generateEnterpriseReport({
      client,
      pageData,
      options: { domains: ["support", "supervision"], useAi: true },
      now: NOW,
    });
    expect(aiError).toBe("");
    expect(report.ai.summary).toBe("Situation globalement saine.");
    expect(report.ai.sectionComments.support).toBe("Un ticket urgent à traiter.");
    const sections = buildEnterpriseReportSections(report);
    expect(sections[0].title).toBe("Synthèse");
    expect(sections.some((s) => s.title === "Points de vigilance calculés")).toBe(true);
    const supportSection = sections.find((s) => s.title === "Support & contrat");
    expect(supportSection.comments[0].text).toBe("Un ticket urgent à traiter.");
  });

  it("n'interroge ni projets ni planning en édition Community", async () => {
    const { report } = await generateEnterpriseReport({
      client,
      pageData,
      options: { isCommunity: true },
      now: NOW,
    });
    expect(report.domains.map((d) => d.id)).not.toContain("projects");
    expect(report.domains.map((d) => d.id)).not.toContain("events");
    expect(api.getProjects).not.toHaveBeenCalled();
    expect(api.fetchEvents).not.toHaveBeenCalled();
  });

  it("produit un PDF avec couverture et nom de fichier daté", async () => {
    const { report } = await generateEnterpriseReport({ client, pageData, now: NOW });
    const doc = buildEnterpriseReportPdf(report);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3);
    expect(enterpriseReportFileName(report)).toBe(
      "rapport-entreprise_mairie-d-yvrac_2026-12-16.pdf",
    );
  });
});
