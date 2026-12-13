import { useLayoutEffect, useRef } from "react";
import styles from "../uiKitSlidingIndicator.module.css";

/** Entrée active par défaut : `aria-current` (page, true, step…) ou `aria-selected="true"`. */
export const SLIDING_INDICATOR_DEFAULT_SELECTOR =
  '[aria-current]:not([aria-current="false"]), [aria-selected="true"]';

const TRACK_ATTR = "data-slide-track";
const READY_ATTR = "data-slide-ready";
const ACTIVE_ATTR = "data-slide-active";
const WATCHED_ATTRIBUTES = [
  "aria-current",
  "aria-selected",
  "aria-pressed",
  "aria-checked",
  "class",
  "hidden",
];
/** Après un changement d'entrée, les mesures suivantes (graisse, icône) restent animées. */
const MOVE_WINDOW_MS = 450;
/**
 * Dernière position par `memoryKey`. Un menu rendu à nouveau ailleurs à chaque changement
 * (onglets répétés dans la barre de chaque vue) part de la position laissée par l'instance
 * précédente, si elle vient d'être démontée.
 */
const SLIDE_MEMORY = new Map();
const MEMORY_MS = 1000;

function escapeClassName(name) {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(name);
  return name.replace(/[^\w-]/g, (ch) => `\\${ch}`);
}

/** Sélecteur de l'entrée active : `selector`, sinon les classes `activeClassName`. */
export function buildSlidingIndicatorSelector(selector, activeClassName) {
  if (selector) return selector;
  const classes = String(activeClassName || "")
    .split(/\s+/)
    .filter(Boolean);
  if (classes.length) return classes.map((name) => `.${escapeClassName(name)}`).join("");
  return SLIDING_INDICATOR_DEFAULT_SELECTOR;
}

const roundPx = (value) => Math.round(value * 100) / 100;

/**
 * Boîte de `el` dans le repère du conteneur (bord intérieur, contenu défilant compris).
 * Base : valeurs de mise en page (offset*), insensibles aux transformations (`:active`,
 * entrées animées, ouverture de modale). Elles sont entières : quand le rectangle affiché
 * s'en écarte de moins d'un pixel, on garde sa valeur exacte (entrées centrées au
 * demi-pixel, onglets de largeur fractionnaire).
 */
export function measureSlidingTarget(el, track) {
  if (!el || !track || !el.isConnected || el.offsetParent === null) return null;
  let width = el.offsetWidth;
  let height = el.offsetHeight;
  if (width < 1 && height < 1) return null;
  let top = el.offsetTop;
  let left = el.offsetLeft;
  let node = el.offsetParent;
  while (node && node !== track && track.contains(node)) {
    top += node.offsetTop + node.clientTop - node.scrollTop;
    left += node.offsetLeft + node.clientLeft - node.scrollLeft;
    node = node.offsetParent;
  }
  const trackRect = track.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  const shownTop = rect.top - trackRect.top - track.clientTop + track.scrollTop;
  const shownLeft = rect.left - trackRect.left - track.clientLeft + track.scrollLeft;
  if (node !== track) {
    // Chaîne d'offsetParent qui contourne le conteneur : repli sur les rectangles affichés.
    top = shownTop;
    left = shownLeft;
  } else {
    if (Math.abs(shownTop - top) < 1) top = shownTop;
    if (Math.abs(shownLeft - left) < 1) left = shownLeft;
    if (Math.abs(rect.width - width) < 1) width = rect.width;
    if (Math.abs(rect.height - height) < 1) height = rect.height;
  }
  return {
    top: roundPx(top),
    left: roundPx(left),
    width: roundPx(width),
    height: roundPx(height),
  };
}

