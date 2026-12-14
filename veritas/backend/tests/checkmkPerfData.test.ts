import { describe, expect, it } from "vitest";
import {
  historyPoints,
  parsePerfData,
  pickAlertGraphMetrics,
  pickFocusMetric,
  downsamplePoints,
  pickGraphMetrics,
  thresholdState,
} from "../utils/integrations/checkmkPerfData.js";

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

  it("centre le graphique sur la mesure en cause, selon le type d'alerte", () => {
    const memory = parsePerfData(MEMORY);
    expect(pickFocusMetric(memory, "Memory")?.name).toBe("mem_lnx_page_tables");
    expect(pickAlertGraphMetrics(memory, "Memory").map((m) => m.name)).toEqual([
      "mem_lnx_page_tables",
      "mem_used_percent",
    ]);
    const cpu = parsePerfData("util=93.2;80;90;0; user=60;;;; execution_time=0.1");
    expect(pickAlertGraphMetrics(cpu, "CPU utilization").map((m) => m.name)).toEqual(["util"]);
    const disk = parsePerfData(
      "fs_used=2798;6370;7167;0;7963 fs_free=5165;;;0; fs_used_percent=35.1;80;90;0;100",
    );
    expect(pickFocusMetric(disk, "Filesystem /")?.name).toBe("fs_used_percent");
  });

  it("réduit une longue série en gardant les pics", () => {
    const points = Array.from({ length: 100 }, (_, i) => [i, i === 37 ? 99 : 1]);
    const reduced = downsamplePoints(points, 10);
    expect(reduced.length).toBeLessThanOrEqual(10);
    expect(reduced.some((p: number[]) => p[1] === 99)).toBe(true);
  });
});
