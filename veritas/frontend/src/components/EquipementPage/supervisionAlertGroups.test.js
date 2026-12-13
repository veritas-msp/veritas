import { describe, expect, it } from "vitest";

import {
  buildEquipmentEntries,
  chunkEntries,
  equipmentGroupKey,
  summarizeGroup,
} from "./supervisionAlertGroups";

const alert = (id, equipmentId, extra = {}) => ({
  id,
  alertId: id,
  equipmentId,
  severity: "warning",
  ...extra,
});

describe("regroupement des alertes par équipement", () => {
  it("rassemble les alertes d'un même équipement au rang de la première", () => {
    const entries = buildEquipmentEntries([
      alert("a", "srv-1"),
      alert("b", "srv-2"),
      alert("c", "SRV-1"),
      alert("d", null),
    ]);
    expect(entries.map((e) => [e.kind, e.items.map((i) => i.id)])).toEqual([
      ["group", ["a", "c"]],
      ["single", ["b"]],
      ["single", ["d"]],
    ]);
  });

  it("se rabat sur le nom d'hôte quand l'équipement n'est pas connu", () => {
    expect(equipmentGroupKey({ hostName: "Proxmox" })).toBe("host:proxmox");
    expect(equipmentGroupKey({})).toBeNull();
  });

  it("n'en fait pas un groupe pour une alerte et ses fusionnées", () => {
    const entries = buildEquipmentEntries([
      alert("p", "srv-1", { childCount: 1 }),
      alert("k", "srv-1", { isMergeChild: true, parentAlertId: "p" }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].kind).toBe("single");
    expect(entries[0].items.map((i) => i.id)).toEqual(["p", "k"]);
  });

  it("pagine par ligne visible : un groupe compte pour une", () => {
    const entries = buildEquipmentEntries([
      alert("a", "srv-1"),
      alert("b", "srv-1"),
      alert("c", "srv-1"),
      alert("d", "srv-2"),
    ]);
    expect(chunkEntries(entries, 1).map((page) => page.length)).toEqual([1, 1]);
    expect(chunkEntries([], 10)).toEqual([[]]);
  });

  it("résume la pire sévérité, le nombre et les intervenants", () => {
    const summary = summarizeGroup(
      [
        alert("a", "srv-1", { handledByName: "Léa" }),
        alert("b", "srv-1", { severity: "critical", handledByName: "Léa" }),
        alert("c", "srv-1", { __leaving: true, severity: "critical" }),
      ],
      { isMine: () => true },
    );
    expect(summary.worst.id).toBe("b");
    expect(summary.count).toBe(2);
    expect(summary.owners).toEqual([{ name: "Léa", mine: true }]);
  });
});
