import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { detachTicketFromProject, getProjectByTicket } from "../../api/projects";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { usePermissions } from "../../contexts/PermissionsContext";
import { askConfirm } from "../Misc/PromptDialog/askText";
import AttachTicketToProjectModal from "./AttachTicketToProjectModal";
import ProjectFormModal from "./ProjectFormModal";
import styles from "./Projects.module.css";
import { formatProjects, getProjectsCopy } from "./projectsI18n";
import { clampProgress, htmlToPlainText } from "./projectUtils";

/**
 * Project block of a support ticket: badge of the linked project (open / unlink),
 * or "Create a project" and "Link to a project" when none. The ticket itself never changes.
 */
export default function TicketProjectLink({
  ticket,
  clientId,
  clientName,
  onNavigate,
  fieldClassName = "",
  labelClassName = "",
  dividerClassName = "",
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getProjectsCopy(locale), [locale]);
  const t = copy.ticketLink;
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();
  const { can } = usePermissions();
  const canView = can("projects.view");
  const canEdit = can("projects.edit");
  const ticketId = ticket?.id || null;
  const [project, setProject] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const enabled = editionLoaded && !isCommunity && canView && Boolean(ticketId);

  const load = useCallback(
    async (signal) => {
      if (!ticketId) return;
      try {
        const linked = await getProjectByTicket(ticketId, { signal });
        setProject(linked);
      } catch (error) {
        if (error?.name === "AbortError") return;
        setProject(null);
      } finally {
        setLoaded(true);
      }
    },
    [ticketId],
  );

  useEffect(() => {
    setProject(null);
    setLoaded(false);
    if (!enabled) return undefined;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [enabled, load]);

  if (!enabled || !loaded) return null;
  if (!project && !canEdit) return null;

  const openProject = () => {
    if (!project?.id) return;
    onNavigate?.("ProjectDetail", {
      projectId: String(project.id),
      id: project.id,
      name: project.name,
      clientId: project.client_id,
      clientName: clientName || "",
    });
  };

  const handleDetach = async () => {
    if (!project?.id || busy) return;
    if (
      !(await askConfirm(formatProjects(t.detachConfirm, { name: project.name }), { danger: true }))
    ) {
      return;
    }
    setBusy(true);
    try {
      await detachTicketFromProject(project.id, ticketId);
      setProject(null);
      toast.success(t.detached);
    } catch (error) {
      toast.error(error?.message || t.error);
    } finally {
      setBusy(false);
    }
  };

  const hasClient = Boolean(clientId);

  return (
    <>
      {dividerClassName ? <hr className={dividerClassName} aria-hidden /> : null}
      <div className={fieldClassName}>
        <span className={labelClassName}>{t.label}</span>
        <div className={styles.ticketProjectBar}>
          {project ? (
            <>
              <button
                type="button"
                className={styles.ticketProjectBadge}
                onClick={openProject}
                title={project.role === "source" ? t.sourceHint : t.linkedHint}
              >
                <Icon icon="mdi:briefcase-variant-outline" aria-hidden />
                <span>{project.name}</span>
                <span className={styles.progressValue}>
                  {clampProgress(project.global_progress)}%
                </span>
              </button>
              {canEdit ? (
                <button
                  type="button"
                  className={styles.smallBtn}
                  onClick={handleDetach}
                  disabled={busy}
                >
                  <Icon icon="mdi:link-variant-off" aria-hidden />
                  {t.detach}
                </button>
              ) : null}
            </>
          ) : (
            <div className={styles.ticketProjectActions}>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => setCreateOpen(true)}
                disabled={!hasClient}
                title={hasClient ? undefined : t.noClient}
              >
                <Icon icon="mdi:briefcase-plus-outline" aria-hidden />
                {t.create}
              </button>
              <button
                type="button"
                className={styles.smallBtn}
                onClick={() => setAttachOpen(true)}
                disabled={!hasClient}
                title={hasClient ? undefined : t.noClient}
              >
                <Icon icon="mdi:link-variant" aria-hidden />
                {t.attach}
              </button>
            </div>
          )}

          <ProjectFormModal
            open={createOpen}
            onClose={() => setCreateOpen(false)}
            sourceTicket={{ id: ticketId, ticket_number: ticket?.ticket_number }}
            initialValues={{
              client_id: clientId,
              client_name: clientName,
              name: ticket?.title || "",
              description: htmlToPlainText(ticket?.description),
            }}
            lockClient
            onSaved={(saved) => {
              if (saved?.id) {
                setProject({ ...saved, role: "source" });
                onNavigate?.("ProjectDetail", {
                  projectId: String(saved.id),
                  id: saved.id,
                  name: saved.name,
                  clientId: saved.client_id,
                  clientName: saved.client_name || clientName || "",
                });
              }
            }}
          />
          <AttachTicketToProjectModal
            open={attachOpen}
            ticket={ticket}
            clientId={clientId}
            copy={copy}
            onClose={() => setAttachOpen(false)}
            onAttached={(attached) => {
              if (attached) setProject({ ...attached, role: "linked" });
              else void load();
            }}
          />
        </div>
      </div>
    </>
  );
}
