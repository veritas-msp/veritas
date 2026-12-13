import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import { fetchPortalSupervision } from "../../api/portal/clientPortalTickets";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import { UiKitButton } from "../UiKit";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  PORTAL_SEVERITY_TONE,
  PORTAL_STATUS_ICON,
  PORTAL_STATUS_TONE,
  formatPortalDuration,
  getPortalSupervisionCopy,
  portalAlertTitle,
} from "./clientPortalSupervisionI18n";
import {
  PortalBadge,
  PortalPage,
  PortalSection,
  PortalState,
  PortalStats,
  PortalTabs,
} from "./kit/PortalKit";
import { portalEquipmentIdsForSite } from "./portalSiteFilter";
import styles from "./ClientSupervisionPage.module.css";

const STEP_ORDER = ["raised", "taken", "resolved"];

/** Étapes du traitement : détectée → prise en charge → résolue, avec leur date. */
function AlertSteps({ alert, t, formatDate }) {
  const reached = {
    raised: Boolean(alert.raisedAt),
    taken: alert.status !== "detected",
    resolved: alert.status === "resolved",
  };
  const dates = { raised: alert.raisedAt, taken: alert.takenAt, resolved: alert.resolvedAt };
  return (
    <ol className={styles.steps} aria-label={t.columns.status}>
      {STEP_ORDER.map((key) => (
        <li key={key} className={reached[key] ? styles.stepDone : styles.stepTodo}>
          <span className={styles.stepDot} aria-hidden />
          <span className={styles.stepLabel}>{t.steps[key]}</span>
          {reached[key] && dates[key] ? (
            <span className={styles.stepDate}>{formatDate(dates[key])}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function AlertRow({ alert, t, formatDate, resolved = false }) {
  const title = portalAlertTitle(alert, t);
  const status = alert.status;
  const duration =
    alert.raisedAt && (alert.resolvedAt || !resolved)
      ? formatPortalDuration(
          new Date(alert.resolvedAt || Date.now()).getTime() - new Date(alert.raisedAt).getTime(),
          t,
        )
      : null;
  return (
    <li className={styles.row}>
      <span
        className={`${styles.severityBar} ${styles[`sev_${alert.severity}`] || ""}`}
        aria-hidden
      />
      <div className={styles.rowMain}>
        <div className={styles.rowTitleLine}>
          <PortalBadge tone={PORTAL_SEVERITY_TONE[alert.severity] || "neutral"}>
            {t.severity[alert.severity] || alert.severity}
          </PortalBadge>
          <strong className={styles.rowTitle}>{title}</strong>
          {alert.occurrences > 1 ? (
            <span className={styles.rowMeta}>
              {interpolate(t.occurrences, { count: String(alert.occurrences) })}
            </span>
          ) : null}
        </div>
        <div className={styles.rowSub}>
          {alert.equipmentName ? (
            <span className={styles.rowEquipment}>
              <Icon icon="mdi:devices" aria-hidden />
              {alert.equipmentName}
            </span>
          ) : null}
          {!resolved && duration ? (
            <span className={styles.rowMeta}>
              <Icon icon="mdi:clock-outline" aria-hidden />
              {interpolate(t.since, { age: duration })}
            </span>
          ) : null}
          {resolved && duration ? (
            <span className={styles.rowMeta}>
              <Icon icon="mdi:timer-outline" aria-hidden />
              {t.columns.duration} : {duration}
            </span>
          ) : null}
          {alert.ticket ? (
            <Link to={`/client/tickets/${alert.ticket.id}`} className={styles.rowLink}>
              <Icon icon="mdi:ticket-outline" aria-hidden />
              {interpolate(t.ticket, { number: String(alert.ticket.number) })}
            </Link>
          ) : null}
        </div>
      </div>
      <div className={styles.rowStatus}>
        <PortalBadge
          tone={PORTAL_STATUS_TONE[status] || "neutral"}
          icon={PORTAL_STATUS_ICON[status]}
        >
          {t.status[status] || status}
        </PortalBadge>
        <span className={styles.statusHint}>
          {t.statusHint[status]}
          {alert.followNumber != null && status !== "detected" ? (
            <> · {interpolate(t.followNumber, { number: String(alert.followNumber) })}</>
          ) : null}
        </span>
      </div>
      <AlertSteps alert={alert} t={t} formatDate={formatDate} />
    </li>
  );
}

export default function ClientSupervisionPage() {
  const { scopedDashboard, siteFilter } = useOutletContext() || {};
  const locale = useAppLocale();
  const portalCopy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = useMemo(() => getPortalSupervisionCopy(locale), [locale]);
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [tab, setTab] = useState("active");

  const load = useCallback(async (signal) => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const data = await fetchPortalSupervision({ signal });
      if (signal?.aborted) return;
      setState({ loading: false, error: null, data });
    } catch (err) {
      if (err?.name === "AbortError") return;
      setState({ loading: false, error: err?.message || "Error", data: null });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Site choisi dans le menu : seulement les alertes de ses équipements.
  const siteIds = useMemo(
    () => (siteFilter ? portalEquipmentIdsForSite(scopedDashboard) : null),
    [siteFilter, scopedDashboard],
  );
  const inSite = useCallback(
    (alert) => !siteIds || !alert.equipmentId || siteIds.has(String(alert.equipmentId)),
    [siteIds],
  );
  const active = useMemo(() => (state.data?.active || []).filter(inSite), [state.data, inSite]);
  const resolved = useMemo(() => (state.data?.resolved || []).filter(inSite), [state.data, inSite]);
  const critical = active.filter((a) => a.severity === "critical").length;
  const inProgress = active.filter((a) => a.status !== "detected").length;
  const formatDate = portalCopy.formatPortalDateTime;

  const list = tab === "resolved" ? resolved : active;

  return (
    <PortalPage icon="mdi:radar" title={t.title} subtitle={t.subtitle}>
      {state.loading && !state.data ? (
        <PortalState kind="loading" text={t.loading} />
      ) : state.error ? (
        <PortalState
          kind="error"
          title={t.loadError}
          action={
            <UiKitButton icon="mdi:refresh" onClick={() => load()}>
              {t.retry}
            </UiKitButton>
          }
        />
      ) : (
        <>
          <PortalStats
            items={[
              {
                key: "active",
                icon: active.length ? "mdi:bell-ring-outline" : "mdi:check-circle-outline",
                value: active.length,
                label: t.stats.active,
                tone: critical ? "danger" : active.length ? "warn" : "success",
                onClick: () => setTab("active"),
                active: tab === "active",
              },
              {
                key: "critical",
                icon: "mdi:alert-octagon-outline",
                value: critical,
                label: t.stats.critical,
                tone: critical ? "danger" : "neutral",
              },
              {
                key: "inProgress",
                icon: "mdi:account-wrench-outline",
                value: inProgress,
                label: t.stats.inProgress,
                tone: inProgress ? "accent" : "neutral",
              },
              {
                key: "resolved",
                icon: "mdi:check-circle-outline",
                value: resolved.length,
                label: t.stats.resolved,
                tone: "success",
                onClick: () => setTab("resolved"),
                active: tab === "resolved",
              },
            ]}
          />

          <PortalSection
            title={tab === "resolved" ? t.tabs.resolved : t.tabs.active}
            icon={tab === "resolved" ? "mdi:history" : "mdi:bell-outline"}
            action={
              <PortalTabs
                ariaLabel={t.tabs.aria}
                value={tab}
                onChange={setTab}
                items={[
                  { key: "active", label: t.tabs.active, count: active.length },
                  { key: "resolved", label: t.tabs.resolved, count: resolved.length },
                ]}
              />
            }
            flush
          >
            {!list.length ? (
              tab === "active" ? (
                <PortalState
                  kind="empty"
                  icon="mdi:shield-check-outline"
                  title={t.allGood}
                  text={t.allGoodText}
                />
              ) : (
                <PortalState kind="empty" icon="mdi:history" text={t.emptyResolved} />
              )
            ) : (
              <ul className={styles.list}>
                {list.map((alert) => (
                  <AlertRow
                    key={alert.id}
                    alert={alert}
                    t={t}
                    formatDate={formatDate}
                    resolved={tab === "resolved"}
                  />
                ))}
              </ul>
            )}
          </PortalSection>
        </>
      )}
    </PortalPage>
  );
}
