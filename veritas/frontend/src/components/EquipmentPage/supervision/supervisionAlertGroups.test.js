import { describe, expect, it } from "vitest";

import {
  analyzeOutage,
  buildEquipmentEntries,
  buildQueueEntries,
  chunkEntries,
  clientGroupKey,
  equipmentGroupKey,
  hostOutageState,
  summarizeClient,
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

/** Alerte « Host DOWN » telle que la pose la synchro Checkmk. */
const hostDown = (id, equipmentId, clientId, state = "DOWN", extra = {}) =>
  alert(id, equipmentId, {
    clientId,
    severity: "critical",
    serviceName: "Host DOWN",
    pluginOutput: state,
    alertState: { meta: { serviceKey: "__host_down__" } },
    ...extra,
  });

describe("regroupement des alertes par entreprise", () => {
  it("replie une entreprise à partir de trois lignes, au rang de la première", () => {
    const entries = buildQueueEntries([
      alert("a", "srv-1", { clientId: 7 }),
      alert("b", "srv-9", { clientId: 2 }),
      alert("c", "nas-1", { clientId: 7 }),
      alert("d", "srv-1", { clientId: 7 }),
      alert("e", "fw-1", { clientId: 7 }),
      alert("f", "srv-8", { clientId: 2 }),
    ]);
    expect(entries.map((e) => [e.kind, e.items.map((i) => i.id)])).toEqual([
      ["client", ["a", "d", "c", "e"]],
      ["single", ["b"]],
      ["single", ["f"]],
    ]);
    // L'équipement à deux alertes reste un groupe à l'intérieur de l'entreprise.
    expect(entries[0].entries.map((e) => e.kind)).toEqual(["group", "single", "single"]);
  });

  it("ne replie rien sous le seuil, ni quand le regroupement est coupé", () => {
    const items = [
      alert("a", "srv-1", { clientId: 7 }),
      alert("b", "srv-2", { clientId: 7 }),
      alert("c", "srv-3", { clientId: 7 }),
    ];
    expect(buildQueueEntries(items.slice(0, 2)).map((e) => e.kind)).toEqual(["single", "single"]);
    expect(buildQueueEntries(items, { groupClients: false })).toHaveLength(3);
    expect(buildQueueEntries(items, { minRows: 4 })).toHaveLength(3);
  });

  it("met la cause probable en tête de l'entreprise", () => {
    const entries = buildQueueEntries([
      hostDown("nas", "nas-1", 7, "UNREACHABLE"),
      alert("srv", "srv-1", { clientId: 7, serviceName: "Check_MK" }),
      hostDown("fw", "fw-1", 7, "DOWN", { family: "firewall" }),
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0].items.map((i) => i.id)).toEqual(["fw", "nas", "srv"]);
  });

  it("reconnaît l'entreprise par son identifiant, à défaut par son nom", () => {
    expect(clientGroupKey({ clientId: 12, clientName: "X" })).toBe("client:12");
    expect(clientGroupKey({ clientName: " Ehpad " })).toBe("clientname:ehpad");
    expect(clientGroupKey({})).toBeNull();
  });
});

describe("cause probable d'une panne", () => {
  it("distingue un hôte hors ligne d'un hôte injoignable derrière lui", () => {
    expect(hostOutageState(hostDown("a", "x", 1, "DOWN"))).toBe("down");
    expect(hostOutageState(hostDown("a", "x", 1, "UNREACHABLE"))).toBe("unreachable");
    expect(hostOutageState(alert("a", "x", { serviceName: "Check_MK" }))).toBeNull();
  });

  it("désigne l'équipement réseau tombé le plus en amont", () => {
    const outage = analyzeOutage([
      hostDown("sw", "sw-1", 7, "DOWN", { family: "switch" }),
      hostDown("fw", "fw-1", 7, "DOWN", { family: "firewall" }),
      hostDown("srv", "srv-1", 7, "DOWN", { family: "servers" }),
      hostDown("nas", "nas-1", 7, "UNREACHABLE"),
    ]);
    expect(outage.cause.id).toBe("fw");
    expect(outage.down).toBe(3);
    expect(outage.unreachable).toBe(1);
  });

  it("retient le seul hôte hors ligne quand d'autres sont injoignables derrière lui", () => {
    const outage = analyzeOutage([
      hostDown("hv", "hv-1", 7, "DOWN", { family: "servers" }),
      hostDown("vm", "vm-1", 7, "UNREACHABLE", { family: "servers" }),
    ]);
    expect(outage.cause.id).toBe("hv");
  });

  it("ne désigne personne sans indice d'une panne en cascade", () => {
    expect(
      analyzeOutage([
        hostDown("imp", "imp-1", 7, "DOWN", { family: "imprimante" }),
        alert("srv", "srv-1", { clientId: 7, serviceName: "Filesystem C:/" }),
      ]).cause,
    ).toBeNull();
  });

  it("résume l'entreprise : équipements, alertes, panne", () => {
    const summary = summarizeClient([
      hostDown("fw", "fw-1", 7, "DOWN", { family: "firewall" }),
      hostDown("nas", "nas-1", 7, "UNREACHABLE"),
      alert("srv-a", "srv-1", { clientId: 7 }),
      alert("srv-b", "srv-1", { clientId: 7 }),
    ]);
    expect(summary).toMatchObject({ count: 4, devices: 3, down: 1, unreachable: 1 });
    expect(summary.cause.id).toBe("fw");
    expect(summary.worst.severity).toBe("critical");
  });
});
