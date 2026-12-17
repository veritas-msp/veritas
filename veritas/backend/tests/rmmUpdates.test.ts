import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../middleware/permissions.js", () => ({
  requireAnyPermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

// The modules are plain JS: their inferred parameter types are narrower than what they accept.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = (...args: any[]) => any;
/* eslint-enable @typescript-eslint/no-explicit-any */
const loose = <K extends string>(mod: unknown, ..._keys: K[]) => mod as Record<K, Loose>;

const {
  mergeRmmUpdates,
  getRmmPendingUpdateCount,
  getRmmUpdateScanState,
  evaluateRmmUpdateCriteria,
} = loose(
  await import("../utils/rmm/rmmUpdates.js"),
  "mergeRmmUpdates",
  "getRmmPendingUpdateCount",
  "getRmmUpdateScanState",
  "evaluateRmmUpdateCriteria",
);
const { mergeRmmInventoryData } = loose(
  await import("../utils/rmm/rmmInventory.js"),
  "mergeRmmInventoryData",
);
const { evaluateEquipmentSupervisionCriteria } = loose(
  await import("../utils/supervision/equipmentSupervisionEvaluator.js"),
  "evaluateEquipmentSupervisionCriteria",
);
const { buildDefaultSupervisionAlertRules, getEvaluationThresholdsFromRules } = loose(
  await import("../utils/supervision/supervisionAlertRules.js"),
  "buildDefaultSupervisionAlertRules",
  "getEvaluationThresholdsFromRules",
);
const { validateJobRequest: validateJobRequestRaw } = loose(
  await import("../routes/rmm/rmmJobs.js"),
  "validateJobRequest",
);
const validateJobRequest = validateJobRequestRaw as (...args: unknown[]) => {
  error?: string;
  label?: string;
  payload: Record<string, unknown>;
};

