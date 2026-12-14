import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import {
  getPortalVaultDownloadUrl,
  getPortalVaultPreviewUrl,
} from "../../api/portal/clientPortalVault";
import { downloadVaultFileFromUrl } from "../../utils/clients/vaultFileDownload";
import portalLayout from "./ClientDashboard.module.css";
import pageStyles from "./ClientPortalPages.module.css";
import styles from "./ClientProjectsPage.module.css";
import MspPageHero from "../Misc/MspPageHero/MspPageHero";
import VaultDocumentPreviewModal from "../shared/VaultDocumentPreviewModal/VaultDocumentPreviewModal";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  ProjectProgress,
  ProjectStatusBadge,
  fetchPortalProject,
  formatProjectTasks,
} from "./ClientProjectsPage";

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

function formatStepDates(step, t, formatDate) {
  const start = step.start_at ? formatDate(step.start_at) : null;
  const end = step.end_at ? formatDate(step.end_at) : null;
  if (start && end) return interpolate(t.stepRange, { start, end });
  if (start) return interpolate(t.stepFrom, { date: start });
  if (end) return interpolate(t.stepUntil, { date: end });
  return null;
}

export default function ClientProjectDetailPage() {
  const { projectId } = useParams();
  const { activeClientId } = useOutletContext() || {};
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.projects;
  const [project, setProject] = useState(null);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchPortalProject(projectId)
      .then((data) => {
        if (cancelled) return;
        setProject(data.project);
        setFiles(data.files);
        setError(data.project ? null : Object.assign(new Error("Not found"), { status: 404 }));
      })
      .catch((err) => {
        if (cancelled) return;
        setProject(null);
        setFiles([]);
        setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, activeClientId]);

  const handleDownloadFile = useCallback(
    async (file) => {
      if (!file?.id) return;
      try {
        await downloadVaultFileFromUrl(getPortalVaultDownloadUrl(file.id), file.file_name, {
          mimeType: file.mime_type,
        });
      } catch {
        toast.error(t.downloadError);
      }
    },
    [t.downloadError],
  );

  const formatDate = copy.formatPortalDate;
  const steps = Array.isArray(project?.steps) ? project.steps : [];
  const notFound = error?.status === 404 || error?.status === 400;

  const backLink = (
    <div className={pageStyles.articleActions}>
      <Link to="/client/projects" className={pageStyles.articleBack}>
        <Icon icon="mdi:arrow-left" aria-hidden />
        {t.back}
      </Link>
    </div>
  );

  return (
    <div className={`${portalLayout.mainScrollFill} ${portalLayout.portalPage}`}>
      <div className={`${portalLayout.mainContent} ${portalLayout.portalShell}`}>
        <MspPageHero
          className={pageStyles.portalPageHero}
          eyebrow={t.eyebrow}
          title={project?.name || t.pageTitle}
          subtitle={
            loading
              ? t.loading
              : project?.updated_at
                ? interpolate(t.updatedAt, { date: formatDate(project.updated_at) })
                : undefined
          }
          icon="mdi:briefcase-variant-outline"
          actions={backLink}
        />

        {loading ? (
          <div className={portalLayout.loadingInline}>
            <span className={portalLayout.spinner} />
            <span>{t.loading}</span>
          </div>
        ) : !project ? (
          <section className={portalLayout.panel}>
            <div className={portalLayout.emptyState}>
              <Icon
                icon={notFound ? "mdi:briefcase-off-outline" : "mdi:alert-circle-outline"}
                className={portalLayout.emptyStateIcon}
                aria-hidden
              />
              <p className={portalLayout.emptyStateTitle}>
                {notFound ? t.notFoundTitle : t.loadError}
              </p>
              {notFound ? <p className={portalLayout.empty}>{t.notFoundHint}</p> : null}
              <Link to="/client/projects" className={styles.backLinkInline}>
                <Icon icon="mdi:arrow-left" aria-hidden />
                {t.back}
              </Link>
            </div>
          </section>
        ) : (
          <>
            <section className={portalLayout.panel}>
              <div className={portalLayout.panelHeader}>
                <span className={portalLayout.panelTitle}>
                  <Icon icon="mdi:chart-donut" aria-hidden />
                  {t.overviewTitle}
                </span>
              </div>
              <div className={styles.overviewGrid}>
                <ProjectProgress
                  value={project.global_progress}
                  status={project.status}
                  t={t}
                  large
                />
                <dl className={`${portalLayout.infoCardFacts} ${styles.overviewFacts}`}>
                  <div>
                    <dt>{t.status}</dt>
                    <dd>
                      <ProjectStatusBadge status={project.status} t={t} />
                    </dd>
                  </div>
                  <div>
                    <dt>{t.startDate}</dt>
                    <dd>{project.start_date ? formatDate(project.start_date) : t.notDefined}</dd>
                  </div>
                  <div>
                    <dt>{t.dueDate}</dt>
                    <dd>{project.end_date ? formatDate(project.end_date) : t.notDefined}</dd>
                  </div>
                  <div>
                    <dt>{t.projectLead}</dt>
                    <dd>{project.referent_name || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t.tasks}</dt>
                    <dd>{formatProjectTasks(t, project.steps_done, project.steps_total)}</dd>
                  </div>
                </dl>
              </div>
            </section>

            {project.description ? (
              <section className={portalLayout.panel}>
                <div className={portalLayout.panelHeader}>
                  <span className={portalLayout.panelTitle}>
                    <Icon icon="mdi:text-box-outline" aria-hidden />
                    {t.descriptionTitle}
                  </span>
                </div>
                <p className={styles.description}>{project.description}</p>
              </section>
            ) : null}

            <section className={portalLayout.panel}>
              <div className={portalLayout.panelHeader}>
                <span className={portalLayout.panelTitle}>
                  <Icon icon="mdi:format-list-checks" aria-hidden />
                  {t.actionPlanTitle}
                </span>
                {steps.length > 0 ? (
                  <span className={portalLayout.panelCount}>
                    {formatProjectTasks(t, project.steps_done, project.steps_total)}
                  </span>
                ) : null}
              </div>
              {steps.length === 0 ? (
                <p className={portalLayout.empty}>{t.noSteps}</p>
              ) : (
                <ol className={styles.timeline}>
                  {steps.map((step, index) => {
                    const done = Boolean(step.completed);
                    const dates = formatStepDates(step, t, formatDate);
                    return (
                      <li
                        key={step.id}
                        className={`${styles.timelineItem} ${done ? styles.timelineItemDone : ""}`.trim()}
                      >
                        <span className={styles.timelineMarker} aria-hidden>
                          {done ? <Icon icon="mdi:check" /> : index + 1}
                        </span>
                        <div className={styles.timelineBody}>
                          <div className={styles.timelineHead}>
                            <h3 className={styles.timelineName}>
                              {step.name || copy.common.noTitle}
                            </h3>
                            <span className={styles.timelineState}>
                              {done ? t.stepDone : t.stepTodo}
                            </span>
                          </div>
                          {dates || (done && step.completed_at) ? (
                            <p className={styles.timelineDates}>
                              {dates ? (
                                <span>
                                  <Icon icon="mdi:calendar-range" aria-hidden />
                                  {dates}
                                </span>
                              ) : null}
                              {done && step.completed_at ? (
                                <span>
                                  <Icon icon="mdi:check-circle-outline" aria-hidden />
                                  {interpolate(t.stepCompletedAt, {
                                    date: formatDate(step.completed_at),
                                  })}
                                </span>
                              ) : null}
                            </p>
                          ) : null}
                          {step.description ? (
                            <p className={styles.timelineDesc}>{step.description}</p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <section className={portalLayout.panel}>
              <div className={portalLayout.panelHeader}>
                <span className={portalLayout.panelTitle}>
                  <Icon icon="mdi:file-document-multiple-outline" aria-hidden />
                  {t.documentsTitle}
                </span>
                {files.length > 0 ? (
                  <span className={portalLayout.panelCount}>
                    {copy.formatDocumentCount(files.length)}
                  </span>
                ) : null}
              </div>
              {files.length === 0 ? (
                <p className={portalLayout.empty}>{t.noDocuments}</p>
              ) : (
                <div className={styles.docGrid}>
                  {files.map((file) => (
                    <ProjectFileCard
                      key={file.id}
                      file={file}
                      copy={copy}
                      onPreview={() => setPreviewFile(file)}
                      onDownload={() => handleDownloadFile(file)}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {previewFile ? (
        <VaultDocumentPreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          previewUrl={getPortalVaultPreviewUrl(previewFile.id)}
          downloadUrl={getPortalVaultDownloadUrl(previewFile.id)}
        />
      ) : null}
    </div>
  );
}

function ProjectFileCard({ file, copy, onPreview, onDownload }) {
  const t = copy.projects;
  const isImage = IMAGE_MIMES.has(file.mime_type);
  const isPdf = file.mime_type === "application/pdf";
  return (
    <article className={pageStyles.docCard}>
      <button
        type="button"
        className={pageStyles.docCardThumb}
        onClick={onPreview}
        title={t.preview}
        aria-label={`${t.preview} ${file.file_name || ""}`.trim()}
      >
        {isImage ? (
          <img src={getPortalVaultPreviewUrl(file.id)} alt="" loading="lazy" />
        ) : (
          <Icon
            icon={isPdf ? "mdi:file-pdf-box" : "mdi:file-document-outline"}
            className={`${pageStyles.docCardThumbIcon} ${isPdf ? pageStyles.docCardThumbPdf : ""}`}
            aria-hidden
          />
        )}
      </button>
      <div className={pageStyles.docCardBody}>
        <h3 className={pageStyles.docCardName} title={file.file_name}>
          {file.file_name}
        </h3>
        {file.category ? (
          <span className={pageStyles.categoryBadge}>
            {copy.getVaultCategoryLabel(file.category)}
          </span>
        ) : null}
        {file.description ? <p className={pageStyles.docCardDesc}>{file.description}</p> : null}
        <p className={pageStyles.docCardMeta}>
          {copy.formatPortalDate(file.created_at)} · {copy.formatSize(file.size_bytes)}
        </p>
      </div>
      <div className={pageStyles.docCardActions}>
        <button
          type="button"
          className={pageStyles.docCardActionBtn}
          onClick={onPreview}
          title={t.preview}
          aria-label={t.preview}
        >
          <Icon icon="mdi:eye-outline" aria-hidden />
        </button>
        <button
          type="button"
          className={pageStyles.docCardActionBtn}
          onClick={onDownload}
          title={t.download}
          aria-label={t.download}
        >
          <Icon icon="mdi:download-outline" aria-hidden />
        </button>
      </div>
    </article>
  );
}
