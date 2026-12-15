import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import {
  extractAlertServiceMeta,
  resolveExclusionUntil,
  toDatetimeLocalValue,
} from "./supervisionTriageUtils";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { UiKitButton, uiKitLayoutsStyles as kit } from "../../UiKit";
import styles from "./SupervisionMaintenanceModal.module.css";

const COPY = {
  fr: {
    eyebrow: "Supervision",
    title: "Mettre en pause",
    hint: "L’alerte quitte la file jusqu’à la date choisie. Si le problème est toujours là à la fin de la pause, elle revient toute seule.",
    scope: "Portée",
    scopeService: "Ce service uniquement",
    scopeDevice: "Tout le périphérique",
    duration: "Jusqu’à",
    durations: {
      "1h": "1 heure",
      "4h": "4 heures",
      tonight: "Ce soir",
      tomorrow8: "Demain 8 h",
      "3d": "3 jours",
      "7d": "7 jours",
      "1m": "1 mois",
      custom: "Date précise…",
    },
    untilLabel: "Date et heure de fin",
    untilInvalid: "Choisissez une date dans le futur",
    why: "Pourquoi ?",
    reasons: {
      maintenance: "Maintenance ou intervention prévue",
      false_positive: "Faux positif",
      threshold: "Seuil non pertinent",
      handled_elsewhere: "Traité ailleurs",
      other: "Autre",
    },
    comment: "Précision",
    commentRequired: "Précision (obligatoire pour « Autre »)",
    commentPlaceholder: "Ex. : redémarrage planifié par le client",
    cancel: "Annuler",
    confirm: "Mettre en pause",
    working: "En cours…",
  },
  en: {
    eyebrow: "Monitoring",
    title: "Pause",
    hint: "The alert leaves the queue until the chosen date. If the problem is still there when the pause ends, it comes back on its own.",
    scope: "Scope",
    scopeService: "This service only",
    scopeDevice: "The whole device",
    duration: "Until",
    durations: {
      "1h": "1 hour",
      "4h": "4 hours",
      tonight: "Tonight",
      tomorrow8: "Tomorrow 8 am",
      "3d": "3 days",
      "7d": "7 days",
      "1m": "1 month",
      custom: "Exact date…",
    },
    untilLabel: "End date and time",
    untilInvalid: "Pick a date in the future",
    why: "Why?",
    reasons: {
      maintenance: "Planned maintenance or work",
      false_positive: "False positive",
      threshold: "Threshold not relevant",
      handled_elsewhere: "Handled elsewhere",
      other: "Other",
    },
    comment: "Detail",
    commentRequired: "Detail (required for “Other”)",
    commentPlaceholder: "E.g. restart planned by the customer",
    cancel: "Cancel",
    confirm: "Pause",
    working: "Working…",
  },
};

const DURATION_IDS = ["1h", "4h", "tonight", "tomorrow8", "3d", "7d", "1m", "custom"];
const REASON_IDS = ["maintenance", "false_positive", "threshold", "handled_elsewhere", "other"];

function defaultCustomUntil() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return toDatetimeLocalValue(d);
}

/**
 * Seule façon de faire taire une alerte de supervision : une portée, une date de fin
 * toujours, un motif. Remplace Ignorer, Maintenance et Mute pour le N2.
 */
