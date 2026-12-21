import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  logProjectCommunication,
  sendProjectCommunication,
  updateProjectCommunication,
} from "../../api/projects";
import { fetchContacts } from "../../api/clients/clients";
import { CloseIcon } from "../Misc/Icons/AppIcons";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./Projects.module.css";
import { contactDisplayName } from "./projectUtils";

/** Exchanges that can be logged by hand, in the order they are offered. */
const LOGGED_CHANNELS = [
  { id: "phone", icon: "mdi:phone-outline" },
  { id: "meeting", icon: "mdi:account-group-outline" },
  { id: "video", icon: "mdi:video-outline" },
  { id: "email", icon: "mdi:email-outline" },
  { id: "message", icon: "mdi:message-text-outline" },
  { id: "other", icon: "mdi:dots-horizontal-circle-outline" },
];
export const CHANNEL_ICONS = Object.fromEntries(LOGGED_CHANNELS.map((c) => [c.id, c.icon]));
/** A meeting or a video call has no "who called whom". */
const DIRECTIONAL_CHANNELS = new Set(["phone", "email", "message", "other"]);

function splitEmails(value) {
  return String(value || "")
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function appendEmail(value, email) {
  const list = splitEmails(value);
  if (list.some((item) => item.toLowerCase() === email.toLowerCase())) return value;
  return [...list, email].join(", ");
}

function splitNames(value) {
  return String(value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function appendName(value, name) {
  const list = splitNames(value);
  if (list.some((item) => item.toLowerCase() === name.toLowerCase())) return value;
  return [...list, name].join(", ");
}

/** Date → value of a datetime-local input, in the agent's local time. */
function toLocalInputValue(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** The server keeps the notes as escaped HTML with <br>: back to what the agent typed. */
export function htmlToPlainText(html) {
  const withBreaks = String(html || "").replace(/<br\s*\/?>/gi, "\n");
  if (typeof DOMParser === "undefined") return withBreaks;
  return new DOMParser().parseFromString(withBreaks, "text/html").documentElement.textContent || "";
}

function emptyLog() {
  return {
    channel: "phone",
    direction: "",
    occurredAt: toLocalInputValue(new Date()),
    participants: "",
    stepId: "",
    subject: "",
    notes: "",
  };
}

/**
 * Popup of the project feed: write to the client from Veritas (`mode` « email »), or log an
 * exchange that happened elsewhere (`mode` « log » : call, meeting, e-mail sent from another
 * mailbox…). `editing` reopens a logged exchange. `onSaved` refreshes the feed.
 */
export default function ProjectCommunicationModal({
  open,
  mode: initialMode = "email",
  editing = null,
  project,
  steps = [],
  copy,
  canEdit,
  onClose,
  onSaved,
}) {
  const t = copy.detail.communication;
  const [mode, setMode] = useState(initialMode);
  const [contacts, setContacts] = useState([]);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [stepId, setStepId] = useState("");
  const [sending, setSending] = useState(false);
  const [log, setLog] = useState(emptyLog);
  const [editingId, setEditingId] = useState(null);
  const [savingLog, setSavingLog] = useState(false);
  const busy = sending || savingLog;
  const savedStepIdsRef = useRef(new Set());
  savedStepIdsRef.current = new Set(
    steps
      .filter((step) => step?.id && !String(step.id).startsWith("tmp_"))
      .map((s) => String(s.id)),
  );

  // Each opening starts from a blank form, or from the exchange being edited.
  useEffect(() => {
    if (!open) return;
    setMode(editing ? "log" : initialMode);
    setEditingId(editing?.id || null);
    if (editing) {
      setLog({
        channel: CHANNEL_ICONS[editing.channel] ? editing.channel : "other",
        direction: editing.direction || "",
        occurredAt: toLocalInputValue(editing.sent_at),
        participants: editing.participants || "",
        stepId:
          editing.step_id && savedStepIdsRef.current.has(String(editing.step_id))
            ? String(editing.step_id)
            : "",
        subject: editing.subject || "",
        notes: htmlToPlainText(editing.body_html),
      });
    } else {
      setLog(emptyLog());
    }
  }, [open, editing, initialMode]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open || !project?.client_id) return undefined;
    const controller = new AbortController();
    fetchContacts(project.client_id, { signal: controller.signal })
      .then((data) => {
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.contacts)
            ? data.contacts
            : [];
        setContacts(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open, project?.client_id]);

  const emailContacts = useMemo(
    () => contacts.filter((contact) => String(contact?.email || "").includes("@")),
    [contacts],
  );
  const recipients = useMemo(() => new Set(splitEmails(to).map((e) => e.toLowerCase())), [to]);
  const participantNames = useMemo(
    () => new Set(splitNames(log.participants).map((name) => name.toLowerCase())),
    [log.participants],
  );
  const savedSteps = useMemo(
    () => steps.filter((step) => step?.id && !String(step.id).startsWith("tmp_")),
    [steps],
  );

  const patchLog = (patch) => setLog((current) => ({ ...current, ...patch }));

  const handleSend = async (event) => {
    event?.preventDefault?.();
    if (sending) return;
    const toList = splitEmails(to);
    if (!toList.length || !subject.trim() || !message.trim()) {
      toast.error(t.missing);
      return;
    }
    setSending(true);
    try {
      await sendProjectCommunication(project.id, {
        to: toList,
        cc: splitEmails(cc),
        subject: subject.trim(),
        message,
        step_id: stepId || null,
      });
      toast.success(t.sent);
      setSubject("");
      setMessage("");
      setStepId("");
      onSaved?.();
      onClose?.();
    } catch (error) {
      if (error?.code === "EMAIL_SEND_FAILED") toast.error(t.failed);
      else toast.error(error?.message || t.failed);
      // A failed send is still written to the feed, with its error.
      onSaved?.();
    } finally {
      setSending(false);
    }
  };

  const handleLogSave = async (event) => {
    event?.preventDefault?.();
    if (savingLog) return;
    if (!log.channel || !log.subject.trim()) {
      toast.error(t.logMissing);
      return;
    }
    const occurred = log.occurredAt ? new Date(log.occurredAt) : new Date();
    if (Number.isNaN(occurred.getTime())) {
      toast.error(t.logMissing);
      return;
    }
    if (occurred.getTime() > Date.now() + 60_000) {
      toast.error(t.invalidDate);
      return;
    }
    const payload = {
      channel: log.channel,
      direction: DIRECTIONAL_CHANNELS.has(log.channel) ? log.direction || null : null,
      occurred_at: occurred.toISOString(),
      participants: log.participants,
      step_id: log.stepId || null,
      subject: log.subject.trim(),
      notes: log.notes,
    };
    setSavingLog(true);
    try {
      if (editingId) {
        await updateProjectCommunication(project.id, editingId, payload);
        toast.success(t.logUpdated);
      } else {
        await logProjectCommunication(project.id, payload);
        toast.success(t.logSaved);
      }
      setLog(emptyLog());
      setEditingId(null);
      onSaved?.();
      onClose?.();
    } catch {
      toast.error(t.logFailed);
    } finally {
      setSavingLog(false);
    }
  };

  const renderStepSelect = (id, value, onChange, disabled) => (
    <div className={formStyles.field}>
      <label className={formStyles.label} htmlFor={id}>
        {t.step}
      </label>
      <select
        id={id}
        className={formStyles.input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      >
        <option value="">{t.stepNone}</option>
        {savedSteps.map((step) => (
          <option key={step.id} value={step.id}>
            {step.name}
          </option>
        ))}
      </select>
    </div>
  );

  const renderEmailForm = () => (
    <form
      className={`${formStyles.content} ${styles.commForm}`.trim()}
      id="project-comm-email-form"
      onSubmit={handleSend}
    >
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="project-comm-to">
          {t.to}
        </label>
        <input
          id="project-comm-to"
          className={formStyles.input}
          value={to}
          placeholder={t.toPlaceholder}
          onChange={(event) => setTo(event.target.value)}
          disabled={!canEdit || sending}
        />
        {emailContacts.length ? (
          <div className={styles.contactChips} aria-label={t.contacts}>
            {emailContacts.slice(0, 12).map((contact) => {
              const email = String(contact.email).trim();
              const selected = recipients.has(email.toLowerCase());
              return (
                <button
                  key={contact.id || email}
                  type="button"
                  className={`${styles.contactChip} ${selected ? styles.contactChipOn : ""}`.trim()}
                  onClick={() => setTo((value) => appendEmail(value, email))}
                  disabled={!canEdit || sending || selected}
                  title={email}
                >
                  <Icon icon={selected ? "mdi:check" : "mdi:plus"} aria-hidden />
                  {contactDisplayName(contact)}
                </button>
              );
            })}
          </div>
        ) : (
          <span className={styles.fieldHint}>{t.noContacts}</span>
        )}
      </div>
      <div className={formStyles.fieldGrid2}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="project-comm-cc">
            {t.cc}
          </label>
          <input
            id="project-comm-cc"
            className={formStyles.input}
            value={cc}
            placeholder={t.ccPlaceholder}
            onChange={(event) => setCc(event.target.value)}
            disabled={!canEdit || sending}
          />
        </div>
        {renderStepSelect("project-comm-step", stepId, setStepId, !canEdit || sending)}
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="project-comm-subject">
          {t.subject}
        </label>
        <input
          id="project-comm-subject"
          className={formStyles.input}
          value={subject}
          maxLength={300}
          placeholder={t.subjectPlaceholder}
          onChange={(event) => setSubject(event.target.value)}
          disabled={!canEdit || sending}
        />
      </div>
      <div className={`${formStyles.field} ${styles.commMessageField}`.trim()}>
        <label className={formStyles.label} htmlFor="project-comm-message">
          {t.message}
        </label>
        <textarea
          id="project-comm-message"
          className={`${formStyles.input} ${styles.commMessage}`.trim()}
          value={message}
          placeholder={t.messagePlaceholder}
          onChange={(event) => setMessage(event.target.value)}
          disabled={!canEdit || sending}
        />
      </div>
    </form>
  );

  const renderLogForm = () => {
    const disabled = !canEdit || savingLog;
    const directional = DIRECTIONAL_CHANNELS.has(log.channel);
    const participantsField = (
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="project-log-participants">
          {t.participants}
        </label>
        <input
          id="project-log-participants"
          className={formStyles.input}
          value={log.participants}
          maxLength={500}
          placeholder={t.participantsPlaceholder}
          onChange={(event) => patchLog({ participants: event.target.value })}
          disabled={disabled}
        />
        {contacts.length ? (
          <div className={styles.contactChips} aria-label={t.contacts}>
            {contacts.slice(0, 12).map((contact) => {
              const name = contactDisplayName(contact);
              if (!name) return null;
              const selected = participantNames.has(name.toLowerCase());
              return (
                <button
                  key={contact.id || name}
                  type="button"
                  className={`${styles.contactChip} ${selected ? styles.contactChipOn : ""}`.trim()}
                  onClick={() => patchLog({ participants: appendName(log.participants, name) })}
                  disabled={disabled || selected}
                >
                  <Icon icon={selected ? "mdi:check" : "mdi:plus"} aria-hidden />
                  {name}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    );
    return (
      <form
        className={`${formStyles.content} ${styles.commForm}`.trim()}
        id="project-comm-log-form"
        onSubmit={handleLogSave}
      >
        <div className={formStyles.field}>
          <span className={formStyles.label} id="project-log-channel-label">
            {t.channel}
          </span>
          <div
            className={styles.channelPicker}
            role="radiogroup"
            aria-labelledby="project-log-channel-label"
          >
            {LOGGED_CHANNELS.map((channel) => {
              const selected = log.channel === channel.id;
              return (
                <button
                  key={channel.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`${styles.channelOption} ${selected ? styles.channelOptionOn : ""}`.trim()}
                  onClick={() => patchLog({ channel: channel.id })}
                  disabled={disabled}
                >
                  <Icon icon={channel.icon} aria-hidden />
                  {t.channels[channel.id]}
                </button>
              );
            })}
          </div>
          {directional ? (
            <div className={styles.directionRow}>
              <span className={styles.directionLabel} id="project-log-direction-label">
                {t.direction}
              </span>
              <div
                className={styles.directionSwitch}
                role="radiogroup"
                aria-labelledby="project-log-direction-label"
              >
                {[
                  { id: "", label: t.directionNone },
                  { id: "outgoing", label: t.directions.outgoing },
                  { id: "incoming", label: t.directions.incoming },
                ].map((option) => {
                  const selected = log.direction === option.id;
                  return (
                    <button
                      key={option.id || "none"}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`${styles.directionOption} ${
                        selected ? styles.directionOptionOn : ""
                      }`.trim()}
                      onClick={() => patchLog({ direction: option.id })}
                      disabled={disabled}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
        <div className={formStyles.fieldGrid2}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="project-log-date">
              {t.occurredAt}
            </label>
            <input
              id="project-log-date"
              type="datetime-local"
              className={formStyles.input}
              value={log.occurredAt}
              max={toLocalInputValue(new Date())}
              onChange={(event) => patchLog({ occurredAt: event.target.value })}
              disabled={disabled}
            />
          </div>
          {renderStepSelect(
            "project-log-step",
            log.stepId,
            (value) => patchLog({ stepId: value }),
            disabled,
          )}
        </div>
        {participantsField}
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="project-log-subject">
            {t.subject}
          </label>
          <input
            id="project-log-subject"
            className={formStyles.input}
            value={log.subject}
            maxLength={300}
            placeholder={t.logSubjectPlaceholder}
            onChange={(event) => patchLog({ subject: event.target.value })}
            disabled={disabled}
          />
        </div>
        <div className={`${formStyles.field} ${styles.commMessageField}`.trim()}>
          <label className={formStyles.label} htmlFor="project-log-notes">
            {t.notes}
          </label>
          <textarea
            id="project-log-notes"
            className={`${formStyles.input} ${styles.commMessage}`.trim()}
            value={log.notes}
            placeholder={t.notesPlaceholder}
            onChange={(event) => patchLog({ notes: event.target.value })}
            disabled={disabled}
          />
        </div>
      </form>
    );
  };

  if (!open) return null;

  const isLogMode = mode === "log";
  const formTitle = isLogMode ? (editingId ? t.editTitle : t.logTitle) : t.title;
  const formId = isLogMode ? "project-comm-log-form" : "project-comm-email-form";
  const submitLabel = isLogMode
    ? savingLog
      ? t.saving
      : editingId
        ? t.save
        : t.logSave
    : sending
      ? t.sending
      : t.send;

  return createPortal(
    <div
      className={formStyles.overlay}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        className={`${formStyles.shell} ${formStyles.shellMedium} ${styles.commModalShell}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-comm-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon={isLogMode ? "mdi:notebook-edit-outline" : "mdi:email-edit-outline"} />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{project?.name || ""}</p>
              <h2 className={formStyles.title} id="project-comm-title">
                {formTitle}
              </h2>
              <p className={formStyles.subtitle}>{isLogMode ? t.logHint : t.hint}</p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={t.cancelEdit}
          >
            <CloseIcon />
          </button>
        </header>
        {editingId ? null : (
          <div className={styles.commModalSwitch}>
            <div className={styles.commModeSwitch} role="tablist" aria-label={t.modeAria}>
              {[
                { id: "email", icon: "mdi:send-outline", label: t.modeEmail },
                { id: "log", icon: "mdi:notebook-edit-outline", label: t.modeLog },
              ].map((option) => {
                const selected = mode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={`${styles.commModeBtn} ${selected ? styles.commModeBtnOn : ""}`.trim()}
                    onClick={() => setMode(option.id)}
                    disabled={busy}
                  >
                    <Icon icon={option.icon} aria-hidden />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {isLogMode ? renderLogForm() : renderEmailForm()}
        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint} />
          <div className={formStyles.footerActions}>
            <button type="button" className={formStyles.ghostBtn} onClick={onClose} disabled={busy}>
              {t.cancelEdit}
            </button>
            {canEdit ? (
              <button type="submit" form={formId} className={formStyles.primaryBtn} disabled={busy}>
                {submitLabel}
              </button>
            ) : null}
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}
