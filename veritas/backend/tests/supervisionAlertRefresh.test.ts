import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({
  pool: { query: vi.fn(() => Promise.resolve({ rows: [] })), connect: vi.fn() },
}));

const listByIds = vi.fn();
vi.mock("../utils/supervision/supervisionAlerts.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listSupervisionAlertsByQueueItemIds: (...args: unknown[]) => listByIds(...args),
}));

const refresh = vi.fn();
vi.mock("../services/supervision/clientMonitoringRefresh.js", () => ({
  refreshEquipmentMonitoring: (...args: unknown[]) => refresh(...args),
}));

const alerts = (await import("../routes/supervision/alerts.js")).default;

type Handler = (req: unknown, res: unknown) => Promise<void>;
type Layer = { route?: { path: string; stack: Array<{ handle: Handler }> } };

/** The route's own handler, past the auth and permission middlewares. */
const handler = (() => {
  const layer = (alerts as unknown as { stack: Layer[] }).stack.find(
    (l) => l.route?.path === "/:queueItemId/refresh",
  );
  const last = layer?.route?.stack.at(-1);
  if (!last) throw new Error("POST /:queueItemId/refresh is not registered");
  return last.handle;
})();

async function call(queueItemId: string) {
  const res = {
    statusCode: 200,
    body: null as unknown,
    headersSent: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  await handler({ params: { queueItemId }, user: { id: "u1" } }, res);
  return res;
}

const alert = { queueItemId: "mk:7:eq-1:disk", equipmentId: "eq-1", clientId: 7, status: "open" };

describe("POST /supervision/alerts/:queueItemId/refresh", () => {
  beforeEach(() => {
    listByIds.mockReset();
    refresh.mockReset();
  });

  it("re-reads the alert's device and answers the alert as it is now", async () => {
    listByIds
      .mockResolvedValueOnce([alert])
      .mockResolvedValueOnce([{ ...alert, status: "closed" }]);
    refresh.mockResolvedValue({ equipmentId: "eq-1", clientId: 7, hostName: "srv-a" });
    const res = await call("mk:7:eq-1:disk");
    expect(refresh).toHaveBeenCalledWith({ equipmentId: "eq-1", clientId: 7 });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ alert: { ...alert, status: "closed" }, hostName: "srv-a" });
  });

  it("only refreshes Checkmk alerts", async () => {
    const res = await call("pve:1:vm-100:backup");
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ code: "not_checkmk" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says when the device is no longer linked to Checkmk", async () => {
    listByIds.mockResolvedValue([alert]);
    refresh.mockResolvedValue(null);
    const res = await call("mk:7:eq-1:disk");
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ code: "not_linked" });
  });

  it("passes Checkmk's reason on, e.g. a host unknown to Checkmk", async () => {
    listByIds.mockResolvedValue([alert]);
    refresh.mockRejectedValue(
      Object.assign(new Error("Host not found in CheckMK (host)"), { code: "host_not_found" }),
    );
    const res = await call("mk:7:eq-1:disk");
    expect(res.statusCode).toBe(502);
    expect(res.body).toEqual({ error: "Host not found in CheckMK (host)", code: "host_not_found" });
  });

  it("answers 404 for an unknown alert", async () => {
    listByIds.mockResolvedValue([]);
    const res = await call("mk:7:eq-1:gone");
    expect(res.statusCode).toBe(404);
    expect(refresh).not.toHaveBeenCalled();
  });
});
