import { describe, expect, it } from "vitest";
import { buildDefaultSupervisionAlertRules } from "../utils/supervisionAlertRules.js";
import {
  buildIntegrationQueueItemId,
  evaluateAntispamRow,
  evaluateAntivirusRow,
  evaluateBackupRow,
  evaluateMicrosoft365Row,
  evaluateUnifiClient,
  lastBackupAt,
  ruleReader,
  severityFromRule,
} from "../utils/integrationSupervisionReconcile.js";
import { isUnifiOfflineStatus } from "../services/integrationAlertPoller.js";

const NOW = new Date("2026-12-14T12:00:00Z").getTime();
const recent = new Date(NOW - 2 * 3600000).toISOString();

function rulesWith(patch: Record<string, Record<string, boolean>> = {}) {
  const rules = buildDefaultSupervisionAlertRules() as Record<
    string,
    Record<string, { enabled: boolean }>
  >;
  for (const [family, criteria] of Object.entries(patch)) {
    for (const [key, enabled] of Object.entries(criteria)) {
      const rule = rules[family]?.[key];
      if (rule) rule.enabled = enabled;
    }
  }
  return ruleReader(rules);
}

const avRow = (endpoints: object[], extra: Record<string, unknown> = {}, lastSync = recent) => ({
  client_id: 8,
  client_name: "ACME",
  item_key: "solution-BD-1",
  data: {
    companyId: "c1",
    companyName: "ACME",
    licencesTotales: "10",
    licencesUtilisees: "8",
    ...extra,
    syncData: { lastSync, enrichedEndpoints: endpoints },
  },
});

describe("antivirus", () => {
  it("raises a threat alert by default, with the infected endpoints", () => {
    const items = evaluateAntivirusRow(
      avRow([
        { name: "PC1", isManaged: true, isInfected: true },
        { name: "PC2", isManaged: true },
      ]),
      rulesWith(),
      NOW,
    );
    expect(items.map((i) => i.meta.criterionKey)).toEqual(["av_threat"]);
    expect(items[0]?.title).toBe("Menace détectée sur 1 poste");
    expect(items[0]?.domain).toBe("security");
    expect(items[0]?.severity).toBe("critical");
    expect(items[0]?.queueItemId).toBe("int:antivirus:8:av_threat:c1");
  });

  it("raises nothing when the threat rule is off", () => {
    const items = evaluateAntivirusRow(
      avRow([{ name: "PC1", isInfected: true }]),
      rulesWith({ antivirus: { av_threat: false } }),
      NOW,
    );
    expect(items).toEqual([]);
  });

  it("counts outdated endpoints against the threshold", () => {
    const eps = [
      { name: "A", isManaged: true, agent: { signatureOutdated: true } },
      { name: "B", isManaged: true, agent: { productOutdated: true } },
      { name: "C", isManaged: false, agent: { signatureOutdated: true } },
    ];
    const items = evaluateAntivirusRow(
      avRow(eps),
      rulesWith({ antivirus: { av_outdated: true } }),
      NOW,
    );
    const outdated = items.find((i) => i.meta.criterionKey === "av_outdated");
    expect(outdated?.title).toBe("Antivirus pas à jour sur 2 postes");
  });

  it("flags over-used licences", () => {
    const items = evaluateAntivirusRow(
      avRow([], { licencesTotales: "10", licencesUtilisees: "12" }),
      rulesWith(),
      NOW,
    );
    expect(items.map((i) => i.meta.criterionKey)).toEqual(["licences_over"]);
    expect(items[0]?.subtitle).toContain("12 / 10");
  });

  it("ignores stale data, and says so only when the stale rule is on", () => {
    const old = new Date(NOW - 30 * 86400000).toISOString();
    const row = avRow([{ name: "PC1", isInfected: true }], {}, old);
    expect(evaluateAntivirusRow(row, rulesWith(), NOW)).toEqual([]);
    const items = evaluateAntivirusRow(
      row,
      rulesWith({ antivirus: { integration_stale: true } }),
      NOW,
    );
    expect(items.map((i) => i.meta.criterionKey)).toEqual(["integration_stale"]);
    expect(items[0]?.subtitle).toContain("depuis 30 j");
  });
});

describe("antispam", () => {
  const row = (status: string) => ({
    client_id: 3,
    data: { customerId: "m1", domain: "acme.fr", syncData: { status, lastSync: recent } },
  });
  it("alerts when the service is not active", () => {
    const items = evaluateAntispamRow(row("suspended"), rulesWith(), NOW);
    expect(items[0]?.title).toBe("Protection antispam inactive");
    expect(items[0]?.subtitle).toContain("acme.fr");
  });
  it("stays quiet when active", () => {
    expect(evaluateAntispamRow(row("active"), rulesWith(), NOW)).toEqual([]);
  });
});

