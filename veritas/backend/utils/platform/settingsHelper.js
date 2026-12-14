import { pool } from "../../database/db.js";
import { decrypt, encrypt } from "../auth/encryption.js";
import { unmaskSecretValue } from "../auth/settingsSecrets.js";
export function decryptSetting(row) {
  if (row?.value_encrypted && row?.value_iv && row?.value_auth_tag) {
    try {
      return decrypt(row.value_encrypted, row.value_iv, row.value_auth_tag);
    } catch (e) {
      return null;
    }
  }
  return row?.value ?? null;
}
export async function getSettingsMap(keys = []) {
  const result = await pool.query(
    `SELECT key, value, value_encrypted, value_iv, value_auth_tag
     FROM v_b_settings
     ${keys.length ? "WHERE key = ANY($1)" : ""}`,
    keys.length ? [keys] : [],
  );
  const map = {};
  result.rows.forEach((row) => {
    map[row.key] = decryptSetting(row);
  });
  return map;
}
export function encryptSettingValue(value) {
  if (value === undefined || value === null || value === "") {
    return {
      value: null,
      value_encrypted: null,
      value_iv: null,
      value_auth_tag: null,
    };
  }
  const enc = encrypt(String(value));
  if (!enc) {
    return {
      value: null,
      value_encrypted: null,
      value_iv: null,
      value_auth_tag: null,
    };
  }
  return {
    value: null,
    value_encrypted: enc.encrypted,
    value_iv: enc.iv,
    value_auth_tag: enc.authTag,
  };
}
/**
 * Replace masked secrets in a request body by the stored (decrypted) settings,
 * so "test connection" endpoints keep working when the admin form sends back
 * the placeholder returned by GET /api/settings.
 * `fieldMap` maps body field names to a setting key, or to a list of keys tried in
 * order (e.g. { apiKey: "AI_API_KEY" } or { apiKey: ["NEW_KEY", "LEGACY_KEY"] }).
 * Mutates and returns `body`.
 */
function sameEndpointValue(a, b) {
  const norm = (value) =>
    String(value ?? "")
      .trim()
      .replace(/\/+$/, "")
      .toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Swaps the masked secrets the settings form sends back ("••••1234") for the saved ones.
 *
 * `options.boundTo` lists the request fields (server URL, user name…) the saved secret
 * belongs to: [{ fields: ["X_API_URL", "apiUrl"], setting: "X_API_URL" }]. When the request
 * names another server or user, the saved secret is not reused — otherwise a "connection
 * test" towards an attacker's address would hand them the stored key.
 */
export async function restoreMaskedSecrets(body, fieldMap = {}, options = {}) {
  if (!body || typeof body !== "object") return body;
  const pending = Object.entries(fieldMap)
    .map(([field, keys]) => [field, (Array.isArray(keys) ? keys : [keys]).filter(Boolean)])
    .filter(
      ([field, keys]) =>
        keys.length && typeof body[field] === "string" && body[field].startsWith("•"),
    );
  if (!pending.length) return body;
  const bindings = Array.isArray(options.boundTo) ? options.boundTo : [];
  const stored = await getSettingsMap([
    ...new Set([...pending.flatMap(([, keys]) => keys), ...bindings.map((b) => b.setting)]),
  ]);
  for (const { fields = [], setting } of bindings) {
    const requested = fields.map((field) => body[field]).find((v) => String(v ?? "").trim());
    if (requested === undefined) continue;
    const saved = stored[setting] || process.env[setting] || "";
    if (!sameEndpointValue(requested, saved)) {
      throw Object.assign(
        new Error("Enter the secret again: the server or account differs from the saved one."),
        { status: 400, code: "SECRET_NOT_REUSABLE" },
      );
    }
  }
  for (const [field, keys] of pending) {
    const storedValue = keys.map((key) => stored[key]).find((value) => value) ?? "";
    body[field] = unmaskSecretValue(body[field], storedValue);
  }
  return body;
}
