import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { getProjectCommunications, sendProjectCommunication } from "../../api/projects";
import { fetchContacts } from "../../api/clients/clients";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { sanitizeHtml } from "../../utils/sanitizeHtml";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./Projects.module.css";
import { formatProjects } from "./projectsI18n";
import { contactDisplayName } from "./projectUtils";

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

function asList(value) {
  return Array.isArray(value) ? value : [];
}

/** Compose an email to the client and keep the history of what was sent (or failed). */
export default function ProjectCommunicationPanel({ project, steps = [], copy, canEdit }) {
  const { formatDateTime } = useAppFormatters();
  const t = copy.detail.communication;
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [contacts, setContacts] = useState([]);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [stepId, setStepId] = useState("");
  const [sending, setSending] = useState(false);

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
        setContacts(list.filter((contact) => String(contact?.email || "").includes("@")));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [project?.client_id]);

  const recipients = useMemo(() => new Set(splitEmails(to).map((e) => e.toLowerCase())), [to]);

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

  return (
    <div className={styles.commGrid}>
      <section className={`${enterpriseStyles.panel} ${styles.fillPanel}`.trim()}>
        <div className={enterpriseStyles.panelHeader}>
          <div className={enterpriseStyles.panelHeaderMain}>
            <h2 className={enterpriseStyles.panelTitle}>
              <Icon
                icon="mdi:email-edit-outline"
                className={enterpriseStyles.panelTitleIcon}
                aria-hidden
              />
              {t.title}
            </h2>
            <p className={styles.sectionHint}>{t.hint}</p>
          </div>
        </div>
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
            {contacts.length ? (
              <div className={styles.contactChips} aria-label={t.contacts}>
                {contacts.slice(0, 12).map((contact) => {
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
            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="project-comm-step">
                {t.step}
              </label>
              <select
                id="project-comm-step"
                className={formStyles.input}
                value={stepId}
                onChange={(event) => setStepId(event.target.value)}
                disabled={!canEdit || sending}
              >
                <option value="">{t.stepNone}</option>
                {steps
                  .filter((step) => step?.id && !String(step.id).startsWith("tmp_"))
                  .map((step) => (
                    <option key={step.id} value={step.id}>
                      {step.name}
                    </option>
                  ))}
              </select>
            </div>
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
            <ul className={styles.messageList}>
              {messages.map((item) => {
                const failed = item.status === "failed";
                const toList = asList(item.to_emails);
                const ccList = asList(item.cc_emails);
                return (
                  <li key={item.id} className={styles.messageItem}>
                    <div className={styles.messageHead}>
                      <strong className={styles.messageSubject}>{item.subject}</strong>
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
                    </div>
                    <div className={styles.messageMeta}>
                      <span>{formatDateTime(item.sent_at) || ""}</span>
                      {item.sent_by_name ? (
                        <span>{formatProjects(t.sentBy, { name: item.sent_by_name })}</span>
                      ) : null}
                    </div>
                    <div className={styles.messageMeta}>
                      <span>{formatProjects(t.recipients, { to: toList.join(", ") })}</span>
                      {ccList.length ? (
                        <span>{formatProjects(t.ccLabel, { cc: ccList.join(", ") })}</span>
                      ) : null}
                    </div>
                    {/* body_html is escaped plain text from the server; sanitized again here. */}
                    <div
                      className={styles.messageBody}
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.body_html || "") }}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
