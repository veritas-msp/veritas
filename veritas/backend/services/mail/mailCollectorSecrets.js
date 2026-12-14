/**
 * Mail collector secrets at rest. The collectors are stored as one JSON array; the secret
 * fields of each collector are kept there as "enc:v1:<iv>:<authTag>:<ciphertext>" (AES-256-GCM,
 * same key and helper as the encrypted settings). Values without the prefix are legacy plain
 * text: they are still read as is, and encrypted on the next write.
 */
import { decrypt, encrypt } from "../../utils/auth/encryption.js";

const COLLECTOR_SECRET_FIELDS = [
  "password",
  "clientSecret",
  "serviceAccountJson",
  "refreshToken",
  "inboundToken",
];

const PREFIX = "enc:v1:";
let decryptWarned = false;

export function isEncryptedCollectorSecret(value) {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export function encryptCollectorSecret(value) {
  if (value === undefined || value === null) return value;
  const text = String(value);
  if (!text || isEncryptedCollectorSecret(text)) return text;
  const enc = encrypt(text);
  if (!enc) return text;
  return `${PREFIX}${enc.iv}:${enc.authTag}:${enc.encrypted}`;
}

/** Plain (legacy) values come back unchanged; an unreadable cipher gives "". */
export function decryptCollectorSecret(value) {
  if (!isEncryptedCollectorSecret(value)) return value;
  const [iv, authTag, encrypted] = value.slice(PREFIX.length).split(":");
  try {
    return decrypt(encrypted, iv, authTag) ?? "";
  } catch {
    if (!decryptWarned) {
      decryptWarned = true;
      console.warn(
        "[mail-collector] A stored collector secret cannot be decrypted (ENCRYPTION_KEY changed?). Re-enter it in Collecte mail.",
      );
    }
    return "";
  }
}

function mapSecrets(collectors, transform) {
  if (!Array.isArray(collectors)) return collectors;
  return collectors.map((row) => {
    if (!row || typeof row !== "object") return row;
    const next = { ...row };
    for (const field of COLLECTOR_SECRET_FIELDS) {
      if (typeof next[field] === "string" && next[field]) next[field] = transform(next[field]);
    }
    return next;
  });
}

export function encryptCollectorSecrets(collectors) {
  return mapSecrets(collectors, encryptCollectorSecret);
}

export function decryptCollectorSecrets(collectors) {
  return mapSecrets(collectors, decryptCollectorSecret);
}

/** True when at least one secret is still stored in plain text. */
export function collectorsHavePlainSecrets(collectors) {
  return (Array.isArray(collectors) ? collectors : []).some(
    (row) =>
      row &&
      typeof row === "object" &&
      COLLECTOR_SECRET_FIELDS.some(
        (field) =>
          typeof row[field] === "string" && row[field] && !isEncryptedCollectorSecret(row[field]),
      ),
  );
}
