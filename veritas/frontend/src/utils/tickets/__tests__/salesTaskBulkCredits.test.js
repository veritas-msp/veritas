import { describe, expect, it } from "vitest";
import { planBulkCreditDebits, planBulkCreditRefunds } from "../salesTaskBulkCredits";

const packs = [
  { id: "p1", status: "active", remaining_amount: 2 },
  { id: "p2", status: "active", remaining_amount: 5 },
  { id: "p3", status: "upcoming", remaining_amount: 10 },
];

describe("décompte de crédits en masse", () => {
  it("prend les packs utilisables dans l'ordre", () => {
    const result = planBulkCreditDebits(["a", "b", "c"], 1, { packs });
    expect(result.total).toBe(3);
    expect(result.missing).toBe(0);
    expect(result.plan).toEqual([
      { taskId: "a", debits: [{ packId: "p1", amount: 1 }] },
      { taskId: "b", debits: [{ packId: "p1", amount: 1 }] },
      { taskId: "c", debits: [{ packId: "p2", amount: 1 }] },
    ]);
  });

  it("répartit une tâche sur deux packs quand le premier s'épuise", () => {
    const result = planBulkCreditDebits(["a"], 3, { packs });
    expect(result.plan[0].debits).toEqual([
      { packId: "p1", amount: 2 },
      { packId: "p2", amount: 1 },
    ]);
  });

  it("se limite au pack choisi et signale le manque", () => {
    const result = planBulkCreditDebits(["a", "b", "c"], 1, { packs, packId: "p1" });
    expect(result.plan.map((row) => row.taskId)).toEqual(["a", "b"]);
    expect(result.available).toBe(2);
    expect(result.missing).toBe(1);
  });

  it("utilise le solde de l'entreprise sans pack", () => {
    const result = planBulkCreditDebits(["a", "b"], 2, { packs: [], balance: 3 });
    expect(result.plan).toEqual([{ taskId: "a", debits: [{ packId: null, amount: 2 }] }]);
    // 4 demandés, 3 au solde : il en manque 1, même si une seule tâche peut être servie.
    expect(result.missing).toBe(1);
  });

  it("ne prépare rien pour 0 crédit ou sans tâche", () => {
    expect(planBulkCreditDebits(["a"], 0, { packs }).plan).toEqual([]);
    expect(planBulkCreditDebits([], 1, { packs }).requested).toBe(0);
  });
});

describe("remboursement de crédits en masse", () => {
  it("ne garde que les tâches qui portent des crédits", () => {
    const balances = {
      "task:a": { total: 2, packs: [] },
      "task:b": { total: 0, packs: [] },
      ticket: { total: 5, packs: [] },
    };
    expect(planBulkCreditRefunds(["a", "b", "c"], balances)).toEqual({
      plan: [{ taskId: "a", total: 2 }],
      total: 2,
    });
  });
});
