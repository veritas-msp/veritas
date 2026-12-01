import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "veritas.supervision.alertSound";
const SOUND_URL = `${import.meta.env.BASE_URL || "/"}sounds/supervision-alert.wav`;
/** Une rafale d'alertes ne joue le son qu'une fois. */
const MIN_GAP_MS = 4000;

function readEnabled() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * Son des nouvelles alertes du centre de supervision (écran TV).
 *
 * Les navigateurs bloquent le son tant que personne n'a interagi avec la page : dans ce
 * cas `blocked` passe à true (la page propose « Activer le son ») et le premier clic,
 * n'importe où, débloque l'audio. Le choix son activé / coupé est gardé sur ce poste.
 */
export function useSupervisionAlertSound() {
  const [enabled, setEnabled] = useState(readEnabled);
  // Sans aucun geste sur la page (TV allumée directement sur le centre), le son sera bloqué :
  // on le signale tout de suite plutôt qu'à la première alerte manquée.
  const [blocked, setBlocked] = useState(
    () => typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === false,
  );
  const audioRef = useRef(null);
  const lastPlayRef = useRef(0);

  const audio = useCallback(() => {
    if (!audioRef.current && typeof Audio !== "undefined") {
      audioRef.current = new Audio(SOUND_URL);
      audioRef.current.preload = "auto";
    }
    return audioRef.current;
  }, []);

  // Premier geste de l'utilisateur : on « réveille » l'audio pour lever le blocage.
  useEffect(() => {
    const unlock = () => {
      const el = audio();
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
  }, [audio]);

  const play = useCallback(() => {
    if (!enabled) return;
    const now = Date.now();
    if (now - lastPlayRef.current < MIN_GAP_MS) return;
    lastPlayRef.current = now;
    const el = audio();
    if (!el) return;
    el.currentTime = 0;
    el.play()
      .then(() => setBlocked(false))
      .catch((err) => {
        if (err?.name === "NotAllowedError") setBlocked(true);
      });
  }, [audio, enabled]);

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
    // Le clic sur le bouton est lui-même un geste : on en profite pour tester le son.
    const el = audio();
    if (el && !enabled) {
      el.currentTime = 0;
      el.play()
        .then(() => setBlocked(false))
        .catch(() => {});
    }
  }, [audio, enabled]);

  /** Joue le son tout de suite (bouton « Activer le son ») : débloque et fait entendre le son. */
  const preview = useCallback(() => {
    const el = audio();
    if (!el) return;
    el.muted = false;
    el.currentTime = 0;
    el.play()
      .then(() => setBlocked(false))
      .catch(() => {});
  }, [audio]);

  return { enabled, blocked, play, toggle, preview };
}
