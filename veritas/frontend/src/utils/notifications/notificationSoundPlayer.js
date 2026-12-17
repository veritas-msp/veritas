import SOUND_FILES, { defaultFile as DEFAULT_SOUND_FILE } from "virtual:alert-sounds";

import { notificationSoundFileUrl } from "../../api/notifications/notificationSounds";

export const SOUND_BUILTIN = "builtin";
export const SOUND_NONE = "none";

const SOUNDS_BASE = `${import.meta.env.BASE_URL || "/"}sounds`;

/**
 * Son Veritas par défaut (frontend/public/sounds) : supervision-alert.wav, ou à défaut le
 * premier fichier audio du dossier (vite.config.mjs).
 */
export const BUILTIN_SOUND_URL = `${SOUNDS_BASE}/${encodeURIComponent(
  DEFAULT_SOUND_FILE || "supervision-alert.wav",
)}`;

/** Préfixe des autres sons livrés : « builtin:<nom du fichier sans extension> ». */
export const SOUND_BUILTIN_PREFIX = "builtin:";

/**
 * Sons livrés avec Veritas : chaque fichier audio (MP3, WAV, OGG, M4A, WebM) déposé dans
 * frontend/public/sounds apparaît automatiquement dans Administration › Paramètres des
 * alertes (liste fournie par vite.config.mjs). Son nom vient du nom du fichier, sans
 * l'extension (« Wizz-perso.mp3 » → « Wizz perso »).
 */
function labelFromKey(key) {
  const text = key.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key;
}

export const BUILTIN_SOUNDS = (() => {
  const seen = new Set();
  return SOUND_FILES.map((file) => {
    const key = file.replace(/\.[^.]+$/, "");
    return { key, label: labelFromKey(key), url: `${SOUNDS_BASE}/${encodeURIComponent(file)}` };
  })
    .filter((sound) => (seen.has(sound.key) ? false : seen.add(sound.key)))
    .sort((a, b) => a.label.localeCompare(b.label, "fr", { sensitivity: "base", numeric: true }));
})();

/** Usages réglables dans Administration › Paramètres des alertes (ordre d'affichage). */
export const SOUND_USAGE_KEYS = [
  "supervision_new_critical",
  "supervision_new_warning",
  "supervision_resolved",
  "notification_center",
];

/** Son de la cloche tant que l'administrateur n'en a pas choisi un autre. */
export const NOTIFICATION_CENTER_DEFAULT_SOUND = `${SOUND_BUILTIN_PREFIX}Marimba`;

/** URL à jouer pour un choix d'usage, ou null pour le silence. */
export function resolveSoundUrl(choice) {
  if (!choice || choice === SOUND_NONE) return null;
  if (choice === SOUND_BUILTIN) return BUILTIN_SOUND_URL;
  if (String(choice).startsWith(SOUND_BUILTIN_PREFIX)) {
    // Fichier retiré depuis : on joue le son par défaut plutôt que rien.
    const key = String(choice).slice(SOUND_BUILTIN_PREFIX.length);
    return BUILTIN_SOUNDS.find((sound) => sound.key === key)?.url || BUILTIN_SOUND_URL;
  }
  return notificationSoundFileUrl(choice);
}

/** Écoute ponctuelle (page d'admin) ; renvoie la promesse de lecture. */
export function previewSound(choice, volume = 80) {
  const url = resolveSoundUrl(choice);
  if (!url || typeof Audio === "undefined") return Promise.resolve();
  const audio = new Audio(url);
  audio.volume = Math.min(1, Math.max(0, Number(volume) / 100));
  return audio.play();
}
