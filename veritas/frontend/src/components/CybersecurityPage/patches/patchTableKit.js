import { useLayoutEffect, useState } from "react";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import { ChevronLeftIcon, ChevronRightIcon } from "../../Misc/Icons/AppIcons";
import { fmt } from "./patchesI18n";

const MOBILE_PAGE_SIZE = 20;
const FALLBACK_ROW = 50;
const FALLBACK_HEAD = 36;

/**
 * Rows per page that fill the box without scrolling (measured from the table it holds);
 * a fixed size on phones, where the page scrolls.
 */
export function useFittedPageSize(ref, deps = []) {
  const [size, setSize] = useState(10);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => {
      if (window.innerWidth < 768) {
        setSize(MOBILE_PAGE_SIZE);
        return;
      }
      const head = node.querySelector("thead")?.getBoundingClientRect().height || FALLBACK_HEAD;
      const row = node.querySelector("tbody tr")?.getBoundingClientRect().height || FALLBACK_ROW;
      const rows = Math.floor((node.clientHeight - head - 2) / Math.max(row, 30));
      setSize((prev) => {
        const next = Math.max(3, rows);
        return prev === next ? prev : next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-measure when the table content changes shape
  }, [ref, ...deps]);
  return size;
}

export function usePaged(rows, pageSize, resetKey) {
  const [page, setPage] = useState(1);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setPage(1);
  }
  const totalPages = Math.max(1, Math.ceil(rows.length / Math.max(1, pageSize)));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * pageSize;
  return {
    page: current,
    totalPages,
    setPage,
    pageRows: rows.slice(start, start + pageSize),
  };
}

export function PatchPagination({ copy, page, totalPages, summary, onPage }) {
  return (
    <div className={`${layout.pagination} ${layout.paginationEmbedded}`}>
      <div className={layout.paginationLeft}>
        <span className={layout.paginationLabel}>{summary}</span>
      </div>
      <div className={layout.paginationRight}>
        <button
          type="button"
          className={layout.pageBtn}
          onClick={() => onPage(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label={copy.prev}
        >
          <ChevronLeftIcon />
        </button>
        <span className={layout.paginationInfo}>{fmt(copy.page, { page, total: totalPages })}</span>
        <button
          type="button"
          className={layout.pageBtn}
          onClick={() => onPage(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          aria-label={copy.next}
        >
          <ChevronRightIcon />
        </button>
      </div>
    </div>
  );
}

/** "2026-12-30" (a day, no time): shown as that day whatever the time zone. */
export function dayValue(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T12:00:00Z`;
  return value;
}

export function Chip({ tone = "neutral", styles, children, title }) {
  return (
    <span className={`${styles.chip} ${styles[`chip_${tone}`] || ""}`} title={title}>
      {children}
    </span>
  );
}
