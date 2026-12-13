import { describe, expect, it, vi } from "vitest";

// Mock libre : chaque test renvoie ses propres lignes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock / module JS non typé
const query = vi.fn(async (..._args: unknown[]): Promise<any> => ({ rows: [], rowCount: 0 }));
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));
vi.mock("../services/schema/ensureSupervisionAlertRulesSchema.js", () => ({
  ensureSupervisionAlertRulesSchema: vi.fn(async () => true),
}));

const { topicOfAlert, isMeasuredQueueItemId, dedupeSupervisionAlertsForEquipment } =
  await import("../utils/supervision/supervisionAlertDedup.js");
const {
  buildDefaultSupervisionAlertRules,
  isSupervisionCriterionEnabled,
  isSupervisionFamilyMonitored,
  listUnmonitoredSupervisionFamilies,
  saveSupervisionAlertRules,
} = await import("../utils/supervision/supervisionAlertRules.js");

describe("dédoublonnage outil / Veritas", () => {
  it("distingue les alertes mesurées des alertes de Veritas", () => {
    expect(isMeasuredQueueItemId("mk:12:abc:battery")).toBe(true);
    expect(isMeasuredQueueItemId("unifi:3:site:ap")).toBe(true);
    expect(isMeasuredQueueItemId("lifecycle:12:abc:battery_expired")).toBe(false);
  });

  it("donne le même sujet à la batterie Checkmk et à la batterie de la fiche", () => {
    const checkmk = {
      queue_item_id: "mk:1:eq:battery-status",
      title: "Critical - Battery status",
      meta: { serviceName: "UPS Battery status" },
    };
    const veritas = {
      queue_item_id: "lifecycle:1:eq:battery_expired",
      title: "Batterie à remplacer depuis le 15/02/2026",
      meta: { criterionKey: "battery_expired" },
    };
    expect(topicOfAlert(checkmk)).toBe("battery");
    expect(topicOfAlert(veritas)).toBe("battery");
  });

  it("rapproche licence de maintenance et licence FortiGuard", () => {
    expect(
      topicOfAlert({
        queue_item_id: "mk:1:eq:fortiguard",
        title: "Warning - FortiGuard license",
        meta: { serviceName: "FortiGuard AntiVirus expiry" },
      }),
    ).toBe("license");
    expect(
      topicOfAlert({ queue_item_id: "x", title: "", meta: { criterionKey: "maintenance_soon" } }),
    ).toBe("license");
  });

  it("ne confond pas les sauvegardes avec un onduleur", () => {
    expect(
      topicOfAlert({ queue_item_id: "mk:1:eq:b", title: "Critical - Backups", meta: {} }),
    ).toBe(null);
  });

  it("laisse sans sujet une alerte Checkmk générique", () => {
    expect(
      topicOfAlert({ queue_item_id: "mk:1:eq:cpu", title: "Warning - CPU load", meta: {} }),
    ).toBe(null);
  });
});

describe("rattachement des doublons", () => {
  const EQ = "9303533d-8cca-4e2e-9b75-362421823bea";
  const checkmk = {
    id: "11111111-1111-1111-1111-111111111111",
    queue_item_id: `mk:1:${EQ}:battery`,
    equipment_id: EQ,
    status: "open",
    severity: "critical",
    title: "Critical - Battery status",
    meta: { serviceName: "Battery status" },
    parent_alert_id: null,
  };
  const veritas = {
    id: "22222222-2222-2222-2222-222222222222",
    queue_item_id: `life:1:${EQ}:battery-expired`,
    equipment_id: EQ,
    status: "open",
    severity: "critical",
    title: "Batterie à remplacer depuis le 15/02/2026",
    meta: { criterionKey: "battery_expired" },
    parent_alert_id: null,
  };

  it("rattache l'alerte de la fiche à l'alerte Checkmk du même onduleur", async () => {
    query.mockReset();
    query.mockResolvedValueOnce({ rows: [checkmk, veritas] });
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    expect(await dedupeSupervisionAlertsForEquipment([EQ])).toBe(1);
    const update = query.mock.calls[1]!;
    expect(String(update[0])).toContain("parent_alert_id = $2");
    expect(update[1]).toEqual([veritas.id, checkmk.id]);
  });

  it("détache le doublon quand l'alerte Checkmk est fermée", async () => {
    query.mockReset();
    query.mockResolvedValueOnce({
      rows: [
        { ...checkmk, status: "closed" },
        { ...veritas, parent_alert_id: checkmk.id, meta: { ...veritas.meta, autoMerged: true } },
      ],
    });
    query.mockResolvedValue({ rows: [], rowCount: 1 });
    expect(await dedupeSupervisionAlertsForEquipment([EQ])).toBe(1);
    expect(String(query.mock.calls[1]?.[0])).toContain("parent_alert_id = NULL");
  });

  it("ne touche pas deux alertes de sujets différents", async () => {
    query.mockReset();
    query.mockResolvedValueOnce({
      rows: [
        { ...checkmk, title: "Warning - CPU load", meta: { serviceName: "CPU load" } },
        veritas,
      ],
    });
    expect(await dedupeSupervisionAlertsForEquipment([EQ])).toBe(0);
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("type de matériel surveillé", () => {
  it("est surveillé par défaut", () => {
    const rules = buildDefaultSupervisionAlertRules();
    expect(isSupervisionFamilyMonitored("alimentation", rules)).toBe(true);
    expect(listUnmonitoredSupervisionFamilies(rules)).toEqual([]);
  });

  it("coupe toutes les règles de la famille sans perdre leur réglage", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock / module JS non typé
    const rules: any = buildDefaultSupervisionAlertRules();
    rules.alimentation.__monitored = false;
    expect(isSupervisionCriterionEnabled("alimentation", "battery_expired", rules)).toBe(false);
    expect(isSupervisionCriterionEnabled("alimentation", "monitor_critical", rules)).toBe(false);
    expect(rules.alimentation.battery_expired.enabled).toBe(true);
    expect(isSupervisionCriterionEnabled("servers", "monitor_critical", rules)).toBe(true);
    expect(listUnmonitoredSupervisionFamilies(rules)).toEqual(["alimentation"]);
  });

  it("garde l'interrupteur à l'enregistrement", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock / module JS non typé
    const rules: any = buildDefaultSupervisionAlertRules();
    rules.firewall.__monitored = false;
    const saved = await saveSupervisionAlertRules(rules);
    const stored = JSON.parse(String((query.mock.calls.at(-1)?.[1] as unknown[] | undefined)?.[1]));
    expect(stored.firewall.__monitored).toBe(false);
    expect(stored.servers.__monitored).toBe(true);
    expect(isSupervisionFamilyMonitored("firewall", saved)).toBe(false);
  });
});
