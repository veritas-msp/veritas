// Secret handling for the generic v_b_settings store exposed through /api/settings.
//
// Secrets (passwords, API keys, tokens...) are never sent back to the browser:
// GET /api/settings replaces them with SECRET_SETTING_MASK. When a form sends the
// mask (or an empty value) back for a secret, the stored value is kept.

/** Placeholder returned instead of a configured secret value. */
export const SECRET_SETTING_MASK = "••••••••";

const BULLET = "•";

// Name-based detection: SMTP_PASS, *_PASSWORD, db_password, *_SECRET*, *_TOKEN,
// *_API_KEY, OVH_CONSUMER_KEY, *_WEBHOOK_URL (webhook URLs embed their credential)...
const SECRET_KEY_PATTERN =
  /(PASS|SECRET|TOKEN|API_?KEY|CONSUMER_KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL|WEBHOOK_URL)/i;

/** Explicit secret keys, on top of the name-based detection. */
const EXPLICIT_SECRET_KEYS = new Set(["db_password", "SMTP_PASS", "GITHUB_TOKEN"]);

export function isSecretSettingKey(key) {
  if (typeof key !== "string" || !key) return false;
  return EXPLICIT_SECRET_KEYS.has(key) || SECRET_KEY_PATTERN.test(key);
}

/**
 * Keys the admin UI may write through POST /api/settings. Everything else in
 * v_b_settings (setup state, maintenance, branding, RMM, database config, update
 * source...) is owned by dedicated routes and must not be writable here.
 */
export const WRITABLE_SETTING_KEYS = new Set([
  // SMTP (Admin > General > Email)
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "BUG_REPORT_EMAIL",
  // AI
  "INTEGRATION_AI_ENABLED",
  "AI_PROVIDER",
  "AI_API_KEY",
  "AI_MODEL",
  "AI_FEATURE_AUTO_PRIORITY",
  "AI_FEATURE_SUGGEST_REPLY",
  "AI_FEATURE_TICKET_RUNBOOK",
  // Checkmk
  "INTEGRATION_CHECKMK_ENABLED",
  "CHECKMK_API_URL",
  "CHECKMK_USERNAME",
  "CHECKMK_PASSWORD",
  "CHECKMK_SITE",
  "CHECKMK_VERIFY_TLS",
  "CHECKMK_SYNC_INTERVAL_MINUTES",
  "CHECKMK_SYNC_SUSPENDED",
  "CHECKMK_SURVEILLANCE_SUSPENDED",
  // UniFi
  "INTEGRATION_UNIFI_ENABLED",
  "UNIFI_API_KEY",
  "UNIFI_SITE_MANAGER_API_KEY",
  "UNIFI_NETWORK_API_KEY",
  "UNIFI_CARRIER_FABRIC_API_KEY",
  // Virtualisation / cloud toggles
  "INTEGRATION_PROXMOX_ENABLED",
  "INTEGRATION_HYPERV_ENABLED",
  "INTEGRATION_AWS_ENABLED",
  "INTEGRATION_AZURE_ENABLED",
  // Bitdefender
  "INTEGRATION_BITDEFENDER_ENABLED",
  "BITDEFENDER_API_URL",
  "BITDEFENDER_API_KEY",
  // Mailinblack
  "INTEGRATION_MAILINBLACK_ENABLED",
  "MAILINBLACK_API_URL",
  "MAILINBLACK_CLIENT_ID",
  "MAILINBLACK_API_KEY",
  // WhatsApp
  "INTEGRATION_WHATSAPP_ENABLED",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_BUSINESS_ACCOUNT_ID",
  "WHATSAPP_API_VERSION",
  // OVH
  "INTEGRATION_OVH_ENABLED",
  "OVH_APPLICATION_KEY",
  "OVH_APPLICATION_SECRET",
  "OVH_CONSUMER_KEY",
  // HYCU
  "INTEGRATION_HYCU_ENABLED",
  "HYCU_API_URL",
  "HYCU_API_KEY",
  "HYCU_USERNAME",
  "HYCU_PASSWORD",
  "HYCU_VERIFY_TLS",
]);

export function isWritableSettingKey(key) {
  return typeof key === "string" && WRITABLE_SETTING_KEYS.has(key);
}

/** Value to expose for a setting row: secrets become the mask (or "" when unset). */
export function maskSettingValue(key, value) {
  if (!isSecretSettingKey(key)) return value;
  if (value === undefined || value === null || String(value) === "") return "";
  return SECRET_SETTING_MASK;
}

/**
 * True when a submitted secret means "keep what is stored": the mask itself,
 * or any value made only of bullet characters (a partially edited mask).
 */
export function isMaskedSecretValue(value) {
  if (typeof value !== "string" || !value) return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && [...trimmed].every((ch) => ch === BULLET);
}

/**
 * Resolve a submitted secret against the stored one.
 * - mask / bullets only  -> stored value
 * - bullets + typed text -> typed text (user typed after the mask without clearing it)
 * - anything else        -> submitted value
 */
export function unmaskSecretValue(submitted, stored) {
  if (typeof submitted !== "string") return submitted;
  if (isMaskedSecretValue(submitted)) return stored ?? "";
  if (submitted.startsWith(BULLET)) {
    const stripped = submitted.replace(/^•+/, "");
    return stripped || (stored ?? "");
  }
  return submitted;
}

/**
 * Decide the value to store for a POST /api/settings write.
 * Returns { keep: true } when the stored secret must be left untouched.
 */
export function resolveSettingWrite(key, submitted) {
  if (!isSecretSettingKey(key)) return { keep: false, value: submitted };
  if (submitted === undefined || submitted === null) return { keep: true };
  const text = String(submitted);
  if (text.trim() === "" || isMaskedSecretValue(text)) return { keep: true };
  return { keep: false, value: unmaskSecretValue(text, "") };
}
