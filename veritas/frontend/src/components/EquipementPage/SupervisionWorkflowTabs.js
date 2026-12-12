import { Fragment, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { fetchSupervisionAlertsHistory } from "../../api/supervisionAlerts";
import SupervisionInterventionSection, { formatMinutes } from "./SupervisionInterventionSection";
import styles from "./SupervisionIntervention.module.css";

const PAGE = 100;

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
  const [limit, setLimit] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);
  const query = useDebounced(search);

  useEffect(() => setSearch(initialQuery), [initialQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      try {
        const list = await fetchSupervisionAlertsHistory({
          status: "closed",
          q: query || undefined,
          limit,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setAlerts(list);
      } catch (err) {
        if (err?.name !== "AbortError") toast.error(err?.message || copy.toasts?.error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [query, limit, refreshKey, copy.toasts?.error]);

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
                    <td>{formatDate(alert.meta?.checkmkAlertAt || alert.createdAt, localeTag)}</td>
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
                            <span className={styles.cellSub}>{formatMinutes(it.minutesSpent)}</span>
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
      )}
      {alerts.length >= limit ? (
        <button
          type="button"
          className={`${styles.btnGhost} ${styles.loadMore}`}
          onClick={() => setLimit((n) => n + PAGE)}
        >
          {h.loadMore}
        </button>
      ) : null}
    </div>
  );
}
