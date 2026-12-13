import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { compactQueryParams } = await import("../services/reporting/dashboardAnalyticsService.js");

describe("compactQueryParams", () => {
  it("keeps only the values a query cites, renumbered in order", () => {
    const params = ["since", "until", "rSince", "rUntil", "hSince", "hUntil"];
    const sql = "SELECT 1 FROM t WHERE closed_at >= $3 AND closed_at <= $4";
    expect(compactQueryParams(sql, params)).toEqual({
      sql: "SELECT 1 FROM t WHERE closed_at >= $1 AND closed_at <= $2",
      params: ["rSince", "rUntil"],
    });
  });

  it("reuses one value for a placeholder cited twice", () => {
    const out = compactQueryParams("WHERE a = $2 OR b = $2 AND c = $1", ["x", "y"]);
    expect(out).toEqual({ sql: "WHERE a = $1 OR b = $1 AND c = $2", params: ["y", "x"] });
  });

  it("leaves queries without params untouched", () => {
    expect(compactQueryParams("SELECT 1", [])).toEqual({ sql: "SELECT 1", params: [] });
  });

  it("does not touch $10 when only nine values exist", () => {
    const params = Array.from({ length: 9 }, (_, i) => i);
    expect(compactQueryParams("WHERE a = $10", params).sql).toBe("WHERE a = $10");
  });
});
