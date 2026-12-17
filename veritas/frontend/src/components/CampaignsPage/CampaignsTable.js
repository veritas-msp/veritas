import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitTable, uiKitTableStyles as tableKit } from "../UiKit";
import SortableHeader from "../Misc/SortableHeader/SortableHeader";
import { cycleSortState } from "../Misc/SortableHeader/cycleSortState";
import { ChevronLeftIcon, ChevronRightIcon } from "../Misc/Icons/AppIcons";
import { formatRelative } from "../IntegrationDetail";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import tableStyles from "../CybersecurityPage/AntivirusMspDashboard.module.css";
import projectStyles from "../ProjectsPage/Projects.module.css";
import { interpolate } from "./campaignI18n";
import { STATUS_META, STATUS_ORDER, formatRate, rateToneForTarget } from "./campaignModel";
import styles from "./CampaignsPage.module.css";

const DEFAULT_SORT = { sortBy: "deadline", sortDirection: "asc" };

/** Teinte des pastilles de statut (classes partagées avec Projets). */
export const CAMPAIGN_STATUS_TONE = {
  en_preparation: "blue",
  active: "green",
  suspendue: "amber",
  inactive: "gray",
};

function toTime(value) {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function sortValue(row, key) {
  switch (key) {
    case "name":
      return String(row.name || "").toLowerCase();
    case "client":
      return String(row.client_name || "").toLowerCase();
    case "status":
      return STATUS_ORDER.indexOf(row.status);
    case "progress":
      return row.currentRate ?? -1;
    case "deadline":
      return row.status === "inactive"
        ? Number.MAX_SAFE_INTEGER
        : (toTime(row.end_date) ?? Number.MAX_SAFE_INTEGER - 1);
    case "lastReading":
      return toTime(row.last_capture_at) ?? 0;
    default:
      return String(row[key] ?? "").toLowerCase();
  }
}

export function CampaignStatusBadge({ status, campaignCopy }) {
  const tone = CAMPAIGN_STATUS_TONE[status] || "gray";
  return (
    <span
      className={`${projectStyles.statusBadge} ${projectStyles[`statusBadge_${tone}`] || ""}`.trim()}
    >
      <Icon icon={STATUS_META[status]?.icon || "mdi:help-circle-outline"} aria-hidden />
      {campaignCopy.statuses[status] || status}
    </span>
  );
}

function ProgressCell({ row, copy }) {
  if (row.currentRate == null) {
    return <span className={tableStyles.cellMuted}>{copy.progress.notRead}</span>;
  }
  const current = row.progress?.current;
  const preparing = row.status === "en_preparation";
  const tone = preparing
    ? "neutral"
    : rateToneForTarget(row.currentRate, row.objective) || "neutral";
  const valueLabel = preparing
    ? interpolate(copy.progress.diagnostic, { rate: formatRate(row.currentRate) })
    : row.startRate != null
      ? interpolate(copy.progress.fromTo, {
          start: formatRate(row.startRate),
          current: formatRate(row.currentRate),
        })
      : formatRate(row.currentRate);
  const pct = Math.max(0, Math.min(100, Number(row.currentRate) || 0));
  const target = Math.max(0, Math.min(100, Number(row.objective) || 0));
  return (
    <span
      className={styles.progressCell}
      title={interpolate(copy.progress.target, { target: row.objective })}
    >
      <span className={styles.progressLine}>
        <span className={styles.progressTrack} aria-hidden>
          <span
            className={`${styles.progressFill} ${styles[`progressFill_${tone}`] || ""}`.trim()}
            style={{ width: `${pct}%` }}
          />
          <span className={styles.progressTarget} style={{ left: `${target}%` }} />
        </span>
        <span className={styles.progressValue}>{valueLabel}</span>
      </span>
      {current?.population != null ? (
        <span className={projectStyles.cellSub}>
          {interpolate(copy.progress.accounts, {
            covered: current.covered ?? 0,
            population: current.population,
          })}
        </span>
      ) : null}
    </span>
  );
}

function DeadlineCell({ row, copy, campaignCopy, formatDate }) {
  if (row.status === "inactive") {
    const date = row.finished_at || row.end_date;
    return (
      <span className={tableStyles.cellMuted}>
        {date ? interpolate(copy.deadline.finishedOn, { date: formatDate(date) }) : "—"}
      </span>
    );
  }
  if (row.daysLeft == null) {
    return <span className={tableStyles.cellMuted}>{campaignCopy.common.notScheduled}</span>;
  }
  if (row.daysLeft < 0) {
    return (
      <span className={projectStyles.cellOverdue} title={formatDate(row.end_date)}>
        {interpolate(campaignCopy.common.overdue, { count: Math.abs(row.daysLeft) })}
      </span>
    );
  }
  if (row.daysLeft === 0) {
    return (
      <span className={styles.deadlineSoon} title={formatDate(row.end_date)}>
        {campaignCopy.common.dueToday}
      </span>
    );
  }
  return (
    <span className={styles.deadline}>
      <span className={row.daysLeft <= 7 ? styles.deadlineSoon : undefined}>
        {interpolate(campaignCopy.common.daysLeft, { count: row.daysLeft })}
      </span>
      <span className={projectStyles.cellSub}>{formatDate(row.end_date)}</span>
    </span>
  );
}

export default function CampaignsTable({
  rows = [],
  copy,
  campaignCopy,
  kitCopy,
  locale = "fr",
  formatDate,
  onOpen,
  resetKey = "",
}) {
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const sortedRows = useMemo(() => {
    const order = sort.sortDirection === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const aVal = sortValue(a, sort.sortBy);
      const bVal = sortValue(b, sort.sortBy);
      if (typeof aVal === "number" && typeof bVal === "number") {
        if (aVal === bVal) return 0;
        return (aVal < bVal ? -1 : 1) * order;
      }
      return String(aVal).localeCompare(String(bVal), locale) * order;
    });
  }, [rows, sort, locale]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const visibleRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [resetKey, sort, pageSize]);
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const handleSort = (column) => {
    setSort((prev) =>
      cycleSortState({
        column,
        sortBy: prev.sortBy,
        sortDirection: prev.sortDirection,
        defaultSortBy: DEFAULT_SORT.sortBy,
        defaultSortDirection: DEFAULT_SORT.sortDirection,
      }),
    );
  };

  const header = (column, label, className) => (
    <SortableHeader
      className={className}
      buttonClassName={tableStyles.thBtn}
      column={column}
      label={label}
      sortBy={sort.sortBy}
      sortDirection={sort.sortDirection}
      onSort={handleSort}
    />
  );

  return (
    <>
      <UiKitTable
        fill
        className={tableKit.tableListFill}
        deps={[visibleRows.length, pageSize, sort.sortBy, sort.sortDirection, resetKey]}
      >
        <table className={`${tableKit.table} ${tableKit.tableList} ${tableStyles.table}`}>
          <thead>
            <tr>
              {header("name", copy.columns.campaign, styles.colName)}
              {header("client", copy.columns.client, styles.colClient)}
              {header("status", copy.columns.status, styles.colStatus)}
              {header("progress", copy.columns.progress, styles.colProgress)}
              {header("deadline", copy.columns.deadline, styles.colDeadline)}
              {header("lastReading", copy.columns.lastReading, styles.colLast)}
              <th className={tableStyles.rowOpenCell} aria-label={copy.openDetail} />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const open = () => onOpen?.(row);
              return (
                <tr
                  key={row.id}
                  className={`${tableStyles.tableRow} ${row.overdue ? styles.rowOverdue : ""}`.trim()}
                  role="button"
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      open();
                    }
                  }}
                >
                  <td className={tableStyles.cellName}>
                    <span className={styles.nameStack}>
                      <span className={styles.nameMain}>{row.name || "-"}</span>
                      {campaignCopy.enforcementModes[row.enforcementMode]?.short ? (
                        <span className={projectStyles.cellSub}>
                          {campaignCopy.enforcementModes[row.enforcementMode].short}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className={tableStyles.cellMuted}>
                    {row.client_name || `#${row.client_id}`}
                  </td>
                  <td>
                    <CampaignStatusBadge status={row.status} campaignCopy={campaignCopy} />
                  </td>
                  <td>
                    <ProgressCell row={row} copy={copy} />
                  </td>
                  <td>
                    <DeadlineCell
                      row={row}
                      copy={copy}
                      campaignCopy={campaignCopy}
                      formatDate={formatDate}
                    />
                  </td>
                  <td className={tableStyles.cellMuted}>
                    {row.last_capture_at ? (
                      <span title={formatDate(row.last_capture_at)}>
                        {formatRelative(row.last_capture_at, kitCopy)}
                      </span>
                    ) : (
                      copy.never
                    )}
                  </td>
                  <td className={tableStyles.rowOpenCell} aria-hidden>
                    <Icon icon="mdi:chevron-right" className={tableStyles.rowOpenChevron} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </UiKitTable>
      <div className={`${layout.pagination} ${layout.paginationEmbedded}`}>
        <div className={layout.paginationLeft}>
          <span className={layout.paginationLabel}>{copy.rowsPerPage}</span>
          <select
            className={layout.paginationSelect}
            value={pageSize}
            onChange={(event) => setPageSize(Number(event.target.value))}
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
        <div className={layout.paginationRight}>
          <button
            type="button"
            className={layout.pageBtn}
            onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
            disabled={currentPage <= 1}
            aria-label={copy.prevPage}
          >
            <ChevronLeftIcon />
          </button>
          <span className={layout.paginationInfo}>
            {interpolate(copy.pageInfo, { current: currentPage, total: totalPages })}
          </span>
          <button
            type="button"
            className={layout.pageBtn}
            onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
            disabled={currentPage >= totalPages}
            aria-label={copy.nextPage}
          >
            <ChevronRightIcon />
          </button>
        </div>
      </div>
    </>
  );
}
