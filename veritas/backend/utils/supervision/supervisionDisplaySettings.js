import { pool } from "../../database/db.js";

/**
 * Réglages d'affichage du centre de supervision (écran mural compris), rangés dans
 * v_b_settings. Aujourd'hui : vitesse de défilement du bandeau « clients prioritaires ».
 */
export const SUPERVISION_DISPLAY_SECTION = "supervision_display";
const KEY_BANNER_SPEED = "supervision_priority_banner_speed";

/** Pixels par seconde ; 0 = pas de défilement (bandeau fixe). */
export const BANNER_SPEED_MIN = 0;
export const BANNER_SPEED_MAX = 200;
export const DEFAULT_SUPERVISION_DISPLAY = Object.freeze({ priorityBannerSpeed: 40 });

export function normalizeSupervisionDisplay(input = {}) {
  const raw = Number(input?.priorityBannerSpeed);
  const priorityBannerSpeed = Number.isFinite(raw)
    ? Math.min(BANNER_SPEED_MAX, Math.max(BANNER_SPEED_MIN, Math.round(raw)))
    : DEFAULT_SUPERVISION_DISPLAY.priorityBannerSpeed;
  return { priorityBannerSpeed };
}

export async function getSupervisionDisplaySettings() {
  try {
    const { rows } = await pool.query("SELECT value FROM v_b_settings WHERE key = $1", [
      KEY_BANNER_SPEED,
    ]);
    if (!rows.length || rows[0].value == null || rows[0].value === "") {
      return { ...DEFAULT_SUPERVISION_DISPLAY };
    }
    return normalizeSupervisionDisplay({ priorityBannerSpeed: rows[0].value });
  } catch (err) {
    if (err?.code === "42P01" || err?.code === "DATABASE_NOT_CONFIGURED") {
      return { ...DEFAULT_SUPERVISION_DISPLAY };
    }
    throw err;
  }
}

export async function saveSupervisionDisplaySettings(input = {}) {
  const settings = normalizeSupervisionDisplay(input);
  await pool.query(
    `INSERT INTO v_b_settings (key, value, label, section)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       label = EXCLUDED.label,
       section = EXCLUDED.section`,
    [
      KEY_BANNER_SPEED,
      String(settings.priorityBannerSpeed),
      "Priority clients banner scroll speed (px/s, 0 = static)",
      SUPERVISION_DISPLAY_SECTION,
    ],
  );
  return settings;
}
