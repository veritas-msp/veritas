import express from "express";
import request from "supertest";
import { generateSecret, generateSync } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  accounts: [] as Row[],
  queries: [] as { sql: string; params: unknown[] }[],
}));
vi.mock("../database/db.js", () => ({
  pool: {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      db.queries.push({ sql, params });
      if (/FROM v_b_users WHERE LOWER\(TRIM\(email\)\)/.test(sql)) {
        const email = String(params[0]).trim().toLowerCase();
        return { rows: db.accounts.filter((a) => a.email === email), rowCount: 1 };
      }
      if (/FROM v_b_users WHERE id = \$1/.test(sql)) {
        return { rows: db.accounts.filter((a) => a.id === params[0]), rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }),
  },
}));

// Hachage factice : le test porte sur la date de connexion, pas sur bcrypt.
vi.mock("bcrypt", () => ({
  default: {
    hash: async (password: string) => `hash:${password}`,
    compare: async (password: string, hash: string) => hash === `hash:${password}`,
  },
}));

const { default: authRoutes } = await import("../routes/auth/auth.js");

const app = express();
app.use(express.json());
app.use("/auth", authRoutes);

const PASSWORD = "Correct-horse-battery-1";
const HASH = `hash:${PASSWORD}`;
const account = (extra: Row): Row => ({
  username: null,
  password: HASH,
  role: "utilisateur",
  profile: "Technicien",
  client_id: null,
  contact_id: null,
  is_active: true,
  mfa_enabled: false,
  mfa_secret: null,
  password_pending: false,
  ...extra,
});
const lastLoginWrites = () =>
  db.queries.filter((q) => q.sql.includes("last_login_at = NOW()")).map((q) => q.params[0]);

beforeEach(() => {
  db.accounts = [];
  db.queries = [];
});

describe("date de dernière connexion", () => {
  it("is recorded when an agent signs in, not after a wrong password", async () => {
    db.accounts.push(account({ id: "agent-1", email: "agent@msp.test" }));

    const refused = await request(app)
      .post("/auth/login")
      .send({ email: "agent@msp.test", password: "wrong-password-1" });
    expect(refused.status).toBe(401);
    expect(lastLoginWrites()).toEqual([]);

    const res = await request(app)
      .post("/auth/login")
      .send({ email: "Agent@msp.test", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(lastLoginWrites()).toEqual(["agent-1"]);
  });

  it("is recorded for a client portal contact too", async () => {
    db.accounts.push(
      account({ id: "contact-1", email: "contact@client.test", role: "client", client_id: 7 }),
    );
    const res = await request(app)
      .post("/auth/login")
      .send({ email: "contact@client.test", password: PASSWORD, portal: "client" });
    expect(res.status).toBe(200);
    expect(lastLoginWrites()).toEqual(["contact-1"]);
  });

  it("waits for the MFA code before recording the sign-in", async () => {
    const secret = generateSecret();
    db.accounts.push(
      account({ id: "agent-2", email: "mfa@msp.test", mfa_enabled: true, mfa_secret: secret }),
    );

    const first = await request(app)
      .post("/auth/login")
      .send({ email: "mfa@msp.test", password: PASSWORD });
    expect(first.status).toBe(200);
    expect(first.body.mfaRequired).toBe(true);
    expect(lastLoginWrites()).toEqual([]);

    const second = await request(app)
      .post("/auth/mfa/login")
      .send({ mfaToken: first.body.mfaToken, code: generateSync({ secret }) });
    expect(second.status).toBe(200);
    expect(lastLoginWrites()).toEqual(["agent-2"]);
  });
});
