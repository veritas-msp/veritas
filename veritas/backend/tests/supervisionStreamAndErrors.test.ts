import { describe, expect, it, vi, beforeEach } from "vitest";

const query = vi.fn((..._args: unknown[]): Promise<{ rows: unknown[] }> =>
  Promise.resolve({ rows: [] }),
);
const listeners: Record<string, (msg: { channel: string; payload: string }) => void> = {};
const listenClient = {
  on: vi.fn((event: string, cb: (msg: { channel: string; payload: string }) => void) => {
    listeners[event] = cb;
  }),
  query: vi.fn(() => Promise.resolve()),
  release: vi.fn(),
};
vi.mock("../database/db.js", () => ({
  pool: { query, connect: vi.fn(() => Promise.resolve(listenClient)) },
}));

const stream = await import("../utils/supervision/supervisionAlertStream.js");
const { sendRouteError } = await import("../utils/routeErrors.js");

function fakeRes() {
  return { write: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn(), headersSent: false };
}

describe("supervision alert stream", () => {
  beforeEach(() => query.mockClear());

  it("writes locally and publishes to the other servers", async () => {
    const res = fakeRes();
    expect(stream.addSupervisionAlertStreamClient(res)).toBe(true);
    stream.broadcastSupervisionAlertUpdate({ type: "alert", alert: { id: 1 } });
    expect(res.write).toHaveBeenCalledWith(expect.stringContaining('"type":"alert"'));
    const [sql, [channel, body]] = query.mock.calls.at(-1) as unknown as [string, [string, string]];
    expect(sql).toContain("pg_notify");
    expect(channel).toBe("veritas_supervision_alerts");
    expect(JSON.parse(body).payload.type).toBe("alert");
    stream.removeSupervisionAlertStreamClient(res);
  });

  it("sends a resync hint when the payload is too big for NOTIFY", () => {
    stream.broadcastSupervisionAlertUpdate({ type: "alert", blob: "x".repeat(9000) });
    const body = JSON.parse(
      (query.mock.calls.at(-1) as unknown as [string, [string, string]])[1][1],
    );
    expect(body.payload).toEqual({ type: "resync" });
  });

  it("relays messages from another server but not its own", async () => {
    const res = fakeRes();
    stream.addSupervisionAlertStreamClient(res);
    await new Promise((r) => setTimeout(r, 0));
    const notify = listeners.notification;
    expect(notify).toBeTypeOf("function");
    notify?.({
      channel: "veritas_supervision_alerts",
      payload: JSON.stringify({ origin: "other-server", payload: { type: "intervention" } }),
    });
    expect(res.write).toHaveBeenCalledWith(expect.stringContaining('"type":"intervention"'));
    stream.removeSupervisionAlertStreamClient(res);
  });

  it("refuses clients past the per-server cap", () => {
    const clients = Array.from({ length: stream.MAX_STREAM_CLIENTS }, fakeRes);
    clients.forEach((c) => stream.addSupervisionAlertStreamClient(c));
    expect(stream.addSupervisionAlertStreamClient(fakeRes())).toBe(false);
    clients.forEach((c) => stream.removeSupervisionAlertStreamClient(c));
    expect(stream.getSupervisionAlertStreamClientCount()).toBe(0);
  });
});

describe("sendRouteError", () => {
  it("keeps the message of an expected 4xx error", () => {
    const res = fakeRes();
    sendRouteError(res, "[t]", Object.assign(new Error("Alert not found"), { status: 404 }));
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: "Alert not found" });
  });

  it("hides the details of an unexpected error", () => {
    const res = fakeRes();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendRouteError(res, "[t]", new Error('relation "secret_table" does not exist'));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Server error" });
    spy.mockRestore();
  });
});
