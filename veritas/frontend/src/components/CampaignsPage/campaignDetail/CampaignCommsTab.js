import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../../UiKit";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { sendCampaignCommunication } from "../../../api/campaigns";
import { Section, Timeline, integrationDetailStyles as kit } from "../../IntegrationDetail";
import { campaignErrorMessage, interpolate } from "../campaignI18n";
import { EVENT_META } from "../campaignModel";
import { getCampaignTemplates, TEMPLATE_AUDIENCE, TEMPLATE_KEYS } from "./campaignDetailI18n";
import styles from "./campaignDetail.module.css";

const AUDIENCES = ["allInScope", "pending", "adminsPending", "custom"];
/** Message sans modèle : objet et texte vides, à écrire soi-même. */
export const FREE_TEMPLATE = "custom";
const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

function isPending(row) {
  return row.outcome === "pending" || row.outcome === "regressed";
}

function inScope(row) {
  return row.outcome !== "outOfScope" && row.outcome !== "left";
}

function addressOf(row) {
  const value = row.mail || row.upn || "";
  return EMAIL_PATTERN.test(value) ? value.toLowerCase() : null;
}

export function audienceRecipients(rows, audience) {
  const pick = {
    allInScope: (row) => inScope(row),
    pending: (row) => isPending(row),
    adminsPending: (row) => row.admin && isPending(row),
  }[audience];
  if (!pick) return [];
  return [...new Set((rows || []).filter(pick).map(addressOf).filter(Boolean))];
}

export function parseRecipients(text) {
  return [
    ...new Set(
      String(text || "")
        .split(/[\s,;]+/)
        .map((value) => value.trim().toLowerCase())
        .filter((value) => EMAIL_PATTERN.test(value)),
    ),
  ];
}

/** Remplit un modèle avec les données de la campagne. */
export function fillTemplate(template, { campaign, shared, formatDate }) {
  const config = campaign.config || {};
  const comm = config.communication || {};
  const methods = (config.methods?.allowed || []).map((key) => shared.methods[key] || key);
  const values = {
    client: campaign.client_name || "",
    deadline: campaign.end_date ? formatDate(campaign.end_date) : "—",
    methods: methods.join(", "),
    preferred: shared.methods[config.methods?.preferred] || shared.methods.authenticator,
    grace: config.enforcement?.gracePeriodDays ?? 14,
    contactName: comm.contactName || "—",
    contactEmail: comm.contactEmail || "",
    support: comm.supportInfo ? `\n${comm.supportInfo}` : "",
  };
  return {
    subject: interpolate(template.subject, values),
    body: interpolate(template.body, values),
  };
}

