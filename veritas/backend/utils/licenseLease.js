import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  LICENSE_LEASE_ALG,
  LICENSE_LEASE_ISSUER,
  LICENSE_LEASE_PUBLIC_KEYS,
  LICENSE_LEASE_VERSION,
} from "../constants/licenseTrust.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEASE_FILE_PATH = path.join(__dirname, "..", "uploads", ".license-lease");
const SNAPSHOT_FILE_PATH = path.join(__dirname, "..", "uploads", ".license-snapshot");
const INSTANCE_ID_PATH = path.join(__dirname, "..", "uploads", ".instance-id");
const LEGACY_LEASE_VERSION = 1;
const PUBLIC_KEYS = LICENSE_LEASE_PUBLIC_KEYS.map((pem) => crypto.createPublicKey(pem));
const LICENSE_KEY_RE = /^VRT-PRO-(?:[A-F0-9]{4}-){3}[A-F0-9]{4}$/;

function normalizeLicenseKey(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function isValidLicenseKeyFormat(key) {
  return LICENSE_KEY_RE.test(normalizeLicenseKey(key));
}

function getLeaseSecret() {
  const candidates = [
    process.env.VERITAS_LICENSE_LEASE_SECRET,
    process.env.BILLING_LICENSE_LEASE_SECRET,
    process.env.VERITAS_BILLING_LICENSE_SECRET,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim().replace(/^["']|["']$/g, "");
    if (trimmed) return trimmed;
  }
  return "";
}

export function getLeaseSecretDiagnostics() {
  const keys = [
    "VERITAS_LICENSE_LEASE_SECRET",
    "BILLING_LICENSE_LEASE_SECRET",
    "VERITAS_BILLING_LICENSE_SECRET",
  ];
  const present = {};
  const lengths = {};
  for (const key of keys) {
    const raw = process.env[key];
    const trimmed = typeof raw === "string" ? raw.trim().replace(/^["']|["']$/g, "") : "";
    present[key] = trimmed.length > 0;
    lengths[key] = trimmed.length;
  }
  return {
    // Signed (v2) leases need no secret; these only matter for v1 leases.
    configured: true,
    legacySecretConfigured: Boolean(getLeaseSecret()),
    present,
    lengths,
  };
}

function fromB64url(input) {
  const padded = String(input).replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, "base64").toString("utf8");
}

function signPayload(payloadB64) {
  const secret = getLeaseSecret();
  if (!secret) return null;
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

/** Always true: v2 leases are checked with the pinned public key. */
export function isLeaseVerifyConfigured() {
  return true;
}

function verifyEd25519(payloadB64, sig) {
  let signature;
  try {
    signature = Buffer.from(sig, "base64url");
  } catch {
    return false;
  }
  const data = Buffer.from(payloadB64);
  return PUBLIC_KEYS.some((key) => {
    try {
      return crypto.verify(null, data, key, signature);
    } catch {
      return false;
    }
  });
}

/**
 * Check a lease from the license server.
 *   v2: Ed25519 signature against the pinned public key; bound to this instance when the
 *       lease names one.
 *   v1: legacy HMAC, only when a legacy secret is configured.
 * @param {string} token
 * @param {{ expectedKey?: string, ignoreInstance?: boolean }} [options]
 * @returns {object|null} payload, or null when the lease must not be trusted
 */
export function verifyLicenseLease(token, { expectedKey, ignoreInstance = false } = {}) {
  if (!token || typeof token !== "string") return null;
  const parts = token.trim().split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;

  let payload;
  try {
    payload = JSON.parse(fromB64url(payloadB64));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object") return null;

  if (payload.v === LICENSE_LEASE_VERSION) {
    if (payload.alg !== LICENSE_LEASE_ALG || payload.iss !== LICENSE_LEASE_ISSUER) return null;
    if (!verifyEd25519(payloadB64, sig)) return null;
    if (payload.instanceId && !ignoreInstance && payload.instanceId !== getOrCreateInstanceId()) {
      return null;
    }
  } else if (payload.v === LEGACY_LEASE_VERSION) {
    const expectedSig = signPayload(payloadB64);
    if (!expectedSig || expectedSig.length !== sig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(sig))) return null;
    if (payload.iss !== "veritas-billing") return null;
  } else {
    return null;
  }

  if (!isValidLicenseKeyFormat(payload.licenseKey)) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp <= nowSec) return null;
  if (!Number.isFinite(payload.iat) || payload.iat > nowSec + 300) return null;

  const key = normalizeLicenseKey(payload.licenseKey);
  if (expectedKey) {
    const want = normalizeLicenseKey(expectedKey);
    if (want && want !== key) return null;
  }
  return { ...payload, licenseKey: key };
}

export function extractLeaseTokenFromDocument(raw) {
  if (raw == null) return "";
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.includes(".") && !trimmed.startsWith("{")) return trimmed;
    try {
      return extractLeaseTokenFromDocument(JSON.parse(trimmed));
    } catch {
      return "";
    }
  }
  if (typeof raw === "object") {
    if (typeof raw.lease === "string") return raw.lease.trim();
    if (typeof raw.token === "string") return raw.token.trim();
    if (raw.document) return extractLeaseTokenFromDocument(raw.document);
  }
  return "";
}

export function readStoredLeaseToken() {
  try {
    if (!fs.existsSync(LEASE_FILE_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(LEASE_FILE_PATH, "utf8"));
    return typeof raw?.token === "string" ? raw.token : null;
  } catch {
    return null;
  }
}

/** Full lease file record (token + licenseKey + dates), or null. */
export function readStoredLeaseRecord() {
  try {
    if (!fs.existsSync(LEASE_FILE_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(LEASE_FILE_PATH, "utf8"));
    if (!raw || typeof raw !== "object") return null;
    return raw;
  } catch {
    return null;
  }
}

/**
 * Restore VERITAS_LICENSE_KEY from the persisted lease file (Docker uploads volume).
 * Needed because activation writes the key to an ephemeral container .env.
 * @returns {{ key: string, hydrated: boolean } | null}
 */
export function hydrateLicenseKeyFromStoredLease() {
  const existing = normalizeLicenseKey(process.env.VERITAS_LICENSE_KEY || "");
  if (existing) return { key: existing, hydrated: false };

  const record = readStoredLeaseRecord();
  if (!record) return null;

  let key = normalizeLicenseKey(record.licenseKey || "");
  if (!key && typeof record.token === "string") {
    const payload = verifyLicenseLease(record.token);
    key = payload?.licenseKey ? normalizeLicenseKey(payload.licenseKey) : "";
  }
  if (!key || !isValidLicenseKeyFormat(key)) return null;

  process.env.VERITAS_LICENSE_KEY = key;
  if (!process.env.VERITAS_EDITION) {
    process.env.VERITAS_EDITION = "pro";
  }
  return { key, hydrated: true };
}

export function storeLicenseLease(token) {
  if (!token || typeof token !== "string") return false;
  const payload = verifyLicenseLease(token);
  if (!payload) return false;
  fs.mkdirSync(path.dirname(LEASE_FILE_PATH), { recursive: true });
  fs.writeFileSync(
    LEASE_FILE_PATH,
    JSON.stringify(
      {
        token,
        licenseKey: payload.licenseKey,
        expiresAt: new Date(payload.exp * 1000).toISOString(),
        savedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    "utf8",
  );
  return true;
}

export function clearStoredLicenseLease() {
  try {
    if (fs.existsSync(LEASE_FILE_PATH)) fs.unlinkSync(LEASE_FILE_PATH);
  } catch {
    /* ignore */
  }
  clearLicenseSnapshot();
}

/** Last successful billing payload (client, status, agents, expiration). */
export function readLicenseSnapshot() {
  try {
    if (!fs.existsSync(SNAPSHOT_FILE_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_FILE_PATH, "utf8"));
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

export function storeLicenseSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return false;
  try {
    fs.mkdirSync(path.dirname(SNAPSHOT_FILE_PATH), { recursive: true });
    fs.writeFileSync(
      SNAPSHOT_FILE_PATH,
      JSON.stringify({ ...snapshot, savedAt: new Date().toISOString() }, null, 2),
      "utf8",
    );
    return true;
  } catch {
    return false;
  }
}

export function clearLicenseSnapshot() {
  try {
    if (fs.existsSync(SNAPSHOT_FILE_PATH)) fs.unlinkSync(SNAPSHOT_FILE_PATH);
  } catch {
    /* ignore */
  }
}

/** Stable id sent with each billing check-in so the server can tell instances apart. */
export function getOrCreateInstanceId() {
  try {
    if (fs.existsSync(INSTANCE_ID_PATH)) {
      const existing = fs.readFileSync(INSTANCE_ID_PATH, "utf8").trim();
      if (existing) return existing;
    }
  } catch {
    /* regenerate */
  }
  const id = crypto.randomUUID();
  try {
    fs.mkdirSync(path.dirname(INSTANCE_ID_PATH), { recursive: true });
    fs.writeFileSync(INSTANCE_ID_PATH, `${id}\n`, "utf8");
  } catch {
    /* still return the id for this process */
  }
  return id;
}

/**
 * Apply stored (or provided) lease for offline Pro access.
 * @returns {null | { payload, expiresAt }}
 */
export function resolveOfflineLease({ expectedKey, token } = {}) {
  const candidate = token || readStoredLeaseToken();
  if (!candidate) return null;
  const payload = verifyLicenseLease(candidate, { expectedKey });
  if (!payload) return null;
  return {
    payload,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}
