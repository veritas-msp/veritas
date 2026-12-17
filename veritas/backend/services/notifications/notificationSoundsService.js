/**
 * Paramètres des alertes (Administration › Paramètres des alertes) : bibliothèque de sons
 * de notification, son par usage, volume, et animation de la popup « Nouvelle alerte ».
 *
 * Les fichiers vivent dans uploads/notification-sounds ; la liste des sons, le son
 * choisi pour chaque usage et le volume tiennent dans un réglage JSON de v_b_settings
 * (pas de table dédiée). Un usage vaut « builtin » (le son Veritas par défaut),
 * « builtin:<clé> » (un autre son livré), « none » (silence) ou l'id d'un son envoyé.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../../database/db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const NOTIFICATION_SOUNDS_DIR = path.join(
  __dirname,
  "..",
  "..",
  "uploads",
  "notification-sounds",
);

const SETTING_KEY = "notification_sounds";
const SETTING_SECTION = "notification_sounds";
const SETTING_LABEL = "Sons des alertes";

const SOUND_BUILTIN = "builtin";
const SOUND_NONE = "none";

/**
 * Autres sons livrés avec le frontend : les fichiers .wav de frontend/src/assets/alert-sounds,
 * choisis sous la forme « builtin:<nom du fichier sans .wav> ». La liste vit côté frontend
 * (un fichier retiré fait jouer le son par défaut) : on ne vérifie ici que la forme du nom.
 */

const BUILTIN_SOUND_CHOICE = /^builtin:[^/\\<>:"|?*\u0000-\u001f]{1,120}$/u;

/** Valeur d'usage valide : son par défaut, silence, son livré ou id d'un son envoyé. */
export function isValidSoundChoice(value, ids = null) {
  if (value === SOUND_BUILTIN || value === SOUND_NONE) return true;
  if (typeof value !== "string") return false;
  if (value.startsWith("builtin:")) return BUILTIN_SOUND_CHOICE.test(value);
  return ids ? ids.has(value) : /^[0-9a-f-]{36}$/i.test(value);
}

/** Usages réglables, et ce qu'on joue tant que rien n'est choisi. */
export const SOUND_USAGES = {
  supervision_new_critical: SOUND_BUILTIN,
  supervision_new_warning: SOUND_BUILTIN,
  supervision_resolved: SOUND_NONE,
  // Cloche des agents : son doux, joué seulement pour qui l'a activé dans son profil.
  notification_center: "builtin:Marimba",
};

/** Animation d'apparition de la popup « Nouvelle alerte » du centre de supervision. */
export const ALERT_ANIMATIONS = ["fade", "slide", "zoom", "none", "shake"];
const DEFAULT_ALERT_ANIMATION = "fade";

/**
 * Avis « Alerte résolue » du centre de supervision : petite carte discrète dans un coin de
 * l'écran quand une alerte retombe. Mêmes listes que frontend resolvedNoticeSettings.js.
 */
export const RESOLVED_NOTICE_POSITIONS = ["bottom-right", "bottom-left", "top-right", "top-left"];
export const RESOLVED_NOTICE_ANIMATIONS = ["slide", "fade", "none"];
export const RESOLVED_NOTICE_SEVERITIES = ["all", "critical"];
const RESOLVED_NOTICE_SECONDS = { min: 3, max: 30 };
export const DEFAULT_RESOLVED_NOTICE = {
  enabled: true,
  severity: "all",
  position: "bottom-right",
  durationSeconds: 8,
  animation: "slide",
};

/** Avis « Alerte résolue » lu en base ou envoyé par l'admin, remis dans une forme sûre. */
export function normalizeResolvedNotice(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const pick = (list, value, fallback) => (list.includes(value) ? value : fallback);
  const seconds = Math.round(Number(source.durationSeconds));
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_RESOLVED_NOTICE.enabled,
    severity: pick(RESOLVED_NOTICE_SEVERITIES, source.severity, DEFAULT_RESOLVED_NOTICE.severity),
    position: pick(RESOLVED_NOTICE_POSITIONS, source.position, DEFAULT_RESOLVED_NOTICE.position),
    durationSeconds: Number.isFinite(seconds)
      ? Math.min(RESOLVED_NOTICE_SECONDS.max, Math.max(RESOLVED_NOTICE_SECONDS.min, seconds))
      : DEFAULT_RESOLVED_NOTICE.durationSeconds,
    animation: pick(
      RESOLVED_NOTICE_ANIMATIONS,
      source.animation,
      DEFAULT_RESOLVED_NOTICE.animation,
    ),
  };
}

const MAX_SOUNDS = 50;
export const MAX_SOUND_BYTES = 2 * 1024 * 1024;
export const ALLOWED_SOUND_TYPES = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".webm": "audio/webm",
};

export function ensureNotificationSoundsDir() {
  if (!fs.existsSync(NOTIFICATION_SOUNDS_DIR)) {
    fs.mkdirSync(NOTIFICATION_SOUNDS_DIR, { recursive: true });
  }
}

/**
 * multer lit le nom du fichier envoyé en latin-1 : « Sirène.wav » arrive en « SirÃ¨ne.wav ».
 * On le relit en UTF-8 quand c'est bien de l'UTF-8 mal décodé, sinon on le garde tel quel.
 */
export function decodeUploadName(name) {
  const raw = String(name ?? "");
  if (!/[\u0080-ÿ]/.test(raw)) return raw;
  const decoded = Buffer.from(raw, "latin1").toString("utf8");
  return decoded.includes("�") ? raw : decoded;
}

