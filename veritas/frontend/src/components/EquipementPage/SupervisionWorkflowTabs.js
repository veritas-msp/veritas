import { Fragment, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { fetchSupervisionAlertsHistoryPage } from "../../api/supervisionAlerts";
import SmartTooltip from "../SmartTooltip";
import { formatPageInfo } from "../../i18n/commonI18n";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useCommonCopy } from "../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../hooks/useDefaultPageSize";
import { ChevronLeftIcon, ChevronRightIcon } from "../Misc/Icons/AppIcons";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import SupervisionInterventionSection, { formatMinutes } from "./SupervisionInterventionSection";
import styles from "./SupervisionIntervention.module.css";

function formatDate(value, localeTag) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

function durationBetween(from, to) {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return "—";
  return formatMinutes((b - a) / 60000);
}

function useDebounced(value, ms = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function Empty({ lines }) {
  const [title, text] = Array.isArray(lines) ? lines : [lines, ""];
  return (
    <div className={styles.empty}>
      <strong>{title}</strong>
      {text}
    </div>
  );
}

/** Onglet « Historique » : alertes résolues, avec leur suivi et son journal. */
export function SupervisionHistoryTab({
  copy,
  localeTag,
  currentUserId,
  refreshKey = 0,
  initialQuery = "",
  className = "",
  /** Onglets du centre, en tête de la barre. */
  leading = null,
  toolbarActions = null,
}) {
  const h = copy.history || {};
  const [search, setSearch] = useState(initialQuery);
  const [alerts, setAlerts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useDefaultPageSize();
  const common = useCommonCopy();
  const locale = useAppLocale();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);
  const query = useDebounced(search);

  useEffect(() => setSearch(initialQuery), [initialQuery]);
  // Nouvelle recherche ou autre taille de page : retour à la première page.
  useEffect(() => setPage(1), [query, pageSize]);

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      try {
        const result = await fetchSupervisionAlertsHistoryPage({
          status: "closed",
          q: query || undefined,
          limit: pageSize,
          offset: (page - 1) * pageSize,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setAlerts(result.alerts);
        setTotal(result.total);
        setOpenId(null);
        // La page a disparu (alertes supprimées entre-temps) : on revient à la dernière.
        if (!result.alerts.length && page > 1) {
          setPage(Math.max(1, Math.ceil(result.total / pageSize)));
        }
      } catch (err) {
        if (err?.name !== "AbortError") toast.error(err?.message || copy.toasts?.error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [query, page, pageSize, refreshKey, copy.toasts?.error]);

  return (
    <div className={`${className} ${styles.board}`}>
      <div className={styles.boardToolbar}>
        {leading}
        <input
          type="search"
          className={styles.search}
          value={search}
          placeholder={h.searchPlaceholder}
          aria-label={h.searchPlaceholder}
          onChange={(e) => setSearch(e.target.value)}
        />
        {toolbarActions}
      </div>
      {loading ? null : !alerts.length ? (
        <Empty lines={h.emptyAlerts} />
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{h.columns?.alert}</th>
                <th>{h.columns?.opened}</th>
                <th>{h.columns?.resolved}</th>
                <th>{h.columns?.duration}</th>
                <th>{h.columns?.intervention}</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert, index) => {
                const isOpen = openId === alert.id;
                const it = alert.intervention;
                return (
                  <Fragment key={alert.id}>
                    <tr
                      style={{ "--row-i": Math.min(index, 14) }}
                      className={`${styles.rowClickable} ${styles.rowFade} ${isOpen ? styles.rowOpen : ""}`}
                      onClick={() => setOpenId(isOpen ? null : alert.id)}
                    >
                      <td>
                        <span className={styles.cellStack}>
                          <span className={styles.cellMain}>{alert.title}</span>
                          <span className={styles.cellSub}>
                            {[alert.meta?.equipmentName || alert.subtitle, alert.clientName]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </td>
                      <td>
                        {formatDate(alert.meta?.checkmkAlertAt || alert.createdAt, localeTag)}
                      </td>
                      <td>{formatDate(alert.closedAt, localeTag)}</td>
                      <td>
                        {durationBetween(
                          alert.meta?.checkmkAlertAt || alert.createdAt,
                          alert.closedAt,
                        )}
                      </td>
                      <td>
                        {it ? (
                          <span className={styles.cellStack}>
                            <span className={styles.cellMain}>
                              #{it.number}
                              {it.assigneeName ? ` · ${it.assigneeName}` : ""}
                            </span>
                            {it.minutesSpent ? (
                              <span className={styles.cellSub}>
                                {formatMinutes(it.minutesSpent)}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className={styles.cellSub}>{h.noIntervention}</span>
                        )}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className={styles.expand}>
                        <td colSpan={5}>
                          {alert.interventionId ? (
                            <div className={styles.expandGrid}>
                              <SupervisionInterventionSection
                                interventionId={alert.interventionId}
                                copy={copy}
                                localeTag={localeTag}
                                currentUserId={currentUserId}
                              />
                            </div>
                          ) : alert.meta?.pluginOutput ? (
                            <p className={styles.muted}>{alert.meta.pluginOutput}</p>
                          ) : (
                            <p className={styles.muted}>{h.noIntervention}</p>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!loading && total > 0 ? (
        <div className={`${layout.pagination} ${styles.paginationBar}`}>
          <div className={layout.paginationLeft}>
            <span className={layout.paginationLabel}>{common.perPage}</span>
            <select
              className={layout.paginationSelect}
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
          <div className={layout.paginationRight}>
            <SmartTooltip content={common.prevPage}>
              <button
                type="button"
                className={layout.pageBtn}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label={common.prevPage}
              >
                <ChevronLeftIcon />
              </button>
            </SmartTooltip>
            <span className={layout.paginationInfo}>
              {formatPageInfo(locale, page, totalPages)}
            </span>
            <SmartTooltip content={common.nextPage}>
              <button
                type="button"
                className={layout.pageBtn}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                aria-label={common.nextPage}
              >
                <ChevronRightIcon />
              </button>
            </SmartTooltip>
          </div>
        </div>
      ) : null}
    </div>
  );
}
