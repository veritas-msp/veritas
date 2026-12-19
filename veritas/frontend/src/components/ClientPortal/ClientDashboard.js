import { useMemo } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { interpolate } from "../../i18n/translate";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  PORTAL_STATUS_ICON,
  PORTAL_STATUS_TONE,
  getPortalSupervisionCopy,
  portalAlertTitle,
} from "./clientPortalSupervisionI18n";
import { getPortalTicketActionRequiredBadge } from "./clientPortalTicketUi";
import {
  PortalBadge,
  PortalFacts,
  PortalPage,
  PortalSection,
  PortalSectionLink,
  PortalState,
  PortalStats,
  portalKitStyles as kit,
} from "./kit/PortalKit";
import styles from "./ClientDashboardPage.module.css";

/** Ton de la pastille d'un ticket selon son statut. */
export function portalTicketTone(status) {
  const s = String(status || "").toLowerCase();
  if (s === "resolved") return "success";
  if (s === "closed") return "neutral";
  if (s === "pending") return "warn";
  return "accent";
}

function TicketStatus({ ticket, copy }) {
  const action = getPortalTicketActionRequiredBadge(ticket, copy);
  if (action) return <PortalBadge tone="warn">{action.label}</PortalBadge>;
  return (
    <PortalBadge tone={portalTicketTone(ticket.status)}>
      {copy.getTicketStatus(ticket.status)}
    </PortalBadge>
  );
}

