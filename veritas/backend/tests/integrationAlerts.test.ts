import { describe, expect, it } from "vitest";
import {
  buildIntegrationAlert,
  daysUntil,
  expirySeverity,
} from "../utils/supervision/integrationAlerts/reconcile.js";
import * as bitdefender from "../utils/supervision/integrationAlerts/bitdefender.js";
import * as hycu from "../utils/supervision/integrationAlerts/hycu.js";
import * as unifi from "../utils/supervision/integrationAlerts/unifi.js";
import * as mailinblack from "../utils/supervision/integrationAlerts/mailinblack.js";
import * as ovh from "../utils/supervision/integrationAlerts/ovh.js";
import { isMonitoringQueueItemId } from "../utils/supervision/supervisionAlerts.js";
import { suggestFollowupsForAlert } from "../utils/supervision/supervisionPlaybooks.js";

/**
 * Les modules sont en JS : leurs paramètres par défaut (`endpoints = []`…) donnent des
 * types trop étroits (never[]). Les tests passent par une signature libre.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock / module JS non typé
type LooseBuilder = (input: any) => any[];
const buildBitdefenderAlerts = bitdefender.buildBitdefenderAlerts as LooseBuilder;
const buildHycuAlerts = hycu.buildHycuAlerts as LooseBuilder;
const buildUnifiAlerts = unifi.buildUnifiAlerts as LooseBuilder;
const buildMailinblackAlerts = mailinblack.buildMailinblackAlerts as LooseBuilder;
const buildOvhDomainAlerts = ovh.buildOvhDomainAlerts as LooseBuilder;
const { classifyHycuStatus } = hycu;
const { isUnifiDeviceOffline } = unifi;
const { isMailinblackStatusDown } = mailinblack;

const NOW = Date.parse("2026-12-12T12:00:00Z");
const inDays = (d: number) => new Date(NOW + d * 86400000).toISOString();
const keys = (alerts: Array<{ queueItemId: string }>) => alerts.map((a) => a.queueItemId);

describe("integration alert base", () => {
  it("builds a stable queue id and monitoring meta", () => {
    const a = buildIntegrationAlert({
      prefix: "ovh:",
      source: "ovh",
      clientId: 12,
      scope: "dom-Exemple.FR",
      key: "expiry",
      severity: "critical",
      service: "Domaine exemple.fr",
      output: "expire",
    });
    expect(a.queueItemId).toBe("ovh:12:dom-exemple.fr:expiry");
    expect(a.title).toBe("Critical - Domaine exemple.fr");
    expect(a.meta.source).toBe("ovh");
    expect(a.meta.criterionKey).toBe("monitor_critical");
    // Les nouvelles sources profitent de la période d'observation.
    expect(isMonitoringQueueItemId(a.queueItemId)).toBe(true);
  });

  it("grades expiry dates", () => {
    expect(daysUntil(inDays(10), NOW)).toBe(10);
    expect(expirySeverity(40)).toBeNull();
    expect(expirySeverity(20)).toBe("warning");
    expect(expirySeverity(3)).toBe("critical");
    expect(expirySeverity(-2)).toBe("critical");
    expect(expirySeverity(null)).toBeNull();
  });
});

describe("bitdefender", () => {
  const base = {
    clientId: 7,
    clientName: "ACME",
    companyId: "c1",
    companyName: "ACME SAS",
    now: NOW,
  };

  it("raises infected, outdated and long-offline endpoints only when checked", () => {
    const alerts = buildBitdefenderAlerts({
      ...base,
      endpoints: [
        { id: "e1", name: "PC-01", checked: true, infected: true },
        { id: "e2", name: "PC-02", checked: true, signatureOutdated: true },
        { id: "e3", name: "PC-03", checked: true, state: 2, lastSeen: inDays(-20) },
        { id: "e4", name: "PC-04", checked: true, state: 2, lastSeen: inDays(-2) },
        { id: "e5", name: "PC-05", checked: false, infected: true },
      ],
    });
    expect(keys(alerts)).toEqual([
      "bd:7:ep-e1:infected",
      "bd:7:ep-e2:signatures-outdated",
      "bd:7:ep-e3:offline",
    ]);
    expect(alerts[0].severity).toBe("critical");
    expect(alerts[0].meta.criterionKey).toBe("antivirus_threat");
  });

  it("raises licence expiry and overuse", () => {
    const alerts = buildBitdefenderAlerts({
      ...base,
      license: { expiryDate: inDays(5), totalSlots: 10, usedSlots: 12 },
    });
    expect(keys(alerts)).toEqual([
      "bd:7:company-c1:license-expiry",
      "bd:7:company-c1:license-overuse",
    ]);
    expect(alerts[0].severity).toBe("critical");
    expect(buildBitdefenderAlerts({ ...base, license: { expiryDate: inDays(200) } })).toEqual([]);
  });
});

describe("hycu", () => {
  const jobsByUuid = new Map([
    ["j-fail", { uuid: "j-fail", name: "SRV-AD", status: "FAILED", lastBackupAt: inDays(-1) }],
    ["j-warn", { uuid: "j-warn", name: "SRV-FS", status: "WARNING", lastBackupAt: inDays(-1) }],
    ["j-old", { uuid: "j-old", name: "SRV-SQL", status: "OK", lastBackupAt: inDays(-3) }],
    ["j-ok", { uuid: "j-ok", name: "SRV-WEB", status: "OK", lastBackupAt: inDays(-0.5) }],
  ]);

  it("classifies job statuses", () => {
    expect(classifyHycuStatus("FAILED")).toBe("critical");
    expect(classifyHycuStatus("ABORTED")).toBe("critical");
    expect(classifyHycuStatus("Warning")).toBe("warning");
    expect(classifyHycuStatus("OK")).toBeNull();
    expect(classifyHycuStatus("")).toBeNull();
  });

  it("maps jobs to Veritas backups and flags failures and old backups", () => {
    const alerts = buildHycuAlerts({
      clientId: 3,
      clientName: "ACME",
      now: NOW,
      jobsByUuid,
      saves: [
        { id: "s1", name: "Sauvegarde AD", jobUuid: "j-fail" },
        { id: "s2", name: "Sauvegarde FS", jobUuid: "J-WARN" },
        { id: "s3", name: "Sauvegarde SQL", jobUuid: "j-old" },
        { id: "s4", name: "Sauvegarde Web", jobUuid: "j-ok" },
        { id: "s5", name: "Inconnue", jobUuid: "j-missing" },
      ],
    });
    expect(keys(alerts)).toEqual([
      "hycu:3:job-j-fail:job-status",
      "hycu:3:job-j-warn:job-status",
      "hycu:3:job-j-old:job-age",
    ]);
    expect(alerts[0].equipmentId).toBe("s1");
    expect(alerts.map((a) => a.severity)).toEqual(["critical", "warning", "warning"]);
    // Le playbook « sauvegarde » s'applique (relancer, vérifier la suivante).
    expect(suggestFollowupsForAlert(alerts[0]).map((s) => s.key)).toContain("backup_rerun");
  });
});

describe("unifi", () => {
  it("detects offline states from the cloud and local APIs", () => {
    expect(isUnifiDeviceOffline("offline")).toBe(true);
    expect(isUnifiDeviceOffline("OFFLINE")).toBe(true);
    expect(isUnifiDeviceOffline(0)).toBe(true);
    expect(isUnifiDeviceOffline("online")).toBe(false);
    expect(isUnifiDeviceOffline("")).toBe(false);
  });

  it("links offline devices to imported equipment and escalates gateways", () => {
    const equipmentIndex = {
      byUnifiId: new Map([["u-ap", { id: "wifi-1", name: "Borne accueil", family: "wifi" }]]),
      byMac: new Map([["aabbccddeeff", { id: "sw-1", name: "Switch baie", family: "switch" }]]),
    };
    const alerts = buildUnifiAlerts({
      clientId: 9,
      clientName: "ACME",
      equipmentIndex,
      devices: [
        { id: "u-ap", mac: "11:22:33:44:55:66", status: "offline", model: "U6-Lite" },
        { id: "u-sw", mac: "AA:BB:CC:DD:EE:FF", status: "OFFLINE", model: "USW-24" },
        {
          id: "u-gw",
          mac: "00:11:22:33:44:55",
          status: "offline",
          model: "UDM-Pro",
          category: "gateway",
        },
        { id: "u-ok", mac: "99:99:99:99:99:99", status: "online" },
      ],
    });
    expect(keys(alerts)).toEqual([
      "unifi:9:dev-112233445566:offline",
      "unifi:9:dev-aabbccddeeff:offline",
      "unifi:9:dev-001122334455:offline",
    ]);
    expect(alerts[0].equipmentId).toBe("wifi-1");
    expect(alerts[1].equipmentId).toBe("sw-1");
    expect(alerts[2].equipmentId).toBeNull();
    expect(alerts.map((a) => a.severity)).toEqual(["warning", "warning", "critical"]);
    expect(suggestFollowupsForAlert(alerts[0]).map((s) => s.key)).toContain("host_down_check");
  });
});

describe("mailinblack", () => {
  it("flags a suspended service and a contract about to expire", () => {
    expect(isMailinblackStatusDown("active")).toBe(false);
    expect(isMailinblackStatusDown("SUSPENDED")).toBe(true);
    const alerts = buildMailinblackAlerts({
      clientId: 4,
      clientName: "ACME",
      customerId: "m1",
      customer: { name: "ACME", status: "suspended", expiration: inDays(15) },
      now: NOW,
    });
    expect(keys(alerts)).toEqual(["mib:4:cust-m1:service-status", "mib:4:cust-m1:contract-expiry"]);
    expect(alerts[1].severity).toBe("warning");
    expect(alerts[0].meta.staleAfterMinutes).toBeGreaterThan(24 * 60);
  });
});

describe("ovh", () => {
  const base = { clientId: 5, clientName: "ACME", rowId: "ndd-1", now: NOW };

  it("warns a month ahead without auto-renew", () => {
    const alerts = buildOvhDomainAlerts({
      ...base,
      details: { domain: "acme.fr", expiration: inDays(20), autoRenew: false, serviceStatus: "ok" },
    });
    expect(keys(alerts)).toEqual(["ovh:5:dom-acme.fr:expiry"]);
    expect(alerts[0].severity).toBe("warning");
    expect(alerts[0].equipmentId).toBe("ndd-1");
    const suggestions = suggestFollowupsForAlert(alerts[0]).map((s) => s.key);
    expect(suggestions).toEqual(expect.arrayContaining(["domain_renew", "domain_quote"]));
  });

  it("stays quiet with auto-renew until the renewal looks missed", () => {
    const quiet = buildOvhDomainAlerts({
      ...base,
      details: { domain: "acme.fr", expiration: inDays(20), autoRenew: true, serviceStatus: "ok" },
    });
    expect(quiet).toEqual([]);
    const missed = buildOvhDomainAlerts({
      ...base,
      details: { domain: "acme.fr", expiration: inDays(1), autoRenew: true, serviceStatus: "ok" },
    });
    expect(missed.map((a) => a.severity)).toEqual(["warning"]);
  });

  it("flags an expired service", () => {
    const alerts = buildOvhDomainAlerts({
      ...base,
      details: {
        domain: "acme.fr",
        expiration: inDays(-3),
        autoRenew: false,
        serviceStatus: "expired",
      },
    });
    expect(keys(alerts)).toEqual(["ovh:5:dom-acme.fr:service-status", "ovh:5:dom-acme.fr:expiry"]);
    expect(alerts.every((a) => a.severity === "critical")).toBe(true);
  });
});

describe("playbooks for third-party sources", () => {
  it("suggests isolation for a threat and a quote for licences", () => {
    const threat = buildBitdefenderAlerts({
      clientId: 1,
      companyId: "c",
      endpoints: [{ id: "e", name: "PC", checked: true, infected: true }],
    })[0];
    expect(suggestFollowupsForAlert(threat).map((s) => s.key)).toEqual(
      expect.arrayContaining(["av_isolate_scan", "av_client"]),
    );
    const licence = buildBitdefenderAlerts({
      clientId: 1,
      companyId: "c",
      license: { totalSlots: 5, usedSlots: 9 },
    })[0];
    const quote = suggestFollowupsForAlert(licence).find((s) => s.key === "license_quote");
    expect(quote?.kind).toBe("quote");
    expect(quote?.title).toContain("licences supplémentaires");
  });
});
