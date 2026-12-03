import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import useMediaQuery from "../../hooks/useMediaQuery";
import styles from "./EnterpriseDetailPage.module.css";

const CLOSE_ANIMATION_MS = 200;

function readHidden(storageKey) {
  if (!storageKey) return false;
  try {
    return window.localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

/**
 * Colonne d'informations des fiches (entreprise, contact, prestataire).
 * - Grand écran : colonne masquable, le choix est mémorisé sur l'appareil.
 * - Tablette (≤ 1200 px) : tiroir qui glisse depuis la droite par-dessus le contenu,
 *   fermé par défaut, au lieu d'être empilé sous le contenu.
 * La fermeture joue une animation de sortie avant de masquer réellement la colonne.
 */
export function useInfoAside(storageKey) {
  const compact = useMediaQuery("(max-width: 1200px)");
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [pinnedHidden, setPinnedHidden] = useState(() => readHidden(storageKey));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  // Pas d'animation au premier affichage de la fiche : seulement quand on plie / déplie.
  const [animated, setAnimated] = useState(false);
  const timerRef = useRef(null);
  const hidden = compact ? !drawerOpen : pinnedHidden;

  const applyHidden = useCallback(
    (nextHidden) => {
      if (compact) {
        setDrawerOpen(!nextHidden);
        return;
      }
      setPinnedHidden(nextHidden);
      if (!storageKey) return;
      try {
        window.localStorage.setItem(storageKey, nextHidden ? "1" : "0");
      } catch {
        /* stockage indisponible : le choix vaut pour la session */
      }
    },
    [compact, storageKey],
  );

  const setOpen = useCallback(
    (open) => {
      window.clearTimeout(timerRef.current);
      setAnimated(true);
      if (open) {
        setClosing(false);
        applyHidden(false);
        return;
      }
      if (hidden) return;
      if (reduceMotion) {
        applyHidden(true);
        return;
      }
      setClosing(true);
      timerRef.current = window.setTimeout(() => {
        setClosing(false);
        applyHidden(true);
      }, CLOSE_ANIMATION_MS);
    },
    [applyHidden, hidden, reduceMotion],
  );

  const toggle = useCallback(() => setOpen(hidden || closing), [closing, hidden, setOpen]);
  const close = useCallback(() => setOpen(false), [setOpen]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  useEffect(() => {
    if (compact) return;
    window.clearTimeout(timerRef.current);
    setClosing(false);
    setDrawerOpen(false);
  }, [compact]);
  useEffect(() => {
    if (!compact || !drawerOpen) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, compact, drawerOpen]);

  return {
    compact,
    hidden,
    closing,
    drawerOpen: compact && !hidden,
    toggle,
    close,
    gridClassName: `${hidden ? styles.pageGridAsideHidden : ""} ${compact ? styles.pageGridAsideDrawer : ""}`,
    asideClassName: `${compact ? styles.asideDrawer : ""} ${animated ? styles.asideAnimated : ""} ${closing ? styles.asideClosing : ""}`,
  };
}

/** Onglet du bord droit qui plie / déplie la colonne, et voile du tiroir sur tablette. */
export function InfoAsideToggle({ aside, controls, showLabel, hideLabel }) {
  const collapsed = aside.hidden || aside.closing;
  const label = collapsed
    ? showLabel || "Afficher les informations"
    : hideLabel || "Masquer les informations";
  return (
    <>
      <button
        type="button"
        className={`${styles.asideToggle} ${collapsed ? styles.asideToggleCollapsed : ""} ${aside.drawerOpen ? styles.asideToggleDrawerOpen : ""} ${aside.drawerOpen && aside.closing ? styles.asideToggleClosing : ""}`.trim()}
        onClick={aside.toggle}
        aria-controls={controls}
        aria-expanded={!collapsed}
        title={label}
        aria-label={label}
      >
        <Icon icon={collapsed ? "mdi:chevron-left" : "mdi:chevron-right"} aria-hidden />
      </button>
      {aside.drawerOpen ? (
        <div
          className={`${styles.asideDrawerBackdrop} ${aside.closing ? styles.asideDrawerBackdropClosing : ""}`.trim()}
          aria-hidden
          onClick={aside.close}
        />
      ) : null}
    </>
  );
}