export default function ClientDashboard() {
  const { scopedDashboard, dashboard: rawDashboard } = useOutletContext() || {};
  const data = scopedDashboard || rawDashboard;
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const sup = useMemo(() => getPortalSupervisionCopy(locale), [locale]);
  const t = copy.dashboard;
  // Client documents (vault) are Veritas Pro.
  const { isCommunity } = useVeritasEdition();

  if (!data) {
    return (
      <PortalPage icon="mdi:view-dashboard-outline" title={t.pageTitle}>
        <PortalState kind="loading" text={copy.common.loading} />
      </PortalPage>
    );
  }

  const stats = data.stats || {};
  const supervision = data.supervision || { active: 0, critical: 0, state: "ok", alerts: [] };
  const actionRows = data.actionRequiredTickets || [];
  const actionCount = stats.actionRequiredCount ?? actionRows.length;
  const tickets = (data.tickets || []).slice(0, 6);
  const alerts = (supervision.alerts || []).slice(0, 4);
  const contract = data.contrat || {};
  const healthTone =
    supervision.state === "critical"
      ? "danger"
      : supervision.state === "warning"
        ? "warn"
        : "success";
  const healthLabel = supervision.active
    ? interpolate(supervision.active > 1 ? sup.dashboard.alertsMany : sup.dashboard.alertsOne, {
        count: String(supervision.active),
      })
    : sup.dashboard.ok;

  return (
    <PortalPage
      icon="mdi:view-dashboard-outline"
      title={t.pageTitle}
      subtitle={data.client?.name}
      actions={
        <Link to="/client/supervision" className={styles.healthLink}>
          <PortalBadge
            tone={healthTone}
            icon={supervision.active ? "mdi:bell-ring-outline" : "mdi:shield-check-outline"}
          >
            {healthLabel}
          </PortalBadge>
        </Link>
      }
    >
      {data.client?.portal?.welcomeTitle || data.client?.portal?.welcomeMessage ? (
        <section className={styles.welcomeCard}>
          {data.client.portal.logo ? (
            <img src={data.client.portal.logo} alt="" className={styles.welcomeLogo} />
          ) : null}
          <div className={styles.welcomeBody}>
            {data.client.portal.welcomeTitle ? (
              <h2 className={styles.welcomeTitle}>{data.client.portal.welcomeTitle}</h2>
            ) : null}
            {data.client.portal.welcomeMessage ? (
              <p className={styles.welcomeText}>{data.client.portal.welcomeMessage}</p>
            ) : null}
          </div>
        </section>
      ) : null}
      <PortalStats
        items={[
          {
            key: "supervision",
            to: "/client/supervision",
            icon: supervision.active ? "mdi:bell-ring-outline" : "mdi:shield-check-outline",
            value: supervision.active || 0,
            label: sup.stats.active,
            tone: healthTone,
          },
          {
            key: "tickets",
            to: "/client/tickets",
            icon: "mdi:ticket-outline",
            value: stats.openTickets ?? 0,
            label: t.kpiTickets,
            tone: actionCount > 0 ? "warn" : "accent",
            hint: actionCount > 0 ? copy.formatActionRequiredTitle(actionCount) : null,
          },
          {
            key: "devices",
            to: "/client/devices",
            icon: "mdi:devices",
            value: stats.totalEquipment ?? 0,
            label: t.kpiDevices,
            tone: "neutral",
          },
          isCommunity
            ? null
            : {
                key: "vault",
                to: "/client/documents",
                icon: "mdi:file-document-outline",
                value: stats.vaultFileCount ?? 0,
                label: t.kpiVault,
                tone: "neutral",
              },
        ].filter(Boolean)}
      />

      {actionCount > 0 ? (
        <PortalSection
          title={copy.formatActionRequiredTitle(actionCount)}
          icon="mdi:clipboard-check-outline"
          description={t.actionRequiredDesc}
          action={<PortalSectionLink to="/client/tickets">{t.seeInSupport}</PortalSectionLink>}
          className={styles.attention}
          flush
        >
          <ul className={styles.linkList}>
            {actionRows.map((ticket) => (
              <li key={ticket.id}>
                <Link to={`/client/tickets/${ticket.id}`} className={styles.linkRow}>
                  <span className={styles.linkTitle}>
                    {ticket.ticket_number ? (
                      <span className={kit.muted}>#{ticket.ticket_number} </span>
                    ) : null}
                    {ticket.title}
                  </span>
                  <span className={styles.linkMeta}>
                    {ticket.resolutionValidation?.autoCloseAt
                      ? copy.formatAutoCloseAt(
                          copy.formatPortalDateTime(ticket.resolutionValidation.autoCloseAt),
                        )
                      : copy.isTicketPendingClientResponse(ticket)
                        ? t.pendingYourResponse
                        : null}
                  </span>
                  <Icon icon="mdi:chevron-right" aria-hidden className={styles.chevron} />
                </Link>
              </li>
            ))}
          </ul>
        </PortalSection>
      ) : null}

      <div className={kit.gridMain}>
        <PortalSection
          title={t.recentTicketsTitle}
          icon="mdi:ticket-outline"
          action={<PortalSectionLink to="/client/tickets">{t.seeAll}</PortalSectionLink>}
          flush
        >
          {!tickets.length ? (
            <PortalState kind="empty" icon="mdi:ticket-outline" text={t.noTickets} />
          ) : (
            <div className={kit.tableScroll}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>{t.tableSubject}</th>
                    <th>{t.tableStatus}</th>
                    <th>{t.tablePriority}</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>
                        <Link to={`/client/tickets/${ticket.id}`} className={kit.tableLink}>
                          {ticket.title}
                        </Link>
                        <div className={styles.cellSub}>
                          {ticket.ticket_number ? `#${ticket.ticket_number} · ` : ""}
                          {copy.formatPortalDate(ticket.updated_at || ticket.created_at)}
                        </div>
                      </td>
                      <td>
                        <TicketStatus ticket={ticket} copy={copy} />
                      </td>
                      <td className={kit.muted}>{copy.getTicketPriority(ticket.priority)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PortalSection>

        <div className={kit.stack}>
          <PortalSection
            title={sup.dashboard.title}
            icon="mdi:radar"
            action={
              <PortalSectionLink to="/client/supervision">{sup.dashboard.seeAll}</PortalSectionLink>
            }
            flush
          >
            {!alerts.length ? (
              <PortalState
                kind="empty"
                icon="mdi:shield-check-outline"
                title={sup.allGood}
                text={sup.allGoodText}
              />
            ) : (
              <ul className={styles.alertList}>
                {alerts.map((alert) => (
                  <li key={alert.id} className={styles.alertRow}>
                    <span
                      className={`${styles.sevDot} ${styles[`sev_${alert.severity}`] || ""}`}
                      title={sup.severity[alert.severity]}
                      aria-label={sup.severity[alert.severity]}
                    />
                    <span className={styles.alertMain}>
                      <span className={styles.alertTitle}>{portalAlertTitle(alert, sup)}</span>
                      {alert.equipmentName ? (
                        <span className={styles.cellSub}>{alert.equipmentName}</span>
                      ) : null}
                    </span>
                    <PortalBadge
                      tone={PORTAL_STATUS_TONE[alert.status] || "neutral"}
                      icon={PORTAL_STATUS_ICON[alert.status]}
                    >
                      {sup.status[alert.status]}
                    </PortalBadge>
                  </li>
                ))}
              </ul>
            )}
          </PortalSection>

          <PortalSection
            title={t.contractPanelTitle}
            icon="mdi:file-sign"
            action={<PortalSectionLink to="/client/contract">{t.seeAll}</PortalSectionLink>}
          >
            <PortalFacts
              rows={[
                {
                  key: "status",
                  label: copy.layout.contractStatus,
                  value: (
                    <PortalBadge tone={contract.suspendu ? "danger" : "success"}>
                      {contract.suspendu
                        ? copy.layout.contractSuspended
                        : copy.layout.contractActive}
                    </PortalBadge>
                  ),
                },
                {
                  key: "end",
                  label: copy.layout.contractExpiration,
                  value: contract.expiration ? copy.formatPortalDate(contract.expiration) : null,
                },
                {
                  key: "referent",
                  label: t.referentPanelTitle,
                  value: data.commercial?.name ? (
                    <span className={styles.referent}>
                      {data.commercial.name}
                      {data.commercial.email ? (
                        <a href={`mailto:${data.commercial.email}`}>{data.commercial.email}</a>
                      ) : null}
                    </span>
                  ) : null,
                },
              ]}
            />
          </PortalSection>
        </div>
      </div>
    </PortalPage>
  );
}
