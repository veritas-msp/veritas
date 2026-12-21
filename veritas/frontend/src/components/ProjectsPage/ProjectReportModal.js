import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import ReportSaveVisibilitySwitch from "../shared/ReportSaveVisibilitySwitch";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import publishStyles from "./ProjectPublishModal.module.css";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import styles from "./Projects.module.css";

/**
 * The « Rapport » action of a project: choose whether time and budget are included, then
 * download the PDF or publish it to the project folder of the vault (optionally on the portal).
 */
export default function ProjectReportModal({
  open,
  copy,
  project,
  canPublish = false,
  visibleToClient,
  onVisibleToClientChange,
  includeTime,
  onIncludeTimeChange,
  downloading = false,
  publishing = false,
  onDownload,
  onPublish,
  onClose,
}) {
  const busy = downloading || publishing;

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;
  const t = copy.detail.publish;
  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        className={`${formStyles.shell} ${publishStyles.shell}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-report-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:file-document-outline" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow}</p>
              <h2 className={formStyles.title} id="project-report-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>{t.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={t.close}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={publishStyles.body}>
          <div className={publishStyles.summaryCard}>
            <div className={publishStyles.summaryIcon} aria-hidden>
              <Icon icon="mdi:file-pdf-box" />
            </div>
            <div className={publishStyles.summaryCopy}>
              <p className={publishStyles.summaryEyebrow}>{t.documentLabel}</p>
              <p className={publishStyles.summaryClient}>{project?.client_name || ""}</p>
              <p className={publishStyles.summaryName}>{project?.name || ""}</p>
            </div>
          </div>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={includeTime}
              onChange={(event) => onIncludeTimeChange(event.target.checked)}
              disabled={busy}
            />
            <span>{copy.detail.documents.includeTime}</span>
          </label>
          {canPublish ? (
            <div className={styles.reportPublishBlock}>
              <p className={styles.blockLabel}>{t.publishSection}</p>
              <p className={publishStyles.note}>
                <Icon
                  icon="mdi:safe-square-outline"
                  className={publishStyles.noteIcon}
                  aria-hidden
                />
                <span>{t.vaultNote}</span>
              </p>
              <ReportSaveVisibilitySwitch
                visibleToClient={visibleToClient}
                onChange={onVisibleToClientChange}
                disabled={busy}
              />
              {visibleToClient && project?.visible_to_client === false ? (
                <p className={publishStyles.note}>
                  <Icon icon="mdi:eye-off-outline" className={publishStyles.noteIcon} aria-hidden />
                  <span>{t.portalHidden}</span>
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint} />
          <div className={formStyles.footerActions}>
            <button type="button" className={formStyles.ghostBtn} onClick={onClose} disabled={busy}>
              {t.close}
            </button>
            <button
              type="button"
              className={canPublish ? formStyles.ghostBtn : formStyles.primaryBtn}
              onClick={onDownload}
              disabled={busy}
            >
              <Icon icon={downloading ? "mdi:loading" : "mdi:download"} aria-hidden />
              {downloading ? t.downloading : t.download}
            </button>
            {canPublish ? (
              <button
                type="button"
                className={formStyles.primaryBtn}
                onClick={onPublish}
                disabled={busy}
              >
                <Icon icon="mdi:folder-upload-outline" aria-hidden />
                {publishing ? t.publishing : t.confirm}
              </button>
            ) : null}
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
