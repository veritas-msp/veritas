import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({
  pool: { query: vi.fn(() => Promise.resolve({ rows: [] })), connect: vi.fn() },
}));

const listByIds = vi.fn();
const upsert = vi.fn();
vi.mock("../utils/supervision/supervisionAlerts.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listSupervisionAlertsByQueueItemIds: (...args: unknown[]) => listByIds(...args),
  upsertAndActOnSupervisionAlert: (...args: unknown[]) => upsert(...args),
}));

const closedHook = vi.fn();
vi.mock("../utils/supervision/supervisionInterventions.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  onSupervisionAlertsClosed: (...args: unknown[]) => closedHook(...args),
}));

const isAdmin = vi.fn();
vi.mock("../services/auth/permissionService.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  userBypassesMatrix: (...args: unknown[]) => isAdmin(...args),
}));

const alerts = (await import("../routes/supervision/alerts.js")).default;

type Handler = (req: unknown, res: unknown, next: () => void) => Promise<void>;
type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: Array<{ handle: Handler }> };
};

const layer = (alerts as unknown as { stack: Layer[] }).stack.find(
  (l) => l.route?.path === "/:queueItemId/close" && l.route.methods.post,
);
if (!layer?.route) throw new Error("POST /:queueItemId/close is not registered");
const handles = layer.route.stack.map((s) => s.handle);
const guard = handles[1] as Handler;
const handler = handles[2] as Handler;

function response() {
  return {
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
}

async function call(queueItemId: string, body: Record<string, unknown> = {}) {
  const req = { params: { queueItemId }, body, user: { id: "admin-1", role: "admin" } };
  const res = response();
  let passed = false;
  await guard(req, res, () => {
    passed = true;
  });
  if (passed) await handler(req, res, () => {});
  return res;
}

const open = { queueItemId: "mk:7:eq-1:disk", status: "open", interventionId: "itv-1" };

describe("POST /supervision/alerts/:queueItemId/close (administrators)", () => {
  beforeEach(() => {
    listByIds.mockReset();
    upsert.mockReset();
    closedHook.mockReset();
    isAdmin.mockReset();
    closedHook.mockResolvedValue(undefined);
  });

  it("is refused to anyone who is not an administrator", async () => {
    isAdmin.mockResolvedValue(false);
    const res = await call("mk:7:eq-1:disk");
    expect(res.statusCode).toBe(403);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("closes the alert, keeps who did it and closes the follow-up left empty", async () => {
    isAdmin.mockResolvedValue(true);
    listByIds.mockResolvedValue([open]);
    const closed = { ...open, status: "closed" };
    upsert.mockResolvedValue({ alert: closed, event: null });
    const res = await call("mk:7:eq-1:disk", { note: "  Périphérique retiré du parc  " });
    expect(res.statusCode).toBe(200);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        queueItemId: "mk:7:eq-1:disk",
        action: "resolve",
        closedReason: "resolved",
        createIfMissing: false,
        actorUserId: "admin-1",
        note: "Périphérique retiré du parc",
        meta: expect.objectContaining({ manualClose: true }),
      }),
    );
    expect(closedHook).toHaveBeenCalledWith([closed]);
  });

  it("answers 404 for an unknown alert and 409 for a closed one", async () => {
    isAdmin.mockResolvedValue(true);
    listByIds.mockResolvedValueOnce([]);
    expect((await call("mk:7:eq-1:none")).statusCode).toBe(404);
    listByIds.mockResolvedValueOnce([{ ...open, status: "closed" }]);
    const res = await call("mk:7:eq-1:disk");
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ code: "already_closed" });
    expect(upsert).not.toHaveBeenCalled();
  });
});
