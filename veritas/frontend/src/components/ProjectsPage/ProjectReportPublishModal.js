import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import ReportSaveVisibilitySwitch from "../shared/ReportSaveVisibilitySwitch";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import publishStyles from "../CybersecuritePage/CampaignReportPublishModal.module.css";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import styles from "./Projects.module.css";

export default function ProjectReportPublishModal({
  open,
  copy,
  project,
  visibleToClient,
  onVisibleToClientChange,
  includeTime,
  onIncludeTimeChange,
  publishing = false,
  onClose,
  onConfirm,
}) {
  if (!open) return null;
  const t = copy.detail.publish;
  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !publishing) onClose?.();
      }}
    >
      <div
        className={`${formStyles.shell} ${publishStyles.shell}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-report-publish-title"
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
              <h2 className={formStyles.title} id="project-report-publish-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>{t.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={publishing}
            aria-label={t.cancel}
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
          <p className={publishStyles.note}>
            <Icon icon="mdi:safe-square-outline" className={publishStyles.noteIcon} aria-hidden />
            <span>{t.vaultNote}</span>
          </p>
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={includeTime}
              onChange={(event) => onIncludeTimeChange(event.target.checked)}
              disabled={publishing}
            />
            <span>{copy.detail.documents.includeTime}</span>
          </label>
          <ReportSaveVisibilitySwitch
            visibleToClient={visibleToClient}
            onChange={onVisibleToClientChange}
            disabled={publishing}
          />
          {visibleToClient && project?.visible_to_client === false ? (
            <p className={publishStyles.note}>
              <Icon icon="mdi:eye-off-outline" className={publishStyles.noteIcon} aria-hidden />
              <span>{t.portalHidden}</span>
            </p>
          ) : null}
        </div>

        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint}>{t.footerHint}</span>
          <div className={formStyles.footerActions}>
            <button
              type="button"
              className={formStyles.ghostBtn}
              onClick={onClose}
              disabled={publishing}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className={formStyles.primaryBtn}
              onClick={onConfirm}
              disabled={publishing}
            >
              {publishing ? t.publishing : t.confirm}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
