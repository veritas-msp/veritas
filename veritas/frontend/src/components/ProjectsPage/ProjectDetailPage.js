import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  createProjectStep,
  deleteProject,
  deleteProjectStep,
  detachTicketFromProject,
  downloadProjectReport,
  getProject,
  getProjectSteps,
  getProjectTickets,
  publishProjectReport,
  reorderProjectSteps,
  updateProject,
  updateProjectStep,
} from "../../api/projects";
import { fetchUsers } from "../../api/platform/users";
import { useAppFormatters, useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { usePermissions } from "../../contexts/PermissionsContext";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";
import { toDateInputValue } from "../../utils/dateInputValue";
import ActionPlanSteps from "../shared/ActionPlan/ActionPlanSteps";
import EnterpriseVaultPanel from "../EnterprisesPage/vault/EnterpriseVaultPanel";
import DetailActionBar from "../shared/DetailActionBar/DetailActionBar";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import StatusDot from "../shared/StatusDot/StatusDot";
import { useFinderNavIndicator, UiKitEmptyState } from "../UiKit";
import campaignStyles from "./ProjectDetailLayout.module.css";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import ticketStyles from "../TicketPage/detail/TicketDetailPage.module.css";
import ticketFs from "../TicketPage/create/TicketCreatePage.module.css";
import ProjectFeedPanel from "./ProjectFeedPanel";
import ProjectFormModal from "./ProjectFormModal";
import ProjectLinkTicketModal from "./ProjectLinkTicketModal";
import ProjectReportModal from "./ProjectReportModal";
import ProjectTimePanel from "./ProjectTimePanel";
import styles from "./Projects.module.css";
import { formatProjects, getProjectsCopy, PROJECT_STATUS_ORDER } from "./projectsI18n";
import { invalidateProjectsPageCache } from "./projectsPageCache";
import { projectCategory, projectIcon, projectToneClass } from "./projectAppearance";
import {
  clampProgress,
  daysUntil,
  formatHours,
  getProjectClientLabel,
  isProjectClosed,
  userDisplayName,
} from "./projectUtils";

const SECTION_IDS = ["overview", "plan", "feed", "documents"];
const SECTION_ICONS = {
  overview: "mdi:view-dashboard-outline",
  plan: "mdi:format-list-checks",
  feed: "mdi:forum-outline",
  documents: "mdi:folder-eye-outline",
};

function safeFileStem(value) {
  return (
    String(value || "")
      .replace(/[<>:"/\\|?*]+/g, " ")
      .trim()
      .replace(/\s+/g, "_")
      .slice(0, 80) || "project"
  );
}

export default function ProjectDetailPage({ onNavigate, projectData }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getProjectsCopy(locale), [locale]);
  const t = copy.detail;
  const actionBarCopy = t.actionBar || {};
  const { formatDate, formatLongDate } = useAppFormatters();
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();
  const { can } = usePermissions();
  const canEdit = can("projects.edit");
  const canPublish = canEdit && can("documents.create");
  const projectId = projectData?.projectId || projectData?.id || null;

  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [steps, setSteps] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [activeSection, setActiveSection] = useState("overview");
  const [mainContentEnter, setMainContentEnter] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savingField, setSavingField] = useState(false);
  const [includeTime, setIncludeTime] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [pendingDetach, setPendingDetach] = useState(null);
  const [detaching, setDetaching] = useState(false);
  const [publishVisible, setPublishVisible] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const controllerRef = useRef(null);
  const { trackRef, indicator } = useFinderNavIndicator([activeSection]);

  useLayoutEffect(() => {
    setMainContentEnter(false);
  }, [activeSection]);
  useEffect(() => {
    let cancelled = false;
    let innerId = 0;
    const outerId = requestAnimationFrame(() => {
      innerId = requestAnimationFrame(() => {
        if (!cancelled) setMainContentEnter(true);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(outerId);
      if (innerId) cancelAnimationFrame(innerId);
    };
  }, [activeSection]);

  const loadProject = useCallback(
    async ({ soft = false } = {}) => {
      if (!projectId) {
        setLoading(false);
        setNotFound(true);
        return;
      }
      controllerRef.current?.abort();
      const controller = createTrackedAbortController();
      controllerRef.current = controller;
      if (!soft) setLoading(true);
      try {
        const data = await getProject(projectId, { signal: controller.signal });
        setProject(data);
        setNotFound(false);
      } catch (error) {
        if (error?.name === "AbortError") return;
        if (error?.status === 404) setNotFound(true);
        else if (error?.code !== "PRO_FEATURE_REQUIRED") toast.error(error?.message || t.loadError);
      } finally {
        if (controllerRef.current === controller) setLoading(false);
      }
    },
    [projectId, t.loadError],
  );

  const loadTickets = useCallback(async () => {
    if (!projectId) return;
    try {
      setTickets(await getProjectTickets(projectId));
    } catch {
      setTickets([]);
    }
  }, [projectId]);

  const loadSteps = useCallback(async () => {
    if (!projectId) return;
    try {
      setSteps(await getProjectSteps(projectId));
    } catch {
      setSteps([]);
    }
  }, [projectId]);

  useEffect(() => {
    if (!editionLoaded) return undefined;
    if (isCommunity) {
      setLoading(false);
      setPromoOpen(true);
      return undefined;
    }
    setProject(null);
    setActiveSection("overview");
    void loadProject();
    void loadTickets();
    void loadSteps();
    return () => controllerRef.current?.abort();
  }, [editionLoaded, isCommunity, loadProject, loadTickets, loadSteps]);

  useEffect(() => {
    if (!canEdit || isCommunity) return undefined;
    const controller = new AbortController();
    fetchUsers({ signal: controller.signal })
      .then((data) => setUsers(Array.isArray(data) ? data.filter((user) => user?.id) : []))
      .catch(() => {});
    return () => controller.abort();
  }, [canEdit, isCommunity]);

  const stepsApi = useMemo(
    () => ({
      list: () => getProjectSteps(projectId),
      create: (data) => createProjectStep(projectId, data),
      update: (stepId, data) => updateProjectStep(projectId, stepId, data),
      remove: (stepId) => deleteProjectStep(projectId, stepId),
      reorder: (stepOrders) => reorderProjectSteps(projectId, stepOrders),
    }),
    [projectId],
  );

  const applyProject = useCallback((next) => {
    if (next?.id) setProject(next);
    invalidateProjectsPageCache();
  }, []);

  const saveFields = async (patch) => {
    if (!project?.id || savingField) return;
    setSavingField(true);
    try {
      applyProject(await updateProject(project.id, patch));
      toast.success(t.toasts.updated);
    } catch (error) {
      toast.error(error?.message || t.toasts.updateError);
    } finally {
      setSavingField(false);
    }
  };

  const handleDownload = async () => {
    if (!project?.id) return;
    setDownloading(true);
    try {
      await downloadProjectReport(project.id, `Project_report_${safeFileStem(project.name)}.pdf`, {
        includeTime,
      });
      toast.success(t.toasts.reportDownloaded);
    } catch (error) {
      toast.error(error?.message || t.toasts.reportError);
    } finally {
      setDownloading(false);
    }
  };

  const handlePublish = async () => {
    if (!project?.id) return;
    setPublishing(true);
    try {
      const result = await publishProjectReport(project.id, {
        visibleToClient: publishVisible,
        includeTime,
      });
      setReportOpen(false);
      toast.success(
        result?.visibleToClient ? t.toasts.publishedPortal : t.toasts.publishedInternal,
      );
      void loadProject({ soft: true });
    } catch (error) {
      toast.error(error?.message || t.toasts.publishError);
    } finally {
      setPublishing(false);
    }
  };

  const handleTicketsChange = (next) => {
    if (Array.isArray(next)) setTickets(next);
    else void loadTickets();
    void loadProject({ soft: true });
  };

  const confirmDetach = async () => {
    if (!pendingDetach || detaching || !project?.id) return;
    setDetaching(true);
    try {
      handleTicketsChange(await detachTicketFromProject(project.id, pendingDetach.id));
      toast.success(t.tickets.detached);
      setPendingDetach(null);
    } catch (error) {
      toast.error(error?.message || t.tickets.detachError);
    } finally {
      setDetaching(false);
    }
  };

  const openReport = () => {
    setPublishVisible(false);
    setReportOpen(true);
  };

  const handleDelete = async () => {
    if (!project?.id) return;
    setDeleting(true);
    try {
      await deleteProject(project.id);
      invalidateProjectsPageCache();
      toast.success(t.toasts.deleted);
      setDeleteOpen(false);
      onNavigate?.("Projects", { refresh: Date.now() });
    } catch (error) {
      toast.error(error?.message || t.toasts.deleteError);
    } finally {
      setDeleting(false);
    }
  };

  if (isCommunity && editionLoaded) {
    return (
      <div className={`${enterpriseStyles.contratDetailPage} msp-page-grid`}>
        <ProFeaturePromoModal
          open={promoOpen}
          featureKey="projects"
          onClose={() => setPromoOpen(false)}
        />
      </div>
    );
  }

  if (loading && !project) {
    return (
      <div className={`${enterpriseStyles.contratDetailPage} msp-page-grid`}>
        <div className={campaignStyles.loading}>{t.loading}</div>
      </div>
    );
  }

  if (notFound || !project) {
    return (
      <div className={`${enterpriseStyles.contratDetailPage} msp-page-grid ${styles.notFoundPage}`}>
        <UiKitEmptyState
          icon="mdi:briefcase-off-outline"
          title={t.notFoundTitle}
          text={t.notFoundText}
        />
      </div>
    );
  }

  const clientLabel = getProjectClientLabel(project);
  const progressPct = clampProgress(project.global_progress);
  const stepsDone = steps.filter((step) => step.completed).length;
  const stepsTotal = steps.length || Number(project.steps_total) || 0;
  const doneCount = steps.length ? stepsDone : Number(project.steps_done) || 0;
  const overdueSteps = steps.length
    ? steps.filter((step) => step.overdue || step.is_overdue).length
    : Number(project.steps_overdue) || 0;
  const closed = isProjectClosed(project);
  const daysLeft = daysUntil(project.end_date);
  const spent = Number(project.spent_hours) || 0;
  const budget = Number(project.budget_hours) || 0;
  const startValue = toDateInputValue(project.start_date) || "";
  const endValue = toDateInputValue(project.end_date) || "";
  const nextSteps = steps.filter((step) => !step.completed).slice(0, 5);

  const deadlineSub = (() => {
    if (!project.end_date) return t.overview.deadlineNone;
    if (closed || daysLeft == null) return formatDate(project.end_date) || "";
    if (daysLeft < 0) return formatProjects(t.overview.deadlineOverdue, { days: -daysLeft });
    if (daysLeft === 0) return t.overview.deadlineToday;
    return formatProjects(t.overview.deadlineLeft, { days: daysLeft });
  })();

  const overviewKpis = [
    {
      key: "progress",
      icon: "mdi:progress-check",
      label: t.overview.progress,
      value: `${progressPct} %`,
      sub: formatProjects(t.left.tasksProgress, { done: doneCount, total: stepsTotal }),
    },
    {
      key: "tasks",
      icon: "mdi:format-list-checks",
      label: t.overview.tasks,
      value: `${doneCount} / ${stepsTotal}`,
      sub:
        overdueSteps > 0
          ? formatProjects(t.overview.tasksSub, { overdue: overdueSteps })
          : t.overview.tasksSubNone,
      warn: overdueSteps > 0,
    },
    {
      key: "deadline",
      icon: "mdi:flag-checkered",
      label: t.overview.deadline,
      value: project.end_date ? formatDate(project.end_date) || "—" : "—",
      sub: deadlineSub,
      warn: !closed && daysLeft != null && daysLeft < 0,
    },
    {
      key: "hours",
      icon: "mdi:timer-outline",
      label: t.overview.hours,
      value: `${formatHours(spent)} h`,
      sub:
        budget <= 0
          ? t.overview.hoursNoBudget
          : spent > budget
            ? formatProjects(t.overview.hoursOver, { hours: formatHours(spent - budget) })
            : formatProjects(t.overview.hoursSub, { budget: formatHours(budget) }),
      warn: budget > 0 && spent > budget,
    },
  ];

  const sectionItems = SECTION_IDS.map((id) => ({
    id,
    icon: SECTION_ICONS[id],
    label: t.sections[id],
  }));
  const linkedTicketIds = new Set(tickets.map((ticket) => String(ticket.id)));

  const openSourceTicket = () => {
    if (!project.source_ticket_id || !onNavigate) return;
    onNavigate("TicketDetail", {
      ticketId: project.source_ticket_id,
      ticketNumber: project.source_ticket_number,
      title: project.source_ticket_title,
    });
  };

  const renderSection = () => {
    switch (activeSection) {
      case "plan":
        return (
          <div className={styles.planLayout}>
            <section
              className={`${enterpriseStyles.panel} ${campaignStyles.sectionPanel} ${campaignStyles.sectionPanelFill}`.trim()}
            >
              <div
                className={`${enterpriseStyles.panelBody} ${campaignStyles.sectionPanelBodyFill}`.trim()}
              >
                <ActionPlanSteps
                  api={stepsApi}
                  copy={t}
                  confirmDeleteMessage={t.deleteStepConfirm}
                  onStepsChange={setSteps}
                  onMutated={() => loadProject({ soft: true })}
                  fill
                  canEdit={canEdit}
                />
              </div>
            </section>
            <ProjectTimePanel
              project={project}
              copy={copy}
              canEdit={canEdit}
              onProjectChange={applyProject}
            />
          </div>
        );
      case "feed":
        return <ProjectFeedPanel project={project} steps={steps} copy={copy} canEdit={canEdit} />;
      case "documents":
        return (
          <div className={styles.documentsStack}>
            <section
              className={`${enterpriseStyles.panel} ${campaignStyles.sectionPanel} ${campaignStyles.sectionPanelFill}`.trim()}
            >
              <div className={enterpriseStyles.panelHeader}>
                <div className={enterpriseStyles.panelHeaderMain}>
                  <h2 className={enterpriseStyles.panelTitle}>{t.documents.title}</h2>
                  <p className={styles.sectionHint}>
                    {project.vault_folder_id
                      ? formatProjects(t.documents.hint, { name: project.name })
                      : t.documents.noFolder}
                  </p>
                </div>
              </div>
              <div
                className={`${enterpriseStyles.panelBody} ${campaignStyles.sectionPanelBodyFill}`.trim()}
              >
                <EnterpriseVaultPanel
                  clientId={project.client_id}
                  clientName={clientLabel}
                  onNavigate={onNavigate}
                  initialFolderId={project.vault_folder_id || null}
                />
              </div>
            </section>
          </div>
        );
      default:
        return (
          <div className={`${campaignStyles.overviewStack} ${campaignStyles.sectionFill}`.trim()}>
            <section
              className={`${enterpriseStyles.panel} ${campaignStyles.sectionPanel} ${campaignStyles.overviewTopPanel}`.trim()}
            >
              <div className={enterpriseStyles.panelHeader}>
                <div className={enterpriseStyles.panelHeaderMain}>
                  <h2 className={enterpriseStyles.panelTitle}>{t.sections.overview}</h2>
                  <p className={campaignStyles.sectionHint}>
                    {copy.statuses[project.status]}
                    {clientLabel ? ` · ${clientLabel}` : ""}
                    {project.referent_name ? ` · ${project.referent_name}` : ""}
                  </p>
                </div>
              </div>
              <div
                className={`${enterpriseStyles.panelBody} ${campaignStyles.overviewPanelBody}`.trim()}
              >
                <div className={campaignStyles.overviewKpiGrid} role="list">
                  {overviewKpis.map((kpi) => (
                    <div
                      key={kpi.key}
                      role="listitem"
                      className={`${campaignStyles.overviewKpiCard} ${kpi.warn ? styles.kpiCardWarn : ""}`.trim()}
                    >
                      <div className={campaignStyles.overviewKpiTop}>
                        <span className={campaignStyles.overviewKpiIcon} aria-hidden>
                          <Icon icon={kpi.icon} />
                        </span>
                      </div>
                      <span className={campaignStyles.overviewKpiValue}>{kpi.value}</span>
                      <span className={campaignStyles.overviewKpiLabel}>{kpi.label}</span>
                      {kpi.sub ? (
                        <span className={campaignStyles.overviewKpiSub}>{kpi.sub}</span>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className={campaignStyles.progressBlock}>
                  <div className={campaignStyles.progressBlockHead}>
                    <span className={campaignStyles.denseBlockTitle}>{t.overview.progress}</span>
                    <span className={campaignStyles.progressText}>
                      {formatProjects(t.left.tasksProgress, { done: doneCount, total: stepsTotal })}
                    </span>
                  </div>
                  <div className={campaignStyles.progressBar}>
                    <div
                      className={campaignStyles.progressFill}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>

            <div className={styles.overviewGrid}>
              <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
                <div className={enterpriseStyles.panelHeader}>
                  <h2 className={enterpriseStyles.panelTitle}>
                    <Icon
                      icon="mdi:text-box-outline"
                      className={enterpriseStyles.panelTitleIcon}
                      aria-hidden
                    />
                    {t.overview.description}
                  </h2>
                </div>
                <div
                  className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.scrollBody}`.trim()}
                >
                  {project.description ? (
                    <p className={styles.description}>{project.description}</p>
                  ) : (
                    <p className={styles.emptyText}>{t.overview.noDescription}</p>
                  )}
                  <div className={styles.sourceTicketBlock}>
                    <span className={styles.blockLabel}>{t.overview.sourceTicket}</span>
                    {project.source_ticket_id ? (
                      <button
                        type="button"
                        className={styles.sourceTicketBtn}
                        onClick={openSourceTicket}
                      >
                        <Icon icon="mdi:ticket-outline" aria-hidden />
                        <span>
                          #{project.source_ticket_number} · {project.source_ticket_title}
                        </span>
                        {project.source_ticket_status ? (
                          <span className={styles.roleChip}>
                            {copy.ticketStatuses[project.source_ticket_status] ||
                              project.source_ticket_status}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      <span className={styles.emptyText}>{t.overview.noSourceTicket}</span>
                    )}
                  </div>
                </div>
              </section>
              <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
                <div className={enterpriseStyles.panelHeader}>
                  <h2 className={enterpriseStyles.panelTitle}>
                    <Icon
                      icon="mdi:playlist-check"
                      className={enterpriseStyles.panelTitleIcon}
                      aria-hidden
                    />
                    {t.overview.nextSteps}
                  </h2>
                  <button
                    type="button"
                    className={campaignStyles.textLinkBtn}
                    onClick={() => setActiveSection("plan")}
                  >
                    {t.sections.plan}
                  </button>
                </div>
                <div
                  className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.scrollBody}`.trim()}
                >
                  {nextSteps.length === 0 ? (
                    <p className={styles.emptyText}>{t.overview.noNextSteps}</p>
                  ) : (
                    <ul className={styles.nextStepList}>
                      {nextSteps.map((step) => {
                        const late = Boolean(step.overdue || step.is_overdue);
                        return (
                          <li key={step.id} className={styles.nextStepItem}>
                            <Icon
                              icon={
                                late
                                  ? "mdi:alert-circle-outline"
                                  : "mdi:checkbox-blank-circle-outline"
                              }
                              className={late ? styles.nextStepLate : styles.nextStepIcon}
                              aria-hidden
                            />
                            <span className={styles.nextStepName}>{step.name}</span>
                            {step.end_at ? (
                              <span className={late ? styles.nextStepLate : styles.nextStepDate}>
                                {formatDate(step.end_at)}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </div>
        );
    }
  };

  return (
    <div
      className={`${enterpriseStyles.contratDetailPage} ${enterpriseStyles.enterpriseDetailPage} ${campaignStyles.campaignDetailPage} ${campaignStyles.campaignShell} msp-page-grid`}
    >
      <header className={enterpriseStyles.pageHero} data-guide="project-hero">
        <div className={enterpriseStyles.heroTop}>
          <div className={enterpriseStyles.heroIdentityBlock}>
            <div className={enterpriseStyles.heroCover} aria-hidden />
            <div className={enterpriseStyles.heroIdentityRow}>
              <div className={enterpriseStyles.heroMain}>
                <span
                  className={`${enterpriseStyles.heroBrandIcon} ${projectToneClass(styles, project) ? `${styles.heroProjectIcon} ${projectToneClass(styles, project)}` : ""}`.trim()}
                  aria-hidden
                >
                  <Icon icon={projectIcon(project)} width={18} height={18} />
                </span>
                <div className={enterpriseStyles.heroText}>
                  <h1 className={enterpriseStyles.heroTitle}>
                    <span className={enterpriseStyles.heroTitleName}>{project.name}</span>
                    <span
                      className={`${enterpriseStyles.heroStatusBadge} ${closed ? enterpriseStyles.heroStatusBadgeInactive : ""}`.trim()}
                    >
                      <StatusDot
                        active={!closed}
                        label=""
                        className={enterpriseStyles.heroTitleStatus}
                      />
                      {copy.statuses[project.status] || project.status}
                    </span>
                  </h1>
                </div>
              </div>
              <div className={enterpriseStyles.heroMeta}>
                {projectCategory(project) ? (
                  <span
                    className={`${enterpriseStyles.heroMetaItem} ${styles.heroCategory} ${projectToneClass(styles, project)}`.trim()}
                  >
                    <Icon icon="mdi:tag-outline" aria-hidden />
                    {projectCategory(project)}
                  </span>
                ) : null}
                {clientLabel ? (
                  <button
                    type="button"
                    className={`${enterpriseStyles.heroMetaItem} ${enterpriseStyles.heroMetaLink}`}
                    onClick={() =>
                      onNavigate?.("ContratDetail", {
                        clientId: project.client_id,
                        name: clientLabel,
                      })
                    }
                  >
                    <Icon icon="mdi:domain" aria-hidden />
                    {clientLabel}
                  </button>
                ) : null}
                {project.referent_name ? (
                  <span className={enterpriseStyles.heroMetaItem}>
                    <Icon icon="mdi:account-tie-outline" aria-hidden />
                    {project.referent_name}
                  </span>
                ) : null}
                {project.source_ticket_id ? (
                  <button
                    type="button"
                    className={`${enterpriseStyles.heroMetaItem} ${enterpriseStyles.heroMetaLink}`}
                    onClick={openSourceTicket}
                  >
                    <Icon icon="mdi:ticket-outline" aria-hidden />#{project.source_ticket_number}
                  </button>
                ) : null}
                {project.created_at ? (
                  <span className={enterpriseStyles.heroMetaItem}>
                    <Icon icon="mdi:calendar-outline" aria-hidden />
                    {formatLongDate
                      ? formatLongDate(project.created_at)
                      : formatDate(project.created_at)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </header>

      <div
        className={`${enterpriseStyles.pageBody} ${enterpriseStyles.pageBodyFill} ${campaignStyles.pageBodyFill}`.trim()}
      >
        <div className={campaignStyles.workspace}>
          <aside
            className={`${ticketStyles.leftPane} ${enterpriseStyles.rightSidebarContent} ${campaignStyles.leftPane}`.trim()}
            aria-label={t.left.properties}
          >
            <section
              className={`${enterpriseStyles.sidebarSection} ${ticketStyles.paneSectionOverflow}`.trim()}
            >
              <div className={enterpriseStyles.sidebarInfoHeader}>
                <span className={enterpriseStyles.sidebarInfoTitle}>{t.left.properties}</span>
              </div>
              <div
                className={`${enterpriseStyles.sidebarBody} ${ticketStyles.rightPaneSectionBody} ${ticketStyles.leftPanePropertiesBody} ${ticketFs.settingsPanel}`.trim()}
              >
                <div className={ticketFs.equipmentField}>
                  <label className={ticketFs.equipmentFieldLabel} htmlFor="project-left-status">
                    {t.left.status}
                  </label>
                  <select
                    id="project-left-status"
                    className={ticketFs.input}
                    value={project.status}
                    disabled={!canEdit || savingField}
                    onChange={(event) => void saveFields({ status: event.target.value })}
                  >
                    {PROJECT_STATUS_ORDER.map((status) => (
                      <option key={status} value={status}>
                        {copy.statuses[status]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={ticketFs.equipmentField}>
                  <label className={ticketFs.equipmentFieldLabel} htmlFor="project-left-referent">
                    {t.left.referent}
                  </label>
                  {canEdit ? (
                    <select
                      id="project-left-referent"
                      className={ticketFs.input}
                      value={project.referent_id || ""}
                      disabled={savingField}
                      onChange={(event) =>
                        void saveFields({ referent_id: event.target.value || null })
                      }
                    >
                      <option value="">{t.left.referentNone}</option>
                      {project.referent_id &&
                      !users.some((u) => String(u.id) === String(project.referent_id)) ? (
                        <option value={project.referent_id}>
                          {project.referent_name || project.referent_id}
                        </option>
                      ) : null}
                      {users.map((user) => (
                        <option key={user.id} value={user.id}>
                          {userDisplayName(user)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="project-left-referent"
                      className={ticketFs.input}
                      value={project.referent_name || t.left.referentNone}
                      readOnly
                      disabled
                    />
                  )}
                </div>

                <div className={ticketFs.equipmentField}>
                  <span className={ticketFs.equipmentFieldLabel}>{t.left.progress}</span>
                  <div className={campaignStyles.leftProgressCard}>
                    <div className={campaignStyles.leftProgressTop}>
                      <strong>{progressPct} %</strong>
                      <span>
                        {formatProjects(t.left.tasksProgress, {
                          done: doneCount,
                          total: stepsTotal,
                        })}
                      </span>
                    </div>
                    <div className={campaignStyles.progressBar}>
                      <div
                        className={campaignStyles.progressFill}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className={ticketFs.equipmentField}>
                  <label className={ticketFs.equipmentFieldLabel} htmlFor="project-left-start">
                    {t.left.startDate}
                  </label>
                  <input
                    id="project-left-start"
                    type="date"
                    className={ticketFs.input}
                    value={startValue}
                    max={endValue || undefined}
                    disabled={!canEdit || savingField}
                    onChange={(event) =>
                      void saveFields({ start_date: event.target.value || null })
                    }
                  />
                </div>
                <div className={ticketFs.equipmentField}>
                  <label className={ticketFs.equipmentFieldLabel} htmlFor="project-left-end">
                    {t.left.endDate}
                  </label>
                  <input
                    id="project-left-end"
                    type="date"
                    className={ticketFs.input}
                    value={endValue}
                    min={startValue || undefined}
                    disabled={!canEdit || savingField}
                    onChange={(event) => void saveFields({ end_date: event.target.value || null })}
                  />
                </div>

                <div className={`${ticketFs.equipmentField} ${styles.leftToggle}`.trim()}>
                  <span className={ticketFs.equipmentFieldLabel}>{t.left.visibleToClient}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={project.visible_to_client !== false}
                    className={`${styles.visibilityBtn} ${project.visible_to_client !== false ? styles.visibilityBtnOn : ""}`.trim()}
                    disabled={!canEdit || savingField}
                    onClick={() =>
                      void saveFields({ visible_to_client: project.visible_to_client === false })
                    }
                  >
                    <Icon
                      icon={
                        project.visible_to_client !== false
                          ? "mdi:eye-outline"
                          : "mdi:eye-off-outline"
                      }
                      aria-hidden
                    />
                    {project.visible_to_client !== false ? t.left.visibleYes : t.left.visibleNo}
                  </button>
                </div>
              </div>
            </section>
          </aside>

          <div className={campaignStyles.mainColumn}>
            <nav
              ref={trackRef}
              className={`${enterpriseStyles.heroTabBar} ${campaignStyles.campaignTabBar} ${campaignStyles.campaignTabBarAnimated}`.trim()}
              role="tablist"
              aria-label={t.sections.aria}
            >
              {indicator.ready ? (
                <div
                  className={campaignStyles.campaignTabIndicator}
                  style={{
                    transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                    width: indicator.width,
                    height: indicator.height,
                  }}
                  aria-hidden
                />
              ) : null}
              {sectionItems.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-current={active ? "page" : undefined}
                    className={`${enterpriseStyles.heroTab} ${campaignStyles.campaignTab} ${active ? `${enterpriseStyles.heroTabActive}${indicator.ready ? ` ${campaignStyles.campaignTabActive}` : ""}` : ""}`.trim()}
                    onClick={() => setActiveSection(item.id)}
                  >
                    <Icon
                      icon={item.icon}
                      className={`${enterpriseStyles.heroTabIcon} ${campaignStyles.campaignTabIcon}`.trim()}
                      aria-hidden
                    />
                    <span className={enterpriseStyles.heroTabLabel}>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div
              className={`${campaignStyles.sectionMain} ${mainContentEnter ? campaignStyles.sectionMainFadeIn : campaignStyles.sectionMainFadePending}`.trim()}
              key={activeSection}
            >
              {renderSection()}
            </div>
          </div>

          <aside
            className={`${enterpriseStyles.asideStack} ${enterpriseStyles.asidePanel} ${campaignStyles.asideStack}`.trim()}
            aria-label={t.actions.quick}
          >
            <div className={enterpriseStyles.rightSidebarContent}>
              <DetailActionBar
                className={enterpriseStyles.sidebarSection}
                ariaLabel={t.actions.quick}
                actions={[
                  canEdit && {
                    key: "edit",
                    animId: "edit",
                    icon: "mdi:pencil-outline",
                    label: actionBarCopy.edit || t.actions.edit,
                    title: actionBarCopy.editTitle || t.actions.edit,
                    onClick: () => setEditOpen(true),
                  },
                  {
                    key: "report",
                    animId: "export",
                    icon: "mdi:file-document-outline",
                    label: actionBarCopy.report || "Rapport",
                    title: actionBarCopy.reportTitle || t.actions.download,
                    onClick: openReport,
                  },
                ]}
                more={{
                  label: actionBarCopy.more || "Plus",
                  title: actionBarCopy.moreTitle || "Plus d'actions",
                  menuAria: actionBarCopy.menuAria,
                }}
                groups={[
                  {
                    key: "manage",
                    title: actionBarCopy.groupManage || "Gestion",
                    items: [
                      canEdit && {
                        key: "delete",
                        icon: "mdi:trash-can-outline",
                        label: actionBarCopy.delete || t.actions.delete,
                        hint: actionBarCopy.deleteHint,
                        tone: "danger",
                        onClick: () => setDeleteOpen(true),
                      },
                    ],
                  },
                ]}
              />
              <section
                className={`${enterpriseStyles.sidebarSection} ${styles.asideTicketsSection}`.trim()}
              >
                <div
                  className={`${enterpriseStyles.sidebarInfoHeader} ${styles.asideTicketsHeader}`.trim()}
                >
                  <span className={enterpriseStyles.sidebarInfoTitle}>
                    {t.overview.linkedTickets}
                    {tickets.length ? (
                      <span className={styles.tabBadge}>{tickets.length}</span>
                    ) : null}
                  </span>
                  {canEdit ? (
                    <button
                      type="button"
                      className={styles.asideLinkBtn}
                      onClick={() => setLinkOpen(true)}
                    >
                      <Icon icon="mdi:link-variant-plus" aria-hidden />
                      {t.tickets.link}
                    </button>
                  ) : null}
                </div>
                <div className={`${enterpriseStyles.sidebarBody} ${styles.asideTickets}`.trim()}>
                  {tickets.length === 0 ? (
                    <span className={styles.emptyText}>{t.tickets.empty}</span>
                  ) : (
                    tickets.map((ticket) => (
                      <div key={ticket.id} className={styles.asideTicketRow}>
                        <button
                          type="button"
                          className={styles.asideTicketBtn}
                          title={t.tickets.open}
                          onClick={() =>
                            onNavigate?.("TicketDetail", {
                              ticketId: ticket.id,
                              ticketNumber: ticket.ticket_number,
                              title: ticket.title,
                            })
                          }
                        >
                          <span className={styles.asideTicketNumber}>#{ticket.ticket_number}</span>
                          <span className={styles.asideTicketTitle}>{ticket.title}</span>
                          {ticket.role === "source" ? (
                            <Icon
                              icon="mdi:source-branch"
                              className={styles.asideTicketSource}
                              aria-label={t.tickets.roleSource}
                            />
                          ) : null}
                          <TicketStatusChip status={ticket.status} copy={copy} />
                        </button>
                        {canEdit ? (
                          <button
                            type="button"
                            className={styles.asideTicketDetach}
                            onClick={() => setPendingDetach(ticket)}
                            title={t.tickets.detach}
                            aria-label={t.tickets.detach}
                          >
                            <Icon icon="mdi:link-variant-off" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </aside>
        </div>
      </div>

      <ProjectFormModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        project={project}
        onSaved={applyProject}
      />
      <ProjectReportModal
        open={reportOpen}
        copy={copy}
        project={project}
        canPublish={canPublish}
        visibleToClient={publishVisible}
        onVisibleToClientChange={setPublishVisible}
        includeTime={includeTime}
        onIncludeTimeChange={setIncludeTime}
        downloading={downloading}
        publishing={publishing}
        onDownload={handleDownload}
        onPublish={handlePublish}
        onClose={() => setReportOpen(false)}
      />
      <ProjectLinkTicketModal
        open={linkOpen}
        project={project}
        linkedIds={linkedTicketIds}
        copy={copy}
        onClose={() => setLinkOpen(false)}
        onLinked={handleTicketsChange}
      />
      <ConfirmModal
        open={Boolean(pendingDetach)}
        title={t.tickets.detach}
        message={t.tickets.detachConfirm}
        confirmLabel={t.tickets.detach}
        icon="mdi:link-variant-off"
        loading={detaching}
        onClose={() => {
          if (!detaching) setPendingDetach(null);
        }}
        onConfirm={confirmDetach}
      />
      <ConfirmModal
        open={deleteOpen}
        variant="danger"
        title={t.deleteConfirm.title}
        message={formatProjects(t.deleteConfirm.message, { name: project.name })}
        confirmLabel={t.deleteConfirm.confirm}
        loading={deleting}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
}

function TicketStatusChip({ status, copy }) {
  return <span className={styles.roleChip}>{copy.ticketStatuses[status] || status}</span>;
}
