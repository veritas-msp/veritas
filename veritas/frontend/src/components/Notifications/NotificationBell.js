import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { BellIcon } from "../Misc/Sidebar/lucideAnimated";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import { fetchTicket } from "../../api/tickets/tickets";
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
} from "../../api/notifications/notifications";
import { isSalesTicket } from "../../utils/tickets/salesTicketUtils";
import {
  describeNotification,
  formatNotificationTime,
  groupNotificationsByDate,
  resolveNotificationTarget,
} from "../../utils/notifications/notificationPresentation";
import { normalizeUserInAppPreferences } from "../../utils/notifications/inAppNotificationSettings";
import UiKitSlidingIndicator from "../UiKit/components/UiKitSlidingIndicator";
import { SIDEBAR_FLYOUT_GAP_PX } from "../../utils/sidebarFlyoutPosition";
import { getNotificationCenterCopy } from "./notificationCenterI18n";
import { createNotificationAnnouncer } from "./notificationAnnouncer";
import {
  archive,
  archiveRead,
  loadMoreNotifications,
  markAllRead,
  markRead,
  markUnread,
  refreshNotifications,
  reloadNotificationCenterState,
  restore,
  retainNotificationCenter,
  setNotificationAnnouncer,
  setNotificationView,
  useNotificationCenter,
} from "./notificationCenterStore";
import styles from "./NotificationBell.module.css";

const PANEL_WIDTH = 420;
const VIEWS = ["unread", "inbox", "archived"];
/** Section du profil à ouvrir (lue par UserProfile au montage ou à l'événement). */
export const PROFILE_SECTION_STORAGE_KEY = "veritas_profile_section";
export const PROFILE_SECTION_EVENT = "veritas:profile-section";

async function resolveTicketFamily(ticketId) {
  const ticket = await fetchTicket(ticketId);
  return {
    family: isSalesTicket(ticket) ? "sales" : "support",
    ticketNumber: ticket?.ticket_number ?? ticket?.ticketNumber ?? "",
    title: ticket?.title || "",
  };
}

function NotificationItem({ item, view, copy, locale, onOpen }) {
  const presentation = useMemo(
    () => describeNotification(item, copy, locale),
    [item, copy, locale],
  );
  const archived = view === "archived";
  return (
    <li className={`${styles.item} ${item.isRead ? styles.itemRead : styles.itemUnread}`}>
      <button type="button" className={styles.itemMain} onClick={() => onOpen(item)}>
        <span
          className={`${styles.itemIcon} ${styles[`tone_${presentation.tone}`] || ""}`.trim()}
          aria-hidden
        >
          <Icon icon={presentation.icon} />
        </span>
        <span className={styles.itemText}>
          <span className={styles.itemHeadline}>{presentation.headline}</span>
          {presentation.subject ? (
            <span className={styles.itemSubject}>{presentation.subject}</span>
          ) : null}
          {presentation.excerpt ? (
            <span className={styles.itemExcerpt}>{presentation.excerpt}</span>
          ) : null}
          <span className={styles.itemMeta}>
            <time dateTime={item.createdAt}>
              {formatNotificationTime(item.createdAt, copy, locale)}
            </time>
            {presentation.meta ? (
              <>
                <span aria-hidden>·</span>
                <span className={styles.itemMetaClient}>{presentation.meta}</span>
              </>
            ) : null}
          </span>
        </span>
        {!item.isRead ? <span className={styles.itemDot} aria-hidden /> : null}
      </button>
      <span className={styles.itemActions}>
        {!archived ? (
          <button
            type="button"
            className={styles.itemAction}
            onClick={() => (item.isRead ? markUnread(item.id) : markRead(item.id))}
            title={item.isRead ? copy.actions.markUnread : copy.actions.markRead}
            aria-label={item.isRead ? copy.actions.markUnread : copy.actions.markRead}
          >
            <Icon icon={item.isRead ? "mdi:email-mark-as-unread" : "mdi:email-open-outline"} />
          </button>
        ) : null}
        <button
          type="button"
          className={styles.itemAction}
          onClick={() => (archived ? restore(item.id) : archive(item.id))}
          title={archived ? copy.actions.restore : copy.actions.archive}
          aria-label={archived ? copy.actions.restore : copy.actions.archive}
        >
          <Icon icon={archived ? "mdi:inbox-arrow-up-outline" : "mdi:archive-arrow-down-outline"} />
        </button>
      </span>
    </li>
  );
}

