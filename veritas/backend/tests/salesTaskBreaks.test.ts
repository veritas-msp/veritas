import { describe, expect, it } from "vitest";
import {
  MAX_SALES_TASK_BREAKS,
  sanitizeSalesTaskBreaks,
} from "../utils/tickets/salesTaskBreaks.js";

describe("pauses des tâches prestation", () => {
  it("garde les pauses complètes, en ISO, triées par début", () => {
    expect(
      sanitizeSalesTaskBreaks([
        { id: "b2", startAt: "2026-12-16T15:00:00.000Z", endAt: "2026-12-16T15:15:00.000Z" },
        { id: "b1", start_at: "2026-12-16T11:00:00Z", end_at: "2026-12-16T12:00:00Z" },
      ]),
    ).toEqual([
      { id: "b1", startAt: "2026-12-16T11:00:00.000Z", endAt: "2026-12-16T12:00:00.000Z" },
      { id: "b2", startAt: "2026-12-16T15:00:00.000Z", endAt: "2026-12-16T15:15:00.000Z" },
    ]);
  });

  it("écarte les pauses incomplètes, inversées ou illisibles", () => {
    expect(
      sanitizeSalesTaskBreaks([
        { startAt: "2026-12-16T11:00:00Z" },
        { startAt: "2026-12-16T12:00:00Z", endAt: "2026-12-16T11:00:00Z" },
        { startAt: "2026-12-16T12:00:00Z", endAt: "2026-12-16T12:00:00Z" },
        { startAt: "pas une date", endAt: "2026-12-16T12:00:00Z" },
        null,
        "texte",
      ]),
    ).toEqual([]);
    expect(sanitizeSalesTaskBreaks(undefined)).toEqual([]);
    expect(sanitizeSalesTaskBreaks({ startAt: "2026-12-16T11:00:00Z" })).toEqual([]);
  });

  it("donne un identifiant aux pauses qui n'en ont pas et borne leur nombre", () => {
    const many = Array.from({ length: MAX_SALES_TASK_BREAKS + 5 }, (_, i) => ({
      startAt: new Date(Date.UTC(2026, 11, 16, 0, i * 2)).toISOString(),
      endAt: new Date(Date.UTC(2026, 11, 16, 0, i * 2 + 1)).toISOString(),
    }));
    const kept = sanitizeSalesTaskBreaks(many);
    expect(kept).toHaveLength(MAX_SALES_TASK_BREAKS);
    expect(kept[0]?.id).toBe("break-1");
  });
});
