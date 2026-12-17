import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import type { Pool, PoolClient } from "pg";

vi.mock("../database/db.js", () => ({
  pool: { query: vi.fn(() => Promise.resolve({ rows: [] })), connect: vi.fn() },
}));

const {
  anonymousSource,
  auditContextMiddleware,
  currentAuditSetting,
  describeAuditRequest,
  runAsAuditTask,
  runWithoutAudit,
  sanitizeAuditPath,
} = await import("../utils/platform/auditContext.ts");
const { instrumentAuditPool } = await import("../database/auditConnection.ts");
const { AUDIT_UNTRACKED_TABLES, auditTriggerCall, planAuditTriggers } =
  await import("../services/schema/ensureAuditLogSchema.ts");
const { auditEntriesToCsv, buildAuditWhere, normalizeRetentionDays, parseAuditFilters } =
  await import("../services/platform/auditLog.ts");
const { ALL_PERMISSION_KEYS } = await import("../config/permissionCatalog.js");

function fakeRequest(overrides: Partial<Request> & Record<string, unknown> = {}): Request {
  return {
    method: "PUT",
    originalUrl: "/api/tickets/42?token=abc",
    id: "req-1",
    ip: "10.0.0.5",
    ...overrides,
  } as unknown as Request;
}

/** Runs fn inside the context the middleware opens for this request. */
function withinRequest<T>(req: Request, fn: () => T): T {
  let result: T | undefined;
  auditContextMiddleware(
    req,
    {} as Response,
    (() => {
      result = fn();
    }) as NextFunction,
  );
  return result as T;
}

describe("audit context", () => {
  it("drops the query string and masks secrets carried in the path", () => {
    expect(sanitizeAuditPath("/api/tickets/42?token=abc")).toBe("/api/tickets/42");
    expect(sanitizeAuditPath("/api/inbound/email/k3Y9sQ2mW8xT4vB7nR1pL6zH")).toBe(
      "/api/inbound/email/:token",
    );
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e";
    expect(sanitizeAuditPath(`/api/users/${uuid}`)).toBe(`/api/users/${uuid}`);
    expect(sanitizeAuditPath("/api/clients/modules/contract-module-options")).toBe(
      "/api/clients/modules/contract-module-options",
    );
  });

  it("names the origin of requests made without a session", () => {
    expect(anonymousSource("/api/inbound/whatsapp/x")).toBe("webhook");
    expect(anonymousSource("/api/public/support-forms/1")).toBe("public");
    expect(anonymousSource("/rmm/heartbeat")).toBe("rmm_agent");
    expect(anonymousSource("/api/auth/login")).toBe("auth");
    expect(anonymousSource("/api/other")).toBe("anonymous");
  });

  it("describes the agent, the portal user and the impersonator behind a request", () => {
    const agent = describeAuditRequest(
      fakeRequest({ user: { id: "u-1", email: "a@msp.test", role: "Admin" } }),
    );
    expect(agent).toMatchObject({
      src: "user",
      u: "u-1",
      e: "a@msp.test",
      r: "admin",
      rid: "req-1",
      m: "PUT",
      p: "/api/tickets/42",
      ip: "10.0.0.5",
    });
    const portal = describeAuditRequest(
      fakeRequest({
        user: { id: "c-1", role: "client", impersonated_by: "u-1", impersonated_by_email: "a@x" },
      }),
    );
    expect(portal).toMatchObject({ src: "portal", u: "c-1", imp: "u-1", impe: "a@x" });
    const checkmk = describeAuditRequest(
      fakeRequest({ user: { id: "0", role: "system", username: "system-checkmk" } }),
    );
    expect(checkmk).toMatchObject({ src: "system", task: "system-checkmk" });
    expect(checkmk.u).toBeUndefined();
    const webhook = describeAuditRequest(fakeRequest({ originalUrl: "/api/inbound/x" }));
    expect(webhook).toMatchObject({ src: "webhook" });
    expect(webhook.u).toBeUndefined();
  });

  it("sets the context for writes only, and lets migrations and tasks override it", () => {
    expect(currentAuditSetting()).toBe("");
    const write = withinRequest(fakeRequest({ user: { id: "u-1" } }), currentAuditSetting);
    expect(JSON.parse(write)).toMatchObject({ src: "user", u: "u-1", m: "PUT" });
    expect(withinRequest(fakeRequest({ method: "GET" }), currentAuditSetting)).toBe("");
    expect(runWithoutAudit(currentAuditSetting)).toBe("off");
    expect(JSON.parse(runAsAuditTask("Mail collector", currentAuditSetting))).toEqual({
      src: "system",
      task: "Mail collector",
    });
  });

  it("reads req.user when the connection is handed out, not when the request starts", () => {
    const req = fakeRequest();
    const setting = withinRequest(req, () => {
      (req as unknown as { user: unknown }).user = { id: "late" };
      return currentAuditSetting();
    });
    expect(JSON.parse(setting).u).toBe("late");
  });
});