export default function SupervisionPauseModal({
  open,
  item,
  busy = false,
  /** Où ouvrir la fenêtre : le calque plein écran du mode TV, sinon la page. */
  container = null,
  onConfirm,
  onClose,
}) {
  const locale = useAppLocale();
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);
  const [scope, setScope] = useState("service");
  const [durationId, setDurationId] = useState("4h");
  const [customUntilLocal, setCustomUntilLocal] = useState(defaultCustomUntil);
  const [reasonId, setReasonId] = useState("maintenance");
  const [comment, setComment] = useState("");

  useEffect(() => {
    if (!open) return;
    setScope("service");
    setDurationId("4h");
    setCustomUntilLocal(defaultCustomUntil());
    setReasonId("maintenance");
    setComment("");
  }, [open, item?.id]);

  if (!open || !item) return null;

  const serviceMeta = extractAlertServiceMeta(item);
  const canUseServiceScope = Boolean(serviceMeta.serviceKey);
  const effectiveScope = canUseServiceScope ? scope : "device";
  const untilInfo = resolveExclusionUntil(durationId, customUntilLocal);
  const trimmed = String(comment || "").trim();
  const needsComment = reasonId === "other";
  const canSubmit =
    Boolean(untilInfo.excludedUntil) && !untilInfo.invalid && (!needsComment || trimmed) && !busy;

  const handleSubmit = (event) => {
    event?.preventDefault?.();
    if (!canSubmit) return;
    const reasonLabel = t.reasons[reasonId] || reasonId;
    onConfirm?.({
      exclusion: {
        scope: effectiveScope,
        kind: "maintenance",
        excludedUntil: untilInfo.excludedUntil,
        reason: trimmed ? `${reasonLabel} — ${trimmed}` : reasonLabel,
        ...serviceMeta,
        family: serviceMeta.family || item.family || null,
        equipmentId: serviceMeta.equipmentId || item.equipmentId || null,
        clientId: serviceMeta.clientId || item.clientId || null,
        equipmentName: serviceMeta.equipmentName || item.equipmentName || item.subtitle || null,
      },
      ignoreReason: reasonId,
      closureDetail: trimmed || null,
      dismissAlert: true,
    });
  };

  return createPortal(
    <div className={formStyles.overlay} onClick={busy ? undefined : onClose} role="presentation">
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervision-pause-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:traffic-cone" width={22} height={22} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{t.eyebrow}</p>
              <h2 className={formStyles.title} id="supervision-pause-title">
                {t.title}
              </h2>
              <p className={formStyles.subtitle}>{item.title}</p>
            </div>
          </div>
          <UiKitButton
            type="button"
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={t.cancel}
            icon="mdi:close"
          />
        </header>

        <form className={formStyles.bodySingle} onSubmit={handleSubmit}>
          <div className={`${formStyles.content} ${styles.content}`}>
            <div className={`${kit.contentFadeUp} ${styles.fade}`} key={`pause-${item.id}`}>
              <p className={styles.hint}>{t.hint}</p>

              {canUseServiceScope ? (
                <div className={styles.section}>
                  <p className={formStyles.label}>{t.scope}</p>
                  <div className={styles.radioList}>
                    {[
                      ["service", `${t.scopeService} · ${serviceMeta.serviceName || ""}`],
                      ["device", t.scopeDevice],
                    ].map(([id, label]) => (
                      <label
                        key={id}
                        className={`${styles.radioRow} ${scope === id ? styles.radioRowActive : ""}`.trim()}
                      >
                        <input
                          type="radio"
                          name="pause-scope"
                          checked={scope === id}
                          disabled={busy}
                          onChange={() => setScope(id)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className={styles.section}>
                <p className={formStyles.label}>{t.duration}</p>
                <div className={styles.chipGrid} role="radiogroup" aria-label={t.duration}>
                  {DURATION_IDS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={durationId === id}
                      className={`${styles.chip} ${durationId === id ? styles.chipActive : ""}`.trim()}
                      disabled={busy}
                      onClick={() => setDurationId(id)}
                    >
                      {t.durations[id]}
                    </button>
                  ))}
                </div>
              </div>

              {durationId === "custom" ? (
                <div className={formStyles.field}>
                  <label className={formStyles.label} htmlFor="pause-until">
                    {t.untilLabel}
                  </label>
                  <input
                    id="pause-until"
                    type="datetime-local"
                    className={formStyles.input}
                    value={customUntilLocal}
                    min={toDatetimeLocalValue(new Date())}
                    disabled={busy}
                    onChange={(e) => setCustomUntilLocal(e.target.value)}
                  />
                  {untilInfo.invalid ? <p className={styles.fieldError}>{t.untilInvalid}</p> : null}
                </div>
              ) : null}

              <div className={styles.section}>
                <p className={formStyles.label}>{t.why}</p>
                <div className={styles.radioList}>
                  {REASON_IDS.map((id) => (
                    <label
                      key={id}
                      className={`${styles.radioRow} ${reasonId === id ? styles.radioRowActive : ""}`.trim()}
                    >
                      <input
                        type="radio"
                        name="pause-reason"
                        checked={reasonId === id}
                        disabled={busy}
                        onChange={() => setReasonId(id)}
                      />
                      <span>{t.reasons[id]}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className={formStyles.field}>
                <label className={formStyles.label} htmlFor="pause-comment">
                  {needsComment ? t.commentRequired : t.comment}
                </label>
                <textarea
                  id="pause-comment"
                  className={`${formStyles.input} ${styles.textarea}`.trim()}
                  value={comment}
                  disabled={busy}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t.commentPlaceholder}
                />
              </div>
            </div>
          </div>

          <footer className={formStyles.footer}>
            <span />
            <div className={formStyles.footerActions}>
              <UiKitButton type="button" variant="secondary" disabled={busy} onClick={onClose}>
                {t.cancel}
              </UiKitButton>
              <UiKitButton type="submit" variant="primary" disabled={!canSubmit}>
                {busy ? (
                  <>
                    <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden />
                    {t.working}
                  </>
                ) : (
                  <>
                    <Icon icon="mdi:traffic-cone" aria-hidden />
                    {t.confirm}
                  </>
                )}
              </UiKitButton>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    container || document.getElementById("modal-root") || document.body,
  );
}
