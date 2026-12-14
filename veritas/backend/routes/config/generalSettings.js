import express from "express";
import { pool, isDatabaseConfigured } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { decryptSetting } from "../../utils/platform/settingsHelper.js";
import {
  DEFAULT_GENERAL_SETTINGS,
  GENERAL_SETTINGS_LABELS,
  GENERAL_SETTING_KEYS,
  GENERAL_SETTINGS_SECTION,
  normalizeGeneralSettings,
} from "../../utils/platform/generalSettings.js";
import { seedSolutionCatalogIfEmpty } from "../../services/schema/ensureTicketSolutionCatalogSchema.js";
const router = express.Router();
function inferOnboardingCompletedFromLegacySettings(fromDb = {}) {
  return Boolean(
    fromDb[GENERAL_SETTING_KEYS.organizationEmployeeRange] ||
    fromDb[GENERAL_SETTING_KEYS.supportEmail] ||
    fromDb[GENERAL_SETTING_KEYS.organizationAddress] ||
    fromDb[GENERAL_SETTING_KEYS.organizationWebsite],
  );
}
async function upsertGeneralSetting(client, key, value) {
  await client.query(
    `INSERT INTO v_b_settings (key, value, label, section)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       label = EXCLUDED.label,
       section = EXCLUDED.section`,
    [key, String(value ?? ""), GENERAL_SETTINGS_LABELS[key] || key, GENERAL_SETTINGS_SECTION],
  );
}
async function persistOnboardingCompletedFlag() {
  const client = await pool.connect();
  try {
    await upsertGeneralSetting(client, GENERAL_SETTING_KEYS.onboardingCompleted, "true");
  } finally {
    client.release();
  }
}
async function readGeneralSettingsFromDb() {
  if (!isDatabaseConfigured()) {
    return normalizeGeneralSettings(DEFAULT_GENERAL_SETTINGS);
  }
  try {
    const tableCheck = await pool.query(
      "SELECT to_regclass('public.v_b_settings') AS settings_table",
    );
    if (!tableCheck.rows[0]?.settings_table) {
      return normalizeGeneralSettings(DEFAULT_GENERAL_SETTINGS);
    }
    const result = await pool.query(
      `SELECT key, value, value_encrypted, value_iv, value_auth_tag
       FROM v_b_settings
       WHERE section = $1`,
      [GENERAL_SETTINGS_SECTION],
    );
    const fromDb = {};
    for (const row of result.rows) {
      fromDb[row.key] = decryptSetting(row) ?? "";
    }
    const hasOnboardingKey = Object.prototype.hasOwnProperty.call(
      fromDb,
      GENERAL_SETTING_KEYS.onboardingCompleted,
    );
    const normalized = normalizeGeneralSettings({
      ...DEFAULT_GENERAL_SETTINGS,
      ...fromDb,
    });
    // Upgrade path: existing instances without the flag should not re-open premiers pas.
    if (!hasOnboardingKey && inferOnboardingCompletedFromLegacySettings(fromDb)) {
      normalized[GENERAL_SETTING_KEYS.onboardingCompleted] = "true";
      persistOnboardingCompletedFlag().catch(() => {});
    }
    return normalized;
  } catch (err) {
    if (err?.code === "DATABASE_NOT_CONFIGURED" || err?.code === "42P01") {
      return normalizeGeneralSettings(DEFAULT_GENERAL_SETTINGS);
    }
    throw err;
  }
}
router.get("/", async (_req, res) => {
  try {
    const settings = await readGeneralSettingsFromDb();
    res.json(settings);
  } catch (err) {
    console.error("GET /general-settings", err);
    res.status(500).json({
      error: "Unable to load general settings.",
    });
  }
});
router.patch("/", verifyJWT, requirePermission("admin_panel.general"), async (req, res) => {
  const existing = await readGeneralSettingsFromDb();
  const normalized = normalizeGeneralSettings({
    ...existing,
    ...req.body,
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [key, value] of Object.entries(normalized)) {
      await upsertGeneralSetting(client, key, value);
    }
    await client.query("COMMIT");
    try {
      await seedSolutionCatalogIfEmpty(client, normalized[GENERAL_SETTING_KEYS.defaultLocale]);
    } catch (seedErr) {
      console.warn("[general-settings] Solution catalog seed skipped:", seedErr.message);
    }
    res.json({
      success: true,
      settings: normalized,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("PATCH /general-settings", err);
    res.status(500).json({
      error: "Unable to save general settings.",
    });
  } finally {
    client.release();
  }
});
export default router;