describe("audit pool instrumentation", () => {
  function fakePool() {
    const queries: unknown[][] = [];
    const release = vi.fn();
    const client = {
      query: vi.fn(async (...args: unknown[]) => {
        queries.push(args);
        return { rows: [] };
      }),
      release,
    };
    const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
    return { pool: instrumentAuditPool(pool), client, queries, release };
  }

  it("sends the context only when it differs from the connection's", async () => {
    const { pool, queries } = fakePool();
    await pool.connect();
    expect(queries).toHaveLength(0);
    await withinRequest(fakeRequest({ user: { id: "u-1" } }), () => pool.connect());
    expect(queries).toHaveLength(1);
    expect(queries[0]?.[0]).toContain("set_config");
    expect((queries[0]?.[1] as string[])[0]).toBe("veritas.audit");
    await withinRequest(fakeRequest({ user: { id: "u-1" } }), () => pool.connect());
    expect(queries).toHaveLength(1);
    await pool.connect();
    expect(queries).toHaveLength(2);
    expect((queries[1]?.[1] as string[])[1]).toBe("");
  });

  it("supports the callback form used by pool.query()", async () => {
    const { pool, client } = fakePool();
    const got = await new Promise<PoolClient | undefined>((resolve) => {
      (pool.connect as unknown as (cb: (err: unknown, c?: PoolClient) => void) => void)((_err, c) =>
        resolve(c),
      );
    });
    expect(got).toBe(client);
  });

  it("drops the connection when the context cannot be set", async () => {
    const { pool, client, release } = fakePool();
    client.query.mockRejectedValueOnce(new Error("boom"));
    await expect(runWithoutAudit(() => pool.connect())).rejects.toThrow("boom");
    expect(release).toHaveBeenCalledWith(expect.any(Error));
  });
});

describe("audit triggers plan", () => {
  const columns = new Map<string, string[]>([
    ["v_b_tickets", ["id", "title", "client_id", "status"]],
    ["v_b_clients", ["id", "name"]],
    ["v_b_supervision_alerts", ["id", "title", "client_id"]],
    ["v_b_team_members", ["team_id", "user_id"]],
    ["v_b_clients_m_servers", ["id", "name", "client_id", "data"]],
    ["v_b_contacts", ["id", "nom", "prenom", "email"]],
    ["v_b_audit_log", ["id"]],
    ["v_b_ticket_activity", ["id"]],
    ["document_history", ["id", "name"]],
  ]);
  const keys = new Map<string, string[]>([["v_b_team_members", ["team_id", "user_id"]]]);
  const plans = planAuditTriggers(columns, keys);
  const byTable = new Map(plans.map((plan) => [plan.table, plan]));

  it("traces business tables only", () => {
    expect([...byTable.keys()]).toEqual([
      "v_b_clients",
      "v_b_clients_m_servers",
      "v_b_contacts",
      "v_b_supervision_alerts",
      "v_b_team_members",
      "v_b_tickets",
    ]);
    expect(AUDIT_UNTRACKED_TABLES.has("v_b_audit_log")).toBe(true);
  });

  it("finds the key, the label and the company of each row", () => {
    expect(byTable.get("v_b_tickets")).toMatchObject({
      policy: "all",
      primaryKey: ["id"],
      labelColumns: ["title"],
      clientColumn: "client_id",
    });
    expect(byTable.get("v_b_clients")?.clientColumn).toBe("id");
    expect(byTable.get("v_b_contacts")?.labelColumns).toEqual(["prenom+nom", "email"]);
    expect(byTable.get("v_b_team_members")?.primaryKey).toEqual(["team_id", "user_id"]);
    expect(byTable.get("v_b_supervision_alerts")?.policy).toBe("user");
    // Synced all day by Proxmox / Hyper-V: only the changes people make.
    expect(byTable.get("v_b_clients_m_servers")?.policy).toBe("request");
  });

  it("writes the trigger call as PostgreSQL prints it back", () => {
    expect(auditTriggerCall(byTable.get("v_b_team_members")!)).toBe(
      "veritas_audit_row_change('all', 'team_id,user_id', '', '')",
    );
  });
});

describe("audit log queries", () => {
  it("keeps known filters only", () => {
    const filters = parseAuditFilters({
      from: "2026-12-01",
      to: "not a date",
      origin: "nope",
      table: "v_b_tickets; DROP",
      operation: "update",
      q: "  imprimante ",
      actor: ["u-1", "u-2"],
    });
    expect(filters).toEqual({
      from: "2026-12-01T00:00:00.000Z",
      operation: "UPDATE",
      q: "imprimante",
      actor: "u-1",
    });
  });

  it("builds a parameterised WHERE clause, LIKE wildcards escaped", () => {
    const { where, params } = buildAuditWhere({
      origin: "external",
      table: "v_b_tickets",
      q: "50%_off",
    });
    expect(where).toContain("l.source = ANY($1)");
    expect(where).toContain("l.table_name = $2");
    expect(where).toContain("l.changes::text ILIKE $3");
    expect(params[0]).toContain("webhook");
    expect(params[2]).toBe("%50\\%\\_off%");
    expect(buildAuditWhere({}).where).toBe("");
  });

  it("accepts the offered retentions only", () => {
    expect(normalizeRetentionDays(365)).toBe(365);
    expect(normalizeRetentionDays("0")).toBe(0);
    expect(normalizeRetentionDays(12)).toBeNull();
  });

  it("exports CSV for spreadsheets, formulas neutralised", () => {
    const csv = auditEntriesToCsv([
      {
        id: "1",
        occurredAt: "2026-12-17T10:00:00.000Z",
        operation: "UPDATE",
        table: "v_b_tickets",
        rowId: "42",
        rowLabel: '=HYPERLINK("x")',
        clientId: "7",
        clientName: "ACME; Inc",
        source: "user",
        task: null,
        actor: { id: "u-1", email: "a@msp.test", name: "Alice", role: "admin" },
        impersonator: null,
        method: "PUT",
        path: "/api/tickets/42",
        ip: "10.0.0.5",
        requestId: "req-1",
        changes: { status: ["open", "closed"] },
      },
    ]);
    expect(csv.startsWith("﻿date;operation")).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"ACME; Inc"`);
    expect(csv).toContain("status: open → closed");
  });

  it("guards the page with its own permission", () => {
    expect(ALL_PERMISSION_KEYS).toContain("admin_panel.audit_log");
  });
});
