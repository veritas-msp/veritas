import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { attachTicketToProject, getProjects } from "../../api/projects";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import publishStyles from "../CybersecuritePage/CampaignReportPublishModal.module.css";
import { ProjectStatusBadge } from "./ProjectsTable";
import styles from "./Projects.module.css";
import { clampProgress, isProjectClosed } from "./projectUtils";

/** Pick one of the ticket company's projects and link the ticket to it. */
export default function AttachTicketToProjectModal({
  open,
  ticket,
  clientId,
  copy,
  onClose,
  onAttached,
}) {
  const t = copy.ticketLink.attachModal;
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [attaching, setAttaching] = useState(false);

  useEffect(() => {
    if (!open || !clientId) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setSelectedId(null);
    setSearch("");
    getProjects({ clientId }, { signal: controller.signal })
      .then((list) => {
        const sorted = [...list].sort(
          (a, b) => Number(isProjectClosed(a)) - Number(isProjectClosed(b)),
        );
        setProjects(sorted);
      })
      .catch((error) => {
        if (error?.name !== "AbortError") setProjects([]);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [open, clientId]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter((project) =>
      String(project.name || "")
        .toLowerCase()
        .includes(query),
    );
  }, [projects, search]);

  if (!open) return null;

  const handleConfirm = async (projectId = selectedId) => {
    if (!projectId || !ticket?.id || attaching) return;
    setAttaching(true);
    try {
      await attachTicketToProject(projectId, ticket.id);
      toast.success(copy.ticketLink.attached);
      onAttached?.(projects.find((project) => project.id === projectId) || null);
      onClose?.();
    } catch (error) {
      toast.error(error?.message || copy.ticketLink.error);
    } finally {
      setAttaching(false);
    }
  };

  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !attaching) onClose?.();
      }}
    >
      <div
        className={`${formStyles.shell} ${publishStyles.shell}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attach-project-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:link-variant" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow}</p>
              <h2 className={formStyles.title} id="attach-project-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>{t.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={attaching}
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
            <p className={styles.emptyText}>{projects.length === 0 ? t.empty : t.noResults}</p>
          ) : (
            <ul className={styles.attachList} role="listbox" aria-label={t.title}>
              {filtered.map((project) => {
                const selected = project.id === selectedId;
                return (
                  <li key={project.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={`${styles.attachOption} ${selected ? styles.attachOptionOn : ""}`.trim()}
                      onClick={() => setSelectedId(project.id)}
                      onDoubleClick={() => {
                        setSelectedId(project.id);
                        void handleConfirm(project.id);
                      }}
                    >
                      <Icon
                        icon={selected ? "mdi:radiobox-marked" : "mdi:radiobox-blank"}
                        aria-hidden
                      />
                      <span className={styles.attachOptionName}>{project.name}</span>
                      <ProjectStatusBadge status={project.status} copy={copy} />
                      <span className={styles.progressValue}>
                        {clampProgress(project.global_progress)}%
                      </span>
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
              disabled={attaching}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className={formStyles.primaryBtn}
              onClick={() => handleConfirm()}
              disabled={attaching || !selectedId}
            >
              {attaching ? t.attaching : t.confirm}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
