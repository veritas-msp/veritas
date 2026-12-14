import { useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../UiKit";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { fetchPortalTickets } from "../../api/portal/clientPortalTickets";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  getPortalPriorityVisual,
  getPortalStatusFilters,
  getPortalTicketActionRequiredBadge,
  isPortalTicketActionRequired,
  isPortalTicketPendingClientResponse,
  isPortalTicketPendingValidation,
  sortPortalTickets,
} from "./clientPortalTicketUi";
import { filterPortalTicketsBySite, getPortalEquipmentSiteById } from "./portalSiteFilter";
import { portalTicketTone } from "./ClientDashboard";
import {
  PortalBadge,
  PortalPage,
  PortalSection,
  PortalState,
  PortalStats,
  PortalTable,
  PortalToolbar,
  portalKitStyles as kit,
} from "./kit/PortalKit";

const KPI_TONE = { orange: "warn", blue: "accent", green: "success", violet: "neutral" };

function matchesStatus(ticket, key, openStatuses) {
  switch (key) {
    case "action_required":
      return isPortalTicketActionRequired(ticket);
    case "open":
      return openStatuses.has(ticket.status) && !isPortalTicketPendingClientResponse(ticket);
    case "resolved":
      return ticket.status === "resolved" && !isPortalTicketPendingValidation(ticket);
    case "closed":
      return ticket.status === "closed";
    default:
      return true;
  }
}

export default function ClientTicketListPage() {
  const navigate = useNavigate();
  const { activeClientId, siteFilter, dashboard } = useOutletContext() || {};
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.ticket.list;
  const statusFilters = useMemo(() => getPortalStatusFilters(copy), [copy]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchPortalTickets({ limit: 200 })
      .then((rows) => {
        if (!cancelled) setTickets(Array.isArray(rows) ? rows : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setTickets([]);
        setError(err?.message || t.loadError);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t.loadError, activeClientId]);

  const equipmentSiteById = useMemo(() => getPortalEquipmentSiteById(dashboard), [dashboard]);
  const ticketsForSite = useMemo(
    () => filterPortalTicketsBySite(tickets, siteFilter, equipmentSiteById),
    [tickets, siteFilter, equipmentSiteById],
  );
  const counts = useMemo(() => {
    const out = {};
    for (const item of statusFilters) {
      out[item.key] = ticketsForSite.filter((ticket) =>
        matchesStatus(ticket, item.key, copy.PORTAL_OPEN_STATUSES),
      ).length;
    }
    return out;
  }, [ticketsForSite, statusFilters, copy.PORTAL_OPEN_STATUSES]);

  // Par défaut : ce qui attend le client s'il y en a, sinon les tickets ouverts.
  const activeFilter = filter ?? (counts.action_required > 0 ? "action_required" : "open");

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return ticketsForSite.filter((ticket) => {
      if (!matchesStatus(ticket, activeFilter, copy.PORTAL_OPEN_STATUSES)) return false;
      if (!query) return true;
      const label =
        `#${ticket.ticket_number || ""} ${ticket.title || ""} ${ticket.requester_name || ""}`.toLowerCase();
      return label.includes(query);
    });
  }, [ticketsForSite, activeFilter, search, copy.PORTAL_OPEN_STATUSES]);

  const isSupervisor = dashboard?.portalRole === "supervisor";
  const columns = [
    { key: "ticket_number", label: t.tableId, className: kit.cellNum },
    { key: "title", label: t.tableSubject },
    isSupervisor ? { key: "requester_name", label: t.tableRequester } : null,
    { key: "status", label: t.tableStatus },
    { key: "priority", label: t.tablePriority },
    { key: "updated_at", label: t.tableUpdated },
  ].filter(Boolean);

  const newTicket = (
    <UiKitButton variant="primary" icon="mdi:plus" onClick={() => navigate("/client/tickets/new")}>
      {t.newTicket}
    </UiKitButton>
  );

  return (
    <PortalPage
      icon="mdi:lifebuoy"
      title={isSupervisor ? t.pageTitleSupervisor : t.pageTitle}
      subtitle={loading ? t.loading : copy.formatTicketCount(ticketsForSite.length)}
      actions={newTicket}
    >
      {error ? (
        <PortalState kind="error" title={t.loadError} text={error} />
      ) : (
        <>
          <PortalStats
            items={statusFilters.map((item) => ({
              key: item.key,
              icon: item.icon,
              value: loading ? "–" : counts[item.key] || 0,
              label: item.label,
              tone: counts[item.key] ? KPI_TONE[item.kpiTone] || "accent" : "neutral",
              onClick: () => setFilter(item.key),
              active: activeFilter === item.key,
            }))}
          />
          <PortalSection flush>
            <PortalToolbar search={search} onSearch={setSearch} placeholder={t.searchPlaceholder}>
              <span className={kit.toolbarMeta}>{copy.formatTicketCount(visible.length)}</span>
            </PortalToolbar>
            {loading ? (
              <PortalState kind="loading" text={t.loading} />
            ) : !visible.length ? (
              <PortalState
                kind="empty"
                icon="mdi:ticket-outline"
                title={t.emptyTitle}
                text={t.emptyHint}
              />
            ) : (
              <PortalTable
                columns={columns}
                rows={visible}
                initialSort={{ key: "updated_at", direction: "desc" }}
                sortRows={(rows, key, direction) => sortPortalTickets(rows, key, direction, copy)}
                onRowClick={(ticket) => navigate(`/client/tickets/${ticket.id}`)}
                rowLabel={(ticket) => copy.formatOpenTicketAria(ticket.ticket_number || ticket.id)}
                renderCells={(ticket) => {
                  const priority = getPortalPriorityVisual(ticket.priority, copy);
                  const action = getPortalTicketActionRequiredBadge(ticket, copy);
                  const channel = copy.getChannelMeta(ticket.channel);
                  return [
                    <td key="num" className={kit.cellNum}>
                      #{ticket.ticket_number || "—"}
                    </td>,
                    <td key="title">
                      <span className={kit.tableLink}>{ticket.title || copy.common.noTitle}</span>
                      <span className={kit.cellSub}>
                        <Icon icon={channel.icon} aria-hidden /> {channel.label} ·{" "}
                        {copy.getTicketTypeLabel(ticket.type)}
                      </span>
                    </td>,
                    isSupervisor ? (
                      <td key="req" className={kit.muted}>
                        {ticket.requester_name || "—"}
                      </td>
                    ) : null,
                    <td key="status">
                      {action ? (
                        <PortalBadge tone="warn">{action.label}</PortalBadge>
                      ) : (
                        <PortalBadge tone={portalTicketTone(ticket.status)}>
                          {copy.getTicketStatus(ticket.status)}
                        </PortalBadge>
                      )}
                    </td>,
                    <td key="prio" className={kit.cellNowrap}>
                      <span className={kit.iconLabel}>
                        <Icon icon={priority.icon} aria-hidden />
                        {priority.label}
                      </span>
                    </td>,
                    <td key="upd" className={`${kit.muted} ${kit.cellNowrap}`}>
                      {copy.formatPortalDateTime(ticket.updated_at || ticket.created_at)}
                    </td>,
                  ].filter(Boolean);
                }}
              />
            )}
          </PortalSection>
        </>
      )}
    </PortalPage>
  );
}
