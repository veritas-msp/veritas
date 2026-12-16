import { describe, expect, it } from "vitest";
import {
  findTaskBreakError,
  formatTaskBreakRange,
  normalizeTaskBreaks,
  suggestTaskBreakSlot,
  taskBreakMs,
  taskGrossDurationMs,
  taskWorkedMs,
} from "../salesTaskBreaks";
import { computeSalesTaskStats } from "../salesTicketUtils";
import { buildSalesTaskReportModel, buildSalesTasksCsv } from "../salesTaskReportExport";

const HOUR = 3_600_000;
const MIN = 60_000;

// Heures locales : les pauses se saisissent en datetime-local.
const at = (hh, mm = 0, day = 16) => new Date(2026, 11, day, hh, mm).toISOString();

const task = (breaks, extra = {}) => ({
  id: "t1",
  label: "Intervention",
  startAt: at(8),
  endAt: at(17),
  breaks,
  ...extra,
});

describe("pauses des tâches : durées", () => {
  it("déduit les pauses de la plage début → fin", () => {
    const t = task([{ id: "b1", startAt: at(12), endAt: at(13) }]);
    expect(taskGrossDurationMs(t)).toBe(9 * HOUR);
    expect(taskBreakMs(t)).toBe(HOUR);
    expect(taskWorkedMs(t)).toBe(8 * HOUR);
  });

  it("rogne les pauses sur la plage et fusionne les chevauchements", () => {
    const t = task([
      { startAt: at(7), endAt: at(8, 30) }, // 30 min dans la plage
      { startAt: at(12), endAt: at(13) },
      { startAt: at(12, 30), endAt: at(13, 15) }, // chevauche la précédente
      { startAt: at(16, 45), endAt: at(18) }, // 15 min dans la plage
    ]);
    expect(taskBreakMs(t)).toBe(30 * MIN + 75 * MIN + 15 * MIN);
  });

  it("ignore les pauses sans plage de tâche ou incomplètes", () => {
    expect(taskBreakMs({ startAt: at(8), breaks: [{ startAt: at(9), endAt: at(10) }] })).toBe(0);
    expect(taskWorkedMs(task([{ startAt: at(12) }, { startAt: at(14), endAt: at(13) }]))).toBe(
      9 * HOUR,
    );
    expect(normalizeTaskBreaks([{ startAt: at(12) }, null, "x"])).toEqual([]);
  });

  it("compte des heures effectives dans les statistiques", () => {
    const stats = computeSalesTaskStats([
      task([{ startAt: at(12), endAt: at(13) }], {
        done: true,
        assignees: [{ id: "u1", label: "Alex" }],
      }),
      task([], { id: "t2", startAt: at(14), endAt: at(15) }),
    ]);
    expect(stats.plannedMs).toBe(9 * HOUR);
    expect(stats.doneMs).toBe(8 * HOUR);
    expect(stats.remainingMs).toBe(HOUR);
    expect(stats.breakMs).toBe(HOUR);
    expect(stats.byAssignee.find((row) => row.key === "u1").plannedMs).toBe(8 * HOUR);
  });
});

describe("pauses des tâches : contrôle du formulaire", () => {
  it("accepte des pauses valides", () => {
    expect(
      findTaskBreakError(
        [
          { startAt: at(10), endAt: at(10, 15) },
          { startAt: at(12), endAt: at(13) },
        ],
        at(8),
        at(17),
      ),
    ).toBeNull();
  });

  it("signale la première pause fautive", () => {
    expect(findTaskBreakError([{ startAt: at(12), endAt: null }], at(8), at(17))).toEqual({
      index: 0,
      code: "incomplete",
    });
    expect(findTaskBreakError([{ startAt: at(13), endAt: at(12) }], at(8), at(17))).toEqual({
      index: 0,
      code: "order",
    });
    expect(findTaskBreakError([{ startAt: at(16), endAt: at(18) }], at(8), at(17))).toEqual({
      index: 0,
      code: "outside",
    });
    expect(
      findTaskBreakError(
        [
          { startAt: at(12), endAt: at(13) },
          { startAt: at(12, 30), endAt: at(14) },
        ],
        at(8),
        at(17),
      ),
    ).toEqual({ index: 1, code: "overlap" });
  });
});

