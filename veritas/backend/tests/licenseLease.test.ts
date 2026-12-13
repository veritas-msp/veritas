import crypto from "crypto";
import fs from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A throwaway key pair stands in for the billing key pinned in licenseTrust.js.
const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const PUBLIC_PEM = publicKey.export({ type: "spki", format: "pem" }).toString();

vi.mock("../constants/licenseTrust.js", () => ({
  VERITAS_BILLING_ORIGIN: "https://billing.example.test",
  LICENSE_LEASE_PUBLIC_KEYS: [PUBLIC_PEM],
  LICENSE_LEASE_VERSION: 2,
  LICENSE_LEASE_ALG: "ed25519",
  LICENSE_LEASE_ISSUER: "veritas-billing",
}));

const KEY = "VRT-PRO-AAAA-BBBB-CCCC-DDDD";

function sign(payload: Record<string, unknown>, key = privateKey) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.sign(null, Buffer.from(body), key).toString("base64url");
  return `${body}.${sig}`;
}

function lease(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    v: 2,
    alg: "ed25519",
    iss: "veritas-billing",
    licenseKey: KEY,
    instanceId: null,
    status: "active",
    agentCount: 25,
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
}

let verifyLicenseLease: typeof import("../utils/platform/licenseLease.js").verifyLicenseLease;
let instanceId: string;

beforeAll(async () => {
  const mod = await import("../utils/platform/licenseLease.js");
  verifyLicenseLease = mod.verifyLicenseLease;
  instanceId = mod.getOrCreateInstanceId();
});

type LeasePayload = { licenseKey?: string; agentCount?: number };

describe("verifyLicenseLease (signed v2)", () => {
  it("accepts a lease signed with the pinned key, without any secret configured", () => {
    delete process.env.VERITAS_LICENSE_LEASE_SECRET;
    delete process.env.VERITAS_BILLING_LICENSE_SECRET;
    const payload = verifyLicenseLease(sign(lease()), { expectedKey: KEY }) as LeasePayload | null;
    expect(payload?.licenseKey).toBe(KEY);
    expect(payload?.agentCount).toBe(25);
  });

  it("rejects a lease signed by another key", () => {
    const other = crypto.generateKeyPairSync("ed25519").privateKey;
    expect(verifyLicenseLease(sign(lease(), other))).toBeNull();
  });

  it("rejects a lease whose payload was changed after signing", () => {
    const [, sig] = sign(lease()).split(".");
    const forged = Buffer.from(JSON.stringify(lease({ agentCount: 9999 }))).toString("base64url");
    expect(verifyLicenseLease(`${forged}.${sig}`)).toBeNull();
  });

  it("rejects an expired lease and a lease for another key", () => {
    expect(verifyLicenseLease(sign(lease({ exp: Math.floor(Date.now() / 1000) - 10 })))).toBeNull();
    expect(
      verifyLicenseLease(sign(lease()), { expectedKey: "VRT-PRO-0000-0000-0000-0000" }),
    ).toBeNull();
  });

  it("only accepts a lease bound to this instance on this instance", () => {
    expect(verifyLicenseLease(sign(lease({ instanceId })))).not.toBeNull();
    expect(verifyLicenseLease(sign(lease({ instanceId: "someone-else" })))).toBeNull();
  });
});

describe("verifyLicenseLease (legacy v1 HMAC)", () => {
  it("is only accepted when the legacy secret is configured", () => {
    const now = Math.floor(Date.now() / 1000);
    const body = Buffer.from(
      JSON.stringify({ v: 1, iss: "veritas-billing", licenseKey: KEY, iat: now, exp: now + 60 }),
    ).toString("base64url");
    const token = `${body}.${crypto.createHmac("sha256", "legacy").update(body).digest("base64url")}`;
    delete process.env.VERITAS_LICENSE_LEASE_SECRET;
    expect(verifyLicenseLease(token)).toBeNull();
    process.env.VERITAS_LICENSE_LEASE_SECRET = "legacy";
    expect((verifyLicenseLease(token) as LeasePayload | null)?.licenseKey).toBe(KEY);
    delete process.env.VERITAS_LICENSE_LEASE_SECRET;
  });
});

// getOrCreateInstanceId writes uploads/.instance-id; keep the dev checkout as it was.
const idFile = path.resolve(__dirname, "../uploads/.instance-id");
const hadIdFile = fs.existsSync(idFile);
afterAll(() => {
  if (!hadIdFile && fs.existsSync(idFile)) fs.unlinkSync(idFile);
});
