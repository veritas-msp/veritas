import { useCallback, useEffect, useRef, useState } from "react";

import { fetchNotificationSounds } from "../../../api/notifications/notificationSounds";
import {
  BUILTIN_SOUND_URL,
  resolveSoundUrl,
} from "../../../utils/notifications/notificationSoundPlayer";
import { DEFAULT_ALERT_ANIMATION, normalizeAlertAnimation } from "./alertPopupAnimations";
import { DEFAULT_RESOLVED_NOTICE, normalizeResolvedNotice } from "./resolvedNoticeSettings";

const STORAGE_KEY = "veritas.supervision.alertSound";
/** Une rafale d'événements ne joue le son qu'une fois. */
const MIN_GAP_MS = 4000;
/** Les réglages d'admin sont relus de temps en temps (écran TV ouvert des jours). */
const CONFIG_REFRESH_MS = 5 * 60 * 1000;

const DEFAULT_CONFIG = {
  usages: {
    supervision_new_critical: "builtin",
    supervision_new_warning: "builtin",
    supervision_resolved: "none",
  },
  volume: 80,
};

function readEnabled() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * Sons du centre de supervision (écran TV), réglés dans Administration › Paramètres des alertes :
 * un son par usage (nouvelle alerte critique, warning, alerte résolue) et un volume.
 *
 * Les navigateurs bloquent le son tant que personne n'a interagi avec la page : `blocked`
 * passe alors à true (la page propose « Activer le son ») et le premier clic, n'importe où,
 * débloque l'audio. Le choix son activé / coupé est gardé sur ce poste.
 */
export function useSupervisionAlertSound() {
  const [enabled, setEnabled] = useState(readEnabled);
  // Sans aucun geste sur la page (TV allumée directement sur le centre), le son sera bloqué :
  // on le signale tout de suite plutôt qu'à la première alerte manquée.
  const [blocked, setBlocked] = useState(
    () => typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === false,
  );
  const configRef = useRef(DEFAULT_CONFIG);
  // Animation de la popup « Nouvelle alerte », réglée au même endroit que les sons.
  const [animation, setAnimation] = useState(DEFAULT_ALERT_ANIMATION);
  // Avis « Alerte résolue » (coin, durée, animation), réglé au même endroit.
  const [resolvedNotice, setResolvedNotice] = useState(DEFAULT_RESOLVED_NOTICE);
  const audiosRef = useRef(new Map());
  const lastPlayRef = useRef(new Map());

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchNotificationSounds()
        .then((data) => {
          if (cancelled || !data?.usages) return;
          configRef.current = {
            usages: { ...DEFAULT_CONFIG.usages, ...data.usages },
            volume: Number.isFinite(Number(data.volume)) ? Number(data.volume) : 80,
          };
          setAnimation(normalizeAlertAnimation(data.animation));
          setResolvedNotice(normalizeResolvedNotice(data.resolvedNotice));
        })
        .catch(() => {
          /* hors ligne ou pas de droit : on garde le son Veritas */
        });
    load();
    const timer = setInterval(load, CONFIG_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  /** Un élément <audio> par fichier, préchargé et réutilisé. */
  const audioFor = useCallback((url) => {
    if (!url || typeof Audio === "undefined") return null;
    let el = audiosRef.current.get(url);
    if (!el) {
      el = new Audio(url);
      el.preload = "auto";
      audiosRef.current.set(url, el);
    }
    el.volume = Math.min(1, Math.max(0, configRef.current.volume / 100));
    return el;
  }, []);

  const start = useCallback((el) => {
    el.currentTime = 0;
    return el
      .play()
      .then(() => setBlocked(false))
      .catch((err) => {
        if (err?.name === "NotAllowedError") setBlocked(true);
      });
  }, []);

  // Premier geste de l'utilisateur : on « réveille » l'audio pour lever le blocage.
  useEffect(() => {
    const unlock = () => {
      const el = audioFor(BUILTIN_SOUND_URL);
      if (!el) return;
      el.muted = true;
      el.play()
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
          setBlocked(false);
        })
        .catch(() => {
          el.muted = false;
        });
    };
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [audioFor]);

  /** Joue le son réglé pour `usage` (« supervision_new_critical »…), au plus une fois par rafale. */
  const play = useCallback(
    (usage = "supervision_new_warning") => {
      if (!enabled) return;
      const url = resolveSoundUrl(configRef.current.usages[usage]);
      if (!url) return;
      const now = Date.now();
      if (now - (lastPlayRef.current.get(usage) || 0) < MIN_GAP_MS) return;
      lastPlayRef.current.set(usage, now);
      const el = audioFor(url);
      if (el) start(el);
    },
    [audioFor, enabled, start],
  );

  /** Joue tout de suite le son d'une nouvelle alerte (bouton « Activer le son » / activation). */
  const preview = useCallback(() => {
    const url =
      resolveSoundUrl(configRef.current.usages.supervision_new_warning) || BUILTIN_SOUND_URL;
    const el = audioFor(url);
    if (!el) return;
    el.muted = false;
    start(el);
  }, [audioFor, start]);

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
      } catch {
        /* stockage indisponible : le choix vaut pour la session */
      }
      return next;
    });
    // Le clic sur le bouton est lui-même un geste : on en profite pour faire entendre le son.
    if (!enabled) preview();
  }, [enabled, preview]);

  return { enabled, blocked, play, toggle, preview, animation, resolvedNotice };
}
