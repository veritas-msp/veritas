import { useCallback, useRef, useState } from "react";
import styles from "./TicketSalesDetailPage.module.css";

/* Séparateur entre la discussion et le volet des tâches d'une prestation.
   La largeur choisie est gardée dans le navigateur ; un double-clic rend la
   répartition par défaut (le volet des tâches prend la plus grande part). */

const STORAGE_KEY = "veritas.salesTicket.tasksPaneWidth";
export const TASKS_PANE_MIN_WIDTH = 340;
// Comme la grille (TicketSalesDetailPage.module.css) : la réponse tient sur une ligne.
const CENTER_PANE_MIN_WIDTH = 500;
const KEYBOARD_STEP = 32;
const TRACK_VAR = "--sales-tasks-track";

export function readStoredTasksPaneWidth() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const value = Math.round(Number(raw));
    return raw && Number.isFinite(value) && value >= TASKS_PANE_MIN_WIDTH ? value : null;
  } catch {
    return null;
  }
}

function storeTasksPaneWidth(width) {
  try {
    if (width == null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(width));
  } catch {
    /* stockage indisponible (navigation privée) : la largeur vaut pour la session */
  }
}

/** Valeur de la piste CSS du volet des tâches pour une largeur choisie (null = par défaut). */
export function tasksPaneTrack(width) {
  return width ? `minmax(min(${TASKS_PANE_MIN_WIDTH}px, 28%), ${width}px)` : undefined;
}

export default function SalesPaneResizer({
  layoutRef,
  centerRef,
  rightRef,
  width,
  onChange,
  copy,
}) {
  const dragRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const measure = useCallback(() => {
    const center = centerRef.current?.getBoundingClientRect();
    const right = rightRef.current?.getBoundingClientRect();
    if (!center || !right) return null;
    const gap = Math.max(0, right.left - center.right);
    const max = Math.max(
      TASKS_PANE_MIN_WIDTH,
      Math.floor(right.right - center.left - gap - CENTER_PANE_MIN_WIDTH),
    );
    return { current: Math.round(right.width), max };
  }, [centerRef, rightRef]);

  const clampWidth = (value, max) =>
    Math.round(Math.min(Math.max(value, TASKS_PANE_MIN_WIDTH), max));

  // Pendant le glissé, la piste est posée directement sur la grille : la page
  // (très lourde) n'est rendue qu'une fois, au relâchement.
  const previewWidth = (value) => {
    layoutRef.current?.style.setProperty(TRACK_VAR, tasksPaneTrack(value));
  };

  const commit = (value) => {
    storeTasksPaneWidth(value);
    onChange(value);
  };

  const handlePointerDown = (event) => {
    if (event.button !== 0) return;
    const bounds = measure();
    if (!bounds) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startWidth: bounds.current,
      max: bounds.max,
      last: bounds.current,
      moved: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const next = clampWidth(drag.startWidth + (drag.startX - event.clientX), drag.max);
    if (next === drag.last) return;
    drag.last = next;
    drag.moved = true;
    previewWidth(next);
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.moved) commit(drag.last);
  };

  const handleKeyDown = (event) => {
    const bounds = measure();
    if (!bounds) return;
    let next = null;
    if (event.key === "ArrowLeft") next = bounds.current + KEYBOARD_STEP;
    else if (event.key === "ArrowRight") next = bounds.current - KEYBOARD_STEP;
    else if (event.key === "Home") next = bounds.max;
    else if (event.key === "End") next = TASKS_PANE_MIN_WIDTH;
    else if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      commit(null);
      return;
    }
    if (next == null) return;
    event.preventDefault();
    commit(clampWidth(next, bounds.max));
  };

  return (
    // Séparateur focalisable (motif « window splitter » de l'ARIA APG).
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={copy.label}
      aria-valuemin={TASKS_PANE_MIN_WIDTH}
      aria-valuenow={width || undefined}
      tabIndex={0}
      title={copy.title}
      className={`${styles.paneResizer} ${dragging ? styles.paneResizerActive : ""}`.trim()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => commit(null)}
      onKeyDown={handleKeyDown}
    />
  );
}