function findActive(track, selector, indicator) {
  let matches;
  try {
    matches = track.querySelectorAll(selector);
  } catch {
    return null;
  }
  for (const el of matches) {
    if (el !== indicator) return el;
  }
  return null;
}

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Pastille (ou soulignement) qui glisse vers l'entrée active d'un menu.
 *
 * À poser comme enfant direct du conteneur des entrées : le parent devient le repère
 * (`data-slide-track`), l'entrée active est trouvée par `selector` / `activeClassName`
 * (par défaut `aria-current` ou `aria-selected="true"`) et perd son fond statique tant que
 * la pastille est affichée (`data-slide-active`). Le premier placement est instantané ;
 * ensuite seul un changement d'entrée anime (redimensionnements, repli de la sidebar,
 * défilement et entrées ajoutées suivent sans retard). `prefers-reduced-motion` coupe
 * l'animation.
 *
 * variant : "accent" (défaut) | "surface" | "solid" | "underline" | "none" (la classe
 *   `className` du menu donne alors seule l'apparence).
 * matchRadius : recopie l'arrondi calculé de l'entrée active (suit les thèmes).
 * memoryKey : clé partagée par les instances d'un même menu remonté à chaque changement
 *   d'entrée ; la nouvelle instance glisse depuis la position de la précédente.
 * clearActive : ce que l'entrée active perd pendant que la pastille est posée —
 *   "all" (fond, couleur de bordure, ombre ; défaut) ou "background" (fond seul, quand
 *   la bordure de l'entrée sert de séparateur).
 */
export default function UiKitSlidingIndicator({
  selector,
  activeClassName,
  variant = "accent",
  className = "",
  matchRadius = variant !== "underline",
  clearActive = "all",
  memoryKey = "",
}) {
  const indicatorRef = useRef(null);
  const updateRef = useRef(null);
  const activeSelector = buildSlidingIndicatorSelector(selector, activeClassName);
  const readyValue = clearActive === "background" ? "background" : "all";

  useLayoutEffect(() => {
    const indicator = indicatorRef.current;
    const track = indicator?.parentElement;
    if (!indicator || !track) return undefined;

    track.setAttribute(TRACK_ATTR, "");
    let active = null;
    let placed = false;
    let lastKey = "";
    let movingUntil = 0;
    let observedForActive = [];
    let disposed = false;

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => update()) : null;

    const observeActiveChain = (el) => {
      if (!resizeObserver) return;
      observedForActive.forEach((node) => resizeObserver.unobserve(node));
      observedForActive = [];
      let node = el;
      while (node && node !== track) {
        resizeObserver.observe(node);
        observedForActive.push(node);
        node = node.parentElement;
      }
    };

    const hide = () => {
      if (!placed) return;
      placed = false;
      lastKey = "";
      indicator.style.opacity = "";
      // Pastille masquée sans taille : elle ne doit pas compter dans le défilement du menu.
      indicator.style.transform = "";
      indicator.style.width = "";
      indicator.style.height = "";
      track.removeAttribute(READY_ATTR);
    };

    function update() {
      if (disposed) return;
      const next = findActive(track, activeSelector, indicator);
      if (next !== active) {
        active?.removeAttribute(ACTIVE_ATTR);
        next?.setAttribute(ACTIVE_ATTR, "");
        if (placed && next) movingUntil = now() + MOVE_WINDOW_MS;
        active = next;
        observeActiveChain(next);
      }
      const box = active ? measureSlidingTarget(active, track) : null;
      if (!box) {
        hide();
        return;
      }
      const radius = matchRadius ? window.getComputedStyle(active).borderRadius : "";
      const key = `${box.left}:${box.top}:${box.width}:${box.height}:${radius}`;
      if (placed && key === lastKey) return;

      let animate = placed && now() < movingUntil;
      const from = !placed && memoryKey ? SLIDE_MEMORY.get(memoryKey) : null;
      if (from && now() - from.at < MEMORY_MS && from.key !== key) {
        // Pose à l'ancienne position sans transition, puis glisse vers la nouvelle.
        indicator.style.transition = "none";
        indicator.style.transform = `translate3d(${from.box.left}px, ${from.box.top}px, 0)`;
        indicator.style.width = `${from.box.width}px`;
        indicator.style.height = `${from.box.height}px`;
        indicator.style.borderRadius = from.radius;
        indicator.style.opacity = "1";
        void indicator.offsetWidth;
        indicator.style.transition = "";
        movingUntil = now() + MOVE_WINDOW_MS;
        animate = true;
      }
      if (!animate) indicator.style.transition = "none";
      indicator.style.transform = `translate3d(${box.left}px, ${box.top}px, 0)`;
      indicator.style.width = `${box.width}px`;
      indicator.style.height = `${box.height}px`;
      indicator.style.borderRadius = radius;
      indicator.style.opacity = "1";
      if (!animate) {
        // Valide la position sans transition avant de la réactiver.
        void indicator.offsetWidth;
        indicator.style.transition = "";
      }
      placed = true;
      lastKey = key;
      if (memoryKey) SLIDE_MEMORY.set(memoryKey, { box, radius, key, at: now() });
      track.setAttribute(READY_ATTR, readyValue);
    }
    updateRef.current = update;

    if (resizeObserver) {
      resizeObserver.observe(track);
      Array.from(track.children).forEach((child) => {
        if (child !== indicator) resizeObserver.observe(child);
      });
    }

    const mutationObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver((records) => {
            const relevant = records.some((record) => record.target !== indicator);
            if (relevant) update();
          })
        : null;
    mutationObserver?.observe(track, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: WATCHED_ATTRIBUTES,
    });
    // Changement de thème / skin : l'arrondi des entrées change.
    const themeObserver =
      typeof MutationObserver !== "undefined" ? new MutationObserver(() => update()) : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-skin", "data-mode", "data-theme"],
    });

    const onScroll = () => update();
    track.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", update);
    const lateTimer = window.setTimeout(update, 120);
    document.fonts?.ready?.then?.(() => update());

    update();

    return () => {
      disposed = true;
      // Le délai de reprise compte à partir du démontage, pas du dernier placement.
      const remembered = memoryKey ? SLIDE_MEMORY.get(memoryKey) : null;
      if (remembered && placed) remembered.at = now();
      window.clearTimeout(lateTimer);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      themeObserver?.disconnect();
      track.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", update);
      active?.removeAttribute(ACTIVE_ATTR);
      track.removeAttribute(READY_ATTR);
      track.removeAttribute(TRACK_ATTR);
      indicator.style.opacity = "";
      updateRef.current = null;
    };
  }, [activeSelector, matchRadius, readyValue, memoryKey]);

  // Rendu du menu (entrée active changée par un clic, une route, une recherche…) :
  // mesure dans le même commit, avant affichage.
  useLayoutEffect(() => {
    updateRef.current?.();
  });

  const variantClass = variant && variant !== "none" ? styles[variant] || "" : "";
  return (
    <span
      ref={indicatorRef}
      aria-hidden="true"
      data-slide-indicator=""
      className={[styles.indicator, variantClass, className].filter(Boolean).join(" ")}
    />
  );
}
