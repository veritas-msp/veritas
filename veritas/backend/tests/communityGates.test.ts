import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every query is recorded; a test sets what the database answers.
const db = vi.hoisted(() => ({
  query: vi.fn(async (_sql: string, _values?: unknown[]) => ({ rows: [] as unknown[] })),
}));
vi.mock("../database/db.js", () => ({ pool: { query: db.query } }));

// The edition comes from the license: Community unless a test switches to Pro.
const license = vi.hoisted(() => ({ pro: false }));
vi.mock("../utils/platform/proLicense.js", () => ({
  ensureFreshLicense: async () => {},
  isLicenseCacheValid: () => license.pro,
  getLicensedMspAgentLimit: () => null,
  getLicensePublicSummary: () => ({ license: null }),
  refreshLicenseIfOlderThan: async () => {},
}));

const { requireProForClientInfra } = await import("../middleware/clientInfraRoutes.js");
const { seatJoinedByAccountChange } = await import("../utils/platform/communityLimits.js");
const { getTicketCreditStatus, handleTicketStatusCreditChange } =
  await import("../services/tickets/supportCredits.js");
const { ensureTicketSlaInfoStored, maybeRecordTakeoverSla, persistTicketSlaInfoIfMissing } =
  await import("../utils/tickets/ticketSla.js");
const { countTickets } = await import("../services/tickets/ticketPagedListService.js");

const sqlOf = (call: unknown) => String((call as unknown[] | undefined)?.[0] ?? "");

beforeEach(() => {
  db.query.mockClear();
  db.query.mockImplementation(async () => ({ rows: [] }));
});
afterEach(() => {
  license.pro = false;
});

describe("company infra routes", () => {
  const app = express();
  app.use("/api/clients", requireProForClientInfra, (_req, res) => {
    res.json({ ok: true });
  });

  it("refuses the Pro sub-routes in Community, whatever the case of the path", async () => {
    for (const path of [
      "/api/clients/42/modules",
      "/api/clients/42/Modules",
      "/api/clients/42/ANTIVIRUS",
      "/api/clients/42/Custom-Equipment/7",
      "/api/clients/42/o365",
      "/api/clients/42/O365",
      "/api/clients/EQUIPMENT-COUNTS",
    ]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.code, path).toBe("PRO_FEATURE_REQUIRED");
    }
  });

  it("keeps the company journal and the Community sub-routes open", async () => {
    for (const path of [
      "/api/clients/42/logs",
      "/api/clients/42/LOGS",
      "/api/clients/42/ssl-certificates",
      "/api/clients/42/licences",
    ]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(200);
    }
  });

  it("opens everything in Pro", async () => {
    license.pro = true;
    const res = await request(app).get("/api/clients/42/Modules");
    expect(res.status).toBe(200);
  });
});

describe("seat taken by an account change", () => {
  it("counts a reactivation in the seat of the account's role", () => {
    expect(
      seatJoinedByAccountChange({ role: "utilisateur", isActive: false, nextIsActive: true }),
    ).toBe("agent");
    expect(seatJoinedByAccountChange({ role: "client", isActive: false, nextIsActive: true })).toBe(
      "client",
    );
  });

  it("counts a portal account turned into an internal account as a user", () => {
    expect(
      seatJoinedByAccountChange({
        role: "client",
        isActive: true,
        nextRole: "admin",
        nextIsActive: true,
      }),
    ).toBe("agent");
  });

  it("takes no seat for a change inside the same count or on an inactive account", () => {
    expect(
      seatJoinedByAccountChange({
        role: "utilisateur",
        isActive: true,
        nextRole: "admin",
        nextIsActive: true,
      }),
    ).toBeNull();
    expect(
      seatJoinedByAccountChange({
        role: "client",
        isActive: false,
        nextRole: "admin",
        nextIsActive: false,
      }),
    ).toBeNull();
    expect(
      seatJoinedByAccountChange({ role: "admin", isActive: true, nextIsActive: false }),
    ).toBeNull();
  });
});

describe("support credits", () => {
  it("are neither read nor used in Community", async () => {
    expect(await getTicketCreditStatus({ id: "t1", client_id: 7, type: "incident" })).toBeNull();
    expect(
      await handleTicketStatusCreditChange({
        ticketId: "t1",
        oldStatus: "in_progress",
        newStatus: "resolved",
        userId: "u1",
        consumeSupportCredit: true,
      }),
    ).toEqual({});
    expect(db.query).not.toHaveBeenCalled();
  });
});

describe("SLA storage", () => {
  it("computes and stores nothing in Community", async () => {
    await ensureTicketSlaInfoStored("t1");
    await maybeRecordTakeoverSla("t1", "new", "in_progress");
    await persistTicketSlaInfoIfMissing("t1", { enabled: true });
    expect(db.query).not.toHaveBeenCalled();
  });

  it("stores the SLA in Pro", async () => {
    license.pro = true;
    await persistTicketSlaInfoIfMissing("t1", { enabled: true });
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(sqlOf(db.query.mock.calls[0])).toContain("UPDATE v_b_tickets");
  });
});

describe("professional services ticket counts", () => {
  it("count none in Community", async () => {
    await countTickets(db, { ticketFamily: "sales" }, { isCommunity: true });
    expect(sqlOf(db.query.mock.calls[0])).toMatch(/\bFALSE\b/);
  });

  it("count the professional services tickets in Pro", async () => {
    await countTickets(db, { ticketFamily: "sales" }, { isCommunity: false });
    expect(sqlOf(db.query.mock.calls[0])).not.toMatch(/\bFALSE\b/);
    expect(sqlOf(db.query.mock.calls[0])).toContain("prestation");
  });
});