const NOW = new Date("2026-12-17T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const daysAgo = (d: number) => hoursAgo(d * 24);

/** Summary sent by a 1.3 agent with every heartbeat. */
function summary(extra: Record<string, unknown> = {}) {
  return {
    scanSource: "wua",
    scanId: "scan-2",
    lastScanAt: hoursAgo(2),
    lastScanAttemptAt: hoursAgo(2),
    scanError: null,
    pending: true,
    pendingCount: 3,
    securityPendingCount: 2,
    rebootRequired: false,
    recentHotfixes: [],
    ...extra,
  };
}

describe("mises à jour Windows : fusion de ce que remonte l'agent", () => {
  it("agent 1.3 : le résumé remplace tout, une ancienne erreur ne survit pas", () => {
    const prev = {
      ...summary({ scanId: "scan-1" }),
      scanError: "0x8024402C",
      scanErrorCode: "0x8024402C",
    };
    const merged = mergeRmmUpdates(prev, summary({ pendingItems: [{ kb: "KB5143579" }] }), {
      now: NOW,
    });
    expect(merged.scanError).toBeNull();
    expect(merged.scanErrorCode).toBeUndefined();
    expect(merged.pendingItems).toEqual([{ kb: "KB5143579" }]);
  });

  it("agent 1.3 : garde les listes du même scan quand le heartbeat n'envoie que le résumé", () => {
    const prev = summary({ pendingItems: [{ kb: "KB1" }], history: [{ title: "x" }] });
    const merged = mergeRmmUpdates(prev, summary(), { now: NOW });
    expect(merged.pendingItems).toEqual([{ kb: "KB1" }]);
    expect(merged.history).toEqual([{ title: "x" }]);
    expect(merged.detailsMissing).toBeUndefined();
  });

  it("agent 1.3 : ne montre pas les listes d'un autre scan, et le signale", () => {
    const prev = summary({ scanId: "scan-1", pendingItems: [{ kb: "KB1" }] });
    const merged = mergeRmmUpdates(prev, summary({ scanId: "scan-2" }), { now: NOW });
    expect(merged.pendingItems).toBeUndefined();
    expect(merged.detailsMissing).toBe(true);
  });

  it("ancien agent : un scan réussi plus récent efface l'erreur d'un scan raté", () => {
    const prev = {
      lastScanAt: hoursAgo(200),
      scanError: "Windows Update scan unavailable or timed out",
      pendingCount: 4,
    };
    const merged = mergeRmmUpdates(
      prev,
      { lastScanAt: hoursAgo(1), pendingCount: 0, pending: false },
      { now: NOW },
    );
    expect(merged.scanError).toBeUndefined();
    expect(merged.pendingCount).toBe(0);
  });

  it("ancien agent : un heartbeat léger garde le dernier scan complet", () => {
    const prev = { lastScanAt: hoursAgo(5), pendingCount: 4, pendingItems: [{ kb: "KB1" }] };
    const merged = mergeRmmUpdates(
      prev,
      { recentHotfixes: [], rebootRequired: false },
      { now: NOW },
    );
    expect(merged.pendingCount).toBe(4);
    expect(merged.pendingItems).toEqual([{ kb: "KB1" }]);
  });

  it("retient depuis quand un redémarrage est attendu", () => {
    const first = mergeRmmUpdates({}, summary({ rebootRequired: true }), { now: NOW });
    expect(first.rebootRequiredSince).toBe(NOW.toISOString());
    const later = mergeRmmUpdates(first, summary({ rebootRequired: true }), {
      now: new Date(NOW.getTime() + 86_400_000),
    });
    expect(later.rebootRequiredSince).toBe(NOW.toISOString());
    const done = mergeRmmUpdates(later, summary({ rebootRequired: false }), { now: NOW });
    expect(done.rebootRequiredSince).toBeUndefined();
  });

  it("l'inventaire léger et l'inventaire complet passent par la même fusion", () => {
    const existing = {
      updates: summary({
        scanId: "s",
        pendingItems: [{ kb: "KB1" }],
        rebootRequired: true,
        rebootRequiredSince: daysAgo(3),
      }),
    };
    const light = mergeRmmInventoryData(existing, {
      inventoryMode: "light",
      updates: summary({ scanId: "s", rebootRequired: true }),
    });
    expect(light.updates.pendingItems).toEqual([{ kb: "KB1" }]);
    expect(light.updates.rebootRequiredSince).toBe(daysAgo(3));
    const full = mergeRmmInventoryData(existing, {
      inventoryMode: "full",
      updates: summary({ scanId: "t", rebootRequired: true, pendingItems: [] }),
    });
    expect(full.updates.pendingItems).toEqual([]);
    expect(full.updates.rebootRequiredSince).toBe(daysAgo(3));
  });
});

describe("mises à jour Windows : nombre et fraîcheur", () => {
  it("compte les mises à jour sans prendre le booléen « pending » pour un nombre", () => {
    expect(getRmmPendingUpdateCount({ pending: true, pendingCount: 12 })).toBe(12);
    expect(getRmmPendingUpdateCount({ pending: true, pendingItems: [{}, {}] })).toBe(2);
    expect(getRmmPendingUpdateCount({ pending: true })).toBe(0);
    expect(getRmmPendingUpdateCount(null)).toBe(0);
  });

  it("un scan de plus de 72 h n'est plus frais, une erreur reste visible", () => {
    const now = NOW.getTime();
    expect(getRmmUpdateScanState(summary(), { now }).fresh).toBe(true);
    const old = getRmmUpdateScanState(
      summary({ lastScanAt: hoursAgo(80), scanError: "x", scanErrorCode: "0x80070422" }),
      { now },
    );
    expect(old).toMatchObject({
      known: true,
      fresh: false,
      error: "x",
      errorCode: "0x80070422",
      scheduled: true,
    });
    expect(getRmmUpdateScanState({}, { now })).toMatchObject({
      known: false,
      fresh: false,
      scheduled: false,
    });
  });
});

describe("mises à jour Windows : critères de supervision", () => {
  const now = NOW.getTime();
  const keys = (u: unknown, t = {}) =>
    evaluateRmmUpdateCriteria(u, { now, ...t }).map((c: { key: string }) => c.key);

  it("scan en échec ou trop ancien, seulement pour un agent qui scanne seul (1.3+)", () => {
    expect(keys(summary({ lastScanAt: hoursAgo(73) }))).toContain("updates_scan_stale");
    expect(keys(summary({ lastScanAt: null, scanError: "boom" }))).toContain("updates_scan_stale");
    expect(keys(summary({ scanStuck: true }))).toContain("updates_scan_stale");
    expect(keys(summary())).not.toContain("updates_scan_stale");
    // Ancien agent : son dernier scan date de la dernière collecte complète, pas d'alerte.
    expect(keys({ lastScanAt: hoursAgo(500), pendingCount: 1 })).toEqual([]);
  });

  it("correctif de sécurité en attente depuis plus de N jours après sa publication", () => {
    const u = summary({ oldestPendingSecurityReleasedAt: daysAgo(31) });
    expect(keys(u)).toContain("updates_security_overdue");
    expect(keys(u, { securityOverdueDays: 45 })).not.toContain("updates_security_overdue");
    expect(
      keys(summary({ securityPendingCount: 0, oldestPendingSecurityReleasedAt: daysAgo(90) })),
    ).not.toContain("updates_security_overdue");
  });

  it("redémarrage attendu depuis N jours, installation échouée", () => {
    expect(keys(summary({ rebootRequired: true, rebootRequiredSince: daysAgo(8) }))).toContain(
      "updates_reboot_pending",
    );
    expect(keys(summary({ rebootRequired: true, rebootRequiredSince: daysAgo(2) }))).not.toContain(
      "updates_reboot_pending",
    );
    expect(keys(summary({ installFailureCount: 2 }))).toContain("updates_install_failed");
  });

  it("« mises à jour en attente » compte vraiment les mises à jour (seuil à 5)", () => {
    const criteria = evaluateEquipmentSupervisionCriteria({
      equipmentFamily: "ordinateurs",
      data: {
        source: "rmm",
        lastInventoryAt: new Date().toISOString(),
        updates: { pending: true, pendingCount: 12 },
      },
      agentId: "a1",
      lastSeenAt: new Date().toISOString(),
      thresholds: { updatesMinPending: 5 },
    });
    const pending = criteria.find((c: { key: string }) => c.key === "updates_pending");
    expect(pending?.detail).toEqual({ pendingCount: 12 });
  });

  it("un serveur Windows avec l'agent a les mêmes critères ; hors ligne seulement sans Checkmk", () => {
    const old = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const base = {
      equipmentFamily: "servers",
      data: {
        source: "rmm",
        lastInventoryAt: old,
        updates: { pendingCount: 3, rebootRequired: false },
      },
      agentId: "a1",
      lastSeenAt: old,
    };
    const alone = evaluateEquipmentSupervisionCriteria(base).map((c: { key: string }) => c.key);
    expect(alone).toEqual(expect.arrayContaining(["agent_offline", "updates_pending"]));
    const withMk = evaluateEquipmentSupervisionCriteria({
      ...base,
      isMkMapped: true,
      checkmkSummary: { status: "critical" },
    }).map((c: { key: string }) => c.key);
    expect(withMk).toContain("updates_pending");
    expect(withMk).not.toContain("agent_offline");
  });

  it("un agent hors ligne ne signale pas en plus un scan trop ancien", () => {
    const old = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const keysOffline = evaluateEquipmentSupervisionCriteria({
      equipmentFamily: "ordinateurs",
      data: {
        source: "rmm",
        lastInventoryAt: old,
        updates: { scanSource: "wua", lastScanAt: old },
      },
      agentId: "a1",
      lastSeenAt: old,
    }).map((c: { key: string }) => c.key);
    expect(keysOffline).toContain("agent_offline");
    expect(keysOffline).not.toContain("updates_scan_stale");
  });

  it("les règles par défaut couvrent ordinateurs et serveurs, avec leurs seuils", () => {
    const rules = buildDefaultSupervisionAlertRules();
    for (const family of ["ordinateurs", "servers"]) {
      expect(rules[family].updates_security_overdue).toMatchObject({
        enabled: true,
        parameters: { days: 30 },
      });
      expect(rules[family].updates_scan_stale).toMatchObject({
        enabled: true,
        parameters: { hours: 72 },
      });
      expect(rules[family].updates_reboot_pending.enabled).toBe(false);
      expect(rules[family].updates_install_failed.enabled).toBe(false);
      expect(rules[family].updates_pending.enabled).toBe(true);
    }
    rules.servers.agent_offline.parameters.minutes = 600;
    expect(getEvaluationThresholdsFromRules("servers", rules)).toMatchObject({
      offlineAlertThresholdMinutes: 600,
      updatesScanStaleHours: 72,
      securityOverdueDays: 30,
      rebootPendingDays: 7,
    });
    expect(
      getEvaluationThresholdsFromRules("ordinateurs", rules).offlineAlertThresholdMinutes,
    ).toBe(2880);
  });
});

describe("installation de mises à jour ciblées", () => {
  it("accepte des KB et des identifiants Windows Update, sans doublon", () => {
    const job = validateJobRequest(
      "updates.install",
      {
        scope: "security",
        kbs: ["kb5143579", "5137282", "KB5143579"],
        updateIds: ["3B1A1F6E-1C3E-4F6A-9C3B-1A2B3C4D5E6F"],
      },
      "windows",
    );
    expect(job.payload).toEqual({
      scope: "security",
      reboot: "never",
      kbs: ["KB5143579", "KB5137282"],
      updateIds: ["3b1a1f6e-1c3e-4f6a-9c3b-1a2b3c4d5e6f"],
    });
    expect(job.label).toBe("Install KB5143579, KB5137282");
  });

  it("refuse une liste mal formée plutôt que d'installer tout", () => {
    expect(
      validateJobRequest("updates.install", { kbs: ["KB123; rm -rf /"] }, "windows").error,
    ).toMatch(/Invalid/);
    expect(validateJobRequest("updates.install", { updateIds: "abc" }, "windows").error).toMatch(
      /Invalid/,
    );
    expect(
      validateJobRequest(
        "updates.install",
        { kbs: Array.from({ length: 51 }, (_, i) => `KB${5000000 + i}`) },
        "windows",
      ).error,
    ).toMatch(/Invalid/);
  });

  it("sans liste, rien ne change : sécurité ou tout", () => {
    expect(validateJobRequest("updates.install", { scope: "all" }, "windows").payload).toEqual({
      scope: "all",
      reboot: "never",
    });
  });
});
