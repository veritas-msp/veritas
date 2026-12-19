import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

// An active agent account for every session check, with every permission.
vi.mock("../database/db.js", () => ({
  pool: {
    query: vi.fn(async () => ({
      rows: [{ role: "admin", profile: "admin", client_id: null, is_active: true }],
    })),
  },
}));
vi.mock("../services/auth/permissionService.ts", () => ({
  userHasAllPermissions: async () => true,
  userHasAnyPermission: async () => true,
}));

// The edition comes from the license: Community unless a test switches to Pro.
const license = vi.hoisted(() => ({ pro: false }));
vi.mock("../utils/platform/proLicense.js", () => ({
  ensureFreshLicense: async () => {},
  isLicenseCacheValid: () => license.pro,
  getLicensedMspAgentLimit: () => null,
  getLicensePublicSummary: () => ({ license: null }),
}));

// The patch services answer without a database.
vi.mock("../services/patches/cveCatalog.js", () => ({
  getCatalogStatus: async () => ({ ready: true }),
  isCatalogSyncRunning: () => false,
  syncCveCatalog: async () => ({}),
}));
vi.mock("../services/patches/patchFleet.js", () => ({
  getPatchFleet: async () => ({ devices: [], kpis: {} }),
  getFleetCves: async () => [],
  getDeviceCves: async () => [],
}));
vi.mock("../services/patches/patchDeployments.js", () => ({
  DeploymentError: class DeploymentError extends Error {},
  listDeployments: async () => [],
  getDeployment: async () => null,
  createDeployment: async () => ({ id: "d1" }),
  cancelDeployment: async () => true,
  resumeDeployment: async () => true,
  retryDeploymentFailures: async () => true,
}));

const { default: patchesRouter } = await import("../routes/patches/patches.js");

const app = express();
app.use(express.json());
app.use("/api/patches", patchesRouter);

const session = {
  Authorization: `Bearer ${jwt.sign({ id: "u1" }, String(process.env.JWT_SECRET), {
    algorithm: "HS256",
    expiresIn: "5m",
  })}`,
};
const DEPLOYMENT = "/api/patches/deployments/7b0c6d6e-5a4b-4c3d-9e8f-0a1b2c3d4e5f";

afterEach(() => {
  license.pro = false;
});

describe("patch management by edition", () => {
  it("shows vulnerabilities and pending updates in Community", async () => {
    for (const path of ["/api/patches/overview", "/api/patches/cves", "/api/patches/catalog"]) {
      const res = await request(app).get(path).set(session);
      expect(res.status, path).toBe(200);
    }
  });

  it("refuses every deployment route in Community", async () => {
    const calls = [
      request(app).get("/api/patches/deployments").set(session),
      request(app).get(DEPLOYMENT).set(session),
      request(app).post("/api/patches/deployments").set(session).send({}),
      request(app).post(`${DEPLOYMENT}/cancel`).set(session),
      request(app).post(`${DEPLOYMENT}/resume`).set(session),
      request(app).post(`${DEPLOYMENT}/retry`).set(session),
    ];
    const responses = await Promise.all(calls);
    responses.forEach((res, index) => {
      expect(res.status, `call ${index}`).toBe(403);
      expect(res.body.code, `call ${index}`).toBe("PRO_FEATURE_REQUIRED");
    });
  });

  it("opens deployments with a Pro license", async () => {
    license.pro = true;
    const list = await request(app).get("/api/patches/deployments").set(session);
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ deployments: [] });
    const created = await request(app).post("/api/patches/deployments").set(session).send({});
    expect(created.status).toBe(201);
  });

  it("still asks for a session before the edition", async () => {
    const res = await request(app).get("/api/patches/deployments");
    expect(res.status).toBe(401);
  });
});
