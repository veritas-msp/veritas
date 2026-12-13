import { describe, expect, it } from "vitest";

import { computeLast24hKpis, computeTvKpis, historySortMs } from "./supervisionTvKpis";

const NOW = new Date("2026-12-13T10:00:00").getTime();
const minutesAgo = (m) => new Date(NOW - m * 60000).toISOString();

describe("indicateurs du mode TV — l'instant", () => {
  it("compte à prendre, en cours et l'attente la plus longue", () => {
    const kpis = computeTvKpis(
      [
        { id: 1, notifiedAt: minutesAgo(30) },
        { id: 2, notifiedAt: minutesAgo(90) },
        { id: 3, workflowStatus: "acked", notifiedAt: minutesAgo(600) },
        { id: 4, isMergeChild: true, notifiedAt: minutesAgo(900) },
        { id: 5, isTest: true, notifiedAt: minutesAgo(999) },
      ],
      NOW,
    );
    expect(kpis).toEqual({ toTake: 2, inProgress: 1, oldestToTakeMinutes: 90 });
  });

  it("n'a pas d'attente quand rien n'est à prendre", () => {
    expect(computeTvKpis([], NOW).oldestToTakeMinutes).toBeNull();
  });
});

describe("indicateurs du mode TV — 24 heures", () => {
  const alerts = [
    // Prise en 10 min, fermée par l'équipe en 60 min.
    {
      id: 1,
      status: "closed",
      equipmentId: "fw",
      meta: { equipmentName: "FW-01" },
      createdAt: minutesAgo(120),
      ackedAt: minutesAgo(110),
      closedAt: minutesAgo(60),
      closedBy: 7,
    },
    // Retombée seule.
    {
      id: 2,
      status: "closed",
      equipmentId: "fw",
      createdAt: minutesAgo(50),
      closedAt: minutesAgo(40),
      closedBy: null,
    },
    // Prise en 30 min, toujours en cours.
    {
      id: 3,
      status: "acked",
      equipmentId: "sw",
      createdAt: minutesAgo(40),
      ackedAt: minutesAgo(10),
    },
    // Levée il y a deux jours, fermée hier soir hors fenêtre.
    {
      id: 4,
      status: "closed",
      createdAt: minutesAgo(3000),
      closedAt: minutesAgo(1500),
      closedBy: 7,
    },
    // Fusionnée, supprimée, doublon : ignorées.
    {
      id: 5,
      parentAlertId: 1,
      status: "closed",
      createdAt: minutesAgo(5),
      closedAt: minutesAgo(4),
    },
    { id: 6, deletedAt: minutesAgo(1), status: "closed", createdAt: minutesAgo(5) },
    { id: 3, status: "acked", equipmentId: "sw", createdAt: minutesAgo(40) },
  ];

  it("compte nouvelles, résolues et retombées seules", () => {
    const kpis = computeLast24hKpis(alerts, NOW);
    expect(kpis.raised).toBe(3);
    expect(kpis.closed).toBe(2);
    expect(kpis.selfCleared).toBe(1);
  });

  it("donne les délais médians de prise en charge et de résolution", () => {
    const kpis = computeLast24hKpis(alerts, NOW);
    expect(kpis.pickupMedianMinutes).toBe(20);
    expect(kpis.resolveMedianMinutes).toBe(60);
  });

  it("trie l'historique sur la date la plus récente de l'alerte", () => {
    expect(historySortMs({ createdAt: minutesAgo(30), closedAt: minutesAgo(5) })).toBe(
      NOW - 5 * 60000,
    );
  });
});

describe("indicateurs du mode TV — horloge figée", () => {
  it("compte une alerte levée après la dernière mise à jour de l'heure affichée", () => {
    const later = new Date(NOW + 10000).toISOString();
    expect(computeLast24hKpis([{ id: 9, status: "open", createdAt: later }], NOW).raised).toBe(1);
  });
});
