import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

import AdminSupervisionAlertRules from "../../AdminPage/supervision/AdminSupervisionAlertRules";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { UiKitButton } from "../../UiKit";
import styles from "./SupervisionMaintenanceModal.module.css";
import rulesStyles from "./SupervisionRulesModal.module.css";

/**
 * Règles d'alerte ouvertes par-dessus le centre de supervision : mêmes réglages et même
 * enregistrement que la page d'administration, sans quitter la file d'alertes.
 */
export default function SupervisionRulesModal({
  open,
  title,
  subtitle,
  closeLabel,
  onSaved,
  onClose,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className={formStyles.overlay} onClick={onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell} ${rulesStyles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervision-rules-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:bell-cog-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <h2 className={formStyles.title} id="supervision-rules-title">
                {title}
              </h2>
              {subtitle ? <p className={formStyles.subtitle}>{subtitle}</p> : null}
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            aria-label={closeLabel}
            icon="mdi:close"
          />
        </header>
        <div className={formStyles.bodySingle}>
          <div className={`${formStyles.content} ${styles.content} ${rulesStyles.content}`}>
            <AdminSupervisionAlertRules embedded onSaved={onSaved} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
