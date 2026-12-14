import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { generateSecret, generateSync } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const accounts = vi.hoisted(() => new Map<string, Row>());
vi.mock("../database/db.js", () => ({
  pool: {
    query: vi.fn(async (_sql: string, params: unknown[]) => {
      const row = accounts.get(String(params[0]));
      return { rows: row ? [row] : [] };
    }),
  },
}));

const { default: verifyJWT, invalidateSessionState } = await import("../middleware/auth.js");
const { createFailureLimiter } = await import("../middleware/rateLimit.js");
const { verifyTotp, sealMfaSecret, openMfaSecret, isSealedMfaSecret } =
  await import("../utils/auth/mfa.js");

const SECRET = String(process.env.JWT_SECRET || "veritas-dev-insecure-jwt-secret");
const sign = (payload: object) =>
  jwt.sign(payload, SECRET, { algorithm: "HS256", expiresIn: "5m" });

const app = express();
app.get("/me", verifyJWT, (req, res) => res.json((req as unknown as { user: unknown }).user));

const now = () => Math.floor(Date.now() / 1000);
const active = (extra: Row = {}): Row => ({
  role: "utilisateur",
  profile: "Technicien",
  client_id: null,
  is_active: true,
  sessions_valid_after: null,
  ...extra,
});

beforeEach(() => {
  accounts.clear();
  invalidateSessionState();
});

describe("session checked against the account", () => {
  it("accepts an active account and takes role and profile from the database", async () => {
    accounts.set("u1", active({ profile: "Lecture seule" }));
    const res = await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${sign({ id: "u1", role: "admin", profile: "Super Admin" })}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("utilisateur");
    expect(res.body.profile).toBe("Lecture seule");
  });

  it("refuses a disabled or deleted account", async () => {
    accounts.set("u1", active({ is_active: false }));
    const token = sign({ id: "u1", role: "utilisateur" });
    expect((await request(app).get("/me").set("Authorization", `Bearer ${token}`)).status).toBe(
      401,
    );
    const ghost = sign({ id: "u2", role: "utilisateur" });
    expect((await request(app).get("/me").set("Authorization", `Bearer ${ghost}`)).status).toBe(
      401,
    );
  });

  it("refuses a session opened before a password change", async () => {
    accounts.set("u1", active({ sessions_valid_after: new Date().toISOString() }));
    const token = sign({ id: "u1", role: "utilisateur", auth_time: now() - 3600 });
    const res = await request(app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("ends an impersonation when the agent behind it is disabled", async () => {
    accounts.set("c1", active({ role: "client", client_id: "k1" }));
    accounts.set("a1", active({ is_active: false }));
    const token = sign({
      id: "c1",
      role: "client",
      purpose: "client_impersonation",
      impersonated_by: "a1",
    });
    const res = await request(app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("still refuses MFA and password-reset tokens", async () => {
    accounts.set("u1", active());
    for (const purpose of ["mfa", "password_reset", "portal_invite"]) {
      const token = sign({ id: "u1", purpose });
      expect((await request(app).get("/me").set("Authorization", `Bearer ${token}`)).status).toBe(
        401,
      );
    }
  });
});

describe("failures counted per account", () => {
  it("blocks one account whatever the client address, and not the others", () => {
    const limiter = createFailureLimiter({ name: "test-account", max: 3, windowMs: 60_000 });
    const fromIp = (ip: string) => ({ ip }) as never;
    limiter.fail(fromIp("1.1.1.1"), "Victim@example.com");
    limiter.fail(fromIp("2.2.2.2"), "victim@example.com");
    limiter.fail(fromIp("3.3.3.3"), "victim@example.com");
    expect(limiter.isBlocked(fromIp("4.4.4.4"), "victim@example.com")).toBeGreaterThan(0);
    expect(limiter.isBlocked(fromIp("4.4.4.4"), "other@example.com")).toBe(0);
    limiter.reset(fromIp("4.4.4.4"), "victim@example.com");
    expect(limiter.isBlocked(fromIp("4.4.4.4"), "victim@example.com")).toBe(0);
  });
});

describe("TOTP codes", () => {
  it("accepts a code once and refuses it when replayed", () => {
    const secret = generateSecret();
    const code = generateSync({ secret });
    expect(verifyTotp(code, secret)).toBe(true);
    expect(verifyTotp(code, secret)).toBe(false);
  });

  it("encrypts the secret at rest and still accepts legacy plain secrets", () => {
    const previous = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = "test-encryption-key";
    try {
      const secret = generateSecret();
      const stored = sealMfaSecret(secret);
      expect(isSealedMfaSecret(stored)).toBe(true);
      expect(stored).not.toContain(secret);
      expect(openMfaSecret(stored)).toBe(secret);
      expect(verifyTotp(generateSync({ secret }), stored)).toBe(true);
      expect(openMfaSecret(secret)).toBe(secret);
    } finally {
      if (previous === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = previous;
    }
  });

  it("refuses malformed codes", () => {
    const secret = generateSecret();
    expect(verifyTotp("12345", secret)).toBe(false);
    expect(verifyTotp("abcdef", secret)).toBe(false);
  });
});
