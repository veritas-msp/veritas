import { describe, expect, it } from "vitest";
import {
  DEFAULT_SALES_DAY_HOURS,
  deriveDayHoursFromSla,
  normalizeSalesWorkTime,
} from "../utils/tickets/salesWorkTime.js";

const weekdays = [1, 2, 3, 4, 5].map((day) => ({ day, enabled: true }));

describe("journée type des prestations", () => {
  it("garde 8 h du lundi au jeudi et 7 h le vendredi par défaut", () => {
    expect(normalizeSalesWorkTime(undefined).dayHours).toEqual([0, 8, 8, 8, 8, 7, 0]);
  });

  it("borne et arrondit au quart d'heure, complète avec le réglage en place", () => {
    expect(
      normalizeSalesWorkTime({ dayHours: [-1, "7,5", 40, "x", 6.1] }, [0, 7, 7, 7, 7, 7, 2])
        .dayHours,
    ).toEqual([0, 7.5, 24, 7, 6, 7, 2]);
  });

  it("reprend la répartition des heures hebdomadaires de la page SLA", () => {
    expect(deriveDayHoursFromSla({ weeklyWorkedHours: 39, weekSchedule: weekdays })).toEqual([
      0, 8, 8, 8, 8, 7, 0,
    ]);
    expect(deriveDayHoursFromSla({ weeklyWorkedHours: 35, weekSchedule: weekdays })).toEqual([
      0, 7, 7, 7, 7, 7, 0,
    ]);
  });

  it("revient au défaut sans jour ouvert", () => {
    expect(deriveDayHoursFromSla({ weeklyWorkedHours: 39, weekSchedule: [] })).toEqual(
      DEFAULT_SALES_DAY_HOURS,
    );
    expect(deriveDayHoursFromSla(null)).toEqual(DEFAULT_SALES_DAY_HOURS);
  });
});
