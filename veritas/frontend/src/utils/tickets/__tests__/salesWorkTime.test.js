import { describe, expect, it } from "vitest";
import {
  DEFAULT_SALES_DAY_HOURS,
  computeTaskWorkload,
  formatSalesWorkWeekSummary,
  formatWorkDaysNumber,
  getSalesReferenceDayHours,
  getSalesWeeklyHours,
  normalizeSalesWorkTime,
  roundWorkDays,
} from "../salesWorkTime";
import { computeSalesTaskStats } from "../salesTicketUtils";
import { buildSalesTaskReportModel, buildSalesTasksCsv } from "../salesTaskReportExport";

const HOUR = 3_600_000;

// Décembre 2026 : lundi 14, mercredi 16, vendredi 18, samedi 19, lundi 21.
const at = (day, hh, mm = 0) => new Date(2026, 11, day, hh, mm).toISOString();
const COMPANY = { dayHours: [0, 8, 8, 8, 8, 7, 0] };

const task = (startDay, startH, endDay, endH, extra = {}) => ({
  id: `t-${startDay}-${startH}`,
  label: "Intervention",
  startAt: at(startDay, startH),
  endAt: at(endDay, endH),
  breaks: [],
  ...extra,
});
const lunch = (day) => ({ startAt: at(day, 12), endAt: at(day, 13) });

describe("journée type : réglage", () => {
  it("par défaut 8 h du lundi au jeudi, 7 h le vendredi, week-end non travaillé", () => {
    expect(normalizeSalesWorkTime(undefined).dayHours).toEqual(DEFAULT_SALES_DAY_HOURS);
    expect(getSalesWeeklyHours(undefined)).toBe(39);
  });

  it("borne les heures entre 0 et 24, au quart d'heure, et accepte la virgule", () => {
    expect(
      normalizeSalesWorkTime({ dayHours: [-2, "7,5", 30, "x", 7.3, null, 3] }).dayHours,
    ).toEqual([0, 7.5, 24, 8, 7.25, 7, 3]);
  });

  it("lit aussi un objet indexé par jour", () => {
    expect(normalizeSalesWorkTime({ dayHours: { 1: 7, 5: 6 } }).dayHours).toEqual([
      0, 7, 8, 8, 8, 6, 0,
    ]);
  });

  it("prend la journée la plus longue comme référence, 8 h si tout est fermé", () => {
    expect(getSalesReferenceDayHours(COMPANY)).toBe(8);
    expect(getSalesReferenceDayHours({ dayHours: [0, 0, 0, 0, 0, 0, 0] })).toBe(8);
    expect(getSalesReferenceDayHours({ dayHours: [0, 7, 7, 7, 7, 7, 0] })).toBe(7);
  });

  it("résume la semaine par groupes de jours", () => {
    const short = (day) => ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."][day];
    expect(formatSalesWorkWeekSummary(COMPANY, short)).toBe("lun.–jeu. 8 h · ven. 7 h");
    expect(formatSalesWorkWeekSummary({ dayHours: [0, 7.5, 0, 7.5, 0, 0, 0] }, short)).toBe(
      "lun. 7,5 h · mer. 7,5 h",
    );
  });
});

