import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import menuStyles from "../../../EquipmentPage/detail/EmbeddedEquipmentActionsMenu.module.css";
import styles from "./CyberExportMenu.module.css";

const MENU_GAP = 6;
const VIEWPORT_PADDING = 8;
const DEFAULT_COPY = {
  button: "Exporter",
  pdf: "Exporter en PDF",
  csv: "Exporter en CSV",
  busy: "Export en cours…",
};

function getMenuPosition(triggerEl, menuEl, align) {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  const width = menuEl?.offsetWidth || 220;
  const height = menuEl?.offsetHeight || 96;
  let left = align === "start" ? rect.left : rect.right - width;
  left = Math.min(Math.max(VIEWPORT_PADDING, left), window.innerWidth - width - VIEWPORT_PADDING);
  let top = rect.bottom + MENU_GAP;
  if (top + height > window.innerHeight - VIEWPORT_PADDING) top = rect.top - height - MENU_GAP;
  return { position: "fixed", top: Math.max(VIEWPORT_PADDING, top), left, zIndex: 10050 };
}

/**
 * Bouton « Exporter » d'une vue Cyber & Cloud : ouvre un petit menu PDF / CSV.
 * `onExport(format)` reçoit "pdf" ou "csv".
 */
export default function CyberExportMenu({
  onExport,
  copy = null,
  label = "",
  busy = false,
  disabled = false,
  triggerClassName = "",
  showLabel = false,
  align = "end",
  tabIndex,
}) {
  const text = { ...DEFAULT_COPY, ...(copy || {}) };
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const buttonLabel = busy ? text.busy : label || text.button;

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    setMenuStyle(getMenuPosition(triggerRef.current, menuRef.current, align));
  }, [open, align]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const handlePointer = (event) => {
      if (triggerRef.current?.contains(event.target) || menuRef.current?.contains(event.target)) {
        return;
      }
      close();
    };
    const handleKey = (event) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  useEffect(() => {
    if (busy || disabled) setOpen(false);
  }, [busy, disabled]);

  const choose = (format) => {
    setOpen(false);
    onExport?.(format);
  };

  const menu = open ? (
    <div
      ref={menuRef}
      className={menuStyles.menu}
      style={
        menuStyle || { position: "fixed", top: 0, left: 0, visibility: "hidden", zIndex: 10050 }
      }
      role="menu"
      aria-label={label || text.button}
    >
      <button
        type="button"
        role="menuitem"
        className={menuStyles.menuItem}
        onClick={() => choose("pdf")}
      >
        <Icon icon="mdi:file-pdf-box" width={18} height={18} aria-hidden />
        <span className={menuStyles.menuItemLabel}>{text.pdf}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={menuStyles.menuItem}
        onClick={() => choose("csv")}
      >
        <Icon icon="mdi:file-delimited-outline" width={18} height={18} aria-hidden />
        <span className={menuStyles.menuItemLabel}>{text.csv}</span>
      </button>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName || undefined}
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled || busy}
        title={buttonLabel}
        aria-label={buttonLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        tabIndex={tabIndex}
      >
        <Icon
          icon={busy ? "mdi:loading" : "mdi:tray-arrow-down"}
          className={busy ? styles.spin : undefined}
          aria-hidden
        />
        {showLabel ? <span className={styles.triggerLabel}>{buttonLabel}</span> : null}
      </button>
      {menu && typeof document !== "undefined" ? createPortal(menu, document.body) : null}
    </>
  );
}
