import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock libre : chaque test renvoie ses propres lignes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock / module JS non typé
const query = vi.fn(async (..._args: unknown[]): Promise<any> => ({ rows: [], rowCount: 0 }));
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));
vi.mock("../services/schema/ensureSupervisionAlertRulesSchema.js", () => ({
  ensureSupervisionAlertRulesSchema: vi.fn(async () => true),
}));

/**
 * Modules en JS : leurs paramètres par défaut (`criterionKey = null`, `family = null`…)
 * donnent des types trop étroits. Les tests passent par des signatures libres.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- modules JS non typés
type Loose = any;
const rulesModule: Loose = await import("../utils/supervision/supervisionAlertRules.js");
const reconcileModule: Loose = await import("../utils/supervision/integrationAlerts/reconcile.js");
const {
  SUPERVISION_ALERT_SOURCES,
  buildDefaultSupervisionAlertRules,
  getSupervisionAlertRulesPayload,
  getSupervisionSourceRule,
  isSupervisionAlertAllowed,
  isSupervisionAlertAllowedBySource,
  isSupervisionSourceAlertAllowed,
  isSupervisionSourceNotifying,
  normalizeSupervisionSourceRules,
  resolveSupervisionAlertSourceKey,
  saveSupervisionAlertRules,
} = rulesModule;
const { buildIntegrationAlert, filterIntegrationAlertsByRules } = reconcileModule;

type Rules = Record<string, Loose>;

function rulesWith(sources: Rules): Rules {
  const rules = buildDefaultSupervisionAlertRules() as Rules;
  return { ...rules, __sources: normalizeSupervisionSourceRules(sources) };
}

describe("provenance d'une alerte", () => {
  it("se lit dans le préfixe de queue_item_id", () => {
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "mk:1:eq:cpu" })).toBe("checkmk");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "pve:3:node:status" })).toBe("proxmox");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "virt:9:eq:host-status" })).toBe("virt");
    expect(resolveSupervisionAlertSourceKey({ queue_item_id: "bd:7:ep:threat" })).toBe(
      "bitdefender",
    );
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "unifi:2:site:ap" })).toBe("unifi");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "hycu:2:job:x" })).toBe("hycu");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "mib:2:svc:down" })).toBe("mailinblack");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "ovh:2:dom:expiry" })).toBe("ovh");
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "rmm-12-disk" })).toBe("rmm");
  });

  it("reconnaît l'agent RMM et les anciennes alertes Checkmk sans préfixe", () => {
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "x", domain: "rmm" })).toBe("rmm");
    expect(
      resolveSupervisionAlertSourceKey({
        queueItemId: "device-12",
        meta: { source: "monitoring_reconcile" },
      }),
    ).toBe("checkmk");
  });

  it("laisse sans provenance les alertes de Veritas (échéances, test)", () => {
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "life:1:eq:warranty" })).toBeNull();
    expect(resolveSupervisionAlertSourceKey({ queueItemId: "test:demo:1" })).toBeNull();
    expect(resolveSupervisionAlertSourceKey(null)).toBeNull();
  });
});

describe("réglages par provenance", () => {
  it("valent « tout, avec popup et son » par défaut pour chaque outil", () => {
    const rules = buildDefaultSupervisionAlertRules() as Rules;
    expect(Object.keys(rules.__sources)).toEqual(
      SUPERVISION_ALERT_SOURCES.map((s: { key: string }) => s.key),
    );
    for (const source of SUPERVISION_ALERT_SOURCES) {
      expect(rules.__sources[source.key]).toEqual({
        enabled: true,
        minSeverity: "warning",
        notify: true,
      });
    }
  });

  it("nettoient les valeurs inconnues", () => {
    const sources = normalizeSupervisionSourceRules({
      bitdefender: { enabled: 0, minSeverity: "CRITICAL", notify: "yes" },
      unifi: { minSeverity: "info" },
      inconnu: { enabled: false },
    });
    expect(sources.bitdefender).toEqual({ enabled: true, minSeverity: "critical", notify: true });
    expect(sources.unifi.minSeverity).toBe("warning");
    expect(sources).not.toHaveProperty("inconnu");
  });

  it("coupent un outil, ou n'en gardent que les critiques", () => {
    const rules = rulesWith({
      bitdefender: { enabled: false },
      unifi: { minSeverity: "critical" },
    });
    expect(isSupervisionSourceAlertAllowed("bitdefender", "critical", rules)).toBe(false);
    expect(isSupervisionSourceAlertAllowed("unifi", "critical", rules)).toBe(true);
    expect(isSupervisionSourceAlertAllowed("unifi", "warning", rules)).toBe(false);
    expect(isSupervisionSourceAlertAllowed("checkmk", "warning", rules)).toBe(true);
    // Sans provenance (Veritas) ou provenance inconnue : jamais bloquée.
    expect(isSupervisionSourceAlertAllowed(null, "warning", rules)).toBe(true);
    expect(getSupervisionSourceRule("inconnu", rules).enabled).toBe(true);
  });

  it("peuvent faire arriver un outil sans popup ni son", () => {
    const rules = rulesWith({ ovh: { notify: false } });
    expect(isSupervisionSourceNotifying("ovh", rules)).toBe(false);
    expect(isSupervisionSourceNotifying("checkmk", rules)).toBe(true);
    expect(isSupervisionSourceNotifying(null, rules)).toBe(true);
  });

  it("s'appliquent à une alerte d'après sa provenance et sa gravité", () => {
    const rules = rulesWith({ hycu: { minSeverity: "critical" } });
    expect(
      isSupervisionAlertAllowedBySource({ queueItemId: "hycu:1:a:b", severity: "warning" }, rules),
    ).toBe(false);
    expect(
      isSupervisionAlertAllowedBySource({ queueItemId: "hycu:1:a:b", severity: "critical" }, rules),
    ).toBe(true);
  });

  it("sont publiées avec le catalogue des outils", () => {
    const payload = getSupervisionAlertRulesPayload(null);
    expect(payload.sources.map((s: { key: string }) => s.key)).toContain("bitdefender");
    expect(payload.rules.__sources.unifi.enabled).toBe(true);
  });
});

describe("enregistrement", () => {
  beforeEach(() => query.mockClear());

  it("garde les réglages par provenance à côté des familles", async () => {
    const saved = (await saveSupervisionAlertRules({
      servers: { __monitored: false },
      __sources: { bitdefender: { enabled: false }, unifi: { notify: false } },
    })) as Rules;
    expect(saved.servers.__monitored).toBe(false);
    expect(saved.__sources.bitdefender.enabled).toBe(false);
    expect(saved.__sources.unifi.notify).toBe(false);
    expect(saved.__sources.checkmk).toEqual({
      enabled: true,
      minSeverity: "warning",
      notify: true,
    });
    const params = query.mock.calls.at(-1)?.[1] as unknown[] | undefined;
    const stored = JSON.parse(String(params?.[1]));
    expect(stored.__sources.bitdefender.enabled).toBe(false);
  });

  it("refuse les tickets d'un agent RMM coupé", async () => {
    await saveSupervisionAlertRules({ __sources: { rmm: { enabled: false } } });
    expect(
      await isSupervisionAlertAllowed({
        equipmentFamily: "ordinateurs",
        source: "rmm",
        criterionKey: "disk_critical",
      }),
    ).toBe(false);
    await saveSupervisionAlertRules({ __sources: { rmm: { minSeverity: "critical" } } });
    expect(
      await isSupervisionAlertAllowed({
        equipmentFamily: "ordinateurs",
        source: "rmm",
        criterionKey: "disk_critical",
      }),
    ).toBe(true);
    expect(
      await isSupervisionAlertAllowed({
        equipmentFamily: "ordinateurs",
        source: "rmm",
        criterionKey: "disk_warn",
      }),
    ).toBe(false);
  });
});

describe("alertes des intégrations tierces", () => {
  const alert = (prefix: string, source: string, severity: string, family = "ordinateurs") =>
    buildIntegrationAlert({
      prefix,
      source,
      clientId: 1,
      scope: "s",
      key: `${source}-${severity}`,
      severity,
      service: source,
      output: "x",
      family,
    });

  it("suivent l'outil coupé, les critiques seulement et le type de matériel", () => {
    const desired = [
      alert("bd:", "bitdefender", "critical"),
      alert("unifi:", "unifi", "critical", "wifi"),
      alert("unifi:", "unifi", "warning", "wifi"),
      alert("ovh:", "ovh", "warning", "contrats"),
    ];
    const rules = rulesWith({
      bitdefender: { enabled: false },
      unifi: { minSeverity: "critical" },
    });
    rules.contrats = { ...rules.contrats, __monitored: false };
    const kept = filterIntegrationAlertsByRules(desired, rules).map(
      (a: { queueItemId: string }) => a.queueItemId,
    );
    expect(kept).toEqual(["unifi:1:s:unifi-critical"]);
  });
});
