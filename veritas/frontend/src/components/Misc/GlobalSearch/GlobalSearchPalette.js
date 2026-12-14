import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { RESULT_TYPE_ICONS, getGlobalSearchCopy } from "./globalSearchI18n";
import {
  GLOBAL_SEARCH_MIN_QUERY as MIN_QUERY,
  groupSearchResults,
  mapEquipmentNavigate,
  useGlobalSearchResults,
} from "./useGlobalSearchResults";
import styles from "./GlobalSearchPalette.module.css";
import { CloseIcon } from "../Icons/AppIcons";

function isModK(event) {
  if (event.key !== "k" && event.key !== "K") return false;
  return event.ctrlKey || event.metaKey;
}

export default function GlobalSearchPalette({ open, onClose, onNavigate, access = {} }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getGlobalSearchCopy(locale), [locale]);
  const inputRef = useRef(null);
  const resultsRef = useRef(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const {
    results: allResults,
    remoteResults,
    loading,
  } = useGlobalSearchResults(query, { enabled: open, access });
  const groups = useMemo(() => groupSearchResults(allResults), [allResults]);

  useEffect(() => {
    if (!open) return undefined;
    setQuery("");
    setActiveIndex(0);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusId = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(focusId);
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, remoteResults]);

  useEffect(() => {
    if (!open) return;
    const node = resultsRef.current?.querySelector("[data-search-active='true']");
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, allResults]);

  const activate = useCallback(
    (result) => {
      if (!result?.navigate?.docType || !onNavigate) return;
      const navigate = mapEquipmentNavigate(result.navigate);
      onNavigate(navigate.docType, navigate.payload || null, navigate.options || undefined);
      onClose?.();
    },
    [onClose, onNavigate],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose?.();
        return;
      }
      if (!allResults.length) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % allResults.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + allResults.length) % allResults.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        activate(allResults[activeIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activate, activeIndex, allResults, onClose, open]);

  if (!open) return null;

  let runningIndex = -1;
  const showEmptyHint = !query.trim();
  const showNoResults = query.trim().length >= MIN_QUERY && !loading && allResults.length === 0;
  const showShortQuery =
    query.trim().length > 0 && query.trim().length < MIN_QUERY && allResults.length === 0;

  return createPortal(
    <div className={styles.overlay} onClick={onClose} role="presentation">
      <div
        className={styles.shell}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={copy.buttonAria}
      >
        <div className={styles.searchRow}>
          <Icon
            icon={loading ? "mdi:loading" : "mdi:magnify"}
            className={`${styles.searchIcon} ${loading ? styles.spinning : ""}`}
            aria-hidden
          />
          <input
            ref={inputRef}
            type="text"
            className={styles.input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.placeholder}
            aria-label={copy.buttonAria}
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => setQuery("")}
              aria-label={copy.clear}
            >
              <CloseIcon />
            </button>
          ) : (
            <kbd className={styles.kbd}>esc</kbd>
          )}
        </div>
        <div className={styles.results} role="listbox" ref={resultsRef}>
          {showEmptyHint && allResults.length === 0 ? (
            <p className={styles.hint}>{copy.emptyHint}</p>
          ) : null}
          {showShortQuery ? <p className={styles.hint}>{copy.emptyHint}</p> : null}
          {showNoResults ? <p className={styles.hint}>{copy.noResults}</p> : null}
          {groups.map((group) => (
            <div key={group.type} className={styles.group}>
              <div className={styles.groupLabel}>{copy.groups[group.type] || group.type}</div>
              {group.items.map((result) => {
                runningIndex += 1;
                const index = runningIndex;
                const selected = index === activeIndex;
                return (
                  <button
                    key={result.id}
                    type="button"
                    className={`${styles.item} ${selected ? styles.itemActive : ""}`}
                    data-search-active={selected ? "true" : undefined}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => activate(result)}
                    role="option"
                    aria-selected={selected}
                  >
                    <span className={styles.itemIcon} aria-hidden>
                      <Icon icon={result.icon || RESULT_TYPE_ICONS[result.type] || "mdi:magnify"} />
                    </span>
                    <span className={styles.itemText}>
                      <span className={styles.itemTitle}>{result.title}</span>
                      {result.subtitle ? (
                        <span className={styles.itemSubtitle}>{result.subtitle}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className={styles.footer}>
          <span>{copy.shortcutHint}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function useGlobalSearchHotkey(onOpen) {
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!isModK(event) || event.altKey) return;
      event.preventDefault();
      onOpen?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onOpen]);
}

export function getSearchShortcutLabel() {
  if (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "")
  ) {
    return "⌘K";
  }
  return "Ctrl+K";
}
