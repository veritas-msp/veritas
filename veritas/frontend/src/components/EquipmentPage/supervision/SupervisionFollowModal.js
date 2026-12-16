import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

import { interpolate } from "../../../i18n/translate";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { UiKitButton } from "../../UiKit";
import SupervisionInterventionSection from "./SupervisionInterventionSection";
import styles from "./SupervisionMaintenanceModal.module.css";
import followStyles from "./SupervisionFollowModal.module.css";

/**
 * Fenêtre « Suivi » d'une alerte : c'est ici, et pas dans l'alerte, que l'on note ce que
 * l'on a constaté ou fait (avec le temps passé).
 */
export default function SupervisionFollowModal({
  follow,
  copy,
  localeTag,
  currentUserId,
  refreshKey = 0,
  /** Droit « voir » seulement : on lit le suivi sans rien y changer. */
  readOnly = false,
  /** Où ouvrir la fenêtre : le calque plein écran du mode TV, sinon la page. */
  container = null,
  /** Écran tactile (mode TV) : pas de clavier virtuel qui surgit à l’ouverture. */
  touch = false,
  onChanged,
  /** « Créer un ticket » depuis le suivi (support, prestation ou projet). */
  onCreateTicket,
  onClose,
}) {
  useEffect(() => {
    if (!follow) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [follow, onClose]);

  if (!follow?.interventionId) return null;
  const w = copy.intervention || {};
  const where = [follow.deviceName, follow.clientName].filter(Boolean).join(" · ");

  return createPortal(
    <div className={formStyles.overlay} onClick={onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell} ${followStyles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervision-follow-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:clipboard-text-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>
                {interpolate(w.title || "#{number}", {
                  number: String(follow.number ?? ""),
                })}
              </p>
              <h2 className={formStyles.title} id="supervision-follow-title">
                {follow.title}
              </h2>
              {where ? <p className={formStyles.subtitle}>{where}</p> : null}
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            aria-label={w.closeWindow || "Fermer"}
            icon="mdi:close"
          />
        </header>
        <div className={formStyles.bodySingle}>
          <div className={`${formStyles.content} ${styles.content} ${followStyles.content}`}>
            <SupervisionInterventionSection
              interventionId={follow.interventionId}
              copy={copy}
              localeTag={localeTag}
              currentUserId={currentUserId}
              refreshKey={refreshKey}
              autoFocusNote={!readOnly && !touch}
              readOnly={readOnly}
              columns
              onChanged={onChanged}
              onCreateTicket={readOnly ? undefined : onCreateTicket}
            />
          </div>
        </div>
      </div>
    </div>,
    container || document.body,
  );
}
