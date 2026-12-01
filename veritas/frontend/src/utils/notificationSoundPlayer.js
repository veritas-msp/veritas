import { notificationSoundFileUrl } from "../api/notificationSounds";

export const SOUND_BUILTIN = "builtin";
export const SOUND_NONE = "none";

/** Son livré avec Veritas (frontend/public/sounds). */
export const BUILTIN_SOUND_URL = `${import.meta.env.BASE_URL || "/"}sounds/supervision-alert.wav`;

/** Usages réglables dans Administration › Sons des alertes (ordre d'affichage). */
export const SOUND_USAGE_KEYS = [
  "supervision_new_critical",
  "supervision_new_warning",
  "supervision_resolved",
];

/** URL à jouer pour un choix d'usage, ou null pour le silence. */
export function resolveSoundUrl(choice) {
  if (!choice || choice === SOUND_NONE) return null;
  if (choice === SOUND_BUILTIN) return BUILTIN_SOUND_URL;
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
