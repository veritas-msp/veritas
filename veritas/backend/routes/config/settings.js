import express from "express";
import { pool } from "../../database/db.js";
import { decryptSetting, encryptSettingValue } from "../../utils/platform/settingsHelper.js";
import {
  isWritableSettingKey,
  maskSettingValue,
  resolveSettingWrite,
} from "../../utils/auth/settingsSecrets.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
const router = express.Router();
router.use(verifyJWT, requirePermission("admin_panel.general"));
router.get("/", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT key, value, value_encrypted, value_iv, value_auth_tag, section FROM v_b_settings",
    );
    // Secrets are never returned in clear: configured ones come back as a fixed mask.
    const rows = result.rows.map((row) => ({
      key: row.key,
      section: row.section,
      value: maskSettingValue(row.key, decryptSetting(row)),
    }));
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: "Internal error (SQL)",
    });
  }
});
router.post("/", async (req, res) => {
  try {
    const { key, value, label, section } = req.body || {};
    if (!isWritableSettingKey(key)) {
      return res.status(400).json({
        error: "Setting key not allowed",
      });
    }
    const write = resolveSettingWrite(key, value);
    if (write.keep) {
      // Mask or empty value for a secret: keep the stored secret, only refresh metadata.
      await pool.query(
        `INSERT INTO v_b_settings (key, value, label, section)
         VALUES ($1, NULL, $2, $3)
         ON CONFLICT (key) DO UPDATE SET
           label = EXCLUDED.label,
           section = EXCLUDED.section`,
        [key, label, section],
      );
      return res.status(200).json({
        success: true,
        kept: true,
      });
    }
    const enc = encryptSettingValue(write.value);
    await pool.query(
      `INSERT INTO v_b_settings (key, value, label, section, value_encrypted, value_iv, value_auth_tag)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         label = EXCLUDED.label,
         section = EXCLUDED.section,
         value_encrypted = EXCLUDED.value_encrypted,
         value_iv = EXCLUDED.value_iv,
         value_auth_tag = EXCLUDED.value_auth_tag`,
      [key, enc.value, label, section, enc.value_encrypted, enc.value_iv, enc.value_auth_tag],
    );
    res.status(200).json({
      success: true,
    });
  } catch (err) {
    res.status(500).json({
      error: "Internal error (SQL)",
    });
  }
});
export default router;