describe("microsoft 365", () => {
  const row = {
    client_id: 5,
    name: "Office365",
    data: {
      tenantId: "t1",
      lastUpdate: recent,
      licences: [{ nom: "E3", total: 10, utilisees: 11 }],
      securityData: { adminStats: { withoutMFA: 2 }, secureScore: { percentage: 30 } },
    },
  };
  it("licence over-use is on by default, MFA and secure score are opt-in", () => {
    expect(evaluateMicrosoft365Row(row, rulesWith(), NOW).map((i) => i.meta.criterionKey)).toEqual([
      "licences_over",
    ]);
    const all = evaluateMicrosoft365Row(
      row,
      rulesWith({ microsoft365: { m365_admin_mfa: true, m365_secure_score: true } }),
      NOW,
    );
    expect(all.map((i) => i.title)).toEqual([
      "Plus de licences utilisées qu'achetées",
      "2 administrateurs sans MFA",
      "Secure Score bas (30 %)",
    ]);
    expect(all[0]?.domain).toBe("cloud");
  });
});

describe("backups", () => {
  const job = (extra: Record<string, unknown>) => ({
    id: "11111111-2222-3333-4444-555555555555",
    client_id: 7,
    item_key: "job-x",
    name: "Veeam - VSRV01",
    data: { nom: "VSRV01", type: "job" },
    ...extra,
  });

  it("uses the real backup time, never the Checkmk check time", () => {
    expect(lastBackupAt(job({ checkmk_service_name: "x", last_backup_date: recent }))).toBeNull();
    expect(
      lastBackupAt(job({ checkmk_service_name: "x", last_backup_start: "2026-12-13T22:00:00Z" })),
    ).toBe("2026-12-13T22:00:00Z");
    expect(lastBackupAt(job({ hycu_job_uuid: "u", last_backup_date: recent }))).toBe(recent);
  });

  it("alerts after the configured hours only", () => {
    const late = job({
      hycu_job_uuid: "u",
      last_backup_date: new Date(NOW - 50 * 3600000).toISOString(),
    });
    const items = evaluateBackupRow(late, rulesWith(), NOW);
    expect(items[0]?.title).toBe("Sauvegarde en retard (2 j)");
    expect(items[0]?.domain).toBe("backups");
    const ok = job({
      hycu_job_uuid: "u",
      last_backup_date: new Date(NOW - 20 * 3600000).toISOString(),
    });
    expect(evaluateBackupRow(ok, rulesWith(), NOW)).toEqual([]);
  });

  it("skips disabled jobs", () => {
    const late = job({
      hycu_job_uuid: "u",
      last_backup_date: new Date(NOW - 80 * 3600000).toISOString(),
      data: { actif: false, type: "job" },
    });
    expect(evaluateBackupRow(late, rulesWith(), NOW)).toEqual([]);
  });
});

describe("unifi", () => {
  it("reads offline states from Site Manager and the Network API", () => {
    expect(isUnifiOfflineStatus("offline")).toBe(true);
    expect(isUnifiOfflineStatus("OFFLINE")).toBe(true);
    expect(isUnifiOfflineStatus(0)).toBe(true);
    expect(isUnifiOfflineStatus(1)).toBe(false);
    expect(isUnifiOfflineStatus("online")).toBe(false);
    expect(isUnifiOfflineStatus("")).toBe(false);
  });

  it("one alert per offline device, none when the source could not be read", () => {
    const snapshot = {
      ok: true,
      offline: [{ kind: "device", mac: "aa:bb", name: "AP-Hall", model: "U6", ip: "10.0.0.2" }],
    };
    const items = evaluateUnifiClient(4, "ACME", snapshot, rulesWith());
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("Équipement UniFi hors ligne");
    expect(items[0]?.domain).toBe("network");
    expect(items[0]?.queueItemId).toBe(
      buildIntegrationQueueItemId("unifi", 4, "unifi_offline", "aa:bb"),
    );
    expect(
      evaluateUnifiClient(4, "ACME", { ok: false, offline: snapshot.offline }, rulesWith()),
    ).toEqual([]);
  });
});

describe("severity", () => {
  it("maps rule priority to the centre severity", () => {
    expect(severityFromRule("urgent")).toBe("critical");
    expect(severityFromRule("high")).toBe("critical");
    expect(severityFromRule("normal")).toBe("warning");
    expect(severityFromRule("low")).toBe("info");
  });
});
