import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

// An active agent account for every session check.
vi.mock("../database/db.js", () => ({
  pool: {
    query: vi.fn(async () => ({
      rows: [{ role: "admin", profile: "admin", client_id: null, is_active: true }],
    })),
  },
}));

// The edition comes from the license: Community unless a test switches to Pro.
const license = vi.hoisted(() => ({ pro: false }));
vi.mock("../utils/platform/proLicense.js", () => ({
  ensureFreshLicense: async () => {},
  isLicenseCacheValid: () => license.pro,
  getLicensedMspAgentLimit: () => null,
  getLicensePublicSummary: () => ({ license: null }),
}));

const { INTEGRATION_ROUTES, mountIntegrationRoutes } =
  await import("../routes/integrations/integrationMounts.js");

/** Each integration router answers which one it is, as if the route had run. */
function stubRouter(name: string) {
  const router = express.Router();
  router.all("/{*splat}", (_req, res) => {
    res.json({ reached: name });
  });
  return router;
}

const app = express();
mountIntegrationRoutes(
  app,
  Object.fromEntries(INTEGRATION_ROUTES.map(({ router }) => [router, stubRouter(router)])),
);

const session = {
  Authorization: `Bearer ${jwt.sign({ id: "u1" }, String(process.env.JWT_SECRET), {
    algorithm: "HS256",
    expiresIn: "5m",
  })}`,
};

afterEach(() => {
  license.pro = false;
});

describe("integration routes by edition", () => {
  it("refuses a Pro integration in Community with the Pro gate's error", async () => {
    const res = await request(app).get("/api/hycu/integration-status").set(session);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: "Feature reserved for Veritas Pro",
      code: "PRO_FEATURE_REQUIRED",
    });
  });

  it("opens the same Pro integration with a Pro license", async () => {
    license.pro = true;
    const res = await request(app).get("/api/hycu/integration-status").set(session);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reached: "hycu" });
  });

  it("refuses the Checkmk and Microsoft 365 routes in Community, including the Checkmk webhook", async () => {
    for (const path of [
      "/api/checkmk/service-sparkline",
      "/api/office365/data",
      "/api/client-office365/7",
    ]) {
      const res = await request(app).get(path).set(session);
      expect(res.status, path).toBe(403);
      expect(res.body.code, path).toBe("PRO_FEATURE_REQUIRED");
    }
    // Called by Checkmk without a session.
    const webhook = await request(app).post("/api/checkmk/webhook").send({ host_name: "srv" });
    expect(webhook.status).toBe(403);
    expect(webhook.body.code).toBe("PRO_FEATURE_REQUIRED");
  });

  it("lets the Checkmk webhook reach its router in Pro (it checks its own secret)", async () => {
    license.pro = true;
    const res = await request(app).post("/api/checkmk/webhook").send({ host_name: "srv" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reached: "checkmk" });
  });

  it("keeps the free integrations open in Community", async () => {
    for (const [path, name] of [
      ["/api/bitdefender/test", "bitdefender"],
      ["/api/mailinblack/test", "mailinblack"],
      ["/api/ovh/test", "ovh"],
    ]) {
      const res = await request(app).get(String(path)).set(session);
      expect(res.status, path).toBe(200);
      expect(res.body).toEqual({ reached: name });
    }
  });

  it("refuses AI in Community, but its status answers that AI is off and needs Pro", async () => {
    const reply = await request(app).post("/api/ai/suggest-reply").set(session).send({});
    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe("PRO_FEATURE_REQUIRED");

    const status = await request(app).get("/api/ai/status").set(session);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ enabled: false, configured: false, proRequired: true });

    const anonymous = await request(app).get("/api/ai/status");
    expect(anonymous.status).toBe(401);
  });

  it("opens AI with a Pro license, status included", async () => {
    license.pro = true;
    for (const path of ["/api/ai/status", "/api/ai/usage"]) {
      const res = await request(app).get(path).set(session);
      expect(res.status, path).toBe(200);
      expect(res.body).toEqual({ reached: "ai" });
    }
  });

  it("matches the admin catalogue: only Bitdefender, Mailinblack and OVH are free", () => {
    const free = new Set(
      INTEGRATION_ROUTES.filter((route) => route.edition === "free").map((route) => route.router),
    );
    expect(free).toEqual(
      new Set(["bitdefender", "bitdefenderClient", "mailinblack", "mailinblackClient", "ovh"]),
    );
  });
});
