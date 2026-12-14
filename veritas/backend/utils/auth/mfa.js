import { generateSecret, generateURI, verifySync } from "otplib";
import QRCode from "qrcode";
import crypto from "crypto";
import { encrypt, decrypt } from "./encryption.js";
const SEALED_PREFIX = "enc:v1:";
/** True when the stored MFA secret is encrypted at rest. */
export function isSealedMfaSecret(stored) {
  return typeof stored === "string" && stored.startsWith(SEALED_PREFIX);
}
/**
 * Encrypts an MFA secret for storage (a database dump alone no longer gives the codes).
 * Without ENCRYPTION_KEY (development) the key would change at each restart: kept as is.
 */
export function sealMfaSecret(secret) {
  if (!secret) return secret;
  if (!String(process.env.ENCRYPTION_KEY || "").trim()) return secret;
  const sealed = encrypt(String(secret));
  return `${SEALED_PREFIX}${sealed.iv}:${sealed.authTag}:${sealed.encrypted}`;
}
/** Plain MFA secret from its stored form (encrypted or legacy plain text); null if unreadable. */
export function openMfaSecret(stored) {
  if (!stored) return null;
  if (!isSealedMfaSecret(stored)) return String(stored);
  const [iv, authTag, encrypted] = stored.slice(SEALED_PREFIX.length).split(":");
  try {
    return decrypt(encrypted, iv, authTag);
  } catch {
    console.error("[mfa] Unable to decrypt an MFA secret (ENCRYPTION_KEY changed?)");
    return null;
  }
}
export function generateMfaSecret() {
  return generateSecret();
}
export function buildOtpAuthUrl(email, secret) {
  return generateURI({
    issuer: "Veritas",
    label: email,
    secret,
  });
}
export async function generateQrDataUrl(otpauthUrl) {
  return QRCode.toDataURL(otpauthUrl);
}
/**
 * Last time step accepted per secret: a code seen once (shoulder-surfed, phished, replayed
 * from a proxy log) is refused if presented again, even within its validity window.
 */
const lastAcceptedStep = new Map();
const REPLAY_MEMORY_MS = 5 * 60_000;
function secretKey(secret) {
  return crypto.createHash("sha256").update(String(secret)).digest("hex");
}
function pruneReplayMemory(now) {
  for (const [key, entry] of lastAcceptedStep) {
    if (now - entry.at > REPLAY_MEMORY_MS) lastAcceptedStep.delete(key);
  }
}
export function verifyTotp(code, storedSecret) {
  const secret = openMfaSecret(storedSecret);
  if (!code || !secret) return false;
  const token = String(code).replace(/\s/g, "");
  if (!/^\d{6}$/.test(token)) return false;
  let result;
  try {
    result = verifySync({
      token,
      secret,
      epochTolerance: 1,
    });
  } catch {
    return false;
  }
  if (!result?.valid) return false;
  const now = Date.now();
  if (lastAcceptedStep.size > 1000) pruneReplayMemory(now);
  const key = secretKey(secret);
  const step = Number(result.timeStep);
  if (Number.isFinite(step)) {
    const previous = lastAcceptedStep.get(key);
    if (previous && now - previous.at <= REPLAY_MEMORY_MS && step <= previous.step) return false;
    lastAcceptedStep.set(key, { step, at: now });
  }
  return true;
}
