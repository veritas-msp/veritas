import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { sendReportPdfByEmail } from "../../api/reporting/reportEmail";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import styles from "./ReportEmailModal.module.css";

const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const MAX_RECIPIENTS = 20;
const CLOSE_DELAY_MS = 1900;

const COPY = {
  fr: {
    eyebrow: "Envoi par e-mail",
    title: "Envoyer le rapport",
    subtitle: "Le PDF est joint au message, tel qu'affiché dans l'aperçu.",
    recipients: "Destinataires",
    recipientsHint:
      "Saisissez une adresse puis Entrée, virgule ou espace. Plusieurs destinataires possibles.",
    recipientsPlaceholder: "nom@entreprise.fr",
    suggestions: "Contacts",
    subject: "Objet",
    message: "Message",
    attachment: "Pièce jointe",
    invalid: "Adresse e-mail invalide : {email}",
    tooMany: "{max} destinataires au maximum.",
    removeRecipient: "Retirer {email}",
    cancel: "Annuler",
    send: "Envoyer",
    generating: "Génération du PDF…",
    sending: "Envoi en cours…",
    finishing: "Remise au serveur de messagerie…",
    done: "Rapport envoyé !",
    doneTo: "à {count} destinataire(s)",
    doneDev: "SMTP non configuré : l'envoi est simulé.",
    error: "L'envoi a échoué : {error}",
    retry: "Réessayer",
  },
  en: {
    eyebrow: "Send by email",
    title: "Email the report",
    subtitle: "The PDF is attached to the message, exactly as shown in the preview.",
    recipients: "Recipients",
    recipientsHint: "Type an address then Enter, comma or space. Several recipients allowed.",
    recipientsPlaceholder: "name@company.com",
    suggestions: "Contacts",
    subject: "Subject",
    message: "Message",
    attachment: "Attachment",
    invalid: "Invalid email address: {email}",
    tooMany: "{max} recipients at most.",
    removeRecipient: "Remove {email}",
    cancel: "Cancel",
    send: "Send",
    generating: "Generating PDF…",
    sending: "Sending…",
    finishing: "Handing over to the mail server…",
    done: "Report sent!",
    doneTo: "to {count} recipient(s)",
    doneDev: "SMTP not configured: sending is simulated.",
    error: "Sending failed: {error}",
    retry: "Retry",
  },
  de: {
    eyebrow: "Per E-Mail senden",
    title: "Bericht versenden",
    subtitle: "Das PDF wird so angehängt, wie es in der Vorschau erscheint.",
    recipients: "Empfänger",
    recipientsHint:
      "Adresse eingeben, dann Enter, Komma oder Leertaste. Mehrere Empfänger möglich.",
    recipientsPlaceholder: "name@firma.de",
    suggestions: "Kontakte",
    subject: "Betreff",
    message: "Nachricht",
    attachment: "Anhang",
    invalid: "Ungültige E-Mail-Adresse: {email}",
    tooMany: "Höchstens {max} Empfänger.",
    removeRecipient: "{email} entfernen",
    cancel: "Abbrechen",
    send: "Senden",
    generating: "PDF wird erstellt…",
    sending: "Wird gesendet…",
    finishing: "Übergabe an den Mailserver…",
    done: "Bericht gesendet!",
    doneTo: "an {count} Empfänger",
    doneDev: "SMTP nicht konfiguriert: Versand simuliert.",
    error: "Versand fehlgeschlagen: {error}",
    retry: "Erneut versuchen",
  },
  it: {
    eyebrow: "Invio via e-mail",
    title: "Invia il rapporto",
    subtitle: "Il PDF è allegato al messaggio, come mostrato nell'anteprima.",
    recipients: "Destinatari",
    recipientsHint: "Digita un indirizzo poi Invio, virgola o spazio. Più destinatari possibili.",
    recipientsPlaceholder: "nome@azienda.it",
    suggestions: "Contatti",
    subject: "Oggetto",
    message: "Messaggio",
    attachment: "Allegato",
    invalid: "Indirizzo e-mail non valido: {email}",
    tooMany: "Al massimo {max} destinatari.",
    removeRecipient: "Rimuovi {email}",
    cancel: "Annulla",
    send: "Invia",
    generating: "Generazione del PDF…",
    sending: "Invio in corso…",
    finishing: "Consegna al server di posta…",
    done: "Rapporto inviato!",
    doneTo: "a {count} destinatario/i",
    doneDev: "SMTP non configurato: invio simulato.",
    error: "Invio non riuscito: {error}",
    retry: "Riprova",
  },
  es: {
    eyebrow: "Envío por correo",
    title: "Enviar el informe",
    subtitle: "El PDF se adjunta al mensaje, tal como aparece en la vista previa.",
    recipients: "Destinatarios",
    recipientsHint:
      "Escriba una dirección y pulse Intro, coma o espacio. Varios destinatarios posibles.",
    recipientsPlaceholder: "nombre@empresa.es",
    suggestions: "Contactos",
    subject: "Asunto",
    message: "Mensaje",
    attachment: "Adjunto",
    invalid: "Dirección de correo no válida: {email}",
    tooMany: "{max} destinatarios como máximo.",
    removeRecipient: "Quitar {email}",
    cancel: "Cancelar",
    send: "Enviar",
    generating: "Generando el PDF…",
    sending: "Enviando…",
    finishing: "Entregando al servidor de correo…",
    done: "¡Informe enviado!",
    doneTo: "a {count} destinatario(s)",
    doneDev: "SMTP no configurado: envío simulado.",
    error: "El envío falló: {error}",
    retry: "Reintentar",
  },
};

