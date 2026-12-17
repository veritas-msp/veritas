import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import { uiKitLayoutsStyles as kit } from "../../UiKit";
import styles from "./EquipmentInventoryPage.module.css";

const MENU_WIDTH = 288;
const MENU_GAP = 6;
const VIEWPORT_MARGIN = 8;

/**
 * Pastille de filtre de la barre d’outils (même forme que les pastilles de statut) qui ouvre
 * une liste à cocher avec recherche. Le menu est rendu dans <body> : la rangée de pastilles
 * défile horizontalement et couperait un menu positionné dedans.
 */
export default function InventoryFilterMenu({
  icon,
  label,
  selectedCount = 0,
  options = [],
  onToggle,
  onClear,
  searchPlaceholder,
  clearSearchLabel,
  clearLabel,
  emptyLabel,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const disabled = options.length === 0 && selectedCount === 0;

  const place = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(MENU_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, viewportWidth - width - VIEWPORT_MARGIN),
    );
    const top = rect.bottom + MENU_GAP;
    const maxHeight = Math.max(180, Math.min(400, viewportHeight - top - VIEWPORT_MARGIN));
    setPosition({ top, left, width, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return undefined;
    }
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    const onPointerDown = (event) => {
      if (buttonRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) =>
      String(option.label || "")
        .toLowerCase()
        .includes(q),
    );
  }, [options, query]);

  const active = selectedCount > 0;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`${layout.statusChip} ${active ? layout.statusChipActive : ""} ${
          disabled ? layout.statusChipDisabled : ""
        } ${styles.menuChip} ${open ? styles.menuChipOpen : ""}`}
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={layout.statusChipIcon}>
          <Icon icon={icon} />
        </span>
        <span className={layout.statusChipLabel}>{label}</span>
        {active ? <span className={layout.statusChipCount}>{selectedCount}</span> : null}
        <Icon icon="mdi:chevron-down" className={styles.menuChipChevron} aria-hidden />
      </button>
      {open && position
        ? createPortal(
            <div
              ref={menuRef}
              className={styles.filterMenu}
              role="dialog"
              aria-label={label}
              style={{
                top: position.top,
                left: position.left,
                width: position.width,
                maxHeight: position.maxHeight,
              }}
            >
              <div className={styles.filterMenuHead}>
                <span className={styles.filterMenuTitle}>{label}</span>
                <button
                  type="button"
                  className={`${styles.filterMenuClear}${active ? "" : ` ${styles.filterMenuClearHidden}`}`}
                  onClick={onClear}
                  disabled={!active}
                  tabIndex={active ? undefined : -1}
                  aria-hidden={!active}
                >
                  {clearLabel}
                </button>
              </div>
              <div className={`${kit.searchBox} ${kit.searchBoxFluid} ${styles.filterMenuSearch}`}>
                <Icon icon="mdi:magnify" className={kit.searchIcon} aria-hidden />
                <input
                  ref={searchRef}
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  className={kit.searchInput}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchPlaceholder}
                  autoComplete="off"
                  aria-label={searchPlaceholder}
                />
                {query ? (
                  <button
                    type="button"
                    className={kit.searchClear}
                    onClick={() => setQuery("")}
                    aria-label={clearSearchLabel}
                  >
                    <Icon icon="mdi:close" aria-hidden />
                  </button>
                ) : null}
              </div>
              <div className={styles.filterMenuList}>
                {visibleOptions.length === 0 ? (
                  <p className={styles.facetEmpty}>{emptyLabel}</p>
                ) : (
                  visibleOptions.map((option) => {
                    const blocked = option.count === 0 && !option.active;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        className={`${styles.facetOption} ${option.active ? styles.facetOptionActive : ""} ${
                          blocked ? styles.facetOptionDisabled : ""
                        }`}
                        onClick={() => onToggle?.(option.id)}
                        disabled={blocked}
                        aria-pressed={option.active}
                      >
                        <span
                          className={`${styles.facetCheck} ${option.active ? styles.facetCheckOn : ""}`}
                          aria-hidden
                        >
                          {option.active ? <Icon icon="mdi:check" width={12} height={12} /> : null}
                        </span>
                        {option.leading || null}
                        <span className={styles.facetOptionLabel}>{option.label}</span>
                        <span className={styles.facetOptionCount}>{option.count}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
