import { Icon } from "@iconify/react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import {
  fetchSupervisionAlertsHistory,
  fetchSupervisionFollowups,
  updateSupervisionFollowup,
} from "../../api/supervisionAlerts";
import { interpolate } from "../../i18n/translate";
import { FOLLOWUP_KIND_ICONS } from "./SupervisionFollowupForm";
import SupervisionInterventionSection, { formatMinutes } from "./SupervisionInterventionSection";
import styles from "./SupervisionIntervention.module.css";

const KINDS = ["task", "quote", "client_ticket", "watch"];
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

function KindCell({ kind, copy }) {
  return (
    <span className={styles.cellTitle}>
      <span className={`${styles.kindIcon} ${styles[`kind_${kind}`] || ""}`} aria-hidden>
        <Icon icon={FOLLOWUP_KIND_ICONS[kind] || "mdi:circle-small"} />
      </span>
      {copy.followups?.kinds?.[kind] || kind}
    </span>
  );
}

function whereOf(row) {
  return [row.clientName, row.equipmentName].filter(Boolean).join(" · ") || "—";
}

/**
 * Onglet « Suites » : ce qui doit survivre à l'alerte (tâche, demande de devis, ticket client,
 * surveillance), à clôturer à la main.
 */
export function SupervisionFollowupsTab({
  copy,
  localeTag,
  refreshKey = 0,
  className = "",
  /** Onglets du centre, en tête de la barre. */
  leading = null,
  toolbarActions = null,
  onOpenOrigin,
  onOpenTicket,
  onChanged,
}) {
  const f = copy.followups || {};
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mine, setMine] = useState(false);
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState(null);
  const query = useDebounced(search);

  const load = useCallback(
    async (signal) => {
      try {
        const list = await fetchSupervisionFollowups({
          status: "open",
          mine: mine ? "1" : undefined,
          q: query || undefined,
          signal,
        });
        if (!signal?.aborted) setRows(list);
      } catch (err) {
        if (err?.name !== "AbortError") toast.error(err?.message || copy.toasts?.error);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [mine, query, copy.toasts?.error],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, refreshKey]);

  const visible = useMemo(
    () => (kind === "all" ? rows : rows.filter((row) => row.kind === kind)),
    [rows, kind],
  );

  const close = async (row, status = "done") => {
    setBusyId(row.id);
    try {
      await updateSupervisionFollowup(row.id, { status });
      toast.success(f.closed);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      onChanged?.();
    } catch (err) {
      toast.error(err?.message || copy.toasts?.error);
    } finally {
      setBusyId(null);
    }
  };

  const copyText = async (row) => {
    try {
      await navigator.clipboard.writeText(
        [row.title, row.description].filter(Boolean).join("\n\n"),
      );
      toast.success(f.copied);
    } catch {
      /* presse-papiers indisponible */
    }
  };

  return (
    <div className={`${className} ${styles.board}`}>
      <div className={styles.boardToolbar}>
        {leading}
        <input
          type="search"
          className={styles.search}
          value={search}
          placeholder={f.searchPlaceholder}
          aria-label={f.searchPlaceholder}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          type="button"
          className={`${styles.chip} ${!mine ? styles.chipActive : ""}`}
          onClick={() => setMine(false)}
        >
          {f.filterAll}
        </button>
        <button
          type="button"
          className={`${styles.chip} ${mine ? styles.chipActive : ""}`}
          onClick={() => setMine(true)}
        >
          {f.filterMine}
        </button>
        <span aria-hidden>·</span>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={`${styles.chip} ${kind === k ? styles.chipActive : ""}`}
            aria-pressed={kind === k}
            onClick={() => setKind(kind === k ? "all" : k)}
          >
            <Icon icon={FOLLOWUP_KIND_ICONS[k]} aria-hidden />
            {f.kinds?.[k]}
          </button>
        ))}
        {toolbarActions}
      </div>
      {loading ? null : visible.length ? (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{f.columns?.kind}</th>
              <th>{f.columns?.title}</th>
              <th>{f.columns?.where}</th>
              <th>{f.columns?.due}</th>
              <th>{f.columns?.assignee}</th>
              <th>{f.columns?.origin}</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  <KindCell kind={row.kind} copy={copy} />
                </td>
                <td>
                  <span className={styles.cellStack}>
                    <span className={styles.cellMain}>{row.title}</span>
                    {row.description ? (
                      <span className={styles.cellSub} title={row.description}>
                        {row.description.split("\n")[0].slice(0, 120)}
                      </span>
                    ) : null}
                  </span>
                </td>
                <td>{whereOf(row)}</td>
                <td className={row.overdue ? styles.overdue : ""}>
                  {row.dueAt ? formatDate(row.dueAt, localeTag) : "—"}
                  {row.overdue ? ` · ${f.overdue}` : ""}
                </td>
                <td>{row.assigneeName || "—"}</td>
                <td>
                  <span className={styles.cellStack}>
                    {row.interventionNumber != null ? (
                      <button
                        type="button"
                        className={styles.linkBtn}
                        onClick={() => onOpenOrigin?.(row)}
                      >
                        {interpolate(f.openIntervention || "#{number}", {
                          number: String(row.interventionNumber),
                        })}
                      </button>
                    ) : null}
                    {row.alertTitle ? (
                      <span className={styles.cellSub}>{row.alertTitle}</span>
                    ) : null}
                  </span>
                </td>
                <td>
                  <span className={styles.followupActions}>
                    {row.linkedTicketId ? (
                      <button
                        type="button"
                        className={styles.linkBtn}
                        onClick={() => onOpenTicket?.(row)}
                      >
                        {interpolate(f.openTicket || "#{number}", {
                          number: row.linkedTicketNumber || "—",
                        })}
                      </button>
                    ) : null}
                    {row.kind === "quote" && row.description ? (
                      <button
                        type="button"
                        className={styles.iconBtn}
                        title={f.copy}
                        onClick={() => copyText(row)}
                      >
                        <Icon icon="mdi:content-copy" aria-hidden />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={styles.iconBtn}
                      title={f.cancelFollowup}
                      disabled={busyId === row.id}
                      onClick={() => close(row, "cancelled")}
                    >
                      <Icon icon="mdi:close" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={styles.doneBtn}
                      disabled={busyId === row.id}
                      onClick={() => close(row, "done")}
                    >
                      <Icon icon="mdi:check" aria-hidden />
                      {f.done}
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty lines={f.emptyOpen} />
      )}
    </div>
  );
}

