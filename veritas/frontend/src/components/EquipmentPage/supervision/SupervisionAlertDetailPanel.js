import { Icon } from "@iconify/react";
import { useEffect, useState } from "react";

import { fetchSupervisionAlertsHistory } from "../../../api/supervision/supervisionAlerts";
import { interpolate } from "../../../i18n/translate";
import {
  buildAlertMenuEntries,
  initials,
  isProjectLink,
  primaryAction,
  runPrimaryAction,
} from "./supervisionAlertActions";
import { isHandledBy } from "./supervisionViews";
import SupervisionAlertMetrics from "./SupervisionAlertMetrics";
import SupervisionAlertSparkline from "./SupervisionAlertSparkline";
import SupervisionAlertHistorySection from "./SupervisionAlertHistorySection";
import SupervisionAlertSource from "./SupervisionAlertSource";
import { getAlertSourceCopy } from "./supervisionAlertProvenance";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import { alertLifecycle } from "./SupervisionInterventionSection";
import DetailActionBar, { menuGroupsFromItems } from "../../shared/DetailActionBar/DetailActionBar";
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
/** Clic du milieu : ouvre la fiche dans un onglet en arrière-plan, sans quitter le centre. */
function inBackground(open) {
  return (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  };
}

export default function SupervisionAlertDetailPanel({
  item,
  n2,
  w,
  localeTag,
  currentUserId,
  /** Change quand une alerte se ferme ou se rouvre : l'historique du volet se recharge. */
  historyVersion = 0,
  /** Doublons rattachés à cette alerte (même sujet signalé par Veritas). */
  mergedAlerts = [],
  busy = false,
  handlers = {},
  /** Mode TV (écran tactile) : plus grand, boutons à la taille d'un doigt. */
  tv = false,
  onClose,
}) {
  const d = n2.detail || {};
  const sourceCopy = getAlertSourceCopy(useAppLocale());
  // Measurements come from Checkmk, a Pro integration.
  const { isCommunity } = useVeritasEdition();
  // « Historique de cette alerte » s'ouvre ici, dans le volet, sans quitter la file.
  const [historyOpen, setHistoryOpen] = useState(false);
  // Alertes déjà fermées sur ce même équipement, demandées au serveur pour cet équipement
  // (et pas filtrées dans les dernières alertes de tout le parc, qui en oubliaient).
  const equipmentId = item?.equipmentId || item?.alertState?.equipmentId || null;
  const [previous, setPrevious] = useState([]);
  const [previousLoading, setPreviousLoading] = useState(false);
  useEffect(() => {
    if (!equipmentId) {
      setPrevious([]);
      return undefined;
    }
    const controller = new AbortController();
    setPreviousLoading(true);
    fetchSupervisionAlertsHistory({
      equipmentId,
      status: "closed",
      limit: 5,
      signal: controller.signal,
    })
      .then((alerts) => {
        if (!controller.signal.aborted) setPrevious(Array.isArray(alerts) ? alerts : []);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") setPrevious([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviousLoading(false);
      });
    return () => controller.abort();
  }, [equipmentId, historyVersion]);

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
  const primary = primaryAction(item, n2, { canTake: Boolean(handlers.onAck) });
  const entries = buildAlertMenuEntries(item, n2, handlers, { busy }).filter(
    (entry) => entry.key !== "details" && entry.key !== "followup",
  );
  const actionEntries = entries.filter((entry) => !entry.separator && entry.key !== "follow");
  // Hors mode TV : barre d'actions des fiches. Ticket / pause / historique en tuiles, le reste
  // (rafraîchir, périphérique, clore) dans « Plus », chaque entrée expliquée en une ligne.
  const m = n2.menu || {};
  const tileLabel = (entry) => {
    if (entry.key === "openTicket" || entry.key === "createTicket")
      return isProjectLink(item) ? m.tileProject : m.tileTicket;
    if (entry.key === "pause") return m.tilePause;
    if (entry.key === "history") return m.tileHistory;
    return null;
  };
  const barActions = actionEntries
    .filter((entry) => tileLabel(entry))
    .map((entry) => ({
      key: entry.key,
      icon: entry.icon,
      label: tileLabel(entry) || entry.label,
      title: entry.label,
      disabled: entry.disabled,
      primary: false,
      ...(entry.key === "history"
        ? { pressed: historyOpen, onClick: () => setHistoryOpen((open) => !open) }
        : { onClick: entry.onClick }),
    }));
  const menuEntries = entries.filter(
    (entry) => entry.key !== "follow" && (entry.separator || !tileLabel(entry)),
  );
  const barGroups = menuGroupsFromItems(
    menuEntries.map((entry) => (entry.separator ? { type: "divider" } : entry)),
  ).map((group) =>
    group.items.some((entry) => entry.tone === "danger")
      ? { ...group, title: m.groupAdmin }
      : { ...group, title: m.groupCheck },
  );
  const proxmoxTrend = /^pve:\d+:[^:]+:storage-/.test(String(item.queueItemId || ""));
  const interventionId = item.intervention?.id || item.interventionId || null;
  const life = alertLifecycle({ status: "open", recoveringSince: item.recoveringSince });

  const owner = item.handledByName || item.alertState?.ackedByName || null;
  const ownerIsMe = isHandledBy(item, currentUserId);

  return (
    <aside className={`${styles.panel} ${tv ? styles.panelTv : ""}`} aria-label={item.title}>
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
      <h2 className={styles.title}>{item.title}</h2>
      {deviceName || item.clientName ? (
        <p className={styles.where}>{[deviceName, item.clientName].filter(Boolean).join(" · ")}</p>
      ) : null}
      {item.clientPriority ? (
        <div className={styles.priority} role="note">
          <Icon icon="mdi:flag-variant" aria-hidden />
          <div>
            <strong>
              {n2.priority?.badge || "Prioritaire"}
              {item.clientPriority.reason ? ` · ${item.clientPriority.reason}` : ""}
            </strong>
            {item.clientPriority.instructions ? <p>{item.clientPriority.instructions}</p> : null}
          </div>
        </div>
      ) : null}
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
        <Fact label={d.status}>
          {w?.alertState?.[life] || d.status_open}
          {item.occurrences > 1
            ? ` · ${interpolate(n2.occurrencesHint || "{count}", { count: String(item.occurrences) })}`
            : ""}
        </Fact>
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
        <Fact label={sourceCopy.column}>
          <SupervisionAlertSource alert={item} variant="inline" />
        </Fact>
        <Fact label={d.device}>
          {deviceName ? (
            canOpenDevice ? (
              <button
                type="button"
                className={styles.link}
                onClick={() => handlers.onOpenDevice?.(item)}
                onAuxClick={inBackground(() => handlers.onOpenDevice?.(item, { background: true }))}
              >
                {deviceName}
              </button>
            ) : (
              deviceName
            )
          ) : null}
        </Fact>
        <Fact label={d.company}>
          {item.clientName && item.clientId && handlers.onOpenClient ? (
            <button
              type="button"
              className={styles.link}
              onClick={() => handlers.onOpenClient(item)}
              onAuxClick={inBackground(() => handlers.onOpenClient(item, { background: true }))}
            >
              {item.clientName}
            </button>
          ) : (
            item.clientName
          )}
        </Fact>
        <Fact label={d.service}>{item.serviceName}</Fact>
        <Fact label={d.host}>{item.hostName !== deviceName ? item.hostName : null}</Fact>
        <Fact label={d.ip}>{item.ip}</Fact>
        <Fact label={isProjectLink(item) ? d.project || d.ticket : d.ticket}>
          {/* Aussi quand l'alerte est dans un suivi : le ticket en est souvent la suite. */}
          {linkedTicketId ? (
            <button
              type="button"
              className={styles.link}
              onClick={() => handlers.onOpenTicket?.(item)}
            >
              {isProjectLink(item)
                ? ticketNumber || n2.menu?.openProject
                : ticketNumber
                  ? `#${ticketNumber}`
                  : n2.menu?.openTicket}
            </button>
          ) : null}
        </Fact>
        <Fact label={d.lastSync}>{formatDate(item.lastSyncedAt, localeTag)}</Fact>
        <Fact label={d.merged}>
          {Number(item.childCount) > 0
            ? interpolate(n2.merged || "+{count}", { count: String(item.childCount) })
            : null}
        </Fact>
      </dl>

      {actionEntries.length && !tv ? (
        <section className={styles.section}>
          <h3>{d.actions}</h3>
          <DetailActionBar
            actions={barActions}
            groups={barGroups}
            ariaLabel={m.panelActionsAria}
            more={{ label: m.panelMore, title: m.panelMoreTitle, menuAria: m.panelMoreTitle }}
          />
        </section>
      ) : null}

      {actionEntries.length && tv ? (
        <section className={styles.section}>
          <h3>{d.actions}</h3>
          <div className={styles.actions}>
            {actionEntries.map((entry) => {
              const isHistory = entry.key === "history";
              return (
                <button
                  key={entry.key}
                  type="button"
                  className={`${styles.action} ${entry.danger ? styles.actionDanger : ""} ${isHistory && historyOpen ? styles.actionActive : ""}`}
                  disabled={entry.disabled}
                  aria-pressed={isHistory ? historyOpen : undefined}
                  onClick={isHistory ? () => setHistoryOpen((open) => !open) : entry.onClick}
                >
                  <Icon icon={entry.icon} aria-hidden />
                  <span className={styles.actionLabel}>{entry.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {historyOpen ? (
        <SupervisionAlertHistorySection
          item={item}
          d={d}
          localeTag={localeTag}
          onOpenFullHistory={() => handlers.onOpenHistory?.(item.title || "")}
        />
      ) : null}

      {item.pluginOutput ? (
        <section className={styles.section}>
          <h3>{d.output}</h3>
          <pre className={styles.output}>{item.pluginOutput}</pre>
        </section>
      ) : null}

      {item.hostName && item.serviceName && !isCommunity ? (
        <SupervisionAlertMetrics
          key={`${item.hostName}|${item.serviceName}`}
          hostName={item.hostName}
          serviceName={item.serviceName}
          localeTag={localeTag}
          d={d}
        />
      ) : proxmoxTrend ? (
        <section className={styles.section}>
          <h3>{d.trend}</h3>
          <SupervisionAlertSparkline
            queueItemId={item.queueItemId}
            label={item.title}
            fallback={<p className={styles.muted}>{d.noMetrics}</p>}
          />
        </section>
      ) : null}

      {mergedAlerts.length ? (
        <section className={styles.section}>
          <h3>{d.duplicates}</h3>
          <p className={styles.muted}>{d.duplicatesHint}</p>
          <ul className={styles.previous}>
            {mergedAlerts.map((child) => (
              <li key={child.id}>
                <span className={`${styles.dot} ${severityClass(child.severity)}`} aria-hidden />
                <span className={styles.previousTitle}>{child.title}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canOpenDevice ? (
        <section className={styles.section}>
          <h3>{d.previous}</h3>
          {previousLoading && !previous.length ? (
            <p className={styles.muted}>{d.previousLoading || "…"}</p>
          ) : previous.length ? (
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
