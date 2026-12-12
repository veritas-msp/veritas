import { useMemo } from "react";
import { Icon } from "@iconify/react";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  getPortalPriorityVisual,
  getPortalTicketActionRequiredBadge,
} from "./clientPortalTicketUi";
import { PortalBadge } from "./kit/PortalKit";
import styles from "./PortalTicketInfoPanel.module.css";

const STATUS_TONE = {
  new: "accent",
  open: "accent",
  in_progress: "accent",
  pending: "warn",
  resolved: "success",
  closed: "neutral",
};

function Row({ label, children }) {
  if (children == null || children === "") return null;
  return (
    <div className={styles.row}>
      <dt>{String(label || "").replace(/\s*:\s*$/, "")}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Block({ title, children }) {
  return (
    <section className={styles.block}>
      <h2 className={styles.blockTitle}>{title}</h2>
      <dl className={styles.rows}>{children}</dl>
    </section>
  );
}

function validationOutcome(outcome, t) {
  if (outcome === "accepted") return t.validationAccepted;
  if (outcome === "rejected") return t.validationRejected;
  if (outcome === "auto_closed") return t.validationAutoClosed;
  return null;
}

export function portalTicketStatusBadge(ticket, copy) {
  const action = getPortalTicketActionRequiredBadge(ticket, copy);
  if (action) return <PortalBadge tone="warn">{action.label}</PortalBadge>;
  return (
    <PortalBadge tone={STATUS_TONE[ticket?.status] || "neutral"}>
      {copy.getTicketStatus(ticket?.status)}
    </PortalBadge>
  );
}

export default function PortalTicketInfoPanel({ ticket, resolutionPending = false }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.ticket.infoPanel;
  if (!ticket) return null;
  const priority = getPortalPriorityVisual(ticket.priority, copy);
  const messageCount = Array.isArray(ticket.comments) ? ticket.comments.length : 0;
  const validation = ticket.resolutionValidation;
  const channel = copy.getChannelMeta(ticket.channel);
  const date = (value) => (value ? copy.formatPortalDateTime(value) : null);

  return (
    <aside className={styles.aside} aria-label={t.aria}>
      <Block title={t.summary}>
        <Row label={t.status}>{portalTicketStatusBadge(ticket, copy)}</Row>
        <Row label={t.priority}>
          <span className={styles.inline}>
            <Icon icon={priority.icon} aria-hidden />
            {priority.label}
          </span>
        </Row>
        <Row label={t.type}>{copy.getTicketTypeLabel(ticket.type)}</Row>
        <Row label={t.channel}>
          <span className={styles.inline}>
            <Icon icon={channel.icon} aria-hidden />
            {channel.label}
          </span>
        </Row>
        <Row label={t.reference}>#{ticket.ticket_number || ticket.id}</Row>
        <Row label={t.requester}>{ticket.requester_name || null}</Row>
      </Block>

      <Block title={t.dates}>
        <Row label={t.created}>{date(ticket.created_at)}</Row>
        <Row label={t.updated}>{date(ticket.updated_at)}</Row>
        <Row label={t.resolved}>{date(ticket.resolved_at)}</Row>
        <Row label={t.closed}>{date(ticket.closed_at)}</Row>
      </Block>

      {validation && (resolutionPending || !validation.isPending) ? (
        <Block title={t.validationSection}>
          {resolutionPending ? (
            <>
              <Row label={t.status}>
                <PortalBadge tone="warn">{t.validationRequired}</PortalBadge>
              </Row>
              <Row label={t.autoClose}>{date(validation.autoCloseAt)}</Row>
            </>
          ) : (
            <>
              <Row label={t.status}>{validationOutcome(validation.outcome, t)}</Row>
              <Row label={t.respondedAt}>{date(validation.respondedAt)}</Row>
            </>
          )}
        </Block>
      ) : null}

      <Block title={t.activity}>
        <Row label={t.messages}>{copy.formatMessageCount(messageCount)}</Row>
        {ticket.satisfaction?.id || ticket.satisfaction?.rating ? (
          <Row label={t.feedbackRecorded}>
            <Icon icon="mdi:star-check-outline" className={styles.star} aria-hidden />
          </Row>
        ) : null}
      </Block>
    </aside>
  );
}
