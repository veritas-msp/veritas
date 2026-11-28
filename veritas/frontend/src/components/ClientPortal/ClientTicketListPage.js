import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import { UiKitCrmListToolbar, UiKitEmptyState, UiKitScrollFadeShell } from "../UiKit";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { fetchPortalTickets } from "../../api/clientPortalTickets";
import { showError } from "../../utils/toast";
import portalLayout from "./ClientDashboard.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import ticketStyles from "../TicketPage/TicketPage.module.css";
import portalTable from "./ClientPortalTable.module.css";
import portalStyles from "./ClientPortalTickets.module.css";
import pageStyles from "./ClientPortalPages.module.css";
import MspPageHero from "../Misc/MspPageHero/MspPageHero";
import SortIcon from "../Misc/SortableHeader/SortIcon";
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
import { cycleSortState } from "../Misc/SortableHeader/cycleSortState";
function computePortalStatusCounts(tickets, openStatuses) {
  const rows = Array.isArray(tickets) ? tickets : [];
  return {
    action_required: rows.filter(isPortalTicketActionRequired).length,
    open: rows.filter(
      (ticket) => openStatuses.has(ticket.status) && !isPortalTicketPendingClientResponse(ticket),
    ).length,
    all: rows.length,
    resolved: rows.filter(
      (ticket) => ticket.status === "resolved" && !isPortalTicketPendingValidation(ticket),
    ).length,
    closed: rows.filter((ticket) => ticket.status === "closed").length,
  };
}
function filterTicketsByStatus(tickets, filterKey, openStatuses) {
  const rows = Array.isArray(tickets) ? tickets : [];
  switch (filterKey) {
    case "action_required":
      return rows.filter(isPortalTicketActionRequired);
    case "open":
      return rows.filter(
        (ticket) => openStatuses.has(ticket.status) && !isPortalTicketPendingClientResponse(ticket),
      );
    case "resolved":
      return rows.filter(
        (ticket) => ticket.status === "resolved" && !isPortalTicketPendingValidation(ticket),
      );
    case "closed":
      return rows.filter((ticket) => ticket.status === "closed");
    default:
      return rows;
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
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("open");
  const [autoFilterApplied, setAutoFilterApplied] = useState(false);
  const [sortBy, setSortBy] = useState("updated_at");
  const [sortDirection, setSortDirection] = useState("desc");
  useEffect(() => {
    setLoading(true);
    fetchPortalTickets({
      limit: 200,
    })
      .then((rows) => setTickets(Array.isArray(rows) ? rows : []))
      .catch((err) => {
        setTickets([]);
        showError(err.message || t.loadError);
      })
      .finally(() => setLoading(false));
  }, [t.loadError, activeClientId]);
  const equipmentSiteById = useMemo(() => getPortalEquipmentSiteById(dashboard), [dashboard]);
  const ticketsForSite = useMemo(
    () => filterPortalTicketsBySite(tickets, siteFilter, equipmentSiteById),
    [tickets, siteFilter, equipmentSiteById],
  );
  const statusCounts = useMemo(
    () => computePortalStatusCounts(ticketsForSite, copy.PORTAL_OPEN_STATUSES),
    [ticketsForSite, copy.PORTAL_OPEN_STATUSES],
  );
  useEffect(() => {
    if (autoFilterApplied || loading) return;
    if (statusCounts.action_required > 0) {
      setFilter("action_required");
    }
    setAutoFilterApplied(true);
  }, [autoFilterApplied, loading, statusCounts.action_required]);
  const filteredByStatus = useMemo(
    () => filterTicketsByStatus(ticketsForSite, filter, copy.PORTAL_OPEN_STATUSES),
    [ticketsForSite, filter, copy.PORTAL_OPEN_STATUSES],
  );
  const filteredTickets = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return filteredByStatus;
    return filteredByStatus.filter((ticket) => {
      const label =
        `#${ticket.ticket_number || ticket.id} ${ticket.title || ""} ${ticket.requester_name || ""}`.toLowerCase();
      return label.includes(query);
    });
  }, [filteredByStatus, search]);
  const sortedTickets = useMemo(
    () => sortPortalTickets(filteredTickets, sortBy, sortDirection, copy),
    [filteredTickets, sortBy, sortDirection, copy],
  );
  const handleSort = (column) => {
    const next = cycleSortState({
      column,
      sortBy,
      sortDirection,
      defaultSortBy: "updated_at",
      defaultSortDirection: "desc",
      firstDirection: "asc",
    });
    setSortBy(next.sortBy);
    setSortDirection(next.sortDirection);
  };
  const getColumnAriaSort = (column) => {
    if (sortBy !== column) return "none";
    return sortDirection === "asc" ? "ascending" : "descending";
  };
  const totalCount = sortedTickets.length;
  const isSupervisor = dashboard?.portalRole === "supervisor";
  return (
    <div className={`${portalLayout.mainScrollFill} ${portalLayout.portalPage}`}>
      <div className={`${portalLayout.portalShell} ${ticketStyles.ticketShell}`}>
        <MspPageHero
          className={pageStyles.portalPageHero}
          eyebrow={t.eyebrow}
          title={isSupervisor ? t.pageTitleSupervisor : t.pageTitle}
          subtitle={loading ? t.loading : copy.formatTicketCount(totalCount)}
          icon="mdi:lifebuoy"
        />

        {!loading ? (
          <div className={ticketStyles.kpiRow4}>
            {statusFilters.map((item) => {
              const count = statusCounts[item.key] || 0;
              const active = filter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`${layout.kpiCard} ${active ? layout.kpiCardActive : ""} ${count === 0 ? layout.kpiCardDisabled : ""}`.trim()}
                  onClick={() => setFilter(item.key)}
                  disabled={count === 0}
                  aria-pressed={active}
                >
                  <div
                    className={`${layout.kpiIconWrap} ${layout[`kpiIcon_${item.kpiTone}`] || layout.kpiIcon_blue}`}
                  >
                    <Icon icon={item.icon} aria-hidden />
                  </div>
                  <div className={layout.kpiBody}>
                    <span className={layout.kpiValue}>{count}</span>
                    <span className={layout.kpiLabel}>{item.label}</span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className={ticketStyles.mainColumn}>
          <UiKitCrmListToolbar
            className={ticketStyles.toolbarGrow}
            searchValue={search}
            onSearchChange={setSearch}
            onSearchClear={() => setSearch("")}
            searchPlaceholder={t.searchPlaceholder}
            searchAriaLabel={t.searchAria}
            clearSearchLabel={t.clearSearchAria}
            searchPending={loading}
            extraActions={
              <span className={layout.toolbarMeta}>{copy.formatTicketCount(totalCount)}</span>
            }
            createAction={{
              label: t.newTicket,
              ariaLabel: t.newTicketAria,
              onClick: () => navigate("/client/tickets/new"),
            }}
          />

          {loading ? (
            <div className={layout.stateBox}>
              <Icon icon="mdi:loading" className={layout.spinning} aria-hidden />
              <span>{t.loading}</span>
            </div>
          ) : totalCount === 0 ? (
            <div className={layout.emptyStateInCard}>
              <UiKitEmptyState
                bare
                icon="mingcute:ticket-fill"
                title={t.emptyTitle}
                text={t.emptyHint}
              />
              <Link to="/client/tickets/new" className={layout.primaryBtn}>
                <Icon icon="mdi:plus" aria-hidden />
                {t.newTicket}
              </Link>
            </div>
          ) : (
            <div className={portalTable.tablePanel}>
              <UiKitScrollFadeShell
                className={portalTable.tableScroll}
                deps={[sortedTickets.length, filter, search, sortBy, sortDirection]}
              >
                <table className={portalTable.table}>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("ticket_number")}
                        onClick={() => handleSort("ticket_number")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableId}
                          <SortIcon active={sortBy === "ticket_number"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("title")}
                        onClick={() => handleSort("title")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableSubject}
                          <SortIcon active={sortBy === "title"} direction={sortDirection} />
                        </span>
                      </th>
                      {isSupervisor ? (
                        <th
                          scope="col"
                          aria-sort={getColumnAriaSort("requester_name")}
                          onClick={() => handleSort("requester_name")}
                        >
                          <span className={ticketStyles.thSortInner}>
                            {t.tableRequester}
                            <SortIcon
                              active={sortBy === "requester_name"}
                              direction={sortDirection}
                            />
                          </span>
                        </th>
                      ) : null}
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("channel")}
                        onClick={() => handleSort("channel")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableChannel}
                          <SortIcon active={sortBy === "channel"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("type")}
                        onClick={() => handleSort("type")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableType}
                          <SortIcon active={sortBy === "type"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("status")}
                        onClick={() => handleSort("status")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableStatus}
                          <SortIcon active={sortBy === "status"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("priority")}
                        onClick={() => handleSort("priority")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tablePriority}
                          <SortIcon active={sortBy === "priority"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("created_at")}
                        onClick={() => handleSort("created_at")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableCreated}
                          <SortIcon active={sortBy === "created_at"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("updated_at")}
                        onClick={() => handleSort("updated_at")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableUpdated}
                          <SortIcon active={sortBy === "updated_at"} direction={sortDirection} />
                        </span>
                      </th>
                      <th
                        scope="col"
                        aria-sort={getColumnAriaSort("rating")}
                        onClick={() => handleSort("rating")}
                      >
                        <span className={ticketStyles.thSortInner}>
                          {t.tableRating}
                          <SortIcon active={sortBy === "rating"} direction={sortDirection} />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedTickets.map((ticket) => {
                      const priorityVisual = getPortalPriorityVisual(ticket.priority, copy);
                      const channelMeta = copy.getChannelMeta(ticket.channel);
                      const actionBadge = getPortalTicketActionRequiredBadge(ticket, copy);
                      const ratingLabel = ticket.hasSatisfaction ? t.rated : t.notRated;
                      return (
                        <tr
                          key={ticket.id}
                          onClick={() => navigate(`/client/tickets/${ticket.id}`)}
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              navigate(`/client/tickets/${ticket.id}`);
                            }
                          }}
                          role="link"
                          aria-label={copy.formatOpenTicketAria(ticket.ticket_number || ticket.id)}
                        >
                          <td>
                            <span className={ticketStyles.ticketIdCell}>
                              #{ticket.ticket_number || ticket.id}
                            </span>
                          </td>
                          <td>
                            <span className={ticketStyles.subjectCell}>
                              <span className={ticketStyles.subjectCellText}>
                                {ticket.title || copy.common.noTitle}
                              </span>
                            </span>
                          </td>
                          {isSupervisor ? <td>{ticket.requester_name || "—"}</td> : null}
                          <td>
                            <span className={ticketStyles.channelCell} title={channelMeta.label}>
                              <Icon
                                icon={channelMeta.icon}
                                className={ticketStyles.channelIcon}
                                aria-hidden
                              />
                            </span>
                          </td>
                          <td>{copy.getTicketTypeLabel(ticket.type)}</td>
                          <td>
                            {actionBadge ? (
                              <span className={portalStyles.validationPendingBadge}>
                                {actionBadge.label}
                              </span>
                            ) : (
                              <span className={ticketStyles.statusBadge}>
                                {copy.getTicketStatus(ticket.status)}
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={ticketStyles.priorityIndicator}
                              title={priorityVisual.label}
                              aria-label={priorityVisual.label}
                            >
                              <Icon icon={priorityVisual.icon} aria-hidden />
                            </span>
                          </td>
                          <td>{copy.formatPortalDateTime(ticket.created_at)}</td>
                          <td>{copy.formatPortalDateTime(ticket.updated_at)}</td>
                          <td>
                            <span
                              className={`${portalStyles.evaluationCell} ${ticket.hasSatisfaction ? portalStyles.evaluationCellRated : ""}`.trim()}
                              title={ratingLabel}
                              aria-label={ratingLabel}
                            >
                              <Icon
                                icon={ticket.hasSatisfaction ? "mdi:star" : "mdi:star-outline"}
                                aria-hidden
                              />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </UiKitScrollFadeShell>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
