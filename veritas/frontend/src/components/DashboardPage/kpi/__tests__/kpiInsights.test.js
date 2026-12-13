import { describe, expect, it } from "vitest";
import {
  buildFindings,
  buildHeadline,
  computeDomainScores,
  formatMinutes,
  scoreLevel,
} from "../kpiInsights";

const data = {
  support: {
    cockpit: {
      deltas: { createdPct: 40 },
      volume: {
        created: 20,
        closed: 18,
        reopenRate: 12,
        backlog: { total: 10, over30: 3, over90: 0, avgAgeDays: 12 },
      },
      timing: { firstResponse: { median: 2 } },
      sla: {
        metPct: 80,
        breachedPct: 20,
        metCount: 16,
        breachedCount: 4,
        nearDueCount: 2,
        topBreachedClients: [{ label: "Acme", breached: 3 }],
      },
    },
  },
  devices: {
    cockpit: {
      overview: { fleetTotal: 40, unsupervised: 15, healthScore: 82, availability: 99 },
      lifecycle: { healthScore: 70, warrantyExpired: 5, warrantySoon: 2, eol: 1 },
      renewalHorizon: { months6: 2, months12: 6 },
      systems: { storageOver80: 1, raidDegraded: 0 },
    },
  },
};

const hub = {
  prestations: {
    available: true,
    current: { created: 4, closed: 2, open: 3 },
    aging: { under7: 1, under30: 0, under90: 1, over90: 1 },
    oldest: [{ title: "Migration", client: "Acme", ageDays: 120 }],
    tasks: { total: 10, done: 3, percent: 30 },
    credits: { used: 5, remaining: 2, initial: 20, lowPacks: 1 },
  },
  cyber: {
    available: true,
    backups: {
      total: 4,
      ok: 3,
      late: 0,
      stale: 1,
      never: 0,
      successRate: 75,
      worst: [{ name: "NAS", client: "Acme", hours: 90 }],
    },
    backupAlerts: 12,
    coverage: [
      { key: "antivirus", covered: 2, total: 3 },
      { key: "backup", covered: 3, total: 3 },
    ],
    gaps: { count: 1, list: [{ client: "Beta", missing: ["antivirus"] }] },
    certificates: {
      total: 2,
      expired: 1,
      within30: 0,
      within90: 0,
      soonest: [{ name: "beta.fr", client: "Beta", days: -3 }],
    },
    domains: { total: 0, expired: 0, within30: 0, within90: 0, soonest: [] },
  },
  supervision: {
    available: true,
    current: {
      created: 20,
      critical: 5,
      mttaMinutes: 148,
      resolved: 13,
      mttrMedianMinutes: 6.6,
      mttrMinutes: 13,
    },
    active: { total: 10, critical: 2, oldestHours: 11 },
    byService: [{ key: "Proxmox backup", value: 10 }],
    maintenance: { active: 1, indefinite: 1 },
    availability: { latest: 98.2 },
  },
  reports: {
    available: true,
    current: { created: 1 },
    clientsWithout: { count: 2, list: ["Beta", "Gamma"] },
  },
};

describe("KPI domain scores", () => {
  it("scores every domain that has data and leaves empty ones out", () => {
    const scores = computeDomainScores(data, hub);
    for (const key of [
      "support",
      "prestations",
      "cyber",
      "parc",
      "supervision",
      "reports",
      "global",
    ]) {
      expect(scores[key]).toBeGreaterThanOrEqual(0);
      expect(scores[key]).toBeLessThanOrEqual(100);
    }
    const empty = computeDomainScores({}, {});
    expect(empty.support).toBeNull();
    expect(empty.global).toBeNull();
  });

  it("ranks levels from the score", () => {
    expect(scoreLevel(90)).toBe("good");
    expect(scoreLevel(70)).toBe("warning");
    expect(scoreLevel(40)).toBe("critical");
    expect(scoreLevel(null)).toBe("none");
  });
});

describe("KPI findings", () => {
  const findings = buildFindings(data, hub, "fr");
  const titles = findings.map((f) => f.title).join(" | ");

  it("puts critical points first, then warnings, infos and strengths", () => {
    const order = { critical: 0, warning: 1, info: 2, good: 3 };
    const levels = findings.map((f) => order[f.level]);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
  });

  it("names what needs action in every domain", () => {
    expect(titles).toContain("SLA respecté sur 80 %");
    expect(titles).toContain("ouverts depuis plus de 30 jours");
    expect(titles).toContain("12 % de tickets réouverts");
    expect(titles).toContain("Demandes en hausse de 40 %");
    expect(titles).toContain("prestation(s) ouvertes depuis plus de 90 jours");
    expect(titles).toContain("forfait(s) de crédits");
    expect(titles).toContain("1 entreprise(s) sans sauvegarde ou sans antivirus");
    expect(titles).toContain("certificat(s) expiré(s)");
    expect(titles).toContain("hors garantie");
    expect(titles).toContain("alerte(s) critique(s) en cours");
    expect(titles).toContain("maintenance(s) sans date de fin");
    expect(titles).toContain("« Proxmox backup » génère 50 % des alertes");
    expect(titles).toContain("entreprises sans rapport");
  });

  it("gives a concrete action with each problem", () => {
    findings
      .filter((f) => f.level === "critical" || f.level === "warning")
      .forEach((f) => expect(f.action.length).toBeGreaterThan(10));
  });

  it("speaks English when asked", () => {
    const en = buildFindings(data, hub, "en")
      .map((f) => f.title)
      .join(" | ");
    expect(en).toContain("SLA met on 80%");
  });

  it("sums the situation up in one sentence", () => {
    const scores = computeDomainScores(data, hub);
    expect(buildHeadline(scores, findings, "fr")).toMatch(/point\(s\) prioritaire\(s\)/);
    expect(buildHeadline({ global: null }, [], "fr")).toMatch(/Pas encore assez/);
  });
});

describe("durations", () => {
  it("formats minutes briefly", () => {
    expect(formatMinutes(null)).toBe("—");
    expect(formatMinutes(6.6)).toBe("7 min");
    expect(formatMinutes(148)).toBe("2 h 28");
    expect(formatMinutes(60 * 72)).toBe("3 j");
  });
});
