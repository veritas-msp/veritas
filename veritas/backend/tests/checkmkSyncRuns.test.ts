import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));
vi.mock("../services/schema/ensureCheckmkSyncRunsSchema.js", () => ({
  ensureCheckmkSyncRunsSchema: async () => true,
}));

const { closeStaleCheckmkSyncRuns, getLatestRunningCheckmkSyncRun, updateCheckmkSyncRunProgress } =
  await import("../utils/integrations/checkmkSyncRuns.js");

describe("Checkmk sync runs that stop moving", () => {
  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it("stamps every progress update so a frozen run can be detected", async () => {
    await updateCheckmkSyncRunProgress("run-1", { synced: 3 });
    const details = JSON.parse(String(query.mock.calls[0]?.[1]?.[5]));
    expect(typeof details.progressAt).toBe("string");
    expect(Number.isNaN(Date.parse(details.progressAt))).toBe(false);
  });

  it("closes runs without progress, all of them at server start", async () => {
    query.mockResolvedValueOnce({ rows: [], rowCount: 2 });
    const closed = await closeStaleCheckmkSyncRuns({ olderThanMs: 0, reason: "restart" });
    expect(closed).toBe(2);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(String(sql)).toContain("status = 'running'");
    expect(params).toEqual([0, "restart"]);
  });

  it("drops frozen runs before telling the centre which run is active", async () => {
    await getLatestRunningCheckmkSyncRun();
    expect(String(query.mock.calls[0]?.[0])).toContain("SET status = 'error'");
    expect(query.mock.calls[0]?.[1]?.[0]).toBe(10 * 60 * 1000);
    expect(String(query.mock.calls[1]?.[0])).toContain("WHERE status = 'running'");
  });
});
