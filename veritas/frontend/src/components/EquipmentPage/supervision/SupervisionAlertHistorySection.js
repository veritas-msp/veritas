import { Icon } from "@iconify/react";
import { useEffect, useState } from "react";

import {
  fetchSupervisionAlertEvents,
  fetchSupervisionAlertsHistory,
} from "../../../api/supervision/supervisionAlerts";
import { interpolate } from "../../../i18n/translate";
import styles from "./SupervisionAlertDetailPanel.module.css";

const EVENT_ICONS = {
  opened: "mdi:bell-ring-outline",
  relapsed: "mdi:bell-alert-outline",
  reopen: "mdi:restore",
  reopened: "mdi:restore",
  acked: "mdi:account-check-outline",
  linked: "mdi:ticket-outline",
  recovering: "mdi:eye-outline",
  resolved: "mdi:check-circle-outline",
  equipment_deleted: "mdi:archive-remove-outline",
};

function formatDate(value, localeTag) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

function formatDuration(from, to) {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} j`;
}

/**
 * Historique d'une alerte, affiché dans son volet : son journal (levée, prise, observation,
 * résolution) et ses fois précédentes sur le même périphérique.
 */
export default function SupervisionAlertHistorySection({ item, d, localeTag, onOpenFullHistory }) {
  const [state, setState] = useState({ loading: true, events: [], past: [] });
  const alertId = item?.alertId || item?.alertState?.id || null;
  const equipmentId = item?.equipmentId || item?.alertState?.equipmentId || null;
  const queueItemId = item?.queueItemId || null;
  const title = item?.title || "";

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, loading: true }));
    Promise.all([
      alertId ? fetchSupervisionAlertEvents(alertId).catch(() => []) : Promise.resolve([]),
      fetchSupervisionAlertsHistory({
        status: "closed",
        limit: 50,
        ...(equipmentId ? { equipmentId } : { q: title }),
        signal: controller.signal,
      }).catch(() => []),
    ]).then(([events, history]) => {
      if (controller.signal.aborted) return;
      const past = (Array.isArray(history) ? history : [])
        .filter((alert) =>
          queueItemId ? alert.queueItemId === queueItemId : alert.title === title,
        )
        .filter((alert) => String(alert.id) !== String(alertId))
        .slice(0, 10);
      setState({ loading: false, events: Array.isArray(events) ? events : [], past });
    });
    return () => controller.abort();
  }, [alertId, equipmentId, queueItemId, title]);

  const { loading, events, past } = state;
  const timeline = [...events].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h3>{d.historyTitle}</h3>
        {onOpenFullHistory ? (
          <button type="button" className={styles.link} onClick={onOpenFullHistory}>
            {d.historyFull}
          </button>
        ) : null}
      </div>
      {loading ? <p className={styles.muted}>{d.historyLoading}</p> : null}

      {!loading ? (
        <>
          <h4 className={styles.subTitle}>{d.historyEvents}</h4>
          {timeline.length ? (
            <ol className={styles.timeline}>
              {timeline.map((event) => (
                <li key={event.id}>
                  <Icon icon={EVENT_ICONS[event.action] || "mdi:circle-small"} aria-hidden />
                  <span className={styles.timelineText}>
                    {d.eventLabels?.[event.action] || event.action}
                    {event.actorName ? (
                      <span className={styles.timelineBy}> · {event.actorName}</span>
                    ) : null}
                  </span>
                  <time>{formatDate(event.createdAt, localeTag)}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.muted}>{d.historyNoEvents}</p>
          )}

          <h4 className={styles.subTitle}>{d.historyPast}</h4>
          {past.length ? (
            <ul className={styles.previous}>
              {past.map((alert) => {
                const opened = alert.createdAt || alert.lastSeenAt;
                const closed = alert.closedAt || alert.updatedAt;
                const duration = opened && closed ? formatDuration(opened, closed) : null;
                return (
                  <li key={alert.id}>
                    <span className={styles.previousTitle}>
                      {formatDate(opened, localeTag)}
                      {duration
                        ? ` · ${interpolate(d.historyLasted || "{duration}", { duration })}`
                        : ""}
                    </span>
                    <time>{formatDate(closed, localeTag)}</time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.muted}>{d.historyNoPast}</p>
          )}
        </>
      ) : null}
    </section>
  );
}
