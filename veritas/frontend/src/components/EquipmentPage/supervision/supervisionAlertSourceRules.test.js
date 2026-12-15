import { describe, expect, it } from "vitest";

import { ALERT_SOURCE_RULES, alertSourceRuleKey } from "./supervisionAlertProvenance";
import {
  getSourceRule,
  isAlertSourceSilent,
  normalizeRulesTree,
  setSourceRule,
} from "./supervisionAlertRulesConfig";

describe("réglage « Par provenance » d'une alerte", () => {
  it.each([
    ["mk:12:eq:cpu", "checkmk"],
    ["pve:3:vm:101", "proxmox"],
    ["bd:7:ep:threat", "bitdefender"],
    ["unifi:2:site:ap", "unifi"],
    ["hycu:2:job:x", "hycu"],
    ["mib:2:svc:down", "mailinblack"],
    ["ovh:2:dom:expiry", "ovh"],
    ["rmm-12-disk", "rmm"],
    ["life:1:eq:warranty", null],
    ["test:demo:1", null],
  ])("%s → %s", (queueItemId, expected) => {
    expect(alertSourceRuleKey({ queueItemId })).toBe(expected);
  });

  it("regroupe Hyper-V, AWS et Azure sous la virtualisation", () => {
    expect(alertSourceRuleKey({ queueItemId: "virt:1:eq:x", meta: { source: "aws" } })).toBe(
      "virt",
    );
    expect(alertSourceRuleKey({ queueItemId: "x", domain: "rmm" })).toBe("rmm");
  });

  it("lit une ligne de la file comme une alerte du serveur", () => {
    expect(alertSourceRuleKey({ id: "x", alertState: { queueItemId: "bd:1:a:b" } })).toBe(
      "bitdefender",
    );
  });
});

describe("stockage des réglages par provenance", () => {
  it("donne « tout, avec popup et son » à chaque outil par défaut", () => {
    const rules = normalizeRulesTree(null);
    expect(Object.keys(rules.__sources)).toEqual(ALERT_SOURCE_RULES.map((r) => r.key));
    expect(getSourceRule(rules, "bitdefender")).toEqual({
      enabled: true,
      minSeverity: "warning",
      notify: true,
    });
  });

  it("garde les réglages enregistrés et écarte les valeurs inconnues", () => {
    const rules = normalizeRulesTree({
      __sources: {
        unifi: { enabled: false, minSeverity: "critical", notify: false },
        ovh: { minSeverity: "info" },
        inconnu: { enabled: false },
      },
    });
    expect(rules.__sources.unifi).toEqual({
      enabled: false,
      minSeverity: "critical",
      notify: false,
    });
    expect(rules.__sources.ovh.minSeverity).toBe("warning");
    expect(rules.__sources).not.toHaveProperty("inconnu");
  });

  it("modifie un outil sans toucher aux autres ni aux familles", () => {
    const before = normalizeRulesTree(null);
    const after = setSourceRule(before, "hycu", { minSeverity: "critical" });
    expect(getSourceRule(after, "hycu").minSeverity).toBe("critical");
    expect(getSourceRule(after, "hycu").enabled).toBe(true);
    expect(after.__sources.checkmk).toEqual(before.__sources.checkmk);
    expect(after.servers).toBe(before.servers);
    // L'original n'est pas modifié (brouillon React).
    expect(getSourceRule(before, "hycu").minSeverity).toBe("warning");
  });

  it("rend silencieuses les alertes d'un outil sans popup ni son", () => {
    const rules = setSourceRule(normalizeRulesTree(null), "bitdefender", { notify: false });
    expect(isAlertSourceSilent({ queueItemId: "bd:1:ep:threat" }, rules)).toBe(true);
    expect(isAlertSourceSilent({ queueItemId: "mk:1:eq:cpu" }, rules)).toBe(false);
    expect(isAlertSourceSilent({ queueItemId: "life:1:eq:warranty" }, rules)).toBe(false);
    expect(isAlertSourceSilent({ queueItemId: "bd:1:ep:threat" }, null)).toBe(false);
  });
});
