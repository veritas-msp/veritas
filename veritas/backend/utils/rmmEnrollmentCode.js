import crypto from "crypto";
import { hashRmmSecret } from "./rmmCrypto.js";

/**
 * Short RMM enrollment codes, typed by hand on each machine: `ABCD-EFGH-JKLM`.
 *
 * - 32-symbol alphabet with no look-alikes (no 0/O, 1/I): 12 symbols = 60 bits of entropy,
 *   which is far beyond reach of online guessing once failed attempts are throttled.
 * - Typing is forgiving: case, spaces, dashes, dots and underscores are ignored.
 * - Legacy 48-char hex tokens keep working (looked up by their own hash).
 */
export const ENROLLMENT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ENROLLMENT_CODE_LENGTH = 12;
const GROUP = 4;
const CODE_RE = new RegExp(`^[${ENROLLMENT_CODE_ALPHABET}]{${ENROLLMENT_CODE_LENGTH}}$`);

// The alphabet must stay at 32 symbols so `byte & 31` is uniform.
if (ENROLLMENT_CODE_ALPHABET.length !== 32) {
  throw new Error("ENROLLMENT_CODE_ALPHABET must contain 32 symbols");
}

export function formatEnrollmentCode(normalized) {
  const groups = [];
  for (let i = 0; i < normalized.length; i += GROUP) groups.push(normalized.slice(i, i + GROUP));
  return groups.join("-");
}

/** New code, already grouped for display (`ABCD-EFGH-JKLM`). */
export function generateEnrollmentCode() {
  const bytes = crypto.randomBytes(ENROLLMENT_CODE_LENGTH);
  let out = "";
  for (const b of bytes) out += ENROLLMENT_CODE_ALPHABET[b & 31];
  return formatEnrollmentCode(out);
}

/** Canonical form of a typed short code (12 uppercase symbols), or null if it is not one. */
export function normalizeEnrollmentCode(input) {
  const compact = String(input ?? "")
    .toUpperCase()
    .replace(/[\s\-_.]/g, "");
  return CODE_RE.test(compact) ? compact : null;
}

/** Hash stored for a short code (always on the canonical form). */
export function hashEnrollmentCode(code) {
  const normalized = normalizeEnrollmentCode(code);
  if (!normalized) throw new Error("Invalid enrollment code");
  return hashRmmSecret(normalized);
}

/**
 * Hashes to look up for whatever the technician typed or pasted:
 * the short-code canonical form, and the legacy token as-is (plus lowercase for hex).
 */
export function enrollmentTokenHashCandidates(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return [];
  const candidates = new Set();
  const short = normalizeEnrollmentCode(raw);
  if (short) candidates.add(hashRmmSecret(short));
  candidates.add(hashRmmSecret(raw));
  if (/^[0-9a-f]+$/i.test(raw)) candidates.add(hashRmmSecret(raw.toLowerCase()));
  return [...candidates];
}
