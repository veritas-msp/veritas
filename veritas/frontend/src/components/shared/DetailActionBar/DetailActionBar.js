import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import EquipmentHoverIcon, { QUICK_ACTION_ANIMATED } from "../../EquipmentPage/EquipmentHoverIcon";
import ProFeatureBadge from "../../Misc/ProFeature/ProFeatureBadge";
import styles from "./DetailActionBar.module.css";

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

const TONE_CLASS = {
  primary: styles.tilePrimary,
  warning: styles.tileWarning,
  danger: styles.tileDanger,
};

// tiles : icône au-dessus du libellé (fiches) ; inline : icône et libellé côte à côte
// (barres d'outils, synchronisation) ; compact : icône seule, libellé en infobulle (tableaux).
const VARIANT_TILE_CLASS = {
  tiles: "",
  inline: styles.tileInline,
  compact: styles.tileCompact,
};

const VARIANT_BAR_CLASS = {
  tiles: styles.bar,
  inline: styles.barInline,
  compact: styles.barCompact,
};

function ActionTile({ action, tone = "default", variant = "tiles", buttonRef, ...rest }) {
  const disabled = Boolean(action.disabled || action.loading);
  const { animRef, Animated, onMouseEnter, onMouseLeave } = useHoverAnimation(
    action.animId,
    disabled,
  );
  const fullLabel = action.title || action.label;
  const isToggle = typeof action.pressed === "boolean";
  return (
    <button
      ref={buttonRef}
      type="button"
      className={[
        styles.tile,
        VARIANT_TILE_CLASS[variant] || "",
        TONE_CLASS[action.tone || tone] || "",
        action.pressed ? styles.tilePressed : "",
        action.className || "",
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={action.onClick}
      disabled={disabled}
      aria-label={fullLabel}
      aria-pressed={isToggle ? action.pressed : undefined}
      aria-busy={action.loading || action.busy ? true : undefined}
      title={fullLabel}
      data-guide={action.guide}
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
            size={variant === "compact" ? 16 : 18}
            animRef={animRef}
          />
        )}
      </span>
      {variant === "compact" ? null : (
        <span className={styles.tileLabel} aria-hidden>
          {action.label}
        </span>
      )}
    </button>
  );
}

/**
 * Bouton d'action seul, au style des barres d'actions (ex. « Synchroniser » d'une page).
 * Mêmes champs qu'une entrée de `actions` ; variant "inline" (défaut), "tiles" ou "compact".
 */
