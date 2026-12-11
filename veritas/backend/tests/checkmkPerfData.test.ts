import { describe, expect, it } from "vitest";
import {
  historyPoints,
  parsePerfData,
  pickGraphMetrics,
  thresholdState,
} from "../utils/checkmkPerfData.js";

const MEMORY =
  "mem_lnx_page_tables=145821696;85899345.92;171798691.84;0;1073741824 mem_used=156315648;;;0;1073741824 mem_used_percent=14.558029;;;0; swap_used=53248;;;0;536870912";

describe("perf_data Checkmk", () => {
  it("lit valeur, unité et seuils", () => {
    const metrics = parsePerfData(`${MEMORY} 'disk C:'=42.5%;80;90;0;100`);
    expect(metrics[0]).toEqual({
      name: "mem_lnx_page_tables",
      value: 145821696,
      unit: "",
      warn: 85899345.92,
      crit: 171798691.84,
      min: 0,
      max: 1073741824,
    });
    expect(metrics.at(-1)).toMatchObject({ name: "disk C:", value: 42.5, unit: "%", warn: 80 });
  });

  it("met en avant les mesures avec seuil puis les pourcentages, sans les temps techniques", () => {
    const picked = pickGraphMetrics(parsePerfData(`execution_time=0.7 ${MEMORY}`));
    expect(picked.map((m: { name: string }) => m.name)).toEqual([
      "mem_lnx_page_tables",
      "mem_used_percent",
      "swap_used",
    ]);
  });

  it("situe une valeur par rapport à ses seuils", () => {
    const [pageTables] = parsePerfData(MEMORY);
    expect(thresholdState(pageTables)).toBe("warn");
    expect(thresholdState({ ...pageTables, value: 1 })).toBe("ok");
  });

  it("convertit l'historique en points datés sans les trous", () => {
    const points = historyPoints({
      time_range: { start: "2026-12-11T20:39:00+00:00" },
      step: 60,
      metrics: [{ data_points: [null, 2, 3] }],
    });
    const start = Date.parse("2026-12-11T20:39:00Z") / 1000;
    expect(points).toEqual([
      [start + 60, 2],
      [start + 120, 3],
    ]);
  });
});
