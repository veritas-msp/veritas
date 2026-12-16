import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({
  pool: { query: vi.fn(() => Promise.resolve({ rows: [] })), connect: vi.fn() },
}));

const alerts = (await import("../routes/supervision/alerts.js")).default;
const { interventionsRouter, followupsRouter } =
  await import("../routes/supervision/interventions.js");
const parkSnapshots = (await import("../routes/supervision/parkSnapshots.js")).default;

/** Permissions demandées par chaque route : « METHOD /path » → clés acceptées. */
type RouteLayer = {
  route?: {
    methods: Record<string, boolean>;
    path: string | string[];
    stack: Array<{ handle?: { requiredPermissions?: string[] } }>;
  };
};
type RouterLike = { stack: RouteLayer[] };

function guards(router: unknown): Record<string, string[] | undefined> {
  const out: Record<string, string[] | undefined> = {};
  for (const layer of (router as RouterLike).stack) {
    if (!layer.route) continue;
    const methods = Object.keys(layer.route.methods).map((m) => m.toUpperCase());
    const required = layer.route.stack.map((s) => s.handle?.requiredPermissions).find(Boolean);
    const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
    for (const method of methods) for (const p of paths) out[`${method} ${p}`] = required;
  }
  return out;
}

describe("supervision: « voir » only reads, every action needs « gérer »", () => {
  it("alert actions", () => {
    const g = guards(alerts);
    for (const route of [
      "POST /:queueItemId/take",
      "POST /:queueItemId/ack",
      "POST /:queueItemId/link",
      "POST /:queueItemId/refresh",
      "POST /exclusions",
      "DELETE /exclusions/:id",
    ]) {
      expect(g[route], route).toEqual(["supervision.manage"]);
    }
    expect(g["GET /active"]).toContain("supervision.view");
    expect(g["POST /seen"]).toBeUndefined();
  });

  it("interventions, follow-ups and park capture", () => {
    const i = guards(interventionsRouter);
    const f = guards(followupsRouter);
    const p = guards(parkSnapshots);
    expect(i["PATCH /:id"]).toEqual(["supervision.manage"]);
    expect(i["POST /:id/entries"]).toEqual(["supervision.manage"]);
    expect(f["POST /"]).toEqual(["supervision.manage"]);
    expect(f["PATCH /:id"]).toEqual(["supervision.manage"]);
    expect(p["POST /capture"]).toEqual(["supervision.manage"]);
    expect(i["GET /"]).toContain("supervision.view");
  });
});
