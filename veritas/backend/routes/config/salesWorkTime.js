import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { decryptSetting } from "../../utils/platform/settingsHelper.js";
import {
  SALES_WORK_TIME_KEY,
  SALES_WORK_TIME_SECTION,
  deriveDayHoursFromSla,
  normalizeSalesWorkTime,
} from "../../utils/tickets/salesWorkTime.js";
import { loadSlaSettings } from "../../utils/tickets/slaSettingsStore.js";

const router = express.Router();

async function readStoredSalesWorkTime() {
  const tableCheck = await pool.query(
    "SELECT to_regclass('public.v_b_settings') AS settings_table",
  );
  if (!tableCheck.rows[0]?.settings_table) return null;
  const result = await pool.query(
    `SELECT key, value, value_encrypted, value_iv, value_auth_tag
     FROM v_b_settings
     WHERE section = $1 AND key = $2`,
    [SALES_WORK_TIME_SECTION, SALES_WORK_TIME_KEY],
  );
  if (!result.rows.length) return null;
  const raw = decryptSetting(result.rows[0]) ?? "";
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

async function fallbackDayHours() {
  try {
    return deriveDayHoursFromSla(await loadSlaSettings());
  } catch {
    return deriveDayHoursFromSla(null);
  }
}

async function readSalesWorkTime() {
  try {
    const stored = await readStoredSalesWorkTime();
    const fallback = await fallbackDayHours();
    return {
      ...normalizeSalesWorkTime(stored, fallback),
      configured: Boolean(stored),
    };
  } catch (err) {
    if (err?.code === "DATABASE_NOT_CONFIGURED" || err?.code === "42P01") {
      return { ...normalizeSalesWorkTime(null), configured: false };
    }
    throw err;
  }
}

router.get("/", verifyJWT, async (_req, res) => {
  try {
    res.json(await readSalesWorkTime());
  } catch (err) {
    console.error("GET /sales-work-time", err);
    res.status(500).json({ error: "Unable to load work time settings." });
  }
});

router.put("/", verifyJWT, requirePermission("admin_panel.service_settings"), async (req, res) => {
  try {
    const current = await readSalesWorkTime();
    const settings = normalizeSalesWorkTime(req.body, current.dayHours);
    await pool.query(
      `INSERT INTO v_b_settings (key, value, label, section)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         label = EXCLUDED.label,
         section = EXCLUDED.section`,
      [
        SALES_WORK_TIME_KEY,
        JSON.stringify(settings),
        "Service tickets work time",
        SALES_WORK_TIME_SECTION,
      ],
    );
    res.json({ success: true, settings: { ...settings, configured: true } });
  } catch (err) {
    console.error("PUT /sales-work-time", err);
    res.status(500).json({ error: "Unable to save work time settings." });
  }
});

export default router;
