import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { getProjects } from "../../api/projects";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { useAuthContext } from "../../contexts/AuthContext";
import { usePermissions } from "../../contexts/PermissionsContext";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";
import { usePersistedUiState } from "../../utils/persistedUiState";
import PageSkeleton from "../Misc/Skeleton/PageSkeleton";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import { UiKitCrmListToolbar, UiKitEmptyState } from "../UiKit";
import { ActionButton } from "../shared/DetailActionBar/DetailActionBar";
import cyberStyles from "../CybersecurityPage/CybersecuritePage.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import ProjectFormModal from "./ProjectFormModal";
import ProjectsTable from "./ProjectsTable";
import styles from "./Projects.module.css";
import {
  formatProjects,
  getProjectsCopy,
  PROJECT_STATUS_META,
  PROJECT_STATUS_ORDER,
} from "./projectsI18n";
import {
  invalidateProjectsPageCache,
  readProjectsPageCache,
  writeProjectsPageCache,
} from "./projectsPageCache";
import {
  buildProjectNavigationData,
  clampProgress,
  formatHours,
  getProjectClientLabel,
  isProjectClosed,
  isProjectOverdue,
} from "./projectUtils";
import {
  collectProjectCategories,
  filterProjectsByAppearance,
  NO_CATEGORY,
  PROJECT_COLOR_KEYS,
  PROJECT_GROUP_MODES,
  projectCategory,
  projectColorKey,
} from "./projectAppearance";

const UI_SCOPE = "projects-list";
const isColorFilter = (value) =>
  value === "" || value === "none" || PROJECT_COLOR_KEYS.includes(value);
const isGroupMode = (value) => PROJECT_GROUP_MODES.includes(value);
const isString = (value) => typeof value === "string";

export function buildProjectKpis(projects, copy) {
  const open = projects.filter((project) => !isProjectClosed(project));
  const active = open.filter((project) => project.status === "en_cours").length;
  const overdue = open.filter((project) => isProjectOverdue(project)).length;
  const avg = open.length
    ? Math.round(open.reduce((sum, p) => sum + clampProgress(p.global_progress), 0) / open.length)
    : 0;
  const spent = open.reduce((sum, p) => sum + (Number(p.spent_hours) || 0), 0);
  const budget = open.reduce((sum, p) => sum + (Number(p.budget_hours) || 0), 0);
  const t = copy.list.kpis;
  return [
    { key: "active", icon: "mdi:progress-clock", label: t.active, value: String(active) },
    {
      key: "overdue",
      icon: "mdi:alert-circle-outline",
      label: t.overdue,
      value: String(overdue),
      warn: overdue > 0,
    },
    { key: "progress", icon: "mdi:chart-donut", label: t.progress, value: `${avg}%` },
    {
      key: "hours",
      icon: "mdi:timer-outline",
      label: t.hours,
      value:
        budget > 0
          ? formatProjects(t.hoursValue, { spent: formatHours(spent), budget: formatHours(budget) })
          : formatProjects(t.hoursNoBudget, { spent: formatHours(spent) }),
      warn: budget > 0 && spent > budget,
    },
  ];
}

