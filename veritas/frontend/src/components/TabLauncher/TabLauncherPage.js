import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { isProOnlyDocType } from "../../config/edition";
import ProFeatureBadge from "../Misc/ProFeature/ProFeatureBadge";
import { createListTabData } from "../../navigation/tabTypes";
import { isAgentPathAllowed } from "../../navigation/agentRoutes";
import { getTabLauncherCopy, TAB_LAUNCHER_SECTIONS } from "./tabLauncherI18n";
import { usePermissions } from "../../contexts/PermissionsContext";
import { canAccessAdminPanel } from "../../utils/auth/adminPanelPermissions";
import { interpolate } from "../../i18n/translate";
import { getTabLabelsCopy } from "../../i18n/tabLabelsI18n";
import { getTabIcon } from "../Misc/TabsBar/TabsBar";
import { RESULT_TYPE_ICONS, getGlobalSearchCopy } from "../Misc/GlobalSearch/globalSearchI18n";
import {
  GLOBAL_SEARCH_MIN_QUERY,
  groupSearchResults,
  mapEquipmentNavigate,
  useGlobalSearchResults,
} from "../Misc/GlobalSearch/useGlobalSearchResults";
import {
  RECENT_ITEMS_EVENT,
  clearRecentItems,
  readRecentItems,
  removeRecentItem,
} from "../../utils/recentItemsStorage";
import styles from "./TabLauncherPage.module.css";

const IS_DEV = import.meta.env.MODE !== "production";
const NAV_SELECTOR = "[data-launcher-nav]";

const LAUNCHER_ITEMS_BY_DOCTYPE = new Map(
  TAB_LAUNCHER_SECTIONS.flatMap((section) => section.items.map((item) => [item.docType, item])),
);

const CREATE_ACTIONS = [
  {
    key: "ticket",
    icon: "mdi:message-plus-outline",
    docType: "TicketCreate",
    permission: "tickets.create",
    payload: null,
  },
  {
    key: "sales",
    icon: "mdi:briefcase-plus-outline",
    docType: "TicketSalesCreate",
    permission: "sales.create",
    payload: null,
  },
  {
    key: "enterprise",
    icon: "mdi:domain-plus",
    docType: "Contrat",
    permission: "clients.create",
    payload: { openCreateModal: true },
  },
  {
    key: "contact",
    icon: "mdi:account-plus-outline",
    docType: "Contact",
    permission: "contacts.create",
    payload: { openCreateModal: true },
  },
];

function isItemVisible(item, { access, isCommunity, canAccessAdmin }) {
  if (item.devOnly && !IS_DEV) return false;
  if (item.adminOnly && !canAccessAdmin) return false;
  if (item.accessKey && access[item.accessKey] === false) return false;
  if (item.proOnly && isCommunity && isProOnlyDocType(item.docType)) return false;
  return true;
}

