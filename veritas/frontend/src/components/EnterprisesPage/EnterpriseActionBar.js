import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import EquipmentHoverIcon, { QUICK_ACTION_ANIMATED } from "../EquipmentPage/EquipmentHoverIcon";
import ProFeatureBadge from "../Misc/ProFeature/ProFeatureBadge";
import styles from "./EnterpriseActionBar.module.css";

const MENU_GAP = 6;
const VIEWPORT_PAD = 8;

/** Menu aligné sur le bord droit du bouton « Plus », ouvert vers le haut s'il manque de place. */
function getMenuPosition(triggerEl, menuEl) {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  const width = menuEl?.offsetWidth || 288;
  const height = menuEl?.offsetHeight || 360;
  const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP - VIEWPORT_PAD;
  const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PAD;
  let left = rect.right - width;
  left = Math.min(left, window.innerWidth - width - VIEWPORT_PAD);
  left = Math.max(VIEWPORT_PAD, left);
  const openUp = height > spaceBelow && spaceAbove > spaceBelow;
  const top = openUp
    ? Math.max(VIEWPORT_PAD, rect.top - MENU_GAP - Math.min(height, spaceAbove))
    : rect.bottom + MENU_GAP;
  return {
    top,
    left,
    maxHeight: Math.max(160, openUp ? spaceAbove : spaceBelow),
  };
}

function useHoverAnimation(animId, disabled) {
  const animRef = useRef(null);
  return {
    animRef,
    Animated: (animId && QUICK_ACTION_ANIMATED[animId]) || null,
    onMouseEnter: () => !disabled && animRef.current?.startAnimation?.(),
    onMouseLeave: () => animRef.current?.stopAnimation?.(),
  };
}

function ActionTile({ action, tone = "default", buttonRef, ...rest }) {
  const disabled = Boolean(action.disabled || action.loading);
  const { animRef, Animated, onMouseEnter, onMouseLeave } = useHoverAnimation(
    action.animId,
    disabled,
  );
  const fullLabel = action.title || action.label;
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`${styles.tile} ${tone === "primary" ? styles.tilePrimary : ""}`.trim()}
      onClick={action.onClick}
      disabled={disabled}
      aria-label={fullLabel}
      title={fullLabel}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      {...rest}
    >
      <span className={styles.tileIcon} aria-hidden>
        {action.loading || action.busy ? (
          <Icon icon="mdi:loading" className={styles.spinning} />
        ) : (
          <EquipmentHoverIcon
            Animated={Animated}
            iconify={action.icon}
            size={18}
            animRef={animRef}
          />
        )}
      </span>
      <span className={styles.tileLabel} aria-hidden>
        {action.label}
      </span>
    </button>
  );
}

function MenuItem({ item, onSelect }) {
  const disabled = Boolean(item.disabled || item.loading);
  const { animRef, Animated, onMouseEnter, onMouseLeave } = useHoverAnimation(
    item.animId,
    disabled,
  );
  const isToggle = typeof item.checked === "boolean";
  return (
    <button
      type="button"
      role={isToggle ? "menuitemcheckbox" : "menuitem"}
      aria-checked={isToggle ? item.checked : undefined}
      className={styles.menuItem}
      disabled={disabled}
      onClick={onSelect}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span
        className={`${styles.menuItemIcon} ${item.status ? styles.menuItemIconOn : ""}`.trim()}
        aria-hidden
      >
        {item.loading ? (
          <Icon icon="mdi:loading" className={styles.spinning} />
        ) : (
          <EquipmentHoverIcon Animated={Animated} iconify={item.icon} size={17} animRef={animRef} />
        )}
      </span>
      <span className={styles.menuItemText}>
        <span className={styles.menuItemLabel}>
          {item.label}
          {item.pro ? <ProFeatureBadge variant="inline" /> : null}
        </span>
        {item.hint ? <span className={styles.menuItemHint}>{item.hint}</span> : null}
      </span>
      {item.status ? (
        <span
          className={`${styles.menuItemStatus} ${item.statusTone === "warning" ? styles.menuItemStatusWarning : ""}`.trim()}
        >
          {item.status}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Barre d'actions de la fiche entreprise : quelques actions courantes avec libellé,
 * le reste dans un menu « Plus » rangé par thème, chaque entrée expliquée en une ligne.
 *
 * actions: [{ key, animId, icon, label, title?, onClick, disabled?, loading? }]
 * groups:  [{ key, title, items: [{ key, animId, icon, label, hint?, status?, statusTone?,
 *            checked?, pro?, onClick, disabled?, loading? }] }]
 */
export default function EnterpriseActionBar({
  actions = [],
  groups = [],
  more = {},
  ariaLabel,
  className = "",
  "data-guide": dataGuide,
}) {
  const visibleGroups = groups
    .map((group) => ({ ...group, items: (group.items || []).filter(Boolean) }))
    .filter((group) => group.items.length > 0);
  const hasMenu = visibleGroups.length > 0;
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const tileCount = actions.length + (hasMenu ? 1 : 0);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus?.();
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return undefined;
    }
    const place = () => {
      const next = getMenuPosition(triggerRef.current, menuRef.current);
      if (next) setMenuStyle(next);
    };
    place();
    const raf = window.requestAnimationFrame(place);
    return () => window.cancelAnimationFrame(raf);
  }, [open, visibleGroups.length]);

  // Focus sur la première entrée une fois le menu placé (masqué, il ne peut pas le recevoir).
  const menuPlaced = Boolean(menuStyle);
  useEffect(() => {
    if (!open || !menuPlaced) return;
    const first = menuRef.current?.querySelector('[role^="menuitem"]:not(:disabled)');
    first?.focus?.({ preventScroll: true });
  }, [open, menuPlaced]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      const target = event.target;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, close]);

  const onMenuKeyDown = (event) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll('[role^="menuitem"]:not(:disabled)') || [],
    );
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(false);
      return;
    }
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    let next = null;
    if (event.key === "ArrowDown") next = items[(index + 1) % items.length];
    else if (event.key === "ArrowUp") next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };

  if (tileCount === 0) return null;

  return (
    <section
      className={`${styles.actionBarSection} ${className}`.trim()}
      data-guide={dataGuide}
      aria-label={ariaLabel}
    >
      <div className={styles.bar} style={{ "--action-count": tileCount }}>
        {actions.map((action, index) => (
          <ActionTile key={action.key} action={action} tone={index === 0 ? "primary" : "default"} />
        ))}
        {hasMenu ? (
          <ActionTile
            buttonRef={triggerRef}
            action={{
              key: "more",
              animId: "more",
              icon: "mdi:dots-horizontal",
              label: more.label,
              title: more.title,
              busy: Boolean(more.busy),
              onClick: () => setOpen((value) => !value),
            }}
            aria-haspopup="menu"
            aria-expanded={open}
          />
        ) : null}
      </div>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              className={styles.menu}
              style={menuStyle || { visibility: "hidden" }}
              role="menu"
              aria-label={more.menuAria || more.title}
              onKeyDown={onMenuKeyDown}
            >
              {visibleGroups.map((group) => (
                <div key={group.key} className={styles.group} role="group" aria-label={group.title}>
                  {group.title ? (
                    <div className={styles.groupTitle} aria-hidden>
                      {group.title}
                    </div>
                  ) : null}
                  {group.items.map((item) => (
                    <MenuItem
                      key={item.key}
                      item={item}
                      onSelect={() => {
                        close(false);
                        item.onClick?.();
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