/**
 * Onglet « Historique » : alertes résolues (avec leur intervention et son journal) et suites
 * closes.
 */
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
  onOpenTicket,
  onCreateFollowup,
}) {
  const h = copy.history || {};
  const f = copy.followups || {};
  const [mode, setMode] = useState("alerts");
  const [search, setSearch] = useState(initialQuery);
  const [alerts, setAlerts] = useState([]);
  const [followups, setFollowups] = useState([]);
  const [limit, setLimit] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);
  const query = useDebounced(search);

  useEffect(() => setSearch(initialQuery), [initialQuery]);

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      try {
        if (mode === "alerts") {
          const list = await fetchSupervisionAlertsHistory({
            status: "closed",
            q: query || undefined,
            limit,
            signal: controller.signal,
          });
          if (!controller.signal.aborted) setAlerts(list);
        } else {
          const list = await fetchSupervisionFollowups({
            status: "closed",
            q: query || undefined,
            limit,
            signal: controller.signal,
          });
          if (!controller.signal.aborted) setFollowups(list);
        }
      } catch (err) {
        if (err?.name !== "AbortError") toast.error(err?.message || copy.toasts?.error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    run();
    return () => controller.abort();
  }, [mode, query, limit, refreshKey, copy.toasts?.error]);

  const reopenFollowup = async (row) => {
    try {
      await updateSupervisionFollowup(row.id, { status: "open" });
      setFollowups((prev) => prev.filter((r) => r.id !== row.id));
    } catch (err) {
      toast.error(err?.message || copy.toasts?.error);
    }
  };

  const rows = mode === "alerts" ? alerts : followups;
  return (
    <div className={`${className} ${styles.board}`}>
      <div className={styles.boardToolbar}>
        {leading}
        <div className={styles.segmented} role="tablist">
          {["alerts", "followups"].map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={`${styles.segment} ${mode === m ? styles.segmentActive : ""}`}
              onClick={() => {
                setMode(m);
                setLimit(PAGE);
                setOpenId(null);
              }}
            >
              {h[m]}
            </button>
          ))}
        </div>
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
      {loading ? null : !rows.length ? (
        <Empty lines={mode === "alerts" ? h.emptyAlerts : h.emptyFollowups} />
      ) : mode === "alerts" ? (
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
            {alerts.map((alert) => {
              const isOpen = openId === alert.id;
              const it = alert.intervention;
              return (
                <Fragment key={alert.id}>
                  <tr
                    className={`${styles.rowClickable} ${isOpen ? styles.rowOpen : ""}`}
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
                          <span className={styles.cellSub}>
                            {[
                              it.minutesSpent ? formatMinutes(it.minutesSpent) : null,
                              it.followupCount
                                ? interpolate(h.followupCount || "{count}", {
                                    count: String(it.followupCount),
                                  })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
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
                              onOpenTicket={onOpenTicket}
                              onCreateFollowup={onCreateFollowup}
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
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{f.columns?.kind}</th>
              <th>{f.columns?.title}</th>
              <th>{f.columns?.where}</th>
              <th>{h.columns?.closed}</th>
              <th>{f.columns?.origin}</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {followups.map((row) => (
              <tr key={row.id}>
                <td>
                  <KindCell kind={row.kind} copy={copy} />
                </td>
                <td>
                  <span className={styles.cellStack}>
                    <span className={styles.cellMain}>{row.title}</span>
                    <span className={styles.cellSub}>
                      {[f.status?.[row.status], row.closedByName, row.closeNote]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </td>
                <td>{whereOf(row)}</td>
                <td>{formatDate(row.closedAt, localeTag)}</td>
                <td>
                  <span className={styles.cellStack}>
                    {row.interventionNumber != null ? <span>#{row.interventionNumber}</span> : null}
                    {row.alertTitle ? (
                      <span className={styles.cellSub}>{row.alertTitle}</span>
                    ) : null}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title={f.reopen}
                    onClick={() => reopenFollowup(row)}
                  >
                    <Icon icon="mdi:restore" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length >= limit ? (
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
