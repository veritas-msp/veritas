import { Icon } from "@iconify/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import styles from "./SupervisionOpsQueue.module.css";

/** Menu d'actions d'une ligne : libellés en clair, rendu par-dessus la page (jamais coupé). */
export default function SupervisionRowMenu({ anchor, entries, onClose }) {
  const menuRef = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menu = menuRef.current;
    const height = menu ? menu.offsetHeight : 0;
    const width = menu ? menu.offsetWidth : 220;
    const below = rect.bottom + 4 + height <= window.innerHeight - 8;
    setPos({
      top: below ? rect.bottom + 4 : Math.max(8, rect.top - 4 - height),
      left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
    });
  }, [anchor, entries.length]);
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current?.contains(event.target) || anchor?.contains(event.target)) return;
      onClose?.();
    };
    const handleKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    const handleScroll = () => onClose?.();
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleScroll);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleScroll);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div
      ref={menuRef}
      className={styles.rowMenu}
      role="menu"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: "hidden" }}
      onClick={(e) => e.stopPropagation()}
    >
      {entries.map((entry) =>
        entry.separator ? (
          <div key={entry.key} className={styles.rowMenuSep} role="separator" />
        ) : (
          <button
            key={entry.key}
            type="button"
            role="menuitem"
            className={`${styles.rowMenuItem} ${entry.danger ? styles.rowMenuItemDanger : ""}`}
            disabled={entry.disabled}
            onClick={() => {
              onClose?.();
              entry.onClick?.();
            }}
          >
            <Icon icon={entry.icon} aria-hidden />
            <span>{entry.label}</span>
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
