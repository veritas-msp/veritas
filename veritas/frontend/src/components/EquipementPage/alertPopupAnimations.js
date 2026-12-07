import styles from "./alertPopupAnimations.module.css";

/** Animations proposées pour la popup « Nouvelle alerte », dans l'ordre de l'admin. */
export const ALERT_ANIMATIONS = ["fade", "slide", "zoom", "none", "shake"];
export const DEFAULT_ALERT_ANIMATION = "fade";

export function normalizeAlertAnimation(value) {
  return ALERT_ANIMATIONS.includes(value) ? value : DEFAULT_ALERT_ANIMATION;
}

/** Classe CSS de l'animation choisie (fondu par défaut). */
export function alertAnimationClass(value) {
  return styles[normalizeAlertAnimation(value)] || "";
}
