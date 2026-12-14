import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { detachTicketFromProject } from "../../api/projects";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { askConfirm } from "../Misc/PromptDialog/askText";
import { UiKitTable, uiKitTableStyles as tableKit } from "../UiKit";
import tableStyles from "../CybersecurityPage/AntivirusMspDashboard.module.css";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import styles from "./Projects.module.css";

/** Tickets linked to the project (source first), each opening its ticket page. */
export default function ProjectTicketsPanel({
  project,
  tickets = [],
  loading = false,
  copy,
  canEdit,
  onNavigate,
  onTicketsChange,
}) {
  const { formatDate } = useAppFormatters();
  const t = copy.detail.tickets;

  const openTicket = (ticket, options = {}) => {
    if (!onNavigate || !ticket?.id) return;
    onNavigate(
      "TicketDetail",
      { ticketId: ticket.id, ticketNumber: ticket.ticket_number, title: ticket.title },
      options,
    );
  };

  const detach = async (ticket) => {
    if (!(await askConfirm(t.detachConfirm, { danger: true }))) return;
    try {
      const next = await detachTicketFromProject(project.id, ticket.id);
      onTicketsChange?.(Array.isArray(next) ? next : []);
      toast.success(t.detached);
    } catch (error) {
      toast.error(error?.message || t.detachError);
    }
  };

  return (
    <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
      <div className={enterpriseStyles.panelHeader}>
        <div className={enterpriseStyles.panelHeaderMain}>
          <h2 className={enterpriseStyles.panelTitle}>
            <Icon
              icon="mdi:ticket-outline"
              className={enterpriseStyles.panelTitleIcon}
              aria-hidden
            />
            {t.title}
          </h2>
          <p className={styles.sectionHint}>{t.hint}</p>
        </div>
      </div>
      <div className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody}`.trim()}>
        {loading ? null : tickets.length === 0 ? (
          <p className={styles.emptyText}>{t.empty}</p>
        ) : (
          <UiKitTable fill className={tableKit.tableListFill} deps={[tickets.length]}>
            <table className={`${tableKit.table} ${tableKit.tableList} ${tableStyles.table}`}>
              <thead>
                <tr>
                  <th>{t.number}</th>
                  <th className={tableStyles.colWideName}>{t.subject}</th>
                  <th>{t.status}</th>
                  <th>{t.priority}</th>
                  <th>{t.assignee}</th>
                  <th>{t.role}</th>
                  <th aria-label={t.open} />
                </tr>
              </thead>
              <tbody>
                {tickets.map((ticket) => (
                  <tr
                    key={ticket.id}
                    className={tableStyles.tableRow}
                    role="button"
                    tabIndex={0}
                    onClick={() => openTicket(ticket)}
                    onMouseDown={(event) => {
                      if (event.button === 1) {
                        event.preventDefault();
                        openTicket(ticket, { background: true });
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openTicket(ticket);
                      }
                    }}
                  >
                    <td className={tableStyles.cellMuted}>#{ticket.ticket_number}</td>
                    <td className={tableStyles.cellName}>
                      {ticket.title}
                      <span className={styles.cellSub}>{formatDate(ticket.created_at) || ""}</span>
                    </td>
                    <td>{copy.ticketStatuses[ticket.status] || ticket.status}</td>
                    <td className={tableStyles.cellMuted}>
                      {copy.ticketPriorities[ticket.priority] || ticket.priority || "-"}
                    </td>
                    <td className={tableStyles.cellMuted}>
                      {ticket.assignee_name || t.unassigned}
                    </td>
                    <td>
                      <span
                        className={`${styles.roleChip} ${ticket.role === "source" ? styles.roleChipSource : ""}`.trim()}
                      >
                        {ticket.role === "source" ? t.roleSource : t.roleLinked}
                      </span>
                    </td>
                    <td className={styles.rowActions} onClick={(event) => event.stopPropagation()}>
                      {canEdit ? (
                        <button
                          type="button"
                          className={styles.ghostIconBtn}
                          onClick={() => detach(ticket)}
                          title={t.detach}
                          aria-label={t.detach}
                        >
                          <Icon icon="mdi:link-variant-off" aria-hidden />
                        </button>
                      ) : null}
                      <Icon
                        icon="mdi:chevron-right"
                        className={tableStyles.rowOpenChevron}
                        aria-hidden
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </UiKitTable>
        )}
      </div>
    </section>
  );
}