function useRecentItems() {
  const [items, setItems] = useState(() => readRecentItems());
  useEffect(() => {
    const refresh = () => setItems(readRecentItems());
    window.addEventListener(RECENT_ITEMS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(RECENT_ITEMS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return items;
}

function formatRelative(timestamp, locale) {
  if (!timestamp) return "";
  const diffSec = Math.round((timestamp - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  let rtf;
  try {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  } catch {
    return "";
  }
  if (abs < 60) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diffSec / 86400), "day");
  return new Date(timestamp).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

/** Moves focus between launcher entries (recents, actions, pages) with the arrow keys. */
function moveFocus(root, current, delta) {
  const nodes = Array.from(root?.querySelectorAll(NAV_SELECTOR) || []);
  if (!nodes.length) return false;
  const index = nodes.indexOf(current);
  const next = index === -1 ? (delta > 0 ? 0 : nodes.length - 1) : index + delta;
  if (next < 0 || next >= nodes.length) return false;
  nodes[next].focus();
  return true;
}

export default function TabLauncherPage({
  onNavigate,
  access = {},
  isCommunity = false,
  userRole,
  openTabs = [],
}) {
  const locale = useAppLocale();
  const { can, canAny, isAdmin } = usePermissions();
  const canAccessAdmin = canAccessAdminPanel(canAny, isAdmin);
  const copy = useMemo(() => getTabLauncherCopy(locale), [locale]);
  const searchCopy = useMemo(() => getGlobalSearchCopy(locale), [locale]);
  const typeHints = useMemo(() => getTabLabelsCopy(locale)?.hints || {}, [locale]);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const resultsRef = useRef(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const trimmed = query.trim();
  const searching = trimmed.length > 0;

  const { results, loading } = useGlobalSearchResults(query, {
    access,
    includeEmptyPages: false,
  });
  const groups = useMemo(() => groupSearchResults(results), [results]);

  const routeCtx = useMemo(
    () => ({ userRole, access, isCommunity, canAccessAdmin }),
    [userRole, access, isCommunity, canAccessAdmin],
  );

  const sections = useMemo(
    () =>
      TAB_LAUNCHER_SECTIONS.map((section) => ({
        ...section,
        title: copy.sections[section.sectionKey],
        items: section.items.filter((item) =>
          isItemVisible(item, { access, isCommunity, canAccessAdmin }),
        ),
      })).filter((section) => section.items.length > 0),
    [access, isCommunity, canAccessAdmin, copy],
  );

  const createActions = useMemo(
    () =>
      CREATE_ACTIONS.filter(
        (action) => can(action.permission) && isAgentPathAllowed(action.docType, routeCtx),
      ),
    [can, routeCtx],
  );

  const allRecent = useRecentItems();
  const recentItems = useMemo(
    () => allRecent.filter((item) => isAgentPathAllowed(item.type, routeCtx)).slice(0, 8),
    [allRecent, routeCtx],
  );
  const openTabIds = useMemo(() => new Set(openTabs.map((tab) => tab.id)), [openTabs]);

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed, results.length]);

  useEffect(() => {
    if (!searching) return;
    resultsRef.current
      ?.querySelector("[data-search-active='true']")
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, searching]);

  const openDestination = useCallback(
    (item) => {
      if (item.opensTab) {
        onNavigate(item.docType, createListTabData(item.docType), { openAsTab: true });
        return;
      }
      onNavigate(item.docType, null);
    },
    [onNavigate],
  );

  const openResult = useCallback(
    (result) => {
      if (!result?.navigate?.docType) return;
      if (result.type === "page") {
        const item = LAUNCHER_ITEMS_BY_DOCTYPE.get(result.navigate.docType);
        if (item) {
          openDestination(item);
          return;
        }
      }
      const navigate = mapEquipmentNavigate(result.navigate);
      onNavigate(navigate.docType, navigate.payload || null, navigate.options || undefined);
    },
    [onNavigate, openDestination],
  );

  const handleInputKeyDown = (event) => {
    if (event.key === "Escape") {
      if (query) {
        event.preventDefault();
        setQuery("");
      }
      return;
    }
    if (!searching) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        moveFocus(rootRef.current, null, 1);
      }
      return;
    }
    if (!results.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openResult(results[activeIndex]);
    }
  };

  const handleRootKeyDown = (event) => {
    const target = event.target;
    if (target === inputRef.current || !target?.matches?.(NAV_SELECTOR)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      if (moveFocus(rootRef.current, target, 1)) event.preventDefault();
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      if (!moveFocus(rootRef.current, target, -1)) inputRef.current?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      inputRef.current?.focus();
    } else if (
      event.key.length === 1 &&
      event.key !== " " &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      // Taper n'importe où relance la recherche.
      event.preventDefault();
      setQuery((value) => value + event.key);
      inputRef.current?.focus();
    }
  };

  const recentLabel = (item) => {
    if (item.type === "TicketSalesDetail") return copy.items.sales;
    return typeHints[item.type] || "";
  };

  let runningIndex = -1;
  const activeOptionId = searching && results.length ? `launcher-opt-${activeIndex}` : undefined;

  return (
    <div className={styles.page} ref={rootRef} onKeyDown={handleRootKeyDown}>
      <div className={styles.inner}>
        <h1 className={styles.srOnly}>{copy.pageTitle}</h1>

        <div className={`${styles.searchBox} ${searching ? styles.searchBoxOpen : ""}`}>
          <Icon
            icon={loading ? "mdi:loading" : "mdi:magnify"}
            className={`${styles.searchIcon} ${loading ? styles.spinning : ""}`}
            aria-hidden
          />
          <input
            ref={inputRef}
            type="text"
            className={styles.searchInput}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchAria}
            role="combobox"
            aria-expanded={searching}
            aria-controls="launcher-search-results"
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label={copy.clear}
            >
              <Icon icon="mdi:close" aria-hidden />
            </button>
          ) : null}
        </div>

        {searching ? (
          <div
            className={styles.results}
            id="launcher-search-results"
            role="listbox"
            aria-label={copy.searchAria}
            ref={resultsRef}
          >
            {groups.map((group) => (
              <div key={group.type} className={styles.resultGroup} role="group">
                <div className={styles.groupLabel}>
                  {searchCopy.groups[group.type] || group.type}
                </div>
                {group.items.map((result) => {
                  runningIndex += 1;
                  const index = runningIndex;
                  const selected = index === activeIndex;
                  return (
                    <div
                      key={result.id}
                      id={`launcher-opt-${index}`}
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      data-search-active={selected ? "true" : undefined}
                      className={`${styles.resultItem} ${selected ? styles.resultItemActive : ""}`}
                      onMouseMove={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => openResult(result)}
                    >
                      <span className={styles.rowIcon} aria-hidden>
                        <Icon
                          icon={result.icon || RESULT_TYPE_ICONS[result.type] || "mdi:magnify"}
                        />
                      </span>
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>{result.title}</span>
                        {result.subtitle ? (
                          <span className={styles.rowSub}>{result.subtitle}</span>
                        ) : null}
                      </span>
                      {selected ? (
                        <Icon icon="mdi:keyboard-return" className={styles.enterHint} aria-hidden />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
            {!results.length ? (
              <p className={styles.hint}>
                {loading
                  ? copy.searching
                  : trimmed.length < GLOBAL_SEARCH_MIN_QUERY
                    ? copy.minChars
                    : interpolate(copy.noResults, { query: trimmed })}
              </p>
            ) : null}
            <div className={styles.resultsFooter}>{copy.searchKeys}</div>
          </div>
        ) : (
          <>
            <div className={styles.columns}>
              <section className={styles.panel} aria-labelledby="launcher-recent-title">
                <header className={styles.panelHeader}>
                  <h2 id="launcher-recent-title" className={styles.panelTitle}>
                    <Icon icon="mdi:history" aria-hidden />
                    {copy.recentTitle}
                  </h2>
                  {recentItems.length ? (
                    <button type="button" className={styles.linkBtn} onClick={clearRecentItems}>
                      {copy.recentClear}
                    </button>
                  ) : null}
                </header>
                {recentItems.length ? (
                  <ul className={styles.recentList}>
                    {recentItems.map((item) => {
                      const isOpen = openTabIds.has(item.key);
                      return (
                        <li key={item.key} className={styles.recentRow}>
                          <button
                            type="button"
                            data-launcher-nav=""
                            className={styles.recentBtn}
                            onClick={() => onNavigate(item.type, item.data)}
                          >
                            <span className={styles.rowIcon} aria-hidden>
                              <Icon icon={getTabIcon(item.type, item.data) || "mdi:tab"} />
                            </span>
                            <span className={styles.rowText}>
                              <span className={styles.rowTitle}>{item.title}</span>
                              <span className={styles.rowSub}>
                                {[recentLabel(item), formatRelative(item.at, locale)]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </span>
                            {isOpen ? (
                              <span className={styles.openBadge}>{copy.alreadyOpen}</span>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            className={styles.removeBtn}
                            onClick={() => removeRecentItem(item.key)}
                            aria-label={`${copy.recentRemove} : ${item.title}`}
                            title={copy.recentRemove}
                          >
                            <Icon icon="mdi:close" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className={styles.empty}>{copy.recentEmpty}</p>
                )}
              </section>

              {createActions.length ? (
                <section className={styles.panel} aria-labelledby="launcher-create-title">
                  <header className={styles.panelHeader}>
                    <h2 id="launcher-create-title" className={styles.panelTitle}>
                      <Icon icon="mdi:plus-circle-outline" aria-hidden />
                      {copy.createTitle}
                    </h2>
                  </header>
                  <div className={styles.createList}>
                    {createActions.map((action) => (
                      <button
                        key={action.key}
                        type="button"
                        data-launcher-nav=""
                        className={styles.createBtn}
                        onClick={() => onNavigate(action.docType, action.payload)}
                      >
                        <span className={styles.createIcon} aria-hidden>
                          <Icon icon={action.icon} />
                        </span>
                        <span className={styles.createLabel}>{copy.create[action.key]}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>

            <section className={styles.destinations} aria-labelledby="launcher-pages-title">
              <h2 id="launcher-pages-title" className={styles.destinationsTitle}>
                {copy.destinationsTitle}
              </h2>
              <div className={styles.sitemap}>
                {sections.map((section) => (
                  <div key={section.sectionKey} className={styles.sitemapGroup}>
                    <h3 className={styles.sitemapLabel}>{section.title}</h3>
                    <ul className={styles.sitemapList}>
                      {section.items.map((item) => {
                        const showPro =
                          item.proOnly && isCommunity && isProOnlyDocType(item.docType);
                        return (
                          <li key={item.docType}>
                            <button
                              type="button"
                              data-launcher-nav=""
                              className={styles.pageLink}
                              onClick={() => openDestination(item)}
                              title={copy.items[item.descKey]}
                            >
                              <Icon icon={item.icon} className={styles.pageIcon} aria-hidden />
                              <span className={styles.pageLabel}>{copy.items[item.labelKey]}</span>
                              {showPro ? <ProFeatureBadge variant="inline" /> : null}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