describe("journée type : charge d'une tâche", () => {
  it("compte une journée de lundi 08:00 → 17:00 avec 1 h de pause", () => {
    const load = computeTaskWorkload(task(14, 8, 14, 17, { breaks: [lunch(14)] }), COMPANY);
    expect(load.mode).toBe("single");
    expect(load.workedMs).toBe(8 * HOUR);
    expect(load.breakMs).toBe(HOUR);
    expect(load.days).toBe(1);
  });

  it("compte 7 h le vendredi comme une journée entière", () => {
    const load = computeTaskWorkload(task(18, 8, 18, 16, { breaks: [lunch(18)] }), COMPANY);
    expect(load.workedMs).toBe(7 * HOUR);
    expect(load.days).toBe(1);
  });

  it("garde les heures supplémentaires d'une tâche sur un seul jour", () => {
    const load = computeTaskWorkload(task(18, 8, 18, 17, { breaks: [lunch(18)] }), COMPANY);
    expect(load.workedMs).toBe(8 * HOUR);
    expect(load.days).toBeCloseTo(8 / 7, 6);
  });

  it("compte un samedi sur la journée de référence", () => {
    const load = computeTaskWorkload(task(19, 9, 19, 13), COMPANY);
    expect(load.workedMs).toBe(4 * HOUR);
    expect(load.days).toBe(0.5);
  });

  it("répartit une plage sur plusieurs jours selon l'horaire quotidien", () => {
    // Lundi 08:00 → vendredi 17:00, une seule pause saisie (lundi midi).
    const load = computeTaskWorkload(task(14, 8, 18, 17, { breaks: [lunch(14)] }), COMPANY);
    expect(load.mode).toBe("multi");
    expect(load.segments.map((s) => s.workedMs / HOUR)).toEqual([8, 8, 8, 8, 7]);
    expect(load.workedMs).toBe(39 * HOUR);
    expect(load.days).toBe(5);
  });

  it("ignore le week-end au milieu d'une plage sur plusieurs jours", () => {
    const load = computeTaskWorkload(task(18, 9, 21, 12), COMPANY);
    expect(load.segments.filter((s) => s.skipped).map((s) => s.weekday)).toEqual([6, 0]);
    // vendredi 09:00 → 12:00 puis lundi 09:00 → 12:00
    expect(load.workedMs).toBe(6 * HOUR);
    expect(load.days).toBeCloseTo(3 / 7 + 3 / 8, 6);
  });

  it("compte une intervention de nuit comme une plage continue", () => {
    const load = computeTaskWorkload(task(16, 20, 17, 2), COMPANY);
    expect(load.mode).toBe("continuous");
    expect(load.workedMs).toBe(6 * HOUR);
    expect(load.days).toBe(0.75);
  });

  it("ne compte rien sans plage valide", () => {
    expect(computeTaskWorkload({ startAt: at(14, 8) }, COMPANY).workedMs).toBe(0);
    expect(computeTaskWorkload(task(14, 10, 14, 9), COMPANY).days).toBe(0);
  });
});

describe("journée type : statistiques et rapport", () => {
  const tasks = [
    task(14, 8, 14, 17, {
      id: "a",
      done: true,
      breaks: [lunch(14)],
      assignees: [{ id: "u1", label: "Alex" }],
    }),
    task(18, 8, 18, 16, { id: "b", breaks: [lunch(18)], assignees: [{ id: "u1" }] }),
  ];

  it("additionne heures et jours, terminés et restants", () => {
    const stats = computeSalesTaskStats(tasks, { workTime: COMPANY });
    expect(stats.plannedMs).toBe(15 * HOUR);
    expect(stats.plannedDays).toBe(2);
    expect(stats.doneDays).toBe(1);
    expect(stats.remainingDays).toBe(1);
    expect(stats.byAssignee[0].plannedDays).toBe(2);
  });

  it("accepte encore un horodatage seul en second argument", () => {
    const stats = computeSalesTaskStats(tasks, new Date(2026, 11, 20).getTime());
    expect(stats.overdue).toBe(1);
  });

  it("ajoute les jours au CSV", () => {
    const model = buildSalesTaskReportModel({ ticket: { id: "x" }, tasks, workTime: COMPANY });
    expect(model.rows.map((row) => row.workDays)).toEqual([1, 1]);
    const [header, first] = buildSalesTasksCsv(model).split("\n");
    const columns = header.split(";");
    const values = first.split(";");
    expect(values[columns.indexOf("worked_minutes")]).toBe("480");
    expect(values[columns.indexOf("worked_days")]).toBe("1");
  });
});

describe("journée type : affichage", () => {
  it("arrondit les jours au centième", () => {
    expect(roundWorkDays(0.1 + 0.2)).toBe(0.3);
    expect(roundWorkDays(7 / 8)).toBe(0.88);
    expect(roundWorkDays(-1)).toBe(0);
  });

  it("formate selon la langue", () => {
    expect(formatWorkDaysNumber(37.5, "fr-FR")).toBe("37,5");
    expect(formatWorkDaysNumber(37.5, "en-GB")).toBe("37.5");
    expect(formatWorkDaysNumber(1, "fr-FR")).toBe("1");
  });
});