export function ActionButton({ variant = "inline", tone, ...action }) {
  return <ActionTile action={action} variant={variant} tone={tone || "default"} />;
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
      className={`${styles.menuItem} ${item.tone === "danger" ? styles.menuItemDanger : ""}`.trim()}
      disabled={disabled}
      onClick={onSelect}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span
        className={`${styles.menuItemIcon} ${item.status || item.active ? styles.menuItemIconOn : ""}`.trim()}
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
 * Liste plate d'entrées de menu → groupes de DetailActionBar. Un séparateur
 * (`{ type: "divider", title? }`) ouvre une nouvelle section ; `hidden` masque une entrée.
 * Champs acceptés : { id | key, icon, animId, label, hint?, status?, statusTone?, checked?,
 * active?, danger? | tone, pro? (badge Pro posé par l'appelant), proOnly?, disabled?, loading?,
 * onClick }.
 */
export function menuGroupsFromItems(items = [], { isPro = true } = {}) {
  const result = [];
  let current = { key: "group-0", title: null, items: [] };
  (Array.isArray(items) ? items : []).forEach((item, index) => {
    if (!item || item.hidden) return;
    if (item.type === "divider") {
      if (current.items.length) result.push(current);
      current = { key: `group-${index + 1}`, title: item.title || null, items: [] };
      return;
    }
    current.items.push({
      key: item.id || item.key || `item-${index}`,
      animId: item.animId,
      icon: item.icon,
      label: item.label,
      hint: item.hint,
      status: item.status,
      statusTone: item.statusTone,
      checked: item.checked,
      active: Boolean(item.active),
      disabled: Boolean(item.disabled),
      loading: Boolean(item.loading),
      tone: item.danger ? "danger" : item.tone,
      pro: Boolean(item.pro || (item.proOnly && !isPro)),
      onClick: item.onClick,
    });
  });
  if (current.items.length) result.push(current);
  return result;
}

/**
 * Barre d'actions des fiches (entreprise, contact, prestataire, projet, matériel, tickets) :
 * quelques actions courantes avec libellé, le reste dans un menu « Plus » rangé par thème,
 * chaque entrée expliquée en une ligne.
 *
 * actions: [{ key, animId, icon, label, title?, onClick, disabled?, loading?,
 *            pressed? (bascule : vue affichée), tone? ("primary" | "warning" | "danger"),
 *            primary? (sinon la première action est l'action principale), guide? }]
 * groups:  [{ key, title?, items: [{ key, animId, icon, label, hint?, status?, statusTone?,
 *            checked?, active? (icône mise en avant), pro?, tone? ("danger"), onClick,
 *            disabled?, loading? }] }]
 * menuOpen / onMenuOpenChange : ouverture du menu pilotée par le parent (un seul menu
 * ouvert par tableau, par exemple) ; sans eux le composant la gère seul.
 * Les entrées vides (false, null) sont ignorées : on peut écrire `canEdit && { … }`.
 *
 * variant : "tiles" (défaut, en tête de panneau, la première action est principale),
 * "inline" (barre d'outils de page) ou "compact" (ligne de tableau). En inline et compact,
 * aucune action n'est principale sauf `primary: true`, et les clics ne remontent pas au
 * parent (une ligne de tableau cliquable n'est pas ouverte par un clic sur ses actions).
 */
export default function DetailActionBar({
  actions: rawActions = [],
  groups = [],
  more = {},
  ariaLabel,
  className = "",
  variant = "tiles",
  menuOpen,
  onMenuOpenChange,
  "data-guide": dataGuide,
}) {
  const actions = rawActions.filter(Boolean);
  const isTiles = variant === "tiles";
  const hasExplicitPrimary =
    !isTiles || actions.some((action) => typeof action.primary === "boolean");
  const visibleGroups = groups
    .filter(Boolean)
    .map((group) => ({ ...group, items: (group.items || []).filter(Boolean) }))
    .filter((group) => group.items.length > 0);
  const hasMenu = visibleGroups.length > 0;
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = typeof menuOpen === "boolean";
  const open = controlled ? menuOpen : localOpen;
  const onMenuOpenChangeRef = useRef(onMenuOpenChange);
  onMenuOpenChangeRef.current = onMenuOpenChange;
  const setOpen = useCallback(
    (next) => {
      if (!controlled) {
        setLocalOpen(next);
        return;
      }
      const value = typeof next === "function" ? next(menuOpen) : next;
      onMenuOpenChangeRef.current?.(Boolean(value));
    },
    [controlled, menuOpen],
  );
  const [menuStyle, setMenuStyle] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const tileCount = actions.length + (hasMenu ? 1 : 0);

  const close = useCallback(
    (restoreFocus = false) => {
      setOpen(false);
      if (restoreFocus) triggerRef.current?.focus?.();
    },
    [setOpen],
  );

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
    // Un défilement ne ferme le menu que si le bouton sort de l'écran ; sinon le menu le
    // suit. (Au premier clic, le focus du bouton fait parfois défiler la page de quelques
    // pixels : fermer à ce moment-là donnait un menu qui disparaissait aussitôt ouvert.)
    const onScroll = (event) => {
      if (menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      const rect = trigger?.getBoundingClientRect();
      if (
        !rect ||
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        close(false);
        return;
      }
      const next = getMenuPosition(trigger, menuRef.current);
      if (next) setMenuStyle(next);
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

  const Root = isTiles ? "section" : "div";
  return (
    <Root
      className={`${isTiles ? styles.actionBarSection : styles.actionBarInlineRoot} ${className}`.trim()}
      data-guide={dataGuide}
      aria-label={ariaLabel}
      role={isTiles ? undefined : "group"}
      onClick={isTiles ? undefined : (event) => event.stopPropagation()}
    >
      <div
        className={VARIANT_BAR_CLASS[variant] || styles.bar}
        style={isTiles ? { "--action-count": tileCount } : undefined}
      >
        {actions.map((action, index) => (
          <ActionTile
            key={action.key}
            action={action}
            variant={variant}
            tone={
              (hasExplicitPrimary ? action.primary === true : index === 0) ? "primary" : "default"
            }
          />
        ))}
        {hasMenu ? (
          <ActionTile
            buttonRef={triggerRef}
            variant={variant === "inline" && !more.label ? "compact" : variant}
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
    </Root>
  );
}