function fill(template, values) {
  return String(template || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");
}

function splitAddresses(raw) {
  return String(raw || "")
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Envoi d'un rapport PDF par e-mail : destinataires multiples, objet, message, puis
 * barre de progression (génération du PDF → envoi) et coche animée avant fermeture.
 */
export default function ReportEmailModal({
  open,
  onClose,
  buildPdf,
  fileName,
  defaultSubject = "",
  defaultMessage = "",
  suggestions = [],
}) {
  const locale = useAppLocale();
  const copy = COPY[String(locale || "fr").slice(0, 2)] || COPY.fr;
  const [recipients, setRecipients] = useState([]);
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState(defaultSubject);
  const [message, setMessage] = useState(defaultMessage);
  const [fieldError, setFieldError] = useState("");
  const [phase, setPhase] = useState("idle");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [errorText, setErrorText] = useState("");
  const inputRef = useRef(null);
  const closeTimerRef = useRef(null);
  const busy = phase === "generating" || phase === "sending" || phase === "finishing";

  useEffect(() => {
    if (!open) return undefined;
    setRecipients([]);
    setDraft("");
    setSubject(defaultSubject);
    setMessage(defaultMessage);
    setFieldError("");
    setPhase("idle");
    setProgress(0);
    setResult(null);
    setErrorText("");
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearTimeout(closeTimerRef.current);
    };
    // Réinitialise uniquement à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Pendant la génération du PDF (durée inconnue), la barre avance doucement vers 30 %.
  useEffect(() => {
    if (phase !== "generating") return undefined;
    const timer = window.setInterval(() => {
      setProgress((value) => Math.min(30, value + Math.max(0.6, (30 - value) * 0.08)));
    }, 120);
    return () => window.clearInterval(timer);
  }, [phase]);

  // Après l'envoi du fichier, attente de la réponse SMTP : on avance vers 97 %.
  useEffect(() => {
    if (phase !== "finishing") return undefined;
    const timer = window.setInterval(() => {
      setProgress((value) => Math.min(97, value + Math.max(0.3, (97 - value) * 0.06)));
    }, 120);
    return () => window.clearInterval(timer);
  }, [phase]);

  const visibleSuggestions = useMemo(
    () =>
      (suggestions || [])
        .filter((entry) => entry?.email && EMAIL_PATTERN.test(entry.email.trim().toLowerCase()))
        .filter((entry) => !recipients.includes(entry.email.trim().toLowerCase()))
        .slice(0, 8),
    [recipients, suggestions],
  );

  if (!open) return null;

  const addAddresses = (raw) => {
    const parts = splitAddresses(raw);
    if (!parts.length) return true;
    const invalid = parts.find((email) => !EMAIL_PATTERN.test(email));
    if (invalid) {
      setFieldError(fill(copy.invalid, { email: invalid }));
      return false;
    }
    const next = [...new Set([...recipients, ...parts])];
    if (next.length > MAX_RECIPIENTS) {
      setFieldError(fill(copy.tooMany, { max: MAX_RECIPIENTS }));
      return false;
    }
    setRecipients(next);
    setFieldError("");
    return true;
  };

  const commitDraft = () => {
    if (!draft.trim()) return true;
    const ok = addAddresses(draft);
    if (ok) setDraft("");
    return ok;
  };

  const removeRecipient = (email) => {
    setRecipients((list) => list.filter((entry) => entry !== email));
  };

  const pendingList = () => {
    const extra = splitAddresses(draft);
    return [...new Set([...recipients, ...extra])];
  };

  const canSend =
    !busy &&
    phase !== "done" &&
    pendingList().length > 0 &&
    pendingList().every((email) => EMAIL_PATTERN.test(email));

  const handleSend = async () => {
    if (!commitDraft()) return;
    const list = pendingList();
    if (!list.length) return;
    setErrorText("");
    setPhase("generating");
    setProgress(4);
    try {
      const blob = await buildPdf();
      if (!blob) throw new Error("PDF");
      setPhase("sending");
      setProgress((value) => Math.max(value, 32));
      const response = await sendReportPdfByEmail({
        blob,
        fileName,
        recipients: list,
        subject: subject.trim(),
        message,
        onUploadProgress: (ratio) => {
          setProgress(32 + ratio * 58);
          if (ratio >= 1) setPhase("finishing");
        },
      });
      setProgress(100);
      setResult({ count: list.length, skipped: Boolean(response?.skipped) });
      setPhase("done");
      closeTimerRef.current = window.setTimeout(() => onClose?.({ sent: true }), CLOSE_DELAY_MS);
    } catch (err) {
      setErrorText(fill(copy.error, { error: err?.message || "?" }));
      setPhase("error");
    }
  };

  const statusLabel =
    phase === "generating"
      ? copy.generating
      : phase === "sending"
        ? copy.sending
        : phase === "finishing"
          ? copy.finishing
          : "";

  return createPortal(
    <div
      className={formStyles.overlay}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.();
      }}
      role="presentation"
    >
      <div
        className={`${formStyles.shell} ${styles.shell}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-email-modal-title"
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon="mdi:email-fast-outline" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{copy.eyebrow}</p>
              <h2 className={formStyles.title} id="report-email-modal-title">
                {copy.title}
              </h2>
              <p className={formStyles.subtitle}>{copy.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={() => onClose?.()}
            disabled={busy}
            aria-label={copy.cancel}
          >
            <CloseIcon />
          </button>
        </header>

        {phase === "done" ? (
          <div className={styles.doneBody} role="status" aria-live="polite">
            <svg className={styles.checkmark} viewBox="0 0 52 52" aria-hidden>
              <circle className={styles.checkmarkCircle} cx="26" cy="26" r="24" fill="none" />
              <path className={styles.checkmarkTick} fill="none" d="M15 27 l8 8 l15 -17" />
            </svg>
            <p className={styles.doneTitle}>{copy.done}</p>
            <p className={styles.doneText}>{fill(copy.doneTo, { count: result?.count || 0 })}</p>
            {result?.skipped ? <p className={styles.doneDev}>{copy.doneDev}</p> : null}
          </div>
        ) : (
          <div className={styles.body}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="report-email-recipients">
                {copy.recipients}
              </label>
              <div
                className={`${styles.chipsInput} ${fieldError ? styles.chipsInputError : ""}`.trim()}
                onClick={() => inputRef.current?.focus()}
              >
                {recipients.map((email) => (
                  <span key={email} className={styles.chip}>
                    <Icon icon="mdi:account-circle-outline" aria-hidden />
                    <span className={styles.chipText}>{email}</span>
                    <button
                      type="button"
                      className={styles.chipRemove}
                      onClick={() => removeRecipient(email)}
                      disabled={busy}
                      aria-label={fill(copy.removeRecipient, { email })}
                    >
                      <Icon icon="mdi:close" aria-hidden />
                    </button>
                  </span>
                ))}
                <input
                  ref={inputRef}
                  id="report-email-recipients"
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoComplete="email"
                  className={styles.chipsField}
                  value={draft}
                  disabled={busy}
                  placeholder={recipients.length ? "" : copy.recipientsPlaceholder}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (/[\s,;]$/.test(value)) {
                      if (addAddresses(value)) setDraft("");
                      else setDraft(value.replace(/[\s,;]+$/, ""));
                      return;
                    }
                    setDraft(value);
                    if (fieldError) setFieldError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitDraft();
                    } else if (event.key === "Backspace" && !draft && recipients.length) {
                      setRecipients((list) => list.slice(0, -1));
                    }
                  }}
                  onBlur={commitDraft}
                  onPaste={(event) => {
                    const text = event.clipboardData?.getData("text") || "";
                    if (/[\s,;]/.test(text.trim())) {
                      event.preventDefault();
                      if (addAddresses(`${draft} ${text}`)) setDraft("");
                    }
                  }}
                />
              </div>
              {fieldError ? (
                <p className={styles.fieldError} role="alert">
                  {fieldError}
                </p>
              ) : (
                <p className={styles.hint}>{copy.recipientsHint}</p>
              )}
              {visibleSuggestions.length ? (
                <div className={styles.suggestions}>
                  <span className={styles.suggestionsLabel}>{copy.suggestions}</span>
                  {visibleSuggestions.map((entry) => (
                    <button
                      key={entry.email}
                      type="button"
                      className={styles.suggestion}
                      onClick={() => addAddresses(entry.email)}
                      disabled={busy}
                      title={entry.email}
                    >
                      <Icon icon="mdi:plus" aria-hidden />
                      {entry.label || entry.email}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="report-email-subject">
                {copy.subject}
              </label>
              <input
                id="report-email-subject"
                className={`${formStyles.input} ${styles.input}`}
                value={subject}
                disabled={busy}
                maxLength={200}
                onChange={(event) => setSubject(event.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="report-email-message">
                {copy.message}
              </label>
              <textarea
                id="report-email-message"
                className={`${formStyles.input} ${styles.textarea}`}
                value={message}
                disabled={busy}
                rows={5}
                maxLength={5000}
                onChange={(event) => setMessage(event.target.value)}
              />
            </div>

            <div className={styles.attachment}>
              <Icon icon="mdi:file-pdf-box" className={styles.attachmentIcon} aria-hidden />
              <div className={styles.attachmentText}>
                <span className={styles.attachmentLabel}>{copy.attachment}</span>
                <span className={styles.attachmentName}>{fileName}</span>
              </div>
            </div>

            {busy ? (
              <div className={styles.progressBlock} role="status" aria-live="polite">
                <div className={styles.progressHead}>
                  <span className={styles.progressLabel}>
                    <Icon icon="mdi:email-fast-outline" className={styles.flyingIcon} aria-hidden />
                    {statusLabel}
                  </span>
                  <span className={styles.progressValue}>{Math.round(progress)} %</span>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                >
                  <div className={styles.progressFill} style={{ width: `${progress}%` }} />
                </div>
              </div>
            ) : null}

            {phase === "error" ? (
              <p className={styles.sendError} role="alert">
                <Icon icon="mdi:alert-circle-outline" aria-hidden />
                {errorText}
              </p>
            ) : null}
          </div>
        )}

        {phase !== "done" ? (
          <footer className={formStyles.footer}>
            <span className={formStyles.footerHint} />
            <div className={formStyles.footerActions}>
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={() => onClose?.()}
                disabled={busy}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                className={formStyles.primaryBtn}
                onClick={handleSend}
                disabled={!canSend}
              >
                <Icon
                  icon={busy ? "mdi:loading" : "mdi:send"}
                  className={busy ? styles.spinning : undefined}
                  aria-hidden
                />
                {phase === "error" ? copy.retry : copy.send}
                {pendingList().length > 1 && !busy ? ` (${pendingList().length})` : ""}
              </button>
            </div>
          </footer>
        ) : null}
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
