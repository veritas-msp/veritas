import { useCallback, useEffect, useRef, useState } from "react";
import { getProjects } from "../../api/projects";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { usePermissions } from "../../contexts/PermissionsContext";
import { UiKitEmptyState } from "../UiKit";
import { ActionButton } from "../shared/DetailActionBar/DetailActionBar";
import ProjectFormModal from "./ProjectFormModal";
import ProjectsTable from "./ProjectsTable";
import styles from "./Projects.module.css";
import { getProjectsCopy } from "./projectsI18n";
import { invalidateProjectsPageCache } from "./projectsPageCache";
import { buildProjectNavigationData } from "./projectUtils";

/**
 * Onglet « Projets » de la fiche entreprise : liste des projets du client et création
 * d'un projet déjà rattaché à l'entreprise. Le verrou Pro est posé par la fiche entreprise.
 */
export default function EnterpriseProjectsPanel({
  clientId,
  clientName,
  onNavigate,
  active = true,
}) {
  const locale = useAppLocale();
  const copy = getProjectsCopy(locale);
  const t = copy.enterpriseTab;
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();
  const { can } = usePermissions();
  const canEdit = can("projects.edit");
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const controllerRef = useRef(null);
  const loadedForRef = useRef(null);

  const load = useCallback(async () => {
    if (!clientId) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const data = await getProjects({ clientId }, { signal: controller.signal });
      if (controllerRef.current !== controller) return;
      setProjects(Array.isArray(data) ? data : []);
    } catch (error) {
      if (error?.name === "AbortError") return;
      setLoadError(error?.message || t.loadError);
    } finally {
      if (controllerRef.current === controller) setLoading(false);
    }
  }, [clientId, t.loadError]);

  useEffect(() => {
    if (!editionLoaded || isCommunity || !active || !clientId) return;
    const key = String(clientId);
    if (loadedForRef.current === key) return;
    loadedForRef.current = key;
    void load();
  }, [active, clientId, editionLoaded, isCommunity, load]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const openProject = (project, options = {}) => {
    if (!onNavigate || !project) return;
    onNavigate(
      "ProjectDetail",
      buildProjectNavigationData({ ...project, client_name: project.client_name || clientName }),
      options,
    );
  };

  return (
    <div className={styles.enterpriseTab}>
      <div className={styles.enterpriseTabHead}>
        <p className={styles.sectionHint}>{t.hint}</p>
        {canEdit && !isCommunity ? (
          <ActionButton
            tone="primary"
            icon="mdi:plus"
            label={t.newProject}
            onClick={() => setFormOpen(true)}
          />
        ) : null}
      </div>

      {loading && projects.length === 0 ? (
        <p className={styles.emptyText}>{copy.list.loading}</p>
      ) : loadError ? (
        <UiKitEmptyState
          bare
          icon="mdi:alert-circle-outline"
          title={t.loadError}
          text={loadError}
        />
      ) : projects.length === 0 ? (
        <UiKitEmptyState bare icon="mdi:briefcase-variant-outline" title={t.empty} />
      ) : (
        <ProjectsTable
          rows={projects}
          copy={copy}
          locale={locale}
          onOpen={openProject}
          hideClient
          resetKey={String(clientId || "")}
        />
      )}

      <ProjectFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        initialValues={{ client_id: clientId, client_name: clientName || "" }}
        lockClient
        onSaved={(project) => {
          invalidateProjectsPageCache();
          loadedForRef.current = null;
          void load();
          if (project?.id) openProject(project);
        }}
      />
    </div>
  );
}