function EmptyState({ icon, tone = "ok", title, text, action }) {
  return (
    <div className={styles.emptyState}>
      <div
        className={`${styles.emptyIconWrap} ${styles[`empty_${tone}`] || ""}`.trim()}
        aria-hidden
      >
        <Icon icon={icon} className={styles.emptyIcon} />
      </div>
      <p className={styles.emptyTitle}>{title}</p>
      {text ? <p className={styles.emptyText}>{text}</p> : null}
      {action}
    </div>
  );
}

export default function NotificationBell({
  onNavigate,
  isCollapsed,
  isMobile,
  isHorizontal = false,
  showIconTooltip,
  TooltipComponent,
  triggerClassName,
  triggerIconClassName,
  rootClassName,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getNotificationCenterCopy(locale), [locale]);
  const center = useNotificationCenter();
  const [open, setOpen] = useState(false);
  const [fixedStyle, setFixedStyle] = useState(null);
  const [listMaxHeight, setListMaxHeight] = useState(520);
  const [reenabling, setReenabling] = useState(false);
  const triggerRef = useRef(null);
  const dropdownRef = useRef(null);
  const bellIconRef = useRef(null);
  const latestRef = useRef({ copy, locale, onNavigate });
  latestRef.current = { copy, locale, onNavigate };

  const { view, items, unreadCount, total, loading, loadingMore, error, loaded, centerState } =
    center;
  const hasMore = items.length < total;
  const disabledReason =
    centerState?.adminEnabled === false
      ? "admin"
      : centerState?.userEnabled === false
        ? "user"
        : "";
  const sections = useMemo(() => groupNotificationsByDate(items, copy), [items, copy]);
  const hasReadItems = view === "inbox" && items.some((item) => item.isRead);

  const openNotification = useCallback(async (item) => {
    setOpen(false);
    if (!item?.isRead && item?.id) markRead(item.id);
    const navigate = latestRef.current.onNavigate;
    if (!navigate) return;
    const target = await resolveNotificationTarget(item, { resolveTicketFamily });
    if (target) navigate(target.page, target.params);
  }, []);

  // Une seule instance du centre pour l'appli ; la cloche annonce les nouvelles.
  useEffect(() => {
    const release = retainNotificationCenter();
    setNotificationAnnouncer(
      createNotificationAnnouncer({
        getCopy: () => latestRef.current.copy,
        getLocale: () => latestRef.current.locale,
        onOpen: (item) => openNotification(item),
      }),
    );
    return () => {
      setNotificationAnnouncer(null);
      release();
    };
  }, [openNotification]);

  // Rail vertical : panneau à droite. Barre horizontale / mobile : sous ou au-dessus du bouton.
  const openToRight = !isMobile && !isHorizontal;
  const updateDropdownPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || !open) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, window.innerWidth - 16);
    const gap = SIDEBAR_FLYOUT_GAP_PX;
    const pad = 8;
    const estimatedHeight = dropdownRef.current?.offsetHeight || 520;
    const chromeHeight = 132;
    if (openToRight) {
      setListMaxHeight(Math.min(560, Math.max(260, window.innerHeight - pad * 2 - chromeHeight)));
      let top = rect.top;
      if (top + estimatedHeight > window.innerHeight - pad) {
        top = window.innerHeight - pad - estimatedHeight;
      }
      top = Math.max(pad, top);
      const left = Math.max(
        pad,
        Math.min(Math.round(rect.right + gap), window.innerWidth - width - pad),
      );
      setFixedStyle({ position: "fixed", top, left, width, zIndex: 12000 });
      return;
    }
    const preferredLeft = isHorizontal ? rect.right - width : rect.left;
    const left = Math.min(Math.max(pad, preferredLeft), window.innerWidth - width - pad);
    const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const openUpward = spaceBelow < Math.min(estimatedHeight, 400) && spaceAbove > spaceBelow;
    setListMaxHeight(
      Math.min(560, Math.max(260, (openUpward ? spaceAbove : spaceBelow) - chromeHeight)),
    );
    setFixedStyle(
      openUpward
        ? {
            position: "fixed",
            bottom: window.innerHeight - rect.top + gap,
            left,
            width,
            zIndex: 12000,
          }
        : {
            position: "fixed",
            top: Math.min(rect.bottom + gap, window.innerHeight - estimatedHeight - pad),
            left,
            width,
            zIndex: 12000,
          },
    );
  }, [open, openToRight, isHorizontal]);

  useLayoutEffect(() => {
    if (!open) {
      setFixedStyle(null);
      return undefined;
    }
    updateDropdownPosition();
    const frameId = requestAnimationFrame(() => updateDropdownPosition());
    const handleReflow = () => updateDropdownPosition();
    window.addEventListener("resize", handleReflow);
    window.addEventListener("scroll", handleReflow, true);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener("resize", handleReflow);
      window.removeEventListener("scroll", handleReflow, true);
    };
  }, [open, updateDropdownPosition, items.length, loading, sections.length]);

  useEffect(() => {
    if (!open) return undefined;
    // À l'ouverture : liste fraîche (au cas où le flux temps réel serait coupé).
    refreshNotifications();
    const handleClickOutside = (event) => {
      if (triggerRef.current?.contains(event.target)) return;
      if (dropdownRef.current?.contains(event.target)) return;
      // Clic dans une fenêtre d'annonce : elle gère son propre clic.
      if (event.target?.closest?.(".Toastify")) return;
      setOpen(false);
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const openSettings = () => {
    setOpen(false);
    try {
      sessionStorage.setItem(PROFILE_SECTION_STORAGE_KEY, "notifications");
    } catch {
      /* stockage indisponible : le profil s'ouvre sur sa première section */
    }
    window.dispatchEvent(new CustomEvent(PROFILE_SECTION_EVENT, { detail: "notifications" }));
    onNavigate?.("User");
  };

  const reenable = async () => {
    setReenabling(true);
    try {
      const payload = await fetchNotificationPreferences();
      const prefs = normalizeUserInAppPreferences(payload?.userPreferences);
      await saveNotificationPreferences({ ...prefs, enabled: true });
      await reloadNotificationCenterState();
    } catch {
      openSettings();
    } finally {
      setReenabling(false);
    }
  };

  const triggerLabel =
    unreadCount > 0
      ? interpolate(unreadCount > 1 ? copy.triggerUnreadAriaPlural : copy.triggerUnreadAria, {
          count: unreadCount,
        })
      : copy.triggerAria;

  const button = (
    <button
      type="button"
      ref={triggerRef}
      className={`${triggerClassName || styles.trigger} ${open ? styles.triggerOpen : ""} ${!triggerClassName && (!isCollapsed || isMobile) ? styles.triggerExpanded : ""}`}
      onClick={() => setOpen((value) => !value)}
      onMouseEnter={() => bellIconRef.current?.startAnimation?.()}
      onMouseLeave={() => bellIconRef.current?.stopAnimation?.()}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label={triggerLabel}
    >
      <BellIcon
        ref={bellIconRef}
        className={triggerIconClassName || styles.triggerIcon}
        size={20}
      />
      {unreadCount > 0 ? (
        <span className={styles.badge}>{unreadCount > 99 ? "99+" : unreadCount}</span>
      ) : null}
    </button>
  );

  const renderBody = () => {
    if (!loaded && loading) {
      return (
        <div className={styles.skeleton} aria-label={copy.loading}>
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className={styles.skeletonRow}>
              <span className={styles.skeletonIcon} />
              <span className={styles.skeletonLines}>
                <span />
                <span />
              </span>
            </div>
          ))}
        </div>
      );
    }
    if (error && !items.length) {
      return (
        <EmptyState
          icon="mdi:wifi-alert"
          tone="muted"
          title={copy.loadError}
          action={
            <button
              type="button"
              className={styles.emptyAction}
              onClick={() => refreshNotifications()}
            >
              {copy.actions.retry}
            </button>
          }
        />
      );
    }
    if (!items.length) {
      if (disabledReason && view !== "archived") {
        return (
          <EmptyState
            icon="mdi:bell-off-outline"
            tone="warn"
            title={disabledReason === "admin" ? copy.disabled.adminTitle : copy.disabled.userTitle}
            text={disabledReason === "admin" ? copy.disabled.adminText : copy.disabled.userText}
            action={
              disabledReason === "user" ? (
                <button
                  type="button"
                  className={styles.emptyAction}
                  onClick={reenable}
                  disabled={reenabling}
                >
                  {copy.disabled.enable}
                </button>
              ) : null
            }
          />
        );
      }
      const empty = copy.empty[view] || copy.empty.inbox;
      return (
        <EmptyState
          icon={view === "archived" ? "mdi:archive-outline" : "mdi:check-circle-outline"}
          tone={view === "archived" ? "muted" : "ok"}
          title={empty.title}
          text={empty.text}
        />
      );
    }
    return sections.map((section) => (
      <section key={section.key} className={styles.section} aria-label={section.label}>
        <h3 className={styles.sectionTitle}>{section.label}</h3>
        <ul className={styles.itemList}>
          {section.items.map((item) => (
            <NotificationItem
              key={item.id}
              item={item}
              view={view}
              copy={copy}
              locale={locale}
              onOpen={openNotification}
            />
          ))}
        </ul>
      </section>
    ));
  };

  return (
    <div className={`${styles.root} ${rootClassName || ""}`.trim()}>
      {showIconTooltip && TooltipComponent ? (
        <TooltipComponent as="span" content={copy.title} className={styles.tooltipHost}>
          {button}
        </TooltipComponent>
      ) : (
        button
      )}

      {open && fixedStyle
        ? createPortal(
            <div
              ref={dropdownRef}
              className={styles.dropdown}
              style={fixedStyle}
              role="dialog"
              aria-label={copy.title}
            >
              <header className={styles.header}>
                <div className={styles.headerTop}>
                  <h2 className={styles.headerTitle}>
                    {copy.title}
                    {unreadCount > 0 ? (
                      <span className={styles.headerCount}>{unreadCount}</span>
                    ) : null}
                  </h2>
                  <div className={styles.headerTools}>
                    {disabledReason && items.length > 0 ? (
                      <span
                        className={styles.headerWarn}
                        title={
                          disabledReason === "admin"
                            ? copy.disabled.adminTitle
                            : copy.disabled.userTitle
                        }
                      >
                        <Icon icon="mdi:bell-off-outline" aria-hidden />
                      </span>
                    ) : null}
                    {view !== "archived" && unreadCount > 0 ? (
                      <button
                        type="button"
                        className={styles.toolBtn}
                        onClick={() => markAllRead()}
                        title={copy.actions.markAllRead}
                        aria-label={copy.actions.markAllRead}
                      >
                        <Icon icon="mdi:check-all" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={styles.toolBtn}
                      onClick={openSettings}
                      title={copy.actions.settings}
                      aria-label={copy.actions.settings}
                    >
                      <Icon icon="mdi:cog-outline" />
                    </button>
                  </div>
                </div>
                <div className={styles.viewToggle} role="group" aria-label={copy.viewsAria}>
                  <UiKitSlidingIndicator
                    selector='[aria-pressed="true"]'
                    variant="none"
                    className={styles.viewToggleIndicator}
                  />
                  {VIEWS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`${styles.viewToggleBtn} ${view === key ? styles.viewToggleBtnActive : ""}`.trim()}
                      onClick={() => setNotificationView(key)}
                      aria-pressed={view === key}
                    >
                      {copy.views[key]}
                      {key === "unread" && unreadCount > 0 ? (
                        <span className={styles.viewCount}>
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </header>

              <div className={styles.list} style={{ maxHeight: listMaxHeight }}>
                {renderBody()}
              </div>

              {hasMore || hasReadItems ? (
                <footer className={styles.footer}>
                  {hasReadItems ? (
                    <button
                      type="button"
                      className={styles.footerBtn}
                      onClick={() => archiveRead()}
                    >
                      <Icon icon="mdi:archive-arrow-down-outline" aria-hidden />
                      {copy.actions.archiveRead}
                    </button>
                  ) : (
                    <span />
                  )}
                  {hasMore ? (
                    <button
                      type="button"
                      className={styles.footerBtn}
                      onClick={() => loadMoreNotifications()}
                      disabled={loadingMore}
                    >
                      {loadingMore ? copy.loading : copy.actions.loadMore}
                    </button>
                  ) : null}
                </footer>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
