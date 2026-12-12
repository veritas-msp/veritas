import { Icon } from "@iconify/react";
import { useMemo } from "react";

import { interpolate } from "../../i18n/translate";
import {
  buildAlertMenuEntries,
  initials,
  primaryAction,
  runPrimaryAction,
} from "./supervisionAlertActions";
import { isHandledBy } from "./supervisionViews";
import SupervisionAlertMetrics from "./SupervisionAlertMetrics";
import { alertLifecycle } from "./SupervisionInterventionSection";
import styles from "./SupervisionAlertDetailPanel.module.css";

function formatDate(value, localeTag) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

function Fact({ label, children }) {
  if (children == null || children === "" || children === false) return null;
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function severityClass(severity) {
  if (severity === "critical") return styles.sevCritical;
  if (severity === "warning") return styles.sevWarning;
  return styles.sevInfo;
}

/**
 * Détail d'une alerte, ouvert au clic sur une ligne : ce que dit l'outil (où, quoi, depuis
 * quand), puis l'intervention (journal, suites) ou « Je prends » si personne n'intervient.
 */
export default function SupervisionAlertDetailPanel({
  item,
  n2,
  w,
  localeTag,
  currentUserId,
  history = [],
  busy = false,
  resyncBusy = false,
  handlers = {},
  onClose,
}) {
  const d = n2.detail || {};
  const previous = useMemo(() => {
    const equipmentId = item?.equipmentId || item?.alertState?.equipmentId;
    if (!equipmentId) return [];
    return (Array.isArray(history) ? history : [])
      .filter((alert) => String(alert.equipmentId || "") === String(equipmentId))
      .slice(0, 5);
  }, [history, item]);

  if (!item) return null;
  const ticketNumber =
    item.linkedTicketNumber ||
    item.alertState?.linkedTicketNumber ||
    item.alertState?.meta?.linkedTicketNumber ||
    null;
  const linkedTicketId = item.linkedTicketId || item.alertState?.linkedTicketId || null;
  const deviceName =
    item.equipment?.name || item.alertState?.meta?.equipmentName || item.hostName || null;
  const canOpenDevice = Boolean(item.equipment || item.equipmentId);
  const raised = formatDate(
    item.notifiedAt || item.alertAt || item.alertState?.createdAt,
    localeTag,
  );
  const primary = primaryAction(item, n2);
  const entries = buildAlertMenuEntries(item, n2, handlers, { busy, resyncBusy }).filter(
    (entry) => entry.key !== "details" && entry.key !== "followup",
  );
  const interventionId = item.intervention?.id || item.interventionId || null;
  const life = alertLifecycle({ status: "open", recoveringSince: item.recoveringSince });

  const owner = item.handledByName || item.alertState?.ackedByName || null;
  const ownerIsMe = isHandledBy(item, currentUserId);

  return (
    <aside className={styles.panel} aria-label={item.title}>
      <header className={styles.head}>
        <span className={styles.headPills}>
          <span className={`${styles.sevPill} ${severityClass(item.severity)}`}>
            {n2.severity?.[item.severity] || item.severity}
          </span>
          {life === "recovering" ? (
            <span className={styles.statePill}>{w?.alertState?.recovering}</span>
          ) : null}
          {item.occurrences > 1 ? (
            <span
              className={styles.statePill}
              title={interpolate(n2.occurrencesHint || "{count}", {
                count: String(item.occurrences),
              })}
            >
              ×{item.occurrences}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          className={styles.close}
          onClick={onClose}
          aria-label={d.close}
          title={d.close}
        >
          <Icon icon="mdi:close" aria-hidden />
        </button>
      </header>
      {primary ? (
        <button
          type="button"
          className={`${styles.primary} ${primary.kind === "take" ? styles.primaryTake : ""}`}
          disabled={busy}
          onClick={() => runPrimaryAction(primary, item, handlers)}
        >
          <Icon icon={busy ? "mdi:loading" : primary.icon} aria-hidden />
          {primary.kind === "follow" && item.intervention?.number != null
            ? interpolate(n2.followOpen || "#{number}", {
                number: String(item.intervention.number),
              })
            : primary.label}
        </button>
      ) : null}

      <dl className={styles.facts}>
        <Fact label={d.status}>{w?.alertState?.[life] || d.status_open}</Fact>
        <Fact label={d.owner}>
          {owner ? (
            <span className={styles.owner}>
              <span className={styles.avatar} aria-hidden>
                {initials(owner)}
              </span>
              {ownerIsMe ? `${owner} (${n2.me})` : owner}
            </span>
          ) : (
            n2.nobody
          )}
        </Fact>
        <Fact label={d.raised}>{raised}</Fact>
        <Fact label={d.device}>
          {deviceName ? (
            canOpenDevice ? (
              <button
                type="button"
                className={styles.link}
                onClick={() => handlers.onOpenDevice?.(item)}
              >
                {deviceName}
              </button>
            ) : (
              deviceName
            )
          ) : null}
        </Fact>
        <Fact label={d.company}>{item.clientName}</Fact>
        <Fact label={d.service}>{item.serviceName}</Fact>
        <Fact label={d.ticket}>
          {linkedTicketId && !interventionId ? (
            <button
              type="button"
              className={styles.link}
              onClick={() => handlers.onOpenTicket?.(item)}
            >
              {ticketNumber ? `#${ticketNumber}` : n2.menu?.openTicket}
            </button>
          ) : null}
        </Fact>
        <Fact label={d.lastSync}>{formatDate(item.lastSyncedAt, localeTag)}</Fact>
      </dl>

      {entries.some((entry) => !entry.separator) ? (
        <div className={styles.actions}>
          {entries
            .filter((entry) => !entry.separator && entry.key !== "device" && entry.key !== "follow")
            .map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`${styles.action} ${entry.danger ? styles.actionDanger : ""}`}
                disabled={entry.disabled}
                onClick={entry.onClick}
              >
                <Icon icon={entry.icon} aria-hidden />
                {entry.label}
              </button>
            ))}
        </div>
      ) : null}

      {item.pluginOutput ? (
        <section className={styles.section}>
          <h3>{d.output}</h3>
          <pre className={styles.output}>{item.pluginOutput}</pre>
        </section>
      ) : null}

      {item.hostName && item.serviceName ? (
        <SupervisionAlertMetrics
          key={`${item.hostName}|${item.serviceName}`}
          hostName={item.hostName}
          serviceName={item.serviceName}
          localeTag={localeTag}
          d={d}
        />
      ) : null}

      {previous.length ? (
        <section className={styles.section}>
          <h3>{d.previous}</h3>
          <ul className={styles.previous}>
            {previous.map((alert) => (
              <li key={alert.id}>
                <span className={`${styles.dot} ${severityClass(alert.severity)}`} aria-hidden />
                <span className={styles.previousTitle}>{alert.title}</span>
                <time>{formatDate(alert.closedAt || alert.updatedAt, localeTag)}</time>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  );
}
