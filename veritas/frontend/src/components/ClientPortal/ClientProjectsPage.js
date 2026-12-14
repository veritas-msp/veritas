import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Icon } from "@iconify/react";
import API_BASE_URL from "../../config";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import portalLayout from "./ClientDashboard.module.css";
import pageStyles from "./ClientPortalPages.module.css";
import styles from "./ClientProjectsPage.module.css";
import MspPageHero from "../Misc/MspPageHero/MspPageHero";
import { getClientPortalCopy } from "./clientPortalI18n";

const PROJECTS_URL = `${API_BASE_URL}/client-portal/projects`;

async function handleJsonResponse(response, fallbackMessage) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error || fallbackMessage);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function fetchPortalProjects() {
  const response = await fetch(PROJECTS_URL, { credentials: "include" });
  const data = await handleJsonResponse(response, "Error fetching projects.");
  return Array.isArray(data?.projects) ? data.projects : [];
}

export async function fetchPortalProject(projectId) {
  const response = await fetch(`${PROJECTS_URL}/${encodeURIComponent(projectId)}`, {
    credentials: "include",
  });
  const data = await handleJsonResponse(response, "Error fetching project.");
  return {
    project: data?.project || null,
    files: Array.isArray(data?.files) ? data.files : [],
  };
}

export function clampProgress(value) {
  const pct = Math.round(Number(value) || 0);
  return Math.min(100, Math.max(0, pct));
}

export function formatProjectTasks(t, done, total) {
  const totalCount = Number(total) || 0;
  if (totalCount === 0) return t.noTasks;
  return interpolate(totalCount === 1 ? t.tasksCountOne : t.tasksCountMany, {
    done: String(Number(done) || 0),
    total: String(totalCount),
  });
}

export function ProjectStatusBadge({ status, t }) {
  const label = t.statusLabels?.[status] || status || "—";
  return (
    <span className={`${styles.statusBadge} ${styles[`status_${status}`] || ""}`.trim()}>
      {label}
    </span>
  );
}

export function ProjectProgress({ value, status, t, large = false }) {
  const pct = clampProgress(value);
  const done = status === "termine" || pct >= 100;
  return (
    <div className={`${styles.progress} ${large ? styles.progressLarge : ""}`.trim()}>
      <div className={styles.progressHead}>
        <span>{t.progress}</span>
        <span className={styles.progressPct}>
          {interpolate(t.percentValue, { pct: String(pct) })}
        </span>
      </div>
      <div
        className={styles.progressTrack}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={interpolate(t.progressAria, { pct: String(pct) })}
      >
        <div
          className={`${styles.progressFill} ${done ? styles.progressFillDone : ""}`.trim()}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function ClientProjectsPage() {
  const { activeClientId } = useOutletContext() || {};
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.projects;
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPortalProjects()
      .then((rows) => {
        if (cancelled) return;
        setProjects(rows);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setProjects([]);
        setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeClientId]);

  const countLabel = interpolate(projects.length === 1 ? t.countOne : t.countMany, {
    count: String(projects.length),
  });

  return (
    <div className={`${portalLayout.mainScrollFill} ${portalLayout.portalPage}`}>
      <div className={`${portalLayout.mainContent} ${portalLayout.portalShell}`}>
        <MspPageHero
          className={pageStyles.portalPageHero}
          eyebrow={t.eyebrow}
          title={t.pageTitle}
          subtitle={loading ? t.loading : error ? undefined : countLabel}
          icon="mdi:briefcase-variant-outline"
        />

        {loading ? (
          <div className={portalLayout.loadingInline}>
            <span className={portalLayout.spinner} />
            <span>{t.loading}</span>
          </div>
        ) : error ? (
          <section className={portalLayout.panel}>
            <div className={portalLayout.emptyState}>
              <Icon
                icon="mdi:alert-circle-outline"
                className={portalLayout.emptyStateIcon}
                aria-hidden
              />
              <p className={portalLayout.emptyStateTitle}>{t.loadError}</p>
            </div>
          </section>
        ) : projects.length === 0 ? (
          <section className={portalLayout.panel}>
            <div className={portalLayout.emptyState}>
              <Icon
                icon="mdi:briefcase-variant-outline"
                className={portalLayout.emptyStateIcon}
                aria-hidden
              />
              <p className={portalLayout.emptyStateTitle}>{t.emptyTitle}</p>
              <p className={portalLayout.empty}>{t.emptyHint}</p>
            </div>
          </section>
        ) : (
          <div className={styles.projectGrid}>
            {projects.map((project) => (
              <Link
                key={project.id}
                to={`/client/projects/${project.id}`}
                className={styles.projectCard}
                aria-label={interpolate(t.openProjectAria, { name: project.name || "" })}
              >
                <div className={styles.projectCardHead}>
                  <h2 className={styles.projectCardName}>{project.name || copy.common.noTitle}</h2>
                  <ProjectStatusBadge status={project.status} t={t} />
                </div>
                {project.description ? (
                  <p className={styles.projectCardDesc}>{project.description}</p>
                ) : null}
                <ProjectProgress value={project.global_progress} status={project.status} t={t} />
                <ul className={styles.projectCardMeta}>
                  <li className={styles.projectCardMetaItem}>
                    <Icon icon="mdi:format-list-checks" aria-hidden />
                    {formatProjectTasks(t, project.steps_done, project.steps_total)}
                  </li>
                  <li className={styles.projectCardMetaItem}>
                    <Icon icon="mdi:calendar-end" aria-hidden />
                    {interpolate(t.dueDateValue, {
                      date: project.end_date
                        ? copy.formatPortalDate(project.end_date)
                        : t.notDefined,
                    })}
                  </li>
                  {project.referent_name ? (
                    <li className={styles.projectCardMetaItem}>
                      <Icon icon="mdi:account-tie-outline" aria-hidden />
                      {interpolate(t.projectLeadValue, { name: project.referent_name })}
                    </li>
                  ) : null}
                </ul>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
