import { notificationSoundFileUrl } from "../api/notificationSounds";

export const SOUND_BUILTIN = "builtin";
export const SOUND_NONE = "none";

const SOUNDS_BASE = `${import.meta.env.BASE_URL || "/"}sounds`;

/** Son livré avec Veritas par défaut (frontend/public/sounds). */
export const BUILTIN_SOUND_URL = `${SOUNDS_BASE}/supervision-alert.wav`;

/** Préfixe des autres sons livrés : « builtin:carillon », « builtin:vibreur »… */
export const SOUND_BUILTIN_PREFIX = "builtin:";

/**
 * Sons supplémentaires livrés avec Veritas (public/sounds/alerts), créés par
 * scripts/generate-alert-sounds.mjs : sons synthétisés, originaux.
 */
export const BUILTIN_SOUNDS = [
  { key: "carillon", fr: "Carillon", en: "Door chime" },
  { key: "cloche", fr: "Cloche douce", en: "Soft bell" },
  { key: "double-bip", fr: "Double bip", en: "Double beep" },
  { key: "arpege", fr: "Arpège montant", en: "Rising arpeggio" },
  { key: "alarme", fr: "Alarme douce", en: "Gentle alarm" },
  { key: "vibreur", fr: "Vibreur (bzz bzz)", en: "Buzzer (bzz bzz)" },
  { key: "goutte", fr: "Goutte d’eau", en: "Water drop" },
  { key: "xylophone", fr: "Xylophone", en: "Xylophone" },
  { key: "sonar", fr: "Sonar", en: "Sonar" },
  { key: "apaise", fr: "Retour au calme", en: "All clear" },
];

/** Usages réglables dans Administration › Paramètres des alertes (ordre d'affichage). */
export const SOUND_USAGE_KEYS = [
  "supervision_new_critical",
  "supervision_new_warning",
  "supervision_resolved",
];

/** URL à jouer pour un choix d'usage, ou null pour le silence. */
export function resolveSoundUrl(choice) {
  if (!choice || choice === SOUND_NONE) return null;
  if (choice === SOUND_BUILTIN) return BUILTIN_SOUND_URL;
  if (String(choice).startsWith(SOUND_BUILTIN_PREFIX)) {
    const key = String(choice).slice(SOUND_BUILTIN_PREFIX.length);
    return BUILTIN_SOUNDS.some((sound) => sound.key === key)
      ? `${SOUNDS_BASE}/alerts/${key}.wav`
      : BUILTIN_SOUND_URL;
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
