import { useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { blockTicketSender, fetchTicketSender } from "../../../api/integrations/mailFilter";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { ChoiceGroup, Field, Modal, ModalFooter, Switch } from "../../AdminPage/AdminUi";
import { getMailFilteringCopy, interpolate } from "../../AdminPage/mail/mailFilteringI18n";
import styles from "./TicketBlockSenderModal.module.css";

/**
 * "Block the sender" from a ticket, like Zendesk's "Mark as spam" / Freshdesk's "Block":
 * the sender (or their company domain) lands in the block list, their next emails are held or
 * rejected, and the ticket can go to the trash at once.
 */
export default function TicketBlockSenderModal({ open, ticketId, canDelete, onClose, onDone }) {
  const locale = useAppLocale();
  const t = useMemo(() => getMailFilteringCopy(locale).ticketBlock, [locale]);
  const [sender, setSender] = useState(null);
  const [matchType, setMatchType] = useState("email");
  const [action, setAction] = useState("quarantine");
  const [markSpam, setMarkSpam] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !ticketId) return;
    setSender(null);
    setMatchType("email");
    setAction("quarantine");
    setMarkSpam(false);
    fetchTicketSender(ticketId)
      .then(setSender)
      .catch(() => setSender({ email: "", domain: "", publicDomain: false }));
  }, [open, ticketId]);

  const confirm = async () => {
    setSaving(true);
    try {
      await blockTicketSender(ticketId, { matchType, action, markSpam });
      toast.success(markSpam ? t.successSpam : t.success);
      onDone?.({ deleted: markSpam });
    } catch (err) {
      toast.error(err.message || t.error);
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (!saving) onClose?.();
  };
  const hasSender = Boolean(sender?.email);

  return (
    <Modal
      open={open}
      onClose={close}
      title={t.title}
      subtitle={t.subtitle}
      icon="mdi:account-cancel-outline"
      width="500px"
      footer={
        <ModalFooter
          onCancel={close}
          onConfirm={confirm}
          cancelLabel={t.cancel}
          confirmLabel={t.confirm}
          confirmVariant="dangerSolid"
          confirmLoading={saving}
          confirmDisabled={!hasSender || saving}
        />
      }
    >
      {!sender ? (
        <p className={styles.muted}>…</p>
      ) : !hasSender ? (
        <p className={styles.muted}>{t.noSender}</p>
      ) : (
        <div className={styles.body}>
          <Field label={t.senderLabel}>
            <code className={styles.sender}>{sender.email}</code>
          </Field>
          <Field
            label={t.scopeLabel}
            hint={
              sender.publicDomain ? interpolate(t.publicDomain, { domain: sender.domain }) : null
            }
          >
            <ChoiceGroup
              variant="segment"
              ariaLabel={t.scopeLabel}
              value={matchType}
              onChange={setMatchType}
              options={[
                { value: "email", label: t.scopeEmail },
                ...(sender.publicDomain || !sender.domain
                  ? []
                  : [
                      {
                        value: "domain",
                        label: interpolate(t.scopeDomain, { domain: sender.domain }),
                      },
                    ]),
              ]}
            />
          </Field>
          <Field label={t.actionLabel}>
            <ChoiceGroup
              variant="segment"
              ariaLabel={t.actionLabel}
              value={action}
              onChange={setAction}
              options={[
                { value: "quarantine", label: t.actionQuarantine },
                { value: "reject", label: t.actionReject },
              ]}
            />
          </Field>
          {canDelete ? (
            <label className={styles.spamRow}>
              <Switch checked={markSpam} onChange={setMarkSpam} />
              <span>
                <strong>{t.markSpam}</strong>
                <small>{t.markSpamHint}</small>
              </span>
            </label>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
