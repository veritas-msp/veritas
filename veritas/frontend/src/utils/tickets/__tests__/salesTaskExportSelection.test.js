import { describe, expect, it } from "vitest";

import {
  buildSalesTaskReportModel,
  buildSalesTasksCsv,
  resolveSalesExportPeriod,
  salesTaskAssigneeIds,
  selectSalesTasks,
} from "../salesTaskReportExport";

const NOW = new Date(2026, 11, 18, 10, 0).getTime();

const task = (id, startAt, endAt, extra = {}) => ({
  id,
  label: `Tâche ${id}`,
  startAt,
  endAt,
  done: false,
  ...extra,
});

const iso = (y, m, d, h = 9) => new Date(y, m - 1, d, h).toISOString();

const tasks = [
  task("a", iso(2026, 11, 28), iso(2026, 11, 28, 12), { done: true, assignees: [{ id: "u1" }] }),
  task("b", iso(2026, 11, 30, 20), iso(2026, 12, 1, 2), { assignees: [{ id: "u2" }] }),
  task("c", iso(2026, 12, 10), iso(2026, 12, 10, 17), { done: true, assigneeId: "u2" }),
  task("d", null, null),
];

describe("période d'export des tâches", () => {
  it("borne le mois en cours et le mois dernier en heure locale", () => {
    const month = resolveSalesExportPeriod("thisMonth", {}, NOW);
    expect(month.from).toEqual(new Date(2026, 11, 1, 0, 0, 0, 0));
    expect(month.to).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
    const last = resolveSalesExportPeriod("lastMonth", {}, NOW);
    expect(last.from).toEqual(new Date(2026, 10, 1));
    expect(last.to).toEqual(new Date(2026, 10, 30, 23, 59, 59, 999));
  });

  it("prend une période personnalisée jour inclus, refuse des dates inversées", () => {
    const custom = resolveSalesExportPeriod("custom", { from: "2026-12-01", to: "2026-12-10" });
    expect(custom.to).toEqual(new Date(2026, 11, 10, 23, 59, 59, 999));
    expect(resolveSalesExportPeriod("custom", { from: "2026-12-10", to: "2026-12-01" })).toEqual({
      invalid: true,
    });
    expect(resolveSalesExportPeriod("custom", { from: "", to: "2026-12-01" }).invalid).toBe(true);
    expect(resolveSalesExportPeriod("all")).toBeNull();
  });
});

describe("tâches retenues pour l'export", () => {
  const ids = (selection) => selection.map(({ task: t }) => t.id);

  it("garde toutes les tâches par défaut, avec leur numéro d'origine", () => {
    const selection = selectSalesTasks(tasks);
    expect(ids(selection)).toEqual(["a", "b", "c", "d"]);
    expect(selection.map((entry) => entry.index)).toEqual([0, 1, 2, 3]);
  });

  it("retient une tâche dont la plage recoupe la période, sans plage sur demande", () => {
    const period = resolveSalesExportPeriod("thisMonth", {}, NOW);
    // « b » commence en novembre et finit en décembre : elle recoupe le mois.
    expect(ids(selectSalesTasks(tasks, { period }))).toEqual(["b", "c"]);
    expect(ids(selectSalesTasks(tasks, { period, includeUnscheduled: true }))).toEqual([
      "b",
      "c",
      "d",
    ]);
  });

  it("filtre par statut, par assigné (ou non assignée) et retire les tâches décochées", () => {
    expect(ids(selectSalesTasks(tasks, { status: "done" }))).toEqual(["a", "c"]);
    expect(ids(selectSalesTasks(tasks, { status: "todo" }))).toEqual(["b", "d"]);
    expect(ids(selectSalesTasks(tasks, { assigneeIds: ["u2"] }))).toEqual(["b", "c"]);
    expect(ids(selectSalesTasks(tasks, { assigneeIds: ["__none__"] }))).toEqual(["d"]);
    expect(ids(selectSalesTasks(tasks, { excludedIds: ["b", "d"] }))).toEqual(["a", "c"]);
  });

  it("lit les assignés de la liste ou de l'ancien champ", () => {
    expect(salesTaskAssigneeIds(tasks[0])).toEqual(["u1"]);
    expect(salesTaskAssigneeIds(tasks[2])).toEqual(["u2"]);
    expect(salesTaskAssigneeIds(tasks[3])).toEqual([]);
  });
});

describe("rapport construit sur une sélection", () => {
  it("garde les numéros d'origine, calcule les statistiques sur la sélection seule", () => {
    const period = resolveSalesExportPeriod("thisMonth", {}, NOW);
    const selection = selectSalesTasks(tasks, { period, status: "done" });
    const model = buildSalesTaskReportModel({
      ticket: { id: "t1", ticket_number: 616, title: "Infogérance" },
      ticketNumberLabel: "#616",
      tasks,
      selection,
      period,
      periodText: "du 01/12/2026 au 31/12/2026",
    });
    expect(model.rows.map((row) => [row.index, row.id])).toEqual([[3, "c"]]);
    expect(model.stats.total).toBe(1);
    expect(model.totalTasks).toBe(4);
    expect(model.periodLabel).toBe("#616 — Infogérance · du 01/12/2026 au 31/12/2026");
    expect(model.fileBase).toBe("taches-616-2026-12-01_2026-12-31");
    const csv = buildSalesTasksCsv(model).split("\n");
    expect(csv).toHaveLength(2);
    expect(csv[1]).toContain(";3;c;");
  });
});
