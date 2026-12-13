import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  addSenderRule,
  deleteSenderRule,
  fetchSenderRules,
} from "../../../api/integrations/mailFilter";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { Badge, Btn, BtnIcon, Card, Input, Select, Table } from "../AdminUi";
import { getMailFilteringCopy } from "./mailFilteringI18n";
import styles from "./AdminMailFiltering.module.css";

/** "a@b.fr" is an address, "b.fr" / "@b.fr" a domain. */
function guessMatchType(value) {
  return /^[^\s@]+@[^\s@]+$/.test(String(value || "").trim()) ? "email" : "domain";
}

function SenderListCard({ list, rules, copy, locale, onAdded, onRemoved }) {
  const t = copy.senders;
  const isBlock = list === "block";
  const [value, setValue] = useState("");
  const [action, setAction] = useState("quarantine");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const matchType = guessMatchType(value);

  const submit = async (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    setSaving(true);
    try {
      await addSenderRule({ list, matchType, value: value.trim(), action, note: note.trim() });
      toast.success(t.added);
      setValue("");
      setNote("");
      onAdded();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (rule) => {
    try {
      await deleteSenderRule(rule.id);
      toast.success(t.removed);
      onRemoved();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const columns = [
    { key: "value", label: t.colValue, render: (row) => <code>{row.value}</code> },
    {
      key: "matchType",
      label: t.colType,
      width: "110px",
      render: (row) => (row.matchType === "domain" ? t.typeDomain : t.typeEmail),
    },
    ...(isBlock
      ? [
          {
            key: "action",
            label: t.colAction,
            width: "160px",
            render: (row) => (
              <Badge variant={row.action === "reject" ? "warn" : "muted"}>
                {row.action === "reject" ? t.actionReject : t.actionQuarantine}
              </Badge>
            ),
          },
        ]
      : []),
    { key: "note", label: t.colNote, render: (row) => row.note || "—" },
    {
      key: "createdAt",
      label: t.colAdded,
      width: "170px",
      render: (row) =>
        [row.createdAt ? new Date(row.createdAt).toLocaleDateString(locale) : "", row.createdBy]
          .filter(Boolean)
          .join(" · "),
    },
    {
      key: "actions",
      label: "",
      width: "48px",
      render: (row) => (
        <BtnIcon
          icon="mdi:trash-can-outline"
          variant="danger"
          title={t.remove}
          onClick={() => remove(row)}
        />
      ),
    },
  ];

  return (
    <Card
      title={isBlock ? t.blockTitle : t.allowTitle}
      description={isBlock ? t.blockDescription : t.allowDescription}
      noPadding
    >
      <form className={styles.addRow} onSubmit={submit}>
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t.valuePlaceholder}
          aria-label={t.valueLabel}
          spellCheck={false}
        />
        <span className={styles.typeHint}>
          {value.trim() ? (matchType === "domain" ? t.typeDomain : t.typeEmail) : ""}
        </span>
        {isBlock ? (
          <Select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            aria-label={t.actionLabel}
          >
            <option value="quarantine">{t.actionQuarantine}</option>
            <option value="reject">{t.actionReject}</option>
          </Select>
        ) : null}
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t.notePlaceholder}
          aria-label={t.colNote}
        />
        <Btn type="submit" icon="mdi:plus" disabled={saving || !value.trim()}>
          {t.add}
        </Btn>
      </form>
      <Table columns={columns} rows={rules} emptyMessage={isBlock ? t.emptyBlock : t.emptyAllow} />
    </Card>
  );
}

/** Administration › Collecte mail › Filtrage: blocked and allowed senders. */
export default function AdminMailSenderLists() {
  const locale = useAppLocale();
  const copy = useMemo(() => getMailFilteringCopy(locale), [locale]);
  const [rules, setRules] = useState([]);

  const load = useCallback(() => {
    fetchSenderRules()
      .then((payload) => setRules(Array.isArray(payload?.rules) ? payload.rules : []))
      .catch(() => toast.error(copy.senders.loadError));
  }, [copy.senders.loadError]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className={styles.stack}>
      {["block", "allow"].map((list) => (
        <SenderListCard
          key={list}
          list={list}
          rules={rules.filter((rule) => rule.list === list)}
          copy={copy}
          locale={locale}
          onAdded={load}
          onRemoved={load}
        />
      ))}
    </div>
  );
}