describe("pauses des tâches : créneau proposé", () => {
  const ms = (iso) => new Date(iso).getTime();

  it("propose 12 h → 13 h quand il tient dans la plage", () => {
    expect(suggestTaskBreakSlot(ms(at(8)), ms(at(17)), [])).toEqual({
      start: ms(at(12)),
      end: ms(at(13)),
    });
  });

  it("propose 30 min après la dernière pause quand midi est pris ou hors plage", () => {
    expect(
      suggestTaskBreakSlot(ms(at(8)), ms(at(17)), [{ startAt: at(12), endAt: at(13) }]),
    ).toEqual({ start: ms(at(13)), end: ms(at(13, 30)) });
    expect(suggestTaskBreakSlot(ms(at(14)), ms(at(18)), [])).toEqual({
      start: ms(at(16)),
      end: ms(at(16, 30)),
    });
  });

  it("reste dans la plage", () => {
    const slot = suggestTaskBreakSlot(ms(at(14)), ms(at(14, 20)), []);
    expect(slot.start).toBeGreaterThanOrEqual(ms(at(14)));
    expect(slot.end).toBeLessThanOrEqual(ms(at(14, 20)));
    expect(suggestTaskBreakSlot(ms(at(14)), ms(at(13)), [])).toBeNull();
  });
});

describe("pauses des tâches : libellés et exports", () => {
  const formatTime = (iso) => {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const formatDateTime = (iso) => `${new Date(iso).getDate()}/12 ${formatTime(iso)}`;

  it("n'affiche que les heures le jour du début de la tâche", () => {
    const options = { formatDateTime, formatTime, joiner: "→", referenceAt: at(8) };
    expect(formatTaskBreakRange({ startAt: at(12), endAt: at(13) }, options)).toBe("12:00 → 13:00");
    expect(formatTaskBreakRange({ startAt: at(12, 0, 17), endAt: at(13, 0, 17) }, options)).toBe(
      "17/12 12:00 → 13:00",
    );
  });

  it("porte les pauses et le temps effectif dans le rapport et le CSV", () => {
    const model = buildSalesTaskReportModel({
      ticket: { id: 7, ticket_number: "P-7", title: "Déploiement" },
      tasks: [task([{ id: "b1", startAt: at(12), endAt: at(13) }]), task([], { id: "t2" })],
    });
    const [withBreak, withoutBreak] = model.rows;
    expect(withBreak.grossDurationMs).toBe(9 * HOUR);
    expect(withBreak.breakMs).toBe(HOUR);
    expect(withBreak.durationMs).toBe(8 * HOUR);
    expect(withBreak.breaks).toEqual([
      { id: "b1", startAt: at(12), endAt: at(13), durationMs: HOUR },
    ]);
    expect(withoutBreak.breakMs).toBe(0);
    expect(withoutBreak.durationMs).toBe(9 * HOUR);
    expect(model.stats.breakMs).toBe(HOUR);

    const [header, first, second] = buildSalesTasksCsv(model).split("\n");
    const columns = header.split(";");
    const cell = (line, name) => {
      // Les cellules JSON sont entre guillemets et contiennent des « ; » éventuels : découpage simple suffisant ici.
      const values = line.match(/("([^"]|"")*"|[^;]*)(;|$)/g).map((v) => v.replace(/;$/, ""));
      return values[columns.indexOf(name)];
    };
    expect(cell(first, "break_minutes")).toBe("60");
    expect(cell(first, "worked_minutes")).toBe("480");
    expect(JSON.parse(cell(first, "breaks").replace(/^"|"$/g, "").replace(/""/g, '"'))).toEqual([
      { start_at: at(12), end_at: at(13), minutes: 60 },
    ]);
    expect(cell(second, "breaks")).toBe("");
    expect(cell(second, "break_minutes")).toBe("0");
    expect(cell(second, "worked_minutes")).toBe("540");
  });
});