export function ProjectKpiRow({ kpis }) {
  return (
    <div className={styles.kpiRow} role="list">
      {kpis.map((kpi) => (
        <div
          key={kpi.key}
          role="listitem"
          className={`${styles.kpiCard} ${kpi.warn ? styles.kpiCardWarn : ""}`.trim()}
        >
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon={kpi.icon} />
          </span>
          <span className={styles.kpiText}>
            <strong className={styles.kpiValue}>{kpi.value}</strong>
            <span className={styles.kpiLabel}>{kpi.label}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export default function ProjectsPage({ onNavigate, pageParams }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getProjectsCopy(locale), [locale]);
  const t = copy.list;
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();
  const { user: currentUser } = useAuthContext();
  const { can } = usePermissions();
  const canEdit = can("projects.edit");

  const [projects, setProjects] = useState(() => readProjectsPageCache() || []);
  const [loading, setLoading] = useState(() => !readProjectsPageCache());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const uiUserId = currentUser?.id ? String(currentUser.id) : "";
  const [colorFilter, setColorFilter] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "color",
    "",
    isColorFilter,
  );
  const [categoryFilter, setCategoryFilter] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "category",
    "",
    isString,
  );
  const [groupBy, setGroupBy] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "groupBy",
    "none",
    isGroupMode,
  );
  const [formOpen, setFormOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const controllerRef = useRef(null);
  const mountedRef = useRef(true);
  const lastRefreshRef = useRef(null);

  const load = useCallback(
    async ({ soft = false } = {}) => {
      controllerRef.current?.abort();
      const controller = createTrackedAbortController();
      controllerRef.current = controller;
      if (!soft) setLoading(true);
      try {
        const data = await getProjects({}, { signal: controller.signal });
        writeProjectsPageCache(data);
        if (mountedRef.current) setProjects(data);
      } catch (error) {
        if (error?.name === "AbortError") return;
        invalidateProjectsPageCache();
        if (mountedRef.current) toast.error(error?.message || t.loadError);
      } finally {
        if (mountedRef.current && controllerRef.current === controller) setLoading(false);
      }
    },
    [t.loadError],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (isCommunity) {
      if (editionLoaded) setPromoOpen(true);
      setLoading(false);
    } else if (editionLoaded) {
      void load({ soft: Boolean(readProjectsPageCache()) });
    }
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [editionLoaded, isCommunity, load]);

  useEffect(() => {
    if (isCommunity) return;
    const token = pageParams?.refresh;
    if (token == null || token === lastRefreshRef.current) return;
    lastRefreshRef.current = token;
    invalidateProjectsPageCache();
    void load({ soft: true });
  }, [isCommunity, load, pageParams?.refresh]);

  const currentUserId = currentUser?.id ? String(currentUser.id) : "";
  const categories = useMemo(() => collectProjectCategories(projects, locale), [projects, locale]);
  const usedColors = useMemo(() => {
    const used = new Set(projects.map(projectColorKey).filter(Boolean));
    return PROJECT_COLOR_KEYS.filter((color) => used.has(color));
  }, [projects]);
  const hasUncolored = projects.some((project) => !projectColorKey(project));
  const hasUncategorized = projects.some((project) => !projectCategory(project));

  // A stored category that no project carries any more is dropped.
  const activeCategory =
    categoryFilter === NO_CATEGORY ||
    categories.some((entry) => entry.name.toLowerCase() === categoryFilter.toLowerCase())
      ? categoryFilter
      : "";
  const activeColor = colorFilter === "none" || usedColors.includes(colorFilter) ? colorFilter : "";

  const scopedProjects = useMemo(() => {
    const mine =
      mineOnly && currentUserId
        ? projects.filter((project) => String(project.referent_id || "") === currentUserId)
        : projects;
    return filterProjectsByAppearance(mine, { color: activeColor, category: activeCategory });
  }, [projects, mineOnly, currentUserId, activeColor, activeCategory]);

  const statusCounts = useMemo(() => {
    const counts = Object.fromEntries(PROJECT_STATUS_ORDER.map((status) => [status, 0]));
    scopedProjects.forEach((project) => {
      if (counts[project.status] != null) counts[project.status] += 1;
    });
    return counts;
  }, [scopedProjects]);

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    return scopedProjects.filter((project) => {
      if (statusFilter !== "all" && project.status !== statusFilter) return false;
      if (!query) return true;
      return [project.name, getProjectClientLabel(project), project.referent_name, project.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [scopedProjects, search, statusFilter]);

  const kpis = useMemo(() => buildProjectKpis(scopedProjects, copy), [scopedProjects, copy]);

  const openProject = (project, options = {}) => {
    if (!onNavigate || !project) return;
    onNavigate("ProjectDetail", buildProjectNavigationData(project), options);
  };

  const openCreate = () => {
    if (isCommunity) {
      setPromoOpen(true);
      return;
    }
    setFormOpen(true);
  };

  if (isCommunity && editionLoaded) {
    return (
      <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
        <ProFeaturePromoModal
          open={promoOpen}
          featureKey="projects"
          onClose={() => setPromoOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={cyberStyles.mspLayout}>
        <div className={cyberStyles.mspMain}>
          <main
            className={`${cyberStyles.mspContent} ${cyberStyles.mspContentList} ${layout.contentNoHero}`}
          >
            <h1 className={layout.srOnly}>{copy.title}</h1>
            <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull}`}>
              <div
                className={`${cyberStyles.tabContent} ${styles.pageStack}`}
                data-guide="projects-dashboard"
              >
                {loading && projects.length === 0 ? (
                  <PageSkeleton variant="list" rows={8} label={t.loading} />
                ) : (
                  <>
                    <ProjectKpiRow kpis={kpis} />
                    <div className={layout.listBody}>
                      <div className={layout.listArea}>
                        <div className={layout.panelCard}>
                          <UiKitCrmListToolbar
                            searchValue={search}
                            onSearchChange={setSearch}
                            onSearchClear={() => setSearch("")}
                            searchPlaceholder={t.searchPlaceholder}
                            searchAriaLabel={t.searchPlaceholder}
                            clearSearchLabel={t.clearSearch}
                            filters={[
                              currentUserId ? (
                                <button
                                  key="mine"
                                  type="button"
                                  className={`${layout.statusChip} ${mineOnly ? layout.statusChipActive : ""}`}
                                  onClick={() => setMineOnly((value) => !value)}
                                  aria-pressed={mineOnly}
                                >
                                  <span
                                    className={`${layout.statusChipIcon} ${layout.kpiIcon_violet}`}
                                  >
                                    <Icon icon="mdi:account-star-outline" />
                                  </span>
                                  <span className={layout.statusChipLabel}>{t.mine}</span>
                                </button>
                              ) : null,
                              ...PROJECT_STATUS_ORDER.map((status) => {
                                const count = statusCounts[status] || 0;
                                const active = statusFilter === status;
                                const meta = PROJECT_STATUS_META[status];
                                return (
                                  <button
                                    key={status}
                                    type="button"
                                    className={`${layout.statusChip} ${active ? layout.statusChipActive : ""} ${count === 0 ? layout.statusChipDisabled : ""}`}
                                    onClick={() => setStatusFilter(active ? "all" : status)}
                                    disabled={count === 0 && !active}
                                  >
                                    <span
                                      className={`${layout.statusChipIcon} ${layout[`kpiIcon_${meta.tone}`]}`}
                                    >
                                      <Icon icon={meta.icon} />
                                    </span>
                                    <span className={layout.statusChipLabel}>
                                      {copy.statuses[status]}
                                    </span>
                                    <span className={layout.statusChipCount}>{count}</span>
                                  </button>
                                );
                              }),
                              usedColors.length ? (
                                <div
                                  key="colors"
                                  className={styles.colorFilter}
                                  role="group"
                                  aria-label={t.colorFilterAria}
                                >
                                  {usedColors.map((color) => {
                                    const active = activeColor === color;
                                    return (
                                      <button
                                        key={color}
                                        type="button"
                                        aria-pressed={active}
                                        className={`${styles.colorFilterSwatch} ${styles[`projectTone_${color}`]} ${active ? styles.colorFilterSwatchOn : ""}`.trim()}
                                        title={copy.colors[color]}
                                        aria-label={copy.colors[color]}
                                        onClick={() => setColorFilter(active ? "" : color)}
                                      />
                                    );
                                  })}
                                  {hasUncolored ? (
                                    <button
                                      type="button"
                                      aria-pressed={activeColor === "none"}
                                      className={`${styles.colorFilterSwatch} ${styles.colorFilterSwatchNone} ${activeColor === "none" ? styles.colorFilterSwatchOn : ""}`.trim()}
                                      title={t.colorNone}
                                      aria-label={t.colorNone}
                                      onClick={() =>
                                        setColorFilter(activeColor === "none" ? "" : "none")
                                      }
                                    />
                                  ) : null}
                                </div>
                              ) : null,
                              categories.length ? (
                                <select
                                  key="category"
                                  className={`${styles.listSelect} ${activeCategory ? styles.listSelectOn : ""}`.trim()}
                                  value={activeCategory}
                                  aria-label={t.category}
                                  onChange={(event) => setCategoryFilter(event.target.value)}
                                >
                                  <option value="">{t.categoryAll}</option>
                                  {categories.map((entry) => (
                                    <option key={entry.name} value={entry.name}>
                                      {entry.name} ({entry.count})
                                    </option>
                                  ))}
                                  {hasUncategorized ? (
                                    <option value={NO_CATEGORY}>{t.categoryNone}</option>
                                  ) : null}
                                </select>
                              ) : null,
                              <label key="group" className={styles.groupSelectWrap}>
                                <Icon icon="mdi:format-list-group" aria-hidden />
                                <select
                                  className={`${styles.listSelect} ${groupBy !== "none" ? styles.listSelectOn : ""}`.trim()}
                                  value={groupBy}
                                  aria-label={t.groupBy}
                                  onChange={(event) => setGroupBy(event.target.value)}
                                >
                                  {PROJECT_GROUP_MODES.map((mode) => (
                                    <option key={mode} value={mode}>
                                      {t.groupModes[mode]}
                                    </option>
                                  ))}
                                </select>
                              </label>,
                            ].filter(Boolean)}
                            createAction={
                              canEdit
                                ? {
                                    label: t.newProject,
                                    ariaLabel: t.newProject,
                                    onClick: openCreate,
                                    icon: "mdi:plus",
                                  }
                                : null
                            }
                          />
                          {filteredProjects.length === 0 ? (
                            <div className={layout.emptyStateInCard}>
                              <UiKitEmptyState
                                bare
                                icon="mdi:briefcase-variant-outline"
                                title={projects.length === 0 ? t.emptyTitle : t.noResultsTitle}
                                text={projects.length === 0 ? t.emptyText : t.noResultsText}
                              />
                              {projects.length === 0 && canEdit ? (
                                <ActionButton
                                  tone="primary"
                                  icon="mdi:plus"
                                  label={t.newProject}
                                  onClick={openCreate}
                                />
                              ) : null}
                            </div>
                          ) : (
                            <ProjectsTable
                              rows={filteredProjects}
                              copy={copy}
                              locale={locale}
                              onOpen={openProject}
                              groupBy={groupBy}
                              resetKey={`${search}|${statusFilter}|${mineOnly}|${activeColor}|${activeCategory}`}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>

      <ProjectFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialValues={pageParams?.clientId ? { client_id: pageParams.clientId } : null}
        onSaved={(project) => {
          invalidateProjectsPageCache();
          void load({ soft: true });
          if (project?.id) openProject(project);
        }}
      />

      <ProFeaturePromoModal
        open={promoOpen}
        featureKey="projects"
        onClose={() => setPromoOpen(false)}
      />
    </div>
  );
}
