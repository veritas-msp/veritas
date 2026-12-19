import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

const SALES_ID = "7b0c6d6e-5a4b-4c3d-9e8f-0a1b2c3d4e5f";
const SUPPORT_ID = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

// The database knows an agent session, one professional services ticket and one support ticket.
const db = vi.hoisted(() => ({
  query: vi.fn(async (sql: string, values: unknown[] = []) => {
    const text = String(sql);
    if (text.includes("FROM v_b_users")) {
      return {
        rows: [{ id: "u1", role: "admin", profile: "admin", client_id: null, is_active: true }],
      };
    }
    if (text.includes("SELECT type, category FROM v_b_tickets")) {
      const id = String(values[0]);
      if (id === "7b0c6d6e-5a4b-4c3d-9e8f-0a1b2c3d4e5f")
        return { rows: [{ type: "prestation", category: "" }] };
      return { rows: [{ type: "incident", category: "" }] };
    }
    if (text.includes("FROM v_b_tickets") && text.includes("ticket_number")) {
      return { rows: [] };
    }
    if (text.includes("SELECT id FROM v_b_tickets")) {
      return { rows: [{ id: values[0] }] };
    }
    return { rows: [] };
  }),
}));
vi.mock("../database/db.js", () => ({ pool: { query: db.query, connect: vi.fn() } }));
vi.mock("../services/auth/permissionService.ts", () => ({
  userHasAllPermissions: async () => true,
  userHasAnyPermission: async () => true,
}));

const license = vi.hoisted(() => ({ pro: false }));
vi.mock("../utils/platform/proLicense.js", () => ({
  ensureFreshLicense: async () => {},
  isLicenseCacheValid: () => license.pro,
  getLicensedMspAgentLimit: () => null,
  getLicensePublicSummary: () => ({ license: null }),
}));

const { default: ticketsRouter } = await import("../routes/tickets/tickets.js");

const app = express();
app.use(express.json());
app.use("/api/tickets", ticketsRouter);

const session = {
  Authorization: `Bearer ${jwt.sign({ id: "u1" }, String(process.env.JWT_SECRET), {
    algorithm: "HS256",
    expiresIn: "5m",
  })}`,
};

afterEach(() => {
  license.pro = false;
});

describe("professional services tickets in Community", () => {
  it("refuses every route of a professional services ticket", async () => {
    const calls = [
      request(app).get(`/api/tickets/${SALES_ID}`).set(session),
      request(app).put(`/api/tickets/${SALES_ID}`).set(session).send({ title: "x" }),
      request(app).delete(`/api/tickets/${SALES_ID}`).set(session),
      request(app).post(`/api/tickets/${SALES_ID}/comments`).set(session).send({ content: "x" }),
      request(app).post(`/api/tickets/${SALES_ID}/tags`).set(session).send({ tagId: 1 }),
      request(app).get(`/api/tickets/${SALES_ID}/side-conversations`).set(session),
    ];
    const responses = await Promise.all(calls);
    responses.forEach((res, index) => {
      expect(res.status, `call ${index}`).toBe(403);
      expect(res.body.code, `call ${index}`).toBe("PRO_FEATURE_REQUIRED");
    });
  });

  it("refuses a creation that resolves to a professional services ticket", async () => {
    const res = await request(app)
      .post("/api/tickets")
      .set(session)
      .send({ title: "Install", type: "prestation" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PRO_FEATURE_REQUIRED");
  });

  it("refuses a support form whose kind makes a professional services ticket", async () => {
    const res = await request(app)
      .post("/api/tickets")
      .set(session)
      .send({
        title: "Install",
        supportFormData: { formId: "9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", kind: "prestation" },
      });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PRO_FEATURE_REQUIRED");
    expect(
      db.query.mock.calls.some((call) => String(call[0]).includes("INSERT INTO v_b_tickets")),
    ).toBe(false);
  });

  it("lets a support ticket through the id check", async () => {
    const res = await request(app).get(`/api/tickets/${SUPPORT_ID}`).set(session);
    expect(res.body.code).not.toBe("PRO_FEATURE_REQUIRED");
  });

  it("lets a professional services ticket through in Pro", async () => {
    license.pro = true;
    const res = await request(app).get(`/api/tickets/${SALES_ID}`).set(session);
    expect(res.body.code).not.toBe("PRO_FEATURE_REQUIRED");
  });
});
