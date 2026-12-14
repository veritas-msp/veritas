import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { UiKitTable, uiKitTableStyles as tableKit } from "../UiKit";
import SortableHeader from "../Misc/SortableHeader/SortableHeader";
import { cycleSortState } from "../Misc/SortableHeader/cycleSortState";
import { ChevronLeftIcon, ChevronRightIcon } from "../Misc/Icons/AppIcons";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import tableStyles from "../CybersecurityPage/AntivirusMspDashboard.module.css";
import styles from "./Projects.module.css";
import { formatProjects, PROJECT_STATUS_META, PROJECT_STATUS_ORDER } from "./projectsI18n";
import {
  clampProgress,
  formatHours,
  getProjectClientLabel,
  isProjectOverdue,
} from "./projectUtils";

const DEFAULT_SORT = { sortBy: "status", sortDirection: "asc" };

function sortValue(project, key) {
  switch (key) {
    case "status":
      return PROJECT_STATUS_ORDER.indexOf(project.status);
    case "global_progress":
      return clampProgress(project.global_progress);
    case "tasks":
      return Number(project.steps_done) || 0;
    case "spent_hours":
      return Number(project.spent_hours) || 0;
    case "tickets_count":
      return Number(project.tickets_count) || 0;
    case "end_date":
      return project.end_date ? new Date(project.end_date).getTime() : Number.POSITIVE_INFINITY;
    case "client_name":
      return getProjectClientLabel(project).toLowerCase();
    case "referent_name":
      return String(project.referent_name || "").toLowerCase();
    default:
      return String(project[key] || "").toLowerCase();
  }
}

export function ProjectStatusBadge({ status, copy }) {
  const meta = PROJECT_STATUS_META[status] || PROJECT_STATUS_META.en_preparation;
  return (
    <span className={`${styles.statusBadge} ${styles[`statusBadge_${meta.tone}`] || ""}`.trim()}>
      <Icon icon={meta.icon} aria-hidden />
      {copy.statuses[status] || status}
    </span>
  );
}

export function ProjectProgressCell({ value }) {
  const pct = clampProgress(value);
  return (
    <span className={styles.progressCell}>
      <span className={styles.progressTrack} aria-hidden>
        <span className={styles.progressTrackFill} style={{ width: `${pct}%` }} />
      </span>
      <span className={styles.progressValue}>{pct}%</span>
    </span>
  );
}

export default function ProjectsTable({
  rows = [],
  copy,
  locale = "fr",
  onOpen,
  hideClient = false,
  paginate = true,
  resetKey = "",
}) {
  const { formatDate } = useAppFormatters();
  const t = copy.list;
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

  const totalPages = paginate ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const visibleRows = useMemo(() => {
    if (!paginate) return sortedRows;
    const start = (currentPage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, currentPage, pageSize, paginate]);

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
              {hideClient ? null : header("client_name", t.table.client)}
              {header("name", t.table.name, tableStyles.colWideName)}
              {header("status", t.table.status)}
              {header("referent_name", t.table.referent)}
              {header("global_progress", t.table.progress)}
              {header("tasks", t.table.tasks)}
              {header("end_date", t.table.endDate)}
              {header("spent_hours", t.table.hours)}
              {header("tickets_count", t.table.tickets)}
              <th className={tableStyles.rowOpenCell} aria-label={t.openDetail} />
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((project) => {
              const overdue = isProjectOverdue(project);
              const open = (options) => onOpen?.(project, options);
              const budget = Number(project.budget_hours) || 0;
              const spent = Number(project.spent_hours) || 0;
              return (
                <tr
                  key={project.id}
                  className={tableStyles.tableRow}
                  role="button"
                  tabIndex={0}
                  onClick={() => open()}
                  onMouseDown={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      open({ background: true });
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      open();
                    }
                  }}
                >
                  {hideClient ? null : (
                    <td className={tableStyles.cellName}>
                      {getProjectClientLabel(project) || "-"}
                    </td>
                  )}
                  <td className={hideClient ? tableStyles.cellName : undefined}>
                    <span className={styles.nameCell}>
                      {project.name || "-"}
                      {project.source_ticket_number ? (
                        <span className={styles.ticketChip} title={project.source_ticket_title}>
                          #{project.source_ticket_number}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td>
                    <ProjectStatusBadge status={project.status} copy={copy} />
                  </td>
                  <td className={tableStyles.cellMuted}>{project.referent_name || "-"}</td>
                  <td>
                    <ProjectProgressCell value={project.global_progress} />
                  </td>
                  <td className={tableStyles.cellMuted}>
                    {formatProjects(t.table.tasksValue, {
                      done: Number(project.steps_done) || 0,
                      total: Number(project.steps_total) || 0,
                    })}
                    {Number(project.steps_overdue) > 0 ? (
                      <span className={styles.overdueChip}>
                        {formatProjects(t.table.overdueBadge, {
                          count: Number(project.steps_overdue),
                        })}
                      </span>
                    ) : null}
                  </td>
                  <td className={overdue ? styles.cellOverdue : tableStyles.cellMuted}>
                    {project.end_date ? formatDate(project.end_date) || "-" : "-"}
                  </td>
                  <td
                    className={
                      budget > 0 && spent > budget ? styles.cellOverdue : tableStyles.cellMuted
                    }
                  >
                    {budget > 0
                      ? formatProjects(t.kpis.hoursValue, {
                          spent: formatHours(spent),
                          budget: formatHours(budget),
                        })
                      : formatProjects(t.kpis.hoursNoBudget, { spent: formatHours(spent) })}
                  </td>
                  <td className={tableStyles.cellMuted}>{Number(project.tickets_count) || 0}</td>
                  <td className={tableStyles.rowOpenCell} aria-hidden>
                    <Icon icon="mdi:chevron-right" className={tableStyles.rowOpenChevron} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </UiKitTable>
      {paginate ? (
        <div className={`${layout.pagination} ${layout.paginationEmbedded}`}>
          <div className={layout.paginationLeft}>
            <span className={layout.paginationLabel}>{t.rowsPerPage}</span>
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
              aria-label={t.prevPage}
            >
              <ChevronLeftIcon />
            </button>
            <span className={layout.paginationInfo}>
              {formatProjects(t.pageInfo, { current: currentPage, total: totalPages })}
            </span>
            <button
              type="button"
              className={layout.pageBtn}
              onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
              disabled={currentPage >= totalPages}
              aria-label={t.nextPage}
            >
              <ChevronRightIcon />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
