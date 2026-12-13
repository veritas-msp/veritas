import { describe, expect, it } from "vitest";
import {
  CHECKMK_EQUIPMENT_SYNC_TABLES,
  isCheckmkMappableFamily,
  resolveCheckmkMappingFamily,
  resolveCheckmkMappingTable,
} from "../utils/supervision/checkmkMappableFamilies.js";
import { evaluateEquipmentSupervisionCriteria } from "../utils/supervision/equipmentSupervisionEvaluator.js";

describe("checkmkMappableFamilies", () => {
  it("accepte les ordinateurs, portables compris, et les familles personnalisées", () => {
    expect(resolveCheckmkMappingTable("ordinateurs")).toBe("v_b_clients_m_ordinateurs");
    expect(resolveCheckmkMappingTable("Ordinateurs")).toBe("v_b_clients_m_ordinateurs");
    expect(resolveCheckmkMappingFamily("portables")).toBe("ordinateurs");
    expect(resolveCheckmkMappingTable("custom")).toBe("v_b_clients_m_custom_equipment");
    expect(resolveCheckmkMappingFamily("nas")).toBe("stockage");
    expect(resolveCheckmkMappingFamily("save")).toBe("save");
  });

  it("refuse les modules de service", () => {
    for (const family of ["o365", "ssl", "antivirus", "licences", "", null]) {
      expect(isCheckmkMappableFamily(family)).toBe(false);
    }
  });

  it("la synchro de flotte couvre les postes mais pas les jobs de sauvegarde", () => {
    expect(CHECKMK_EQUIPMENT_SYNC_TABLES.ordinateurs).toBe("v_b_clients_m_ordinateurs");
    expect(CHECKMK_EQUIPMENT_SYNC_TABLES.custom).toBe("v_b_clients_m_custom_equipment");
    expect(CHECKMK_EQUIPMENT_SYNC_TABLES.save).toBeUndefined();
  });
});

describe("evaluateEquipmentSupervisionCriteria – ordinateur mappé sur Checkmk", () => {
  const keys = (criteria: Array<{ key: string }>) => criteria.map((c) => c.key);
  // Le paramètre JS est inféré comme `null` (valeur par défaut) : on force le type du résumé Checkmk.
  const mkSummary = (status: string) => ({ status }) as never;

  it("remonte un état critique Checkmk pour un portable", () => {
    const criteria = evaluateEquipmentSupervisionCriteria({
      equipmentFamily: "ordinateurs",
      data: { type: "laptop", checkmk_host_name: "pc-01" },
      isMkMapped: true,
      checkmkSummary: mkSummary("critical"),
    });
    expect(keys(criteria)).toContain("monitor_critical");
  });

  it("ne crée aucun critère Checkmk sans mapping", () => {
    const criteria = evaluateEquipmentSupervisionCriteria({
      equipmentFamily: "ordinateurs",
      data: { type: "laptop" },
      isMkMapped: false,
      checkmkSummary: mkSummary("critical"),
    });
    expect(keys(criteria)).not.toContain("monitor_critical");
  });

  it("garde le comportement des serveurs", () => {
    const criteria = evaluateEquipmentSupervisionCriteria({
      equipmentFamily: "servers",
      data: { checkmk_host_name: "srv-01" },
      isMkMapped: true,
      checkmkSummary: mkSummary("warning"),
    });
    expect(keys(criteria)).toContain("monitor_warning");
  });
});
