import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  blockQuarantinedSender,
  deleteQuarantined,
  emailDomainOf,
  fetchQuarantine,
  PUBLIC_EMAIL_DOMAINS,
  releaseQuarantined,
} from "../../../api/integrations/mailFilter";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getTicketAutomationConfig } from "../../../utils/tickets/ticketAutomationStorage";
import { normalizeMailCollectSettings } from "../../../utils/tickets/mailCollectSettingsConstants";
import { Badge, BtnIcon, Card, ChoiceGroup, Table, Toolbar } from "../AdminUi";
import { getMailFilteringCopy, interpolate } from "./mailFilteringI18n";
import styles from "./AdminMailFiltering.module.css";

/** Administration › Collecte mail › Quarantaine: messages held by the screening. */
export default function AdminMailQuarantine() {
  const locale = useAppLocale();
  const copy = useMemo(() => getMailFilteringCopy(locale), [locale]);
  const t = copy.quarantine;
  const [status, setStatus] = useState("held");
  const [search, setSearch] = useState("");
  const [messages, setMessages] = useState([]);
  const [busyId, setBusyId] = useState("");
  const retentionDays = normalizeMailCollectSettings(
    getTicketAutomationConfig()?.mailCollectSettings,
  ).quarantineRetentionDays;

  const load = useCallback(() => {
    fetchQuarantine({ status, search: search.trim() })
      .then((payload) => setMessages(Array.isArray(payload?.messages) ? payload.messages : []))
      .catch(() => toast.error(t.loadError));
  }, [status, search, t.loadError]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const run = async (row, action, successMessage) => {
    setBusyId(row.id);
    try {
      const result = await action();
      toast.success(typeof successMessage === "function" ? successMessage(result) : successMessage);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId("");
    }
  };

  const releasedMessage = (result) =>
    result?.ticketNumber
      ? interpolate(t.released, { ticket: result.ticketNumber })
      : t.releasedNoTicket;

  const columns = [
    {
      key: "receivedAt",
      label: t.colDate,
      width: "140px",
      render: (row) =>
        new Date(row.receivedAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }),
    },
    {
      key: "fromAddress",
      label: t.colFrom,
      render: (row) => (
        <div className={styles.sender}>
          {row.fromName ? <strong>{row.fromName}</strong> : null}
          <span>{row.fromAddress || "—"}</span>
        </div>
      ),
    },
    {
      key: "subject",
      label: t.colSubject,
      render: (row) => (
        <div className={styles.subject}>
          <span>{row.subject || "—"}</span>
          {row.preview ? <small title={row.preview}>{row.preview}</small> : null}
        </div>
      ),
    },
    {
      key: "reason",
      label: t.colReason,
      width: "190px",
      render: (row) => (
        <div className={styles.reason}>
          <Badge variant={row.reason.startsWith("blocked") ? "warn" : "muted"}>
            {copy.reasons[row.reason] || row.reason}
          </Badge>
          {row.detail ? <small title={row.detail}>{row.detail}</small> : null}
        </div>
      ),
    },
    {
      key: "actions",
      label: status === "held" ? t.colActions : "",
      width: status === "held" ? "190px" : "170px",
      render: (row) => {
        if (row.status !== "held") {
          return (
            <span className={styles.handled}>
              {row.ticketNumber ? interpolate(t.ticket, { ticket: row.ticketNumber }) : ""}
              {row.handledBy ? ` ${interpolate(t.handledBy, { name: row.handledBy })}` : ""}
            </span>
          );
        }
        const busy = busyId === row.id;
        const domain = emailDomainOf(row.fromAddress);
        return (
          <div className={styles.actions}>
            <BtnIcon
              icon="mdi:ticket-confirmation-outline"
              title={t.release}
              disabled={busy || !row.hasSource}
              onClick={() => run(row, () => releaseQuarantined(row.id), releasedMessage)}
            />
            <BtnIcon
              icon="mdi:account-check-outline"
              title={t.releaseAllow}
              disabled={busy || !row.hasSource || !row.fromAddress}
              onClick={() =>
                run(row, () => releaseQuarantined(row.id, { allowSender: true }), releasedMessage)
              }
            />
            <BtnIcon
              icon="mdi:account-cancel-outline"
              title={t.blockSender}
              disabled={busy || !row.fromAddress}
              onClick={() => run(row, () => blockQuarantinedSender(row.id, "email"), t.blocked)}
            />
            <BtnIcon
              icon="mdi:domain-off"
              title={t.blockDomain}
              disabled={busy || !domain || PUBLIC_EMAIL_DOMAINS.has(domain)}
              onClick={() => run(row, () => blockQuarantinedSender(row.id, "domain"), t.blocked)}
            />
            <BtnIcon
              icon="mdi:trash-can-outline"
              variant="danger"
              title={t.delete}
              disabled={busy}
              onClick={() => run(row, () => deleteQuarantined(row.id), t.deleted)}
            />
          </div>
        );
      },
    },
  ];

  return (
    <Card
      title={t.title}
      description={interpolate(t.description, { days: retentionDays })}
      noPadding
    >
      <div className={styles.filters}>
        <ChoiceGroup
          variant="segment"
          ariaLabel={t.title}
          value={status}
          options={[
            { value: "held", label: t.statusHeld },
            { value: "released", label: t.statusReleased },
            { value: "deleted", label: t.statusDeleted },
          ]}
          onChange={setStatus}
        />
      </div>
      <Toolbar
        search={search}
        searchPlaceholder={t.searchPlaceholder}
        onSearchChange={setSearch}
        meta={String(messages.length)}
      />
      <Table columns={columns} rows={messages} emptyMessage={t.empty} />
    </Card>
  );
}