/** Extension acceptée d'un fichier envoyé (le type MIME du navigateur n'est pas fiable). */
export function soundExtension(originalName) {
  const ext = path.extname(String(originalName || "")).toLowerCase();
  return ALLOWED_SOUND_TYPES[ext] ? ext : null;
}

function cleanName(raw, fallback) {
  const name = String(raw ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 60);
  return name || fallback;
}

function clampVolume(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 80;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/**
 * Remet un réglage lu en base dans une forme sûre : sons valides, usages connus pointant
 * vers un son qui existe (sinon valeur par défaut), volume entre 0 et 100.
 */
export function normalizeSoundsConfig(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const sounds = (Array.isArray(source.sounds) ? source.sounds : [])
    .filter(
      (s) =>
        s &&
        typeof s.id === "string" &&
        typeof s.storedName === "string" &&
        /^[\w.-]+$/.test(s.storedName),
    )
    .slice(0, MAX_SOUNDS)
    .map((s) => ({
      id: s.id,
      name: cleanName(s.name, "Son"),
      fileName: cleanName(s.fileName, s.storedName),
      storedName: s.storedName,
      mimeType: String(s.mimeType || "audio/mpeg"),
      size: Number(s.size) || 0,
      createdAt: s.createdAt || null,
    }));
  const ids = new Set(sounds.map((s) => s.id));
  const usages = {};
  const rawUsages = source.usages && typeof source.usages === "object" ? source.usages : {};
  for (const [usage, fallback] of Object.entries(SOUND_USAGES)) {
    const value = rawUsages[usage];
    usages[usage] = isValidSoundChoice(value, ids) ? value : fallback;
  }
  const animation = ALERT_ANIMATIONS.includes(source.animation)
    ? source.animation
    : DEFAULT_ALERT_ANIMATION;
  return {
    sounds,
    usages,
    volume: clampVolume(source.volume),
    animation,
    resolvedNotice: normalizeResolvedNotice(source.resolvedNotice),
  };
}

export async function readSoundsConfig() {
  try {
    const result = await pool.query(`SELECT value FROM v_b_settings WHERE key = $1 LIMIT 1`, [
      SETTING_KEY,
    ]);
    const value = result.rows[0]?.value;
    return normalizeSoundsConfig(value ? JSON.parse(value) : null);
  } catch (err) {
    if (err?.code === "42P01" || err instanceof SyntaxError) return normalizeSoundsConfig(null);
    throw err;
  }
}

async function writeSoundsConfig(config) {
  const normalized = normalizeSoundsConfig(config);
  await pool.query(
    `INSERT INTO v_b_settings (key, value, label, section)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [SETTING_KEY, JSON.stringify(normalized), SETTING_LABEL, SETTING_SECTION],
  );
  return normalized;
}

/** Vue publique : ce que le navigateur doit savoir pour jouer les sons. */
export function publicSoundsConfig(config) {
  return {
    sounds: config.sounds.map(({ id, name, fileName, mimeType, size, createdAt }) => ({
      id,
      name,
      fileName,
      mimeType,
      size,
      createdAt,
      url: `/api/notification-sounds/${id}/file`,
    })),
    usages: config.usages,
    volume: config.volume,
    animation: config.animation,
    resolvedNotice: config.resolvedNotice,
  };
}

export async function addSound({ name, fileName, storedName, mimeType, size }) {
  const config = await readSoundsConfig();
  if (config.sounds.length >= MAX_SOUNDS) {
    const err = new Error(`Limite de ${MAX_SOUNDS} sons atteinte.`);
    err.status = 400;
    throw err;
  }
  const sound = {
    id: crypto.randomUUID(),
    name: cleanName(name, path.parse(String(fileName || "son")).name),
    fileName: cleanName(fileName, storedName),
    storedName,
    mimeType,
    size,
    createdAt: new Date().toISOString(),
  };
  const saved = await writeSoundsConfig({ ...config, sounds: [...config.sounds, sound] });
  return { sound, config: saved };
}

export async function renameSound(id, name) {
  const config = await readSoundsConfig();
  if (!config.sounds.some((s) => s.id === id)) return null;
  return writeSoundsConfig({
    ...config,
    sounds: config.sounds.map((s) => (s.id === id ? { ...s, name: cleanName(name, s.name) } : s)),
  });
}

/** Supprime le son ; les usages qui l'utilisaient reviennent à leur valeur par défaut. */
export async function deleteSound(id) {
  const config = await readSoundsConfig();
  const sound = config.sounds.find((s) => s.id === id);
  if (!sound) return null;
  const saved = await writeSoundsConfig({
    ...config,
    sounds: config.sounds.filter((s) => s.id !== id),
  });
  fs.unlink(path.join(NOTIFICATION_SOUNDS_DIR, sound.storedName), () => {});
  return saved;
}

export async function saveSoundUsages({ usages, volume, animation, resolvedNotice }) {
  const config = await readSoundsConfig();
  return writeSoundsConfig({
    ...config,
    usages: { ...config.usages, ...(usages && typeof usages === "object" ? usages : {}) },
    volume: volume == null ? config.volume : volume,
    animation: animation == null ? config.animation : animation,
    // Champ omis : l'avis garde ses réglages ; champ partiel : complété par l'existant.
    resolvedNotice:
      resolvedNotice && typeof resolvedNotice === "object"
        ? { ...config.resolvedNotice, ...resolvedNotice }
        : config.resolvedNotice,
  });
}

export async function getSoundFile(id) {
  const config = await readSoundsConfig();
  const sound = config.sounds.find((s) => s.id === id);
  if (!sound) return null;
  return { ...sound, filePath: path.join(NOTIFICATION_SOUNDS_DIR, sound.storedName) };
}
