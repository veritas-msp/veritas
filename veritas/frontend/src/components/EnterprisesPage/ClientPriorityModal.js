import { Icon } from "@iconify/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { UiKitButton, uiKitLayoutsStyles as kit } from "../UiKit";
import formStyles from "./EnterpriseFormModal.module.css";
import styles from "./ClientPriorityModal.module.css";

const REASON_MAX = 120;
const INSTRUCTIONS_MAX = 1000;

function isoDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Période de priorité d'une entreprise (ex. vendanges) : du … au …, un motif court et la
 * consigne que l'équipe verra sur chaque alerte du client.
 */
export default function ClientPriorityModal({
  open,
  copy = {},
  priority = null,
  busy = false,
  onSave,
  onClear,
  onClose,
}) {
  const t = copy;
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [instructions, setInstructions] = useState("");

  // À l'ouverture : la période en place, sinon aujourd'hui → dans deux semaines.
  useEffect(() => {
    if (!open) return;
    setStartsOn(priority?.startsOn || isoDay(0));
    setEndsOn(priority?.endsOn || isoDay(14));
    setReason(priority?.reason || "");
    setInstructions(priority?.instructions || "");
  }, [open, priority]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const endBeforeStart = Boolean(startsOn && endsOn && endsOn < startsOn);
  const canSubmit = Boolean(startsOn && endsOn && reason.trim() && !endBeforeStart && !busy);
  const handleSubmit = (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSave?.({
      startsOn,
      endsOn,
      reason: reason.trim(),
      instructions: instructions.trim(),
    });
  };

  return createPortal(
    <div className={formStyles.overlay} onClick={busy ? undefined : onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="client-priority-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:flag-variant" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow || "Supervision"}</p>
              <h2 className={formStyles.title} id="client-priority-title">
                {t.title || "Période de priorité"}
              </h2>
              <p className={formStyles.subtitle}>
                {t.subtitle ||
                  "Pendant cette période, les alertes de l’entreprise passent en tête du centre de supervision, avec la consigne, et toute l’équipe est notifiée."}
              </p>
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={t.cancel || "Annuler"}
            icon="mdi:close"
          />
        </header>

        <form className={formStyles.bodySingle} onSubmit={handleSubmit}>
          <div className={formStyles.content}>
            <div className={`${kit.contentFadeUp} ${styles.fields}`}>
              <div className={styles.dates}>
                <div className={formStyles.field}>
                  <label
                    className={`${formStyles.label} ${formStyles.labelRequired}`}
                    htmlFor="priority-starts"
                  >
                    {t.startsOn || "Du"}
                  </label>
                  <input
                    id="priority-starts"
                    type="date"
                    className={formStyles.input}
                    value={startsOn}
                    disabled={busy}
                    onChange={(e) => setStartsOn(e.target.value)}
                  />
                </div>
                <div className={formStyles.field}>
                  <label
                    className={`${formStyles.label} ${formStyles.labelRequired}`}
                    htmlFor="priority-ends"
                  >
                    {t.endsOn || "Au (inclus)"}
                  </label>
                  <input
                    id="priority-ends"
                    type="date"
                    className={formStyles.input}
                    value={endsOn}
                    min={startsOn || undefined}
                    disabled={busy}
                    onChange={(e) => setEndsOn(e.target.value)}
                  />
                </div>
              </div>
              {endBeforeStart ? (
                <p className={styles.fieldError}>
                  {t.endBeforeStart || "La fin doit être après le début."}
                </p>
              ) : null}

              <div className={formStyles.field}>
                <label
                  className={`${formStyles.label} ${formStyles.labelRequired}`}
                  htmlFor="priority-reason"
                >
                  {t.reason || "Motif"}
                </label>
                <input
                  id="priority-reason"
                  type="text"
                  className={formStyles.input}
                  value={reason}
                  maxLength={REASON_MAX}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t.reasonPlaceholder || "Vendanges, inventaire, clôture comptable…"}
                />
              </div>

              <div className={formStyles.field}>
                <label className={formStyles.label} htmlFor="priority-instructions">
                  {t.instructions || "Consigne pour l’équipe"}
                </label>
                <textarea
                  id="priority-instructions"
                  className={`${formStyles.input} ${styles.textarea}`}
                  value={instructions}
                  maxLength={INSTRUCTIONS_MAX}
                  disabled={busy}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder={
                    t.instructionsPlaceholder ||
                    "Appeler M. Martin au 06 … dès la première alerte, ne pas attendre le ticket."
                  }
                />
              </div>
            </div>
          </div>

          <footer className={formStyles.footer}>
            {priority?.configured && onClear ? (
              <UiKitButton type="button" variant="secondary" disabled={busy} onClick={onClear}>
                <Icon icon="mdi:flag-remove-outline" aria-hidden />
                {t.clear || "Retirer la priorité"}
              </UiKitButton>
            ) : (
              <span className={formStyles.footerHint}>
                {t.footerHint || "Les champs marqués * sont obligatoires"}
              </span>
            )}
            <div className={formStyles.footerActions}>
              <UiKitButton type="button" variant="secondary" disabled={busy} onClick={onClose}>
                {t.cancel || "Annuler"}
              </UiKitButton>
              <UiKitButton type="submit" variant="primary" disabled={!canSubmit}>
                {busy ? (
                  <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
                ) : (
                  <Icon icon="mdi:flag-variant" aria-hidden />
                )}
                {t.save || "Enregistrer"}
              </UiKitButton>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
  );
}
