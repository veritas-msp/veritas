/**
 * Historique des messages d'une campagne : envois faits depuis Veritas et communications
 * faites ailleurs (messagerie du client, Teams, réunion…), en cartes du plus ancien au plus
 * récent. Une carte s'ouvre sur le message entier.
 */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../../UiKit";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import { useAppFormatters } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import {
  addExternalCampaignCommunication,
  deleteExternalCampaignCommunication,
  updateExternalCampaignCommunication,
} from "../../../api/campaigns";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import { campaignErrorMessage, interpolate } from "../campaignI18n";
import {
  COMMUNICATION_CHANNELS,
  byEventDate,
  eventDate,
  isExternalCommunication,
  localDayKey,
} from "../campaignModel";
import styles from "./campaignDetail.module.css";

const CHANNEL_ICONS = {
  email: "mdi:email-outline",
  teams: "mdi:microsoft-teams",
  meeting: "mdi:account-group-outline",
  phone: "mdi:phone-outline",
  letter: "mdi:file-document-outline",
  other: "mdi:message-text-outline",
};

/** Messages de la campagne, du plus ancien au plus récent. */
export function communicationEvents(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => event.type === "communication")
    .slice()
    .sort(byEventDate);
}

function preview(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ce qu'une carte et la fenêtre de lecture affichent d'un message. */
function describe(event, { c, shared, formatDate, formatDateTime }) {
  const p = event.payload || {};
  const external = isExternalCommunication(event);
  const channel = shared.channels[p.channel] || shared.channels.other;
  const recipients = external
    ? p.recipientsText || ""
    : [
        c.audiences[p.audience] || null,
        interpolate(c.card.recipients, { count: p.sent ?? 0 }),
        p.failed ? interpolate(c.card.failed, { count: p.failed }) : null,
      ]
        .filter(Boolean)
        .join(" · ");
  return {
    external,
    subject: p.subject || shared.events.communication,
    body: typeof p.body === "string" ? p.body : null,
    date: external ? formatDate(eventDate(event)) : formatDateTime(event.created_at),
    channel: external ? channel : shared.channels.email,
    icon: external ? CHANNEL_ICONS[p.channel] || CHANNEL_ICONS.other : "mdi:email-fast-outline",
    badge: external ? interpolate(c.card.outside, { channel }) : c.card.veritas,
    recipients,
    template: external ? null : c.templates[p.template] || null,
    author: event.actor_name || "",
    edited:
      external && p.updatedAt
        ? interpolate(c.viewer.edited, { name: p.updatedBy || "—", date: formatDate(p.updatedAt) })
        : null,
  };
}

function DialogShell({
  titleId,
  icon,
  eyebrow,
  title,
  subtitle,
  closeLabel,
  busy,
  onClose,
  children,
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [busy, onClose]);

  return createPortal(
    <div className={formStyles.overlay} role="presentation" onClick={busy ? undefined : onClose}>
      <div
        className={`${formStyles.shell} ${styles.commDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={formStyles.accentBar} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div className={formStyles.headerIconWrap} aria-hidden>
              <Icon icon={icon} />
            </div>
            <div className={formStyles.headerText}>
              {eyebrow ? <p className={formStyles.eyebrow}>{eyebrow}</p> : null}
              <h2 className={`${formStyles.title} ${styles.commDialogTitle}`} id={titleId}>
                {title}
              </h2>
              {subtitle ? <p className={formStyles.subtitle}>{subtitle}</p> : null}
            </div>
          </div>
          <UiKitButton
            square
            variant="secondary"
            className={formStyles.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel}
            icon="mdi:close"
          />
        </header>
        {children}
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}

function MessageViewer({ event, c, shared, canManage, onClose, onEdit, onDelete }) {
  const formatters = useAppFormatters();
  const info = describe(event, { c, shared, ...formatters });
  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(`${info.subject}\n\n${info.body || ""}`.trim());
      showSuccess(c.copied);
    } catch {
      showError(shared.errors.generic);
    }
  };
  const rows = [
    [c.viewer.date, info.date],
    [c.viewer.channel, info.channel],
    [c.viewer.recipients, info.recipients],
    [c.viewer.template, info.template],
    [c.viewer.author, info.author],
  ].filter(([, value]) => value);

  return (
    <DialogShell
      titleId="campaign-comm-viewer-title"
      icon={info.icon}
      eyebrow={info.external ? c.viewer.eyebrowOutside : c.viewer.eyebrowVeritas}
      title={info.subject}
      closeLabel={c.viewer.close}
      onClose={onClose}
    >
      <div className={`${formStyles.content} ${styles.commViewerBody}`}>
        <dl className={styles.commViewerMeta}>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {info.body && info.body.trim() ? (
          <div className={styles.commViewerText}>{info.body}</div>
        ) : (
          <p className={styles.commViewerEmpty}>
            {info.external ? c.viewer.noBodyOutside : c.viewer.noBody}
          </p>
        )}
        {info.edited ? <p className={styles.commViewerEdited}>{info.edited}</p> : null}
      </div>
      <footer className={formStyles.footer}>
        {info.external && canManage ? (
          <UiKitButton variant="ghost" icon="mdi:delete-outline" onClick={onDelete}>
            {c.viewer.delete}
          </UiKitButton>
        ) : (
          <span className={formStyles.footerHint} aria-hidden />
        )}
        <div className={formStyles.footerActions}>
          <UiKitButton variant="secondary" icon="mdi:content-copy" onClick={copyMessage}>
            {c.viewer.copy}
          </UiKitButton>
          {info.external && canManage ? (
            <UiKitButton variant="secondary" icon="mdi:pencil-outline" onClick={onEdit}>
              {c.viewer.edit}
            </UiKitButton>
          ) : null}
          <UiKitButton variant="primary" onClick={onClose}>
            {c.viewer.close}
          </UiKitButton>
        </div>
      </footer>
    </DialogShell>
  );
}

function ExternalForm({ c, shared, campaignId, event, draft, onClose, onSaved }) {
  const t = c.external;
  const today = localDayKey();
  const [form, setForm] = useState(() => {
    const p = event?.payload || {};
    return {
      occurredAt: p.occurredAt || today,
      channel: COMMUNICATION_CHANNELS.includes(p.channel) ? p.channel : "email",
      recipientsText: p.recipientsText || "",
      subject: p.subject || "",
      body: p.body || "",
    };
  });
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const hasDraft = !event && Boolean(draft?.subject?.trim() || draft?.body?.trim());
  const ready = Boolean(form.occurredAt) && form.occurredAt <= today && form.subject.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    try {
      const result = event
        ? await updateExternalCampaignCommunication(campaignId, event.id, form)
        : await addExternalCampaignCommunication(campaignId, form);
      showSuccess(event ? t.updated : t.added);
      onSaved(result.events);
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
      setSaving(false);
    }
  };

  return (
    <DialogShell
      titleId="campaign-comm-external-title"
      icon="mdi:email-plus-outline"
      eyebrow={t.eyebrow}
      title={event ? t.editTitle : t.addTitle}
      subtitle={event ? null : t.subtitle}
      closeLabel={t.cancel}
      busy={saving}
      onClose={onClose}
    >
      <form className={styles.commExternalForm} onSubmit={submit}>
        <div className={`${formStyles.content} ${styles.commExternalBody}`}>
          <div className={formStyles.fieldGrid2}>
            <div className={formStyles.field}>
              <label
                className={`${formStyles.label} ${formStyles.labelRequired}`}
                htmlFor="comm-external-date"
              >
                {t.date}
              </label>
              <input
                id="comm-external-date"
                type="date"
                className={formStyles.input}
                value={form.occurredAt}
                max={today}
                required
                onChange={set("occurredAt")}
              />
            </div>
            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="comm-external-channel">
                {t.channel}
              </label>
              <select
                id="comm-external-channel"
                className={formStyles.input}
                value={form.channel}
                onChange={set("channel")}
              >
                {COMMUNICATION_CHANNELS.map((key) => (
                  <option key={key} value={key}>
                    {shared.channels[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="comm-external-recipients">
              {t.recipients}
            </label>
            <input
              id="comm-external-recipients"
              className={formStyles.input}
              value={form.recipientsText}
              maxLength={300}
              placeholder={t.recipientsPlaceholder}
              onChange={set("recipientsText")}
            />
          </div>
          <div className={formStyles.field}>
            <label
              className={`${formStyles.label} ${formStyles.labelRequired}`}
              htmlFor="comm-external-subject"
            >
              {t.subject}
            </label>
            <input
              id="comm-external-subject"
              className={formStyles.input}
              value={form.subject}
              maxLength={200}
              required
              onChange={set("subject")}
            />
          </div>
          <div className={formStyles.field}>
            <span className={styles.commExternalBodyHead}>
              <label className={formStyles.label} htmlFor="comm-external-body">
                {t.body}
              </label>
              {hasDraft ? (
                <button
                  type="button"
                  className={styles.commDraftLink}
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      subject: draft.subject || prev.subject,
                      body: draft.body || prev.body,
                    }))
                  }
                >
                  <Icon icon="mdi:text-box-plus-outline" aria-hidden />
                  {t.useDraft}
                </button>
              ) : null}
            </span>
            <textarea
              id="comm-external-body"
              className={`${formStyles.input} ${styles.commExternalText}`}
              value={form.body}
              maxLength={20000}
              placeholder={t.bodyPlaceholder}
              onChange={set("body")}
            />
          </div>
        </div>
        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint} aria-hidden />
          <div className={formStyles.footerActions}>
            <UiKitButton variant="secondary" onClick={onClose} disabled={saving}>
              {t.cancel}
            </UiKitButton>
            <UiKitButton
              type="submit"
              variant="primary"
              icon="mdi:content-save-outline"
              disabled={!ready || saving}
            >
              {saving ? t.saving : t.save}
            </UiKitButton>
          </div>
        </footer>
      </form>
    </DialogShell>
  );
}

export default function CampaignCommsHistory({
  c,
  shared,
  campaignId,
  events,
  canManage,
  draft,
  onEventsChange,
}) {
  const formatters = useAppFormatters();
  const messages = useMemo(() => communicationEvents(events), [events]);
  const [openId, setOpenId] = useState(null);
  // null | { event: null } (ajout) | { event } (modification)
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [removing, setRemoving] = useState(false);
  const opened = messages.find((event) => event.id === openId) || null;

  const remove = async () => {
    if (!deleting) return;
    setRemoving(true);
    try {
      const result = await deleteExternalCampaignCommunication(campaignId, deleting.id);
      onEventsChange(result.events);
      showSuccess(c.external.deleted);
      setDeleting(null);
      setOpenId(null);
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <div className={styles.commHistoryHead}>
        <p className={styles.commHistoryHint}>{messages.length ? c.historyHint : null}</p>
        {canManage ? (
          <UiKitButton
            variant="secondary"
            icon="mdi:plus"
            aria-label={c.addExternalAria}
            title={c.addExternalAria}
            onClick={() => setEditing({ event: null })}
          >
            {c.addExternal}
          </UiKitButton>
        ) : null}
      </div>
      {messages.length ? (
        <ol className={styles.commList}>
          {messages.map((event) => {
            const info = describe(event, { c, shared, ...formatters });
            const text = preview(info.body);
            return (
              <li key={event.id}>
                <button
                  type="button"
                  className={`${styles.commCard} ${info.external ? styles.commCardOutside : ""}`}
                  onClick={() => setOpenId(event.id)}
                >
                  <span className={styles.commCardTop}>
                    <span className={styles.commCardDate}>
                      <Icon icon={info.icon} aria-hidden />
                      {info.date}
                    </span>
                    <span className={styles.commCardBadge}>{info.badge}</span>
                  </span>
                  <strong className={styles.commCardSubject}>{info.subject}</strong>
                  {text ? (
                    <span className={styles.commCardPreview}>{text}</span>
                  ) : !info.external ? (
                    <span className={`${styles.commCardPreview} ${styles.commCardMuted}`}>
                      {c.card.noBody}
                    </span>
                  ) : null}
                  {info.recipients || info.author ? (
                    <span className={styles.commCardMeta}>
                      {[info.recipients, info.author].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className={styles.commEmpty}>{c.historyEmpty}</p>
      )}

      {opened && !editing && !deleting ? (
        <MessageViewer
          event={opened}
          c={c}
          shared={shared}
          canManage={canManage}
          onClose={() => setOpenId(null)}
          onEdit={() => setEditing({ event: opened })}
          onDelete={() => setDeleting(opened)}
        />
      ) : null}
      {editing ? (
        <ExternalForm
          c={c}
          shared={shared}
          campaignId={campaignId}
          event={editing.event}
          draft={draft}
          onClose={() => setEditing(null)}
          onSaved={(nextEvents) => {
            onEventsChange(nextEvents);
            setEditing(null);
          }}
        />
      ) : null}
      <ConfirmModal
        open={Boolean(deleting)}
        title={c.external.deleteTitle}
        message={c.external.deleteText}
        confirmLabel={c.viewer.delete}
        variant="danger"
        icon="mdi:delete-outline"
        loading={removing}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
      />
    </>
  );
}
