import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { attachTicketToProject } from "../../api/projects";
import { fetchTickets } from "../../api/tickets/tickets";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import publishStyles from "./ProjectPublishModal.module.css";
import styles from "./Projects.module.css";
import { formatProjects } from "./projectsI18n";
import { getProjectClientLabel } from "./projectUtils";

const MAX_TICKETS = 200;

/** Matches a ticket on its number (« 1042 », « #1042 ») or its title. */
export function ticketMatchesQuery(ticket, query) {
  const text = String(query || "")
    .trim()
    .toLowerCase()
    .replace(/^#/, "");
  if (!text) return true;
  return (
    String(ticket?.ticket_number ?? "").includes(text) ||
    String(ticket?.title || "")
      .toLowerCase()
      .includes(text)
  );
}

/** Pick a ticket of the project's company and link it to the project. */
export default function ProjectLinkTicketModal({
  open,
  project,
  linkedIds,
  copy,
  onClose,
  onLinked,
}) {
  const t = copy.detail.tickets.linkModal;
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [linking, setLinking] = useState(false);
  const clientId = project?.client_id;

  useEffect(() => {
    if (!open || !clientId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setSelectedId(null);
    setSearch("");
    fetchTickets({ clientId, limit: MAX_TICKETS }, { signal: controller.signal })
      .then((list) => setTickets(Array.isArray(list) ? list : []))
      .catch((error) => {
        if (error?.name !== "AbortError") setTickets([]);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [open, clientId]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !linking) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, linking, onClose]);

  const filtered = useMemo(
    () => tickets.filter((ticket) => ticketMatchesQuery(ticket, search)),
    [tickets, search],
  );

  if (!open) return null;

  const isLinked = (ticket) => Boolean(linkedIds?.has(String(ticket.id)));

  const handleConfirm = async (ticketId = selectedId) => {
    if (!ticketId || !project?.id || linking) return;
    setLinking(true);
    try {
      const list = await attachTicketToProject(project.id, ticketId);
      toast.success(t.linked);
      onLinked?.(Array.isArray(list) ? list : null);
      onClose?.();
    } catch (error) {
      toast.error(
        error?.code === "TICKET_ALREADY_LINKED" ? t.alreadyOther : error?.message || t.error,
      );
    } finally {
      setLinking(false);
    }
  };

  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !linking) onClose?.();
      }}
    >
      <div
        className={`${formStyles.shell} ${publishStyles.shell} ${styles.linkTicketShell}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-link-ticket-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:ticket-confirmation-outline" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{project?.name || t.eyebrow}</p>
              <h2 className={formStyles.title} id="project-link-ticket-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>
                {formatProjects(t.subtitle, { client: getProjectClientLabel(project) })}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={linking}
            aria-label={t.cancel}
          >
            <CloseIcon />
          </button>
        </header>
        <div className={styles.attachBody}>
          <input
            className={formStyles.input}
            value={search}
            placeholder={t.search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t.search}
            autoFocus
          />
          {loading ? null : filtered.length === 0 ? (
            <p className={styles.emptyText}>{tickets.length === 0 ? t.empty : t.noResults}</p>
          ) : (
            <ul className={styles.attachList} role="listbox" aria-label={t.title}>
              {filtered.map((ticket) => {
                const linked = isLinked(ticket);
                const selected = ticket.id === selectedId;
                return (
                  <li key={ticket.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      aria-disabled={linked}
                      disabled={linked}
                      className={`${styles.attachOption} ${selected ? styles.attachOptionOn : ""}`.trim()}
                      onClick={() => setSelectedId(ticket.id)}
                      onDoubleClick={() => {
                        setSelectedId(ticket.id);
                        void handleConfirm(ticket.id);
                      }}
                    >
                      <Icon
                        icon={
                          linked
                            ? "mdi:link-variant"
                            : selected
                              ? "mdi:radiobox-marked"
                              : "mdi:radiobox-blank"
                        }
                        aria-hidden
                      />
                      <span className={styles.asideTicketNumber}>#{ticket.ticket_number}</span>
                      <span className={styles.attachOptionName}>{ticket.title}</span>
                      {linked ? (
                        <span className={styles.roleChip}>{t.alreadyLinked}</span>
                      ) : (
                        <span className={styles.roleChip}>
                          {copy.ticketStatuses[ticket.status] || ticket.status}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint} />
          <div className={formStyles.footerActions}>
            <button
              type="button"
              className={formStyles.ghostBtn}
              onClick={onClose}
              disabled={linking}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className={formStyles.primaryBtn}
              onClick={() => handleConfirm()}
              disabled={linking || !selectedId}
            >
              {linking ? t.linking : t.confirm}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
