import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { UiKitDataTable } from "../UiKit";
import { useIntegrationCopy } from "./IntegrationDetailShell";
import { interpolate } from "./integrationDetailI18n";
import { ListPager, useListPage } from "./ListPager";
import styles from "./integrationDetail.module.css";

const cx = (...parts) => parts.filter(Boolean).join(" ");

function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Liste filtrable : recherche + pastilles de filtre (avec compteurs) + table triable.
 *
 * columns: [{ key, label, className, sortValue(row), render(row), defaultDirection }]
 * filters: [{ id, label, tone, predicate(row) }] — « all » est ajouté automatiquement.
 * Le filtre actif peut être contrôlé (activeFilter/onFilterChange) pour les liens profonds.
 */
export function DataView({
  columns,
  rows = [],
  filters = [],
  activeFilter,
  onFilterChange,
  getSearchText,
  onRowClick,
  rowKey = (row) => row.id,
  isAlert,
  emptyIcon = "mdi:inbox-outline",
  emptyLabel,
  initialSort = null,
  toolbarExtra = null,
  searchPlaceholder,
  loading = false,
  /** Pagine la table (taille de page par défaut de l'application). */
  paginate = false,
}) {
  const copy = useIntegrationCopy();
  const [query, setQuery] = useState("");
  const [localFilter, setLocalFilter] = useState("all");
  const filterId = activeFilter ?? localFilter;
  const setFilter = onFilterChange || setLocalFilter;

  const counts = useMemo(() => {
    const map = { all: rows.length };
    for (const filter of filters) map[filter.id] = rows.filter(filter.predicate).length;
    return map;
  }, [rows, filters]);

  const visibleRows = useMemo(() => {
    const filter = filters.find((f) => f.id === filterId);
    const needle = normalize(query.trim());
    return rows.filter((row) => {
      if (filter && !filter.predicate(row)) return false;
      if (!needle) return true;
      return normalize(getSearchText ? getSearchText(row) : JSON.stringify(row)).includes(needle);
    });
  }, [rows, filters, filterId, query, getSearchText]);

  const tableColumns = useMemo(
    () =>
      columns.map((col) => ({
        key: col.key,
        label: col.label,
        className: col.className,
        defaultDirection: col.defaultDirection,
        skeleton: col.skeleton,
      })),
    [columns],
  );
  const columnByKey = useMemo(() => new Map(columns.map((col) => [col.key, col])), [columns]);

  const getSortValue = (row, key) => {
    const col = columnByKey.get(key);
    if (col?.sortValue) return col.sortValue(row);
    const value = row[key];
    return value == null ? "" : value;
  };

  const renderRow = (row) => ({
    key: rowKey(row),
    alert: Boolean(isAlert?.(row)),
    onClick: onRowClick ? () => onRowClick(row) : undefined,
    onKeyDown: onRowClick
      ? (event) => {
          if (event.key === "Enter") onRowClick(row);
        }
      : undefined,
    role: onRowClick ? "button" : "row",
    tabIndex: onRowClick ? 0 : -1,
    cells: columns.map((col) => (
      <td key={col.key} className={col.className}>
        {col.render ? col.render(row) : (row[col.key] ?? "–")}
      </td>
    )),
  });

  const hasFilter = filterId !== "all" || query.trim();
  const tableProps = {
    columns: tableColumns,
    rows: visibleRows,
    getSortValue,
    renderRow,
    initialSort,
    sortByLabel: copy.sortBy,
    emptyIcon,
    emptyLabel: hasFilter ? copy.noMatch : emptyLabel || copy.noData,
    loading,
  };

  return (
    <div className={styles.dataView}>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Icon icon="mdi:magnify" aria-hidden />
          <input
            type="search"
            className={styles.searchInput}
            placeholder={searchPlaceholder || copy.search}
            aria-label={searchPlaceholder || copy.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {filters.length ? (
          <div className={styles.chips} role="group">
            {[{ id: "all", label: copy.all }, ...filters].map((filter) => {
              const active = filter.id === filterId;
              const count = counts[filter.id] ?? 0;
              if (filter.id !== "all" && !count && !active && filter.hideWhenEmpty !== false) {
                return null;
              }
              return (
                <button
                  key={filter.id}
                  type="button"
                  className={cx(
                    styles.chip,
                    active && styles.chipActive,
                    filter.tone && styles[`chip_${filter.tone}`],
                  )}
                  aria-pressed={active}
                  onClick={() => setFilter(filter.id)}
                >
                  {filter.tone ? <span className={styles.chipDot} aria-hidden /> : null}
                  {filter.label}
                  <span className={styles.chipCount}>{count}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <span className={styles.toolbarSpacer} />
        {hasFilter ? (
          <span className={styles.resultCount}>
            {interpolate(copy.results, { count: visibleRows.length, total: rows.length })}
          </span>
        ) : null}
        {toolbarExtra}
      </div>
      {paginate ? (
        <PagedTable tableProps={tableProps} resetKeys={[filterId, query, rows]} loading={loading} />
      ) : (
        <div className={styles.tableWrap}>
          <UiKitDataTable {...tableProps} />
        </div>
      )}
    </div>
  );
}

/**
 * Table paginée (montée seulement avec `paginate`, pour que les autres listes ne dépendent
 * pas du réglage de taille de page).
 */
function PagedTable({ tableProps, resetKeys, loading }) {
  const pager = useListPage(tableProps.rows.length, resetKeys);
  return (
    <>
      <div className={styles.tableWrap}>
        <UiKitDataTable
          {...tableProps}
          pageWindow={{ start: pager.start, pageSize: pager.pageSize }}
        />
      </div>
      <ListPager pager={pager} disabled={loading} />
    </>
  );
}

/** Cellule principale : icône + titre + sous-titre. */
export function MainCell({ icon, tone, title, sub }) {
  return (
    <span className={styles.cellMain}>
      {icon ? (
        <span className={cx(styles.cellIcon, tone && styles[`cellIcon_${tone}`])} aria-hidden>
          <Icon icon={icon} />
        </span>
      ) : null}
      <span>
        <span className={styles.cellTitle} title={typeof title === "string" ? title : undefined}>
          {title || "–"}
        </span>
        {sub ? (
          <span className={styles.cellSub} title={typeof sub === "string" ? sub : undefined}>
            {sub}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** Panneau latéral de détail (Échap ou clic extérieur pour fermer). */
export function DetailDrawer({ open, onClose, icon, iconTone, title, subtitle, children }) {
  const copy = useIntegrationCopy();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className={styles.drawerOverlay} onClick={onClose} role="presentation">
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.drawerHead}>
          {icon ? (
            <span className={cx(styles.cellIcon, iconTone && styles[`cellIcon_${iconTone}`])}>
              <Icon icon={icon} aria-hidden />
            </span>
          ) : null}
          <div className={styles.drawerTitleBlock}>
            <h2 className={styles.drawerTitle}>{title}</h2>
            {subtitle ? <span className={styles.drawerSubtitle}>{subtitle}</span> : null}
          </div>
          <button
            type="button"
            className={styles.drawerClose}
            onClick={onClose}
            aria-label={copy.close}
            autoFocus
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        </div>
        <div className={styles.drawerBody}>{children}</div>
      </aside>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}

export function DrawerGroup({ title, children }) {
  return (
    <div className={styles.drawerGroup}>
      {title ? <h3 className={styles.drawerGroupTitle}>{title}</h3> : null}
      {children}
    </div>
  );
}
