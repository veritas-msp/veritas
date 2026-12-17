import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  deleteProjectCommunication,
  getProjectCommunications,
  logProjectCommunication,
  sendProjectCommunication,
  updateProjectCommunication,
} from "../../api/projects";
import { fetchContacts } from "../../api/clients/clients";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { sanitizeHtml } from "../../utils/sanitizeHtml";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./Projects.module.css";
import { formatProjects } from "./projectsI18n";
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
const CHANNEL_ICONS = Object.fromEntries(LOGGED_CHANNELS.map((c) => [c.id, c.icon]));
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

function asList(value) {
  return Array.isArray(value) ? value : [];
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
function htmlToPlainText(html) {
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
 * Project communication: write to the client from Veritas, or log an exchange that happened
 * elsewhere (call, meeting, e-mail sent from another mailbox…), both kept in one history.
 */
export default function ProjectCommunicationPanel({ project, steps = [], copy, canEdit }) {
  const { formatDateTime } = useAppFormatters();
  const t = copy.detail.communication;
  const [mode, setMode] = useState("email");
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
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
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const logFormRef = useRef(null);

  const loadMessages = useCallback(async () => {
    if (!project?.id) return;
    try {
      setMessages(await getProjectCommunications(project.id));
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, [project?.id]);

  useEffect(() => {
    setLoadingMessages(true);
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!project?.client_id) return undefined;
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
  }, [project?.client_id]);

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
  const stepNames = useMemo(
    () => new Map(savedSteps.map((step) => [String(step.id), step.name])),
    [savedSteps],
  );

  const patchLog = (patch) => setLog((current) => ({ ...current, ...patch }));

  const resetLog = () => {
    setLog(emptyLog());
    setEditingId(null);
  };

  const switchMode = (next) => {
    if (next === mode) return;
    if (next === "email") resetLog();
    setMode(next);
  };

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
    } catch (error) {
      if (error?.code === "EMAIL_SEND_FAILED") toast.error(t.failed);
      else toast.error(error?.message || t.failed);
    } finally {
      setSending(false);
      void loadMessages();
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
      resetLog();
    } catch {
      toast.error(t.logFailed);
    } finally {
      setSavingLog(false);
      void loadMessages();
    }
  };

  const startEdit = (item) => {
    setMode("log");
    setEditingId(item.id);
    setLog({
      channel: CHANNEL_ICONS[item.channel] ? item.channel : "other",
      direction: item.direction || "",
      occurredAt: toLocalInputValue(item.sent_at),
      participants: item.participants || "",
      stepId: item.step_id && stepNames.has(String(item.step_id)) ? String(item.step_id) : "",
      subject: item.subject || "",
      notes: htmlToPlainText(item.body_html),
    });
    requestAnimationFrame(() => logFormRef.current?.scrollTo?.({ top: 0, behavior: "smooth" }));
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteProjectCommunication(project.id, pendingDelete.id);
      toast.success(t.deleted);
      if (editingId === pendingDelete.id) resetLog();
      setPendingDelete(null);
    } catch {
      toast.error(t.deleteFailed);
    } finally {
      setDeleting(false);
      void loadMessages();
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
      className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.commForm}`.trim()}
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
      {canEdit ? (
        <div className={styles.notesActions}>
          <button type="submit" className={styles.primaryBtn} disabled={sending}>
            <Icon icon={sending ? "mdi:loading" : "mdi:send-outline"} aria-hidden />
            {sending ? t.sending : t.send}
          </button>
        </div>
      ) : null}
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
        ref={logFormRef}
        className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.commForm}`.trim()}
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
        {canEdit ? (
          <div className={`${styles.notesActions} ${styles.commActions}`.trim()}>
            {editingId ? (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={resetLog}
                disabled={savingLog}
              >
                {t.cancelEdit}
              </button>
            ) : null}
            <button type="submit" className={styles.primaryBtn} disabled={savingLog}>
              <Icon
                icon={
                  savingLog ? "mdi:loading" : editingId ? "mdi:content-save-outline" : "mdi:plus"
                }
                aria-hidden
              />
              {savingLog ? t.saving : editingId ? t.save : t.logSave}
            </button>
          </div>
        ) : null}
      </form>
    );
  };

  const renderHistoryItem = (item) => {
    const logged = item.kind === "logged";
    const failed = !logged && item.status === "failed";
    const toList = asList(item.to_emails);
    const ccList = asList(item.cc_emails);
    const stepName = item.step_id ? stepNames.get(String(item.step_id)) : "";
    const channelLabel = logged ? t.channels[item.channel] || t.channels.other : "";
    const directionLabel = logged && item.direction ? t.directionsShort[item.direction] : "";
    const details = [];
    if (logged) {
      if (item.participants) {
        details.push(
          <span key="with">{formatProjects(t.withLabel, { names: item.participants })}</span>,
        );
      }
    } else {
      details.push(<span key="to">{formatProjects(t.recipients, { to: toList.join(", ") })}</span>);
      if (ccList.length) {
        details.push(<span key="cc">{formatProjects(t.ccLabel, { cc: ccList.join(", ") })}</span>);
      }
    }
    if (stepName) {
      details.push(<span key="step">{formatProjects(t.stepLabel, { name: stepName })}</span>);
    }
    const editing = editingId === item.id;
    return (
      <li
        key={item.id}
        className={`${styles.messageItem} ${logged ? styles.messageItemLogged : ""} ${
          editing ? styles.messageItemEditing : ""
        }`.trim()}
      >
        <span
          className={`${styles.messageIcon} ${failed ? styles.messageIconFailed : ""}`.trim()}
          aria-hidden
        >
          <Icon
            icon={
              logged
                ? CHANNEL_ICONS[item.channel] || CHANNEL_ICONS.other
                : "mdi:email-arrow-right-outline"
            }
          />
        </span>
        <div className={styles.messageMain}>
          <div className={styles.messageHead}>
            <strong className={styles.messageSubject}>{item.subject}</strong>
            {logged ? (
              <span className={`${styles.messageStatus} ${styles.messageStatusLogged}`}>
                <Icon icon="mdi:pencil-outline" aria-hidden />
                {t.statusLogged}
              </span>
            ) : (
              <span
                className={`${styles.messageStatus} ${failed ? styles.messageStatusFailed : ""}`.trim()}
                title={failed ? item.error || "" : undefined}
              >
                <Icon
                  icon={failed ? "mdi:alert-circle-outline" : "mdi:check-circle-outline"}
                  aria-hidden
                />
                {failed ? t.statusFailed : t.statusSent}
              </span>
            )}
          </div>
          <div className={styles.messageMeta}>
            {logged ? (
              <span className={styles.messageChannel}>
                {directionLabel ? `${channelLabel} · ${directionLabel}` : channelLabel}
              </span>
            ) : null}
            <span>{formatDateTime(item.sent_at) || ""}</span>
            {item.sent_by_name ? (
              <span>{formatProjects(t.sentBy, { name: item.sent_by_name })}</span>
            ) : null}
            {logged && item.updated_at ? <span>({t.edited})</span> : null}
          </div>
          {details.length ? <div className={styles.messageMeta}>{details}</div> : null}
          {/* body_html is escaped plain text from the server; sanitized again here. */}
          {item.body_html ? (
            <div
              className={styles.messageBody}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.body_html) }}
            />
          ) : null}
          {logged && canEdit ? (
            <div className={styles.messageActions}>
              <button
                type="button"
                className={styles.messageActionBtn}
                onClick={() => startEdit(item)}
                disabled={editing}
              >
                <Icon icon="mdi:pencil-outline" aria-hidden />
                {t.editEntry}
              </button>
              <button
                type="button"
                className={`${styles.messageActionBtn} ${styles.messageActionDanger}`}
                onClick={() => setPendingDelete(item)}
              >
                <Icon icon="mdi:trash-can-outline" aria-hidden />
                {t.deleteEntry}
              </button>
            </div>
          ) : null}
        </div>
      </li>
    );
  };

  const isLogMode = mode === "log";
  const formTitle = isLogMode ? (editingId ? t.editTitle : t.logTitle) : t.title;

  return (
    <div className={styles.commGrid}>
      <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
        <div className={enterpriseStyles.panelHeader}>
          <div className={`${enterpriseStyles.panelHeaderMain} ${styles.commHeaderMain}`.trim()}>
            <h2 className={enterpriseStyles.panelTitle}>
              <Icon
                icon={isLogMode ? "mdi:notebook-edit-outline" : "mdi:email-edit-outline"}
                className={enterpriseStyles.panelTitleIcon}
                aria-hidden
              />
              {formTitle}
            </h2>
            <p className={styles.sectionHint}>{isLogMode ? t.logHint : t.hint}</p>
          </div>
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
                  onClick={() => switchMode(option.id)}
                >
                  <Icon icon={option.icon} aria-hidden />
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
        {isLogMode ? renderLogForm() : renderEmailForm()}
      </section>

      <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
        <div className={enterpriseStyles.panelHeader}>
          <h2 className={enterpriseStyles.panelTitle}>
            <Icon icon="mdi:history" className={enterpriseStyles.panelTitleIcon} aria-hidden />
            {t.historyTitle}
          </h2>
        </div>
        <div
          className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.scrollBody}`.trim()}
        >
          {loadingMessages ? null : messages.length === 0 ? (
            <p className={styles.emptyText}>{t.historyEmpty}</p>
          ) : (
            <ul className={styles.messageList}>{messages.map(renderHistoryItem)}</ul>
          )}
        </div>
      </section>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={t.deleteTitle}
        message={formatProjects(t.deleteConfirm, { subject: pendingDelete?.subject || "" })}
        confirmLabel={t.deleteEntry}
        variant="danger"
        icon="mdi:trash-can-outline"
        loading={deleting}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
