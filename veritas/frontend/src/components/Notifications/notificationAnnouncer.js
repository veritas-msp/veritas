import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { fetchNotificationSounds } from "../../api/notifications/notificationSounds";
import { interpolate } from "../../i18n/translate";
import { describeNotification } from "../../utils/notifications/notificationPresentation";
import {
  NOTIFICATION_CENTER_DEFAULT_SOUND,
  resolveSoundUrl,
} from "../../utils/notifications/notificationSoundPlayer";
import styles from "./NotificationBell.module.css";

/**
 * Annonce des nouvelles notifications : petite fenêtre cliquable, son (choisi dans
 * Administration › Paramètres des alertes) et notification du système quand Veritas n'est pas
 * au premier plan — chacun selon les préférences de l'utilisateur.
 *
 * Plusieurs onglets ouverts reçoivent le même signal : une notification n'est annoncée que par
 * le premier onglet qui la réclame (localStorage), et seulement les fenêtres de l'onglet visible.
 */

const CLAIM_KEY = "veritas.notifications.announced";
const CLAIM_LIMIT = 80;
const SOUND_CONFIG_TTL_MS = 5 * 60 * 1000;
const MAX_TOASTS = 3;

let soundConfig = null;
let soundConfigAt = 0;
let lastSoundAt = 0;

/** true si cet onglet est le premier à annoncer cette notification. */
function claim(id) {
  try {
    const raw = window.localStorage.getItem(CLAIM_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const ids = Array.isArray(list) ? list : [];
    if (ids.includes(id)) return false;
    window.localStorage.setItem(CLAIM_KEY, JSON.stringify([...ids, id].slice(-CLAIM_LIMIT)));
    return true;
  } catch {
    return true;
  }
}

async function loadSoundConfig() {
  if (soundConfig && Date.now() - soundConfigAt < SOUND_CONFIG_TTL_MS) return soundConfig;
  try {
    const payload = await fetchNotificationSounds();
    soundConfig = {
      choice: payload?.usages?.notification_center || NOTIFICATION_CENTER_DEFAULT_SOUND,
      volume: Number(payload?.volume ?? 80),
    };
  } catch {
    soundConfig = soundConfig || { choice: NOTIFICATION_CENTER_DEFAULT_SOUND, volume: 80 };
  }
  soundConfigAt = Date.now();
  return soundConfig;
}

async function playSound() {
  // Une rafale (dix notifications d'un coup) ne sonne qu'une fois.
  if (Date.now() - lastSoundAt < 3000) return;
  lastSoundAt = Date.now();
  const { choice, volume } = await loadSoundConfig();
  const url = resolveSoundUrl(choice);
  if (!url || typeof Audio === "undefined") return;
  const audio = new Audio(url);
  audio.volume = Math.min(1, Math.max(0, volume / 100));
  // Bloqué tant que la page n'a reçu aucun geste : on n'insiste pas.
  audio.play().catch(() => {});
}

function ToastContent({ view, more }) {
  return (
    <div className={styles.toast}>
      <span
        className={`${styles.toastIcon} ${styles[`tone_${view.tone}`] || ""}`.trim()}
        aria-hidden
      >
        <Icon icon={view.icon} />
      </span>
      <span className={styles.toastText}>
        <span className={styles.toastHeadline}>{view.headline}</span>
        {view.subject ? <span className={styles.toastSubject}>{view.subject}</span> : null}
        {view.excerpt ? <span className={styles.toastExcerpt}>{view.excerpt}</span> : null}
        {more ? <span className={styles.toastMore}>{more}</span> : null}
      </span>
    </div>
  );
}

function showDesktop(item, view, copy, onOpen) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (window.Notification.permission !== "granted") return;
  try {
    const body = [view.subject, view.excerpt].filter(Boolean).join("\n");
    const notification = new window.Notification(view.headline || copy.title, {
      body,
      tag: `veritas-notification-${item.id}`,
      icon: "/favicon.svg",
    });
    notification.onclick = () => {
      window.focus();
      onOpen(item);
      notification.close();
    };
  } catch {
    /* certains navigateurs refusent hors service worker : la fenêtre in-app suffit */
  }
}

/**
 * Construit l'annonceur enregistré par la cloche.
 * `onOpen(item)` : ouvre la notification (marque lue + navigue).
 */
export function createNotificationAnnouncer({ getCopy, getLocale, onOpen }) {
  return (items, delivery = {}) => {
    const copy = getCopy();
    const locale = getLocale();
    const fresh = (Array.isArray(items) ? items : []).filter(
      (item) => item?.id && claim(String(item.id)),
    );
    if (!fresh.length) return;
    const visible = typeof document === "undefined" || document.visibilityState === "visible";
    const focused = visible && (typeof document.hasFocus !== "function" || document.hasFocus());

    if (delivery.sound) playSound();

    if (delivery.toast !== false && visible) {
      const shown = fresh.slice(0, MAX_TOASTS);
      const rest = fresh.length - shown.length;
      shown.forEach((item, index) => {
        const view = describeNotification(item, copy, locale);
        const more =
          index === shown.length - 1 && rest > 0
            ? interpolate(copy.toastMore, { count: rest })
            : "";
        toast(<ToastContent view={view} more={more} />, {
          toastId: `notification-${item.id}`,
          icon: false,
          autoClose: 7000,
          className: styles.toastShell,
          onClick: () => onOpen(item),
        });
      });
    }

    if (delivery.desktop && !focused) {
      const [first, ...others] = fresh;
      const view = describeNotification(first, copy, locale);
      if (others.length) {
        view.excerpt = [view.excerpt, interpolate(copy.desktopMore, { count: others.length })]
          .filter(Boolean)
          .join("\n");
      }
      showDesktop(first, view, copy, onOpen);
    }
  };
}

/** Joue le son tout de suite (bouton de test des préférences). */
export function previewNotificationSound() {
  lastSoundAt = 0;
  return playSound();
}
