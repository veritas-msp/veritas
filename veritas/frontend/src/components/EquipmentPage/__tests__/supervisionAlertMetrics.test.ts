import { describe, expect, it } from "vitest";
import { historyScale } from "../supervision/SupervisionAlertMetrics";

describe("alert metric history", () => {
  it("brings a byte history back to the MB unit of the current value", () => {
    // fs_used : 16.5 Go courant en Mo, historique Checkmk en octets.
    const points = [
      [1, 9.0e9],
      [2, (17301504 * 1024 * 1024) / 1024],
    ];
    expect(historyScale(points as any, 16896)).toBeCloseTo(1 / 1048576);
  });

  it("leaves a history in the same unit untouched", () => {
    expect(
      historyScale(
        [
          [1, 80],
          [2, 84.4],
        ] as any,
        84.4,
      ),
    ).toBe(1);
    expect(historyScale([], 10)).toBe(1);
  });
});
