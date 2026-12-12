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
import SupervisionInterventionSection, { alertLifecycle } from "./SupervisionInterventionSection";
import styles from "./SupervisionAlertDetailPanel.module.css";

function formatDate(value, localeTag) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

function severityClass(severity) {
  if (severity === "critical") return styles.sevCritical;
  if (severity === "warning") return styles.sevWarning;
  return styles.sevInfo;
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
  refreshKey = 0,
  openFollowupForm = 0,
  focusNote = 0,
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
  const wf = item.workflowStatus || "open";
  const owner = item.handledByName || item.alertState?.ackedByName || null;
  const ownerIsMe = isHandledBy(item, currentUserId);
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

  return (
    <aside className={styles.panel} aria-label={item.title}>
      <header className={styles.head}>
        <span className={`${styles.sevPill} ${severityClass(item.severity)}`}>
          {n2.severity?.[item.severity] || item.severity}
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
      <h2 className={styles.title}>{item.title}</h2>
      <p className={styles.where}>{[deviceName, item.clientName].filter(Boolean).join(" · ")}</p>

      {primary && primary.kind === "take" ? (
        <button
          type="button"
          className={`${styles.primary} ${primary.kind === "take" ? styles.primaryTake : ""}`}
          disabled={busy}
          onClick={() => runPrimaryAction(primary, item, handlers)}
        >
          <Icon icon={busy ? "mdi:loading" : primary.icon} aria-hidden />
          {primary.label}
        </button>
      ) : null}

      {primary && primary.kind === "take" ? (
        <p className={styles.muted}>{w?.intervention?.takeHint}</p>
      ) : null}

      {interventionId && w ? (
        <SupervisionInterventionSection
          interventionId={interventionId}
          copy={w}
          localeTag={localeTag}
          currentUserId={currentUserId}
          refreshKey={refreshKey}
          openFollowupForm={openFollowupForm}
          focusNote={focusNote}
          onCreateFollowup={(payload, detail) => handlers.onCreateFollowup?.(payload, item, detail)}
          onOpenTicket={handlers.onOpenFollowupTicket}
          onChanged={handlers.onInterventionChanged}
        />
      ) : null}

      <dl className={styles.facts}>
        <Fact label={d.status}>
          {w?.alertState?.[life] || d[`status_${wf}`] || wf}
          {item.occurrences > 1
            ? ` · ${interpolate(n2.occurrencesHint || "{count}", { count: String(item.occurrences) })}`
            : ""}
        </Fact>
        <Fact label={d.owner}>
          {interventionId ? null : owner ? (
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
        <Fact label={d.host}>{item.hostName !== deviceName ? item.hostName : null}</Fact>
        <Fact label={d.ip}>{item.ip}</Fact>
        <Fact label={d.lastSync}>{formatDate(item.lastSyncedAt, localeTag)}</Fact>
        <Fact label={d.merged}>
          {Number(item.childCount) > 0
            ? interpolate(n2.merged || "+{count}", { count: String(item.childCount) })
            : null}
        </Fact>
      </dl>

      {item.pluginOutput ? (
        <section className={styles.section}>
          <h3>{d.output}</h3>
          <pre className={styles.output}>{item.pluginOutput}</pre>
        </section>
      ) : null}

      <section className={styles.section}>
        <h3>{d.actions}</h3>
        <div className={styles.actions}>
          {entries
            .filter((entry) => !entry.separator)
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
      </section>

      {item.hostName && item.serviceName ? (
        <SupervisionAlertMetrics
          key={`${item.hostName}|${item.serviceName}`}
          hostName={item.hostName}
          serviceName={item.serviceName}
          localeTag={localeTag}
          d={d}
        />
      ) : null}

      {canOpenDevice ? (
        <section className={styles.section}>
          <h3>{d.previous}</h3>
          {previous.length ? (
            <ul className={styles.previous}>
              {previous.map((alert) => (
                <li key={alert.id}>
                  <span className={`${styles.dot} ${severityClass(alert.severity)}`} aria-hidden />
                  <span className={styles.previousTitle}>{alert.title}</span>
                  <time>{formatDate(alert.closedAt || alert.updatedAt, localeTag)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>{d.noPrevious}</p>
          )}
        </section>
      ) : null}
    </aside>
  );
}