export default function CampaignCommsTab({
  copy,
  shared,
  campaign,
  usersData,
  events,
  canManage,
  onEventsChange,
}) {
  const locale = useAppLocale();
  const { formatDate } = useAppFormatters();
  const templates = useMemo(() => getCampaignTemplates(locale), [locale]);
  const c = copy.comms;
  const rows = useMemo(() => usersData?.rows || [], [usersData]);
  const hasAccounts = Boolean(usersData?.available);

  const initial = (key) =>
    key === FREE_TEMPLATE
      ? {
          template: key,
          audience: hasAccounts ? "allInScope" : "custom",
          subject: "",
          body: "",
        }
      : {
          template: key,
          audience: hasAccounts ? TEMPLATE_AUDIENCE[key] : "custom",
          ...fillTemplate(templates[key], { campaign, shared, formatDate }),
        };
  const [state, setState] = useState(() => ({ ...initial("announcement"), customText: "" }));
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const recipients = useMemo(
    () =>
      state.audience === "custom"
        ? parseRecipients(state.customText)
        : audienceRecipients(rows, state.audience),
    [rows, state.audience, state.customText],
  );

  // Le destinataire choisi est gardé en passant au message libre (on change juste de texte).
  const chooseTemplate = (key) =>
    setState((prev) => ({
      ...initial(key),
      ...(key === FREE_TEMPLATE ? { audience: prev.audience } : {}),
      customText: prev.customText,
    }));

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(`${state.subject}\n\n${state.body}`);
      showSuccess(c.copied);
    } catch {
      showError(shared.errors.generic);
    }
  };

  const send = async () => {
    setSending(true);
    try {
      const result = await sendCampaignCommunication(campaign.id, {
        recipients,
        subject: state.subject,
        body: state.body,
        template: state.template,
        audience: state.audience,
      });
      onEventsChange(result.events);
      if (result.failed?.length) {
        showError(interpolate(c.partial, { sent: result.sent, failed: result.failed.length }));
      } else {
        showSuccess(interpolate(c.sent, { count: result.sent }));
      }
      setConfirming(false);
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
    } finally {
      setSending(false);
    }
  };

  const history = (events || [])
    .filter((event) => event.type === "communication")
    .map((event) => ({
      id: event.id,
      at: event.created_at,
      tone: "info",
      icon: EVENT_META.communication.icon,
      title: event.payload?.subject || shared.events.communication,
      detail: [
        interpolate(shared.eventDetails.recipients, { sent: event.payload?.sent ?? 0 }),
        event.payload?.failed
          ? interpolate(shared.eventDetails.failed, { failed: event.payload.failed })
          : null,
        event.actor_name,
      ]
        .filter(Boolean)
        .join(" · "),
    }));

  return (
    <div className={styles.commsLayout}>
      <Section
        title={c.title}
        description={c.description}
        icon="mdi:email-edit-outline"
        className={styles.commsPanel}
      >
        <div className={`${styles.form} ${styles.commsForm}`}>
          <div className={styles.field}>
            {c.template}
            <div className={styles.templateList} role="group" aria-label={c.template}>
              {[...TEMPLATE_KEYS, FREE_TEMPLATE].map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`${kit.chip} ${state.template === key ? kit.chipActive : ""}`}
                  aria-pressed={state.template === key}
                  onClick={() => chooseTemplate(key)}
                >
                  {key === FREE_TEMPLATE ? (
                    <Icon icon="mdi:pencil-outline" aria-hidden className={styles.chipIcon} />
                  ) : null}
                  {c.templates[key] || key}
                </button>
              ))}
            </div>
          </div>
          <label className={styles.field}>
            {c.audience}
            <select
              className={styles.select}
              value={state.audience}
              onChange={(event) => setState((prev) => ({ ...prev, audience: event.target.value }))}
            >
              {AUDIENCES.filter((key) => key === "custom" || hasAccounts).map((key) => (
                <option key={key} value={key}>
                  {c.audiences[key]}
                </option>
              ))}
            </select>
            <span className={styles.recipientsMeta}>
              <span>{interpolate(c.recipientsCount, { count: recipients.length })}</span>
              {!hasAccounts ? <span>{c.noAccounts}</span> : null}
            </span>
          </label>
          {state.audience === "custom" ? (
            <label className={styles.field}>
              <small>{c.recipientsHint}</small>
              <textarea
                className={styles.textarea}
                value={state.customText}
                onChange={(event) =>
                  setState((prev) => ({ ...prev, customText: event.target.value }))
                }
              />
            </label>
          ) : null}
          <label className={styles.field}>
            {c.subject}
            <input
              className={styles.input}
              value={state.subject}
              maxLength={200}
              onChange={(event) => setState((prev) => ({ ...prev, subject: event.target.value }))}
            />
          </label>
          <label className={`${styles.field} ${styles.fieldGrow}`}>
            {c.body}
            <textarea
              className={`${styles.textarea} ${styles.textareaGrow}`}
              value={state.body}
              onChange={(event) => setState((prev) => ({ ...prev, body: event.target.value }))}
            />
          </label>
          <div className={styles.formActions}>
            <UiKitButton variant="ghost" icon="mdi:content-copy" onClick={copyMessage}>
              {c.copy}
            </UiKitButton>
            {canManage ? (
              <UiKitButton
                variant="primary"
                icon="mdi:send-outline"
                disabled={
                  !recipients.length || !state.subject.trim() || !state.body.trim() || sending
                }
                onClick={() => setConfirming(true)}
              >
                {sending ? c.sending : c.send}
              </UiKitButton>
            ) : null}
          </div>
        </div>
      </Section>
      <Section title={c.historyTitle} icon="mdi:email-check-outline" className={styles.commsPanel}>
        <Timeline items={history} emptyLabel={c.historyEmpty} />
      </Section>
      <ConfirmModal
        open={confirming}
        title={c.confirmTitle}
        message={interpolate(c.confirmText, { count: recipients.length })}
        confirmLabel={c.send}
        icon="mdi:email-fast-outline"
        loading={sending}
        onClose={() => setConfirming(false)}
        onConfirm={send}
      />
    </div>
  );
}
