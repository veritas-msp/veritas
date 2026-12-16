import { Icon } from "@iconify/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { UiKitButton } from "../../UiKit";
import { TICKET_TARGETS } from "./supervisionTicketPrefill";
import styles from "./SupervisionCreateTicketModal.module.css";

const COPY = {
  fr: {
    eyebrow: "Supervision",
    title: "Créer un ticket",
    hint: "Choisissez la suite à donner. Le ticket reprend l’entreprise, le périphérique et le détail de l’alerte, puis l’alerte y est reliée.",
    hintMany:
      "Choisissez la suite à donner. Le ticket reprend l’entreprise, le périphérique et le détail des alertes, puis les {count} alertes du suivi y sont reliées.",
    targets: {
      support: {
        label: "Ticket de support",
        hint: "Incident ou demande, traité par le support",
      },
      prestation: {
        label: "Ticket de prestation",
        hint: "Intervention à planifier, installation ou devis",
      },
      project: {
        label: "Projet",
        hint: "Chantier en plusieurs étapes, avec son suivi du temps",
      },
    },
    cancel: "Annuler",
  },
  en: {
    eyebrow: "Monitoring",
    title: "Create a ticket",
    hint: "Choose what comes next. The ticket takes the company, the device and the alert details, then the alert is linked to it.",
    hintMany:
      "Choose what comes next. The ticket takes the company, the device and the alert details, then the follow-up’s {count} alerts are linked to it.",
    targets: {
      support: {
        label: "Support ticket",
        hint: "Incident or request, handled by support",
      },
      prestation: {
        label: "Service ticket",
        hint: "Work to schedule, installation or quote",
      },
      project: {
        label: "Project",
        hint: "Multi-step work, with its own time tracking",
      },
    },
    cancel: "Cancel",
  },
};

/** Mêmes icônes que les entrées Support, Prestation et Projets du menu latéral. */
const TARGET_ICONS = {
  support: "lucide:message-square",
  prestation: "lucide:briefcase-business",
  project: "lucide:square-pen",
};

/**
 * « Créer un ticket » depuis une alerte ou un suivi : trois blocs, support, prestation ou
 * projet. Le choix ouvre le formulaire correspondant, prérempli avec l'alerte.
 */
export default function SupervisionCreateTicketModal({
  open,
  subtitle = "",
  alertCount = 1,
  /** Blocs proposés (ceux auxquels l'utilisateur a accès), dans l'ordre de TICKET_TARGETS. */
  targets = TICKET_TARGETS,
  container = null,
  onChoose,
  onClose,
}) {
  const locale = useAppLocale();
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const shown = TICKET_TARGETS.filter((target) => targets.includes(target));
  return createPortal(
    <div className={formStyles.overlay} onClick={onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${formStyles.shellCompact} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervision-create-ticket-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:ticket-outline" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow}</p>
              <h2 className={formStyles.title} id="supervision-create-ticket-title">
                {t.title}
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
            aria-label={t.cancel}
            icon="mdi:close"
          />
        </header>
        <div className={styles.body}>
          <p className={styles.hint}>
            {alertCount > 1 ? t.hintMany.replace("{count}", String(alertCount)) : t.hint}
          </p>
          <div className={styles.targets}>
            {shown.map((target) => (
              <button
                key={target}
                type="button"
                className={`${styles.target} ${styles[target] || ""}`}
                onClick={() => onChoose?.(target)}
              >
                <span className={styles.targetIcon} aria-hidden>
                  <Icon icon={TARGET_ICONS[target]} />
                </span>
                <span className={styles.targetLabel}>{t.targets[target].label}</span>
                <span className={styles.targetHint}>{t.targets[target].hint}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    container || document.getElementById("modal-root") || document.body,
  );
}
