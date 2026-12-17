import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  auditExportUrl,
  getAuditEntry,
  getAuditFacets,
  getAuditSettings,
  listAuditEntries,
  saveAuditSettings,
} from "../../../api/platform/auditLog";
import type {
  AuditEntry,
  AuditFacets,
  AuditFilters,
  AuditOperation,
  AuditOrigin,
  AuditPage,
  AuditSettings,
} from "../../../api/platform/auditLog";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { Btn, BtnIcon, Field, Modal, Select } from "../AdminUi";
import ui from "../AdminUi.module.css";
import { fill, getAuditLogCopy } from "./adminAuditLogI18n";
import type { AuditLogCopy } from "./adminAuditLogI18n";
import { auditFieldLabel, auditTableLabel } from "./auditLogLabels";
import s from "./AdminAuditLog.module.css";

type Period = "1d" | "7d" | "30d" | "90d" | "all";
const PERIODS: Period[] = ["1d", "7d", "30d", "90d", "all"];
const PERIOD_DAYS: Record<Period, number> = { "1d": 1, "7d": 7, "30d": 30, "90d": 90, all: 0 };
const OPERATIONS: AuditOperation[] = ["INSERT", "UPDATE", "DELETE"];
const ORIGINS: AuditOrigin[] = ["agents", "portal", "system", "external"];

/** Height of a table row and of the header, as set in the stylesheet. */
const ROW_HEIGHT = 46;
const HEADER_HEIGHT = 38;
const MOBILE_PAGE_SIZE = 20;
const REDACTED = "[redacted]";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Narrows the log to one item, one company or one request. */
type Scope =
  | { kind: "row"; table: string; rowId: string; label: string }
  | { kind: "client"; clientId: string; label: string };

function formatDate(value: string, locale: string, style: "short" | "medium" = "medium"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: style, timeStyle: "medium" }).format(
    new Date(value),
  );
}

function sinceDays(days: number): string | undefined {
  if (!days) return undefined;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function actorName(entry: AuditEntry, copy: AuditLogCopy): string {
  if (entry.actor) return entry.actor.name || entry.actor.email || copy.deletedUser;
  if (entry.task) return copy.tasks[entry.task] || entry.task;
  if (entry.source === "system") return copy.system;
  return copy.sources[entry.source] || entry.source;
}

function initials(name: string): string {
  // Words that start with a letter or digit: "Claude (tests)" gives "C", not "C(".
  const parts = name
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length > 1) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return (parts[0] || name).slice(0, 2).toUpperCase();
}

/** UUIDs are shortened to their first block in the list; the detail shows them whole. */
function shortRowId(rowId: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rowId) ? rowId.slice(0, 8) : rowId;
}

function fieldName(field: string, locale: string): string {
  return auditFieldLabel(field, locale) || field;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Leaves of a JSON value, path → value (objects and arrays opened, a few levels deep). */
function flatten(value: unknown, prefix: string, out: Map<string, unknown>, depth = 0) {
  if ((isPlainObject(value) || Array.isArray(value)) && depth < 6) {
    const entries = Array.isArray(value)
      ? value.map((item, index) => [String(index), item] as const)
      : Object.entries(value);
    if (!entries.length) out.set(prefix, value);
    for (const [key, item] of entries)
      flatten(item, prefix ? `${prefix} › ${key}` : key, out, depth + 1);
    return;
  }
  out.set(prefix, value);
}

interface ChangeRow {
  key: string;
  field: string;
  technical: string;
  before: unknown;
  after: unknown;
}

/** Rows of the detail table: JSON columns changed on both sides show only what moved inside. */
function changeRows(entry: AuditEntry, locale: string): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const [field, pair] of Object.entries(entry.changes || {})) {
    const [before, after] = Array.isArray(pair) ? pair : [null, pair];
    const label = fieldName(field, locale);
    const bothJson =
      entry.operation === "UPDATE" &&
      (isPlainObject(before) || Array.isArray(before)) &&
      (isPlainObject(after) || Array.isArray(after));
    if (!bothJson) {
      rows.push({ key: field, field: label, technical: field, before, after });
      continue;
    }
    const left = new Map<string, unknown>();
    const right = new Map<string, unknown>();
    flatten(before, "", left);
    flatten(after, "", right);
    const paths = [...new Set([...left.keys(), ...right.keys()])];
    for (const path of paths) {
      const a = left.get(path);
      const b = right.get(path);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      rows.push({
        key: `${field}:${path}`,
        field: path ? `${label} › ${path}` : label,
        technical: field,
        before: a ?? null,
        after: b ?? null,
      });
      if (rows.length > 300) break;
    }
  }
  return rows.sort((a, b) => a.field.localeCompare(b.field, locale));
}

function Value({ value, copy, locale }: { value: unknown; copy: AuditLogCopy; locale: string }) {
  if (value === null || value === undefined || value === "") {
    return <span className={s.valueEmpty}>—</span>;
  }
  if (value === REDACTED) {
    return (
      <span className={s.valueRedacted}>
        <Icon icon="mdi:lock-outline" aria-hidden />
        {copy.redacted}
      </span>
    );
  }
  if (typeof value === "boolean") return <span>{value ? copy.yes : copy.no}</span>;
  if (typeof value === "object") {
    return <pre className={s.valueJson}>{JSON.stringify(value, null, 2)}</pre>;
  }
  const text = String(value);
  if (ISO_DATE.test(text) && !Number.isNaN(Date.parse(text))) {
    return <span title={text}>{formatDate(text, locale)}</span>;
  }
  return <span className={s.valueText}>{text}</span>;
}

function OperationChip({ operation, copy }: { operation: AuditOperation; copy: AuditLogCopy }) {
  return (
    <span className={`${s.chip} ${s[`chip_${operation}`]}`}>
      <Icon
        icon={
          operation === "INSERT"
            ? "mdi:plus-circle-outline"
            : operation === "DELETE"
              ? "mdi:delete-outline"
              : "mdi:pencil-outline"
        }
        aria-hidden
      />
      {copy.operations[operation]}
    </span>
  );
}

function Actor({ entry, copy }: { entry: AuditEntry; copy: AuditLogCopy }) {
  const name = actorName(entry, copy);
  const person = Boolean(entry.actor);
  const via = entry.impersonator
    ? fill(copy.impersonatedBy, {
        name: entry.impersonator.name || entry.impersonator.email || copy.deletedUser,
      })
    : "";
  const tag = entry.source === "portal" ? copy.sources.portal : null;
  return (
    <span className={s.actor} title={[entry.actor?.email, via].filter(Boolean).join(" · ")}>
      <span className={`${s.avatar} ${person ? "" : s.avatarSystem}`} aria-hidden>
        {person ? (
          initials(name)
        ) : (
          <Icon icon={entry.source === "system" ? "mdi:cog-outline" : "mdi:web"} />
        )}
      </span>
      <span className={s.actorText}>
        <span className={s.actorName}>{name}</span>
        {tag || via ? (
          <span className={s.actorMeta}>{[tag, via].filter(Boolean).join(" · ")}</span>
        ) : null}
      </span>
    </span>
  );
}

function ItemLabel({ entry, locale }: { entry: AuditEntry; locale: string }) {
  return (
    <span className={s.item}>
      <span className={s.itemType}>{auditTableLabel(entry.table, locale)}</span>
      <span className={s.itemLabel}>
        {entry.rowLabel || (entry.rowId ? `#${shortRowId(entry.rowId)}` : "—")}
      </span>
      {entry.rowLabel && entry.rowId ? (
        <span className={s.itemId}>#{shortRowId(entry.rowId)}</span>
      ) : null}
    </span>
  );
}

function FieldsSummary({
  entry,
  copy,
  locale,
}: {
  entry: AuditEntry;
  copy: AuditLogCopy;
  locale: string;
}) {
  const count = entry.fieldCount ?? entry.fields?.length ?? 0;
  if (entry.operation !== "UPDATE") {
    return <span className={s.muted}>{fill(copy.fieldCount, { n: count })}</span>;
  }
  const shown = (entry.fields || []).slice(0, 3).map((field) => fieldName(field, locale));
  return (
    <span className={s.fields}>
      {shown.join(", ")}
      {count > shown.length ? (
        <span className={s.more}>{fill(copy.more, { n: count - shown.length })}</span>
      ) : null}
    </span>
  );
}

function useFittedPageSize(ref: RefObject<HTMLDivElement | null>): number {
  const [size, setSize] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => {
      if (window.innerWidth < 768) {
        setSize(MOBILE_PAGE_SIZE);
        return;
      }
      const rows = Math.floor((node.clientHeight - HEADER_HEIGHT) / ROW_HEIGHT);
      setSize(Math.max(5, rows));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.metaItem}>
      <span className={s.metaLabel}>{label}</span>
      <span className={s.metaValue}>{children}</span>
    </div>
  );
}

/** Administration → Plateforme → Journal des modifications. */
export default function AdminAuditLog() {
  const locale: string = useAppLocale() || "fr";
  const copy = useMemo(() => getAuditLogCopy(locale), [locale]);

  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [period, setPeriod] = useState<Period>("30d");
  const [actor, setActor] = useState("");
  const [table, setTable] = useState("");
  const [operation, setOperation] = useState<AuditOperation | "">("");
  const [origin, setOrigin] = useState<AuditOrigin | "">("");
  const [scope, setScope] = useState<Scope | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [facets, setFacets] = useState<AuditFacets>({ tables: [], actors: [] });
  const [settings, setSettings] = useState<AuditSettings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ entry: AuditEntry; related: AuditEntry[] } | null>(null);
  const [retentionOpen, setRetentionOpen] = useState(false);
  const [retentionDraft, setRetentionDraft] = useState(365);
  const [savingRetention, setSavingRetention] = useState(false);
  const [exporting, setExporting] = useState(false);

  const tableRef = useRef<HTMLDivElement>(null);
  const pageSize = useFittedPageSize(tableRef);

  useEffect(() => {
    const timer = setTimeout(() => setQ(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filters = useMemo<AuditFilters>(() => {
    const next: AuditFilters = {
      from: sinceDays(PERIOD_DAYS[period]),
      actor,
      table: scope?.kind === "row" ? scope.table : table,
      operation,
      origin,
      q,
    };
    if (scope?.kind === "row") next.rowId = scope.rowId;
    if (scope?.kind === "client") next.clientId = scope.clientId;
    return next;
  }, [period, actor, table, operation, origin, q, scope]);

  useEffect(() => {
    setPage(1);
  }, [filters, pageSize]);

  const requestSeq = useRef(0);
  const load = useCallback(async () => {
    if (!pageSize) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const next = await listAuditEntries(filters, page, pageSize);
      if (seq !== requestSeq.current) return;
      setData(next);
      setFailed(false);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setFailed(true);
      toast.error((err as Error).message || copy.loadError);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [filters, page, pageSize, copy.loadError]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    getAuditFacets()
      .then(setFacets)
      .catch(() => {});
    getAuditSettings()
      .then((value) => {
        setSettings(value);
        setRetentionDraft(value.retentionDays);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    getAuditEntry(selectedId)
      .then((value) => {
        if (!cancelled) setDetail(value);
      })
      .catch((err: Error) => {
        if (!cancelled) toast.error(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const tableOptions = useMemo(
    () =>
      facets.tables
        .map((name) => ({ name, label: auditTableLabel(name, locale) }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    [facets.tables, locale],
  );

  const filtered = Boolean(actor || table || operation || origin || q || scope || period !== "30d");
  const resetFilters = () => {
    setSearchInput("");
    setQ("");
    setPeriod("30d");
    setActor("");
    setTable("");
    setOperation("");
    setOrigin("");
    setScope(null);
  };

  const total = data?.total ?? 0;
  const items = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const rangeStart = total ? (page - 1) * pageSize + 1 : 0;
  const rangeEnd = Math.min(page * pageSize, total);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch(auditExportUrl(filters), { credentials: "include" });
      if (!res.ok) throw new Error(copy.loadError);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `veritas-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const handleSaveRetention = async () => {
    setSavingRetention(true);
    try {
      await saveAuditSettings(retentionDraft);
      setSettings((prev) => (prev ? { ...prev, retentionDays: retentionDraft } : prev));
      toast.success(copy.saved);
      setRetentionOpen(false);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingRetention(false);
    }
  };

  const retentionLabel = settings
    ? copy.retentionChoices[String(settings.retentionDays)] ||
      (settings.retentionDays ? fill(copy.days, { n: settings.retentionDays }) : copy.forever)
    : "…";

  const entry = detail?.entry;
  const rows = entry ? changeRows(entry, locale) : [];

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.headerIcon} aria-hidden>
          <Icon icon="mdi:clipboard-text-clock-outline" />
        </div>
        <div className={s.headerText}>
          <h2 className={s.title}>{copy.title}</h2>
          <p className={s.description}>
            {copy.description}
            <span className={s.hintIcon} title={copy.scopeHint} aria-label={copy.scopeHint}>
              <Icon icon="mdi:information-outline" />
            </span>
          </p>
        </div>
        <div className={s.headerActions}>
          <Btn
            variant="secondary"
            size="sm"
            icon="mdi:history"
            onClick={() => setRetentionOpen(true)}
          >
            {fill(copy.retention, { value: retentionLabel })}
          </Btn>
          <Btn
            variant="secondary"
            size="sm"
            icon={exporting ? "mdi:loading" : "mdi:download-outline"}
            onClick={handleExport}
            disabled={exporting || !total}
          >
            {copy.exportCsv}
          </Btn>
        </div>
      </header>

      <div className={s.filters}>
        <label className={s.search}>
          <Icon icon="mdi:magnify" className={s.searchIcon} aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={copy.searchPlaceholder}
            aria-label={copy.searchPlaceholder}
          />
        </label>
        <Select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {PERIODS.map((key) => (
            <option key={key} value={key}>
              {copy.periods[key]}
            </option>
          ))}
        </Select>
        <Select value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="">{copy.allUsers}</option>
          {facets.actors.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name || person.email || person.id}
            </option>
          ))}
        </Select>
        <Select
          value={scope?.kind === "row" ? scope.table : table}
          onChange={(e) => {
            setScope((prev) => (prev?.kind === "row" ? null : prev));
            setTable(e.target.value);
          }}
        >
          <option value="">{copy.allTypes}</option>
          {tableOptions.map((option) => (
            <option key={option.name} value={option.name}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          value={operation}
          onChange={(e) => setOperation(e.target.value as AuditOperation | "")}
        >
          <option value="">{copy.allActions}</option>
          {OPERATIONS.map((key) => (
            <option key={key} value={key}>
              {copy.operations[key]}
            </option>
          ))}
        </Select>
        <Select value={origin} onChange={(e) => setOrigin(e.target.value as AuditOrigin | "")}>
          <option value="">{copy.allOrigins}</option>
          {ORIGINS.map((key) => (
            <option key={key} value={key}>
              {copy.origins[key]}
            </option>
          ))}
        </Select>
        {filtered ? (
          <button type="button" className={s.reset} onClick={resetFilters}>
            <Icon icon="mdi:filter-remove-outline" aria-hidden />
            {copy.reset}
          </button>
        ) : null}
      </div>

      {scope ? (
        <div className={s.scope}>
          <Icon
            icon={scope.kind === "row" ? "mdi:history" : "mdi:office-building-outline"}
            aria-hidden
          />
          <span>{fill(copy.historyOf, { label: scope.label })}</span>
          <button type="button" onClick={() => setScope(null)} title={copy.clearHistory}>
            <Icon icon="mdi:close" aria-label={copy.clearHistory} />
          </button>
        </div>
      ) : null}

      <div className={s.tableWrap} ref={tableRef}>
        <table className={s.table} aria-busy={loading || undefined}>
          <thead>
            <tr>
              <th className={s.colDate}>{copy.columns.date}</th>
              <th className={s.colBy}>{copy.columns.by}</th>
              <th className={s.colAction}>{copy.columns.action}</th>
              <th>{copy.columns.element}</th>
              <th className={s.colCompany}>{copy.columns.company}</th>
              <th className={s.colFields}>{copy.columns.details}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className={s.row}
                tabIndex={0}
                onClick={() => setSelectedId(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedId(item.id);
                  }
                }}
              >
                <td className={s.colDate}>{formatDate(item.occurredAt, locale, "short")}</td>
                <td className={s.colBy}>
                  <Actor entry={item} copy={copy} />
                </td>
                <td className={s.colAction}>
                  <OperationChip operation={item.operation} copy={copy} />
                </td>
                <td>
                  <ItemLabel entry={item} locale={locale} />
                </td>
                <td className={s.colCompany}>
                  {item.clientName || (item.clientId ? `#${item.clientId}` : "—")}
                </td>
                <td className={s.colFields}>
                  <FieldsSummary entry={item} copy={copy} locale={locale} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !items.length ? (
          <div className={s.empty}>
            <Icon icon={failed ? "mdi:alert-circle-outline" : "mdi:text-box-search-outline"} />
            <span>{failed ? copy.loadError : filtered ? copy.empty : copy.emptyAll}</span>
          </div>
        ) : null}
        {loading && !items.length ? (
          <div className={s.empty}>
            <Icon icon="mdi:loading" className={s.spin} />
          </div>
        ) : null}
      </div>

      <div className={ui.pagination}>
        <div className={ui.paginationLeft}>
          <span className={ui.paginationRange}>
            {fill(copy.range, {
              start: rangeStart.toLocaleString(locale),
              end: rangeEnd.toLocaleString(locale),
              total: total.toLocaleString(locale),
            })}
          </span>
        </div>
        <div className={ui.paginationRight}>
          <BtnIcon
            icon="mdi:chevron-left"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || loading}
          />
          <span className={ui.paginationInfo}>
            {page} / {totalPages}
          </span>
          <BtnIcon
            icon="mdi:chevron-right"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || loading}
          />
        </div>
      </div>

      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        icon="mdi:clipboard-text-clock-outline"
        width="920px"
        eyebrow={
          entry
            ? `${copy.operations[entry.operation]} · ${auditTableLabel(entry.table, locale)}`
            : ""
        }
        title={entry ? entry.rowLabel || (entry.rowId ? `#${entry.rowId}` : "—") : "…"}
        footer={
          entry ? (
            <>
              {entry.clientId && entry.clientName ? (
                <Btn
                  variant="secondary"
                  icon="mdi:office-building-outline"
                  onClick={() => {
                    setScope({
                      kind: "client",
                      clientId: entry.clientId!,
                      label: entry.clientName!,
                    });
                    setSelectedId(null);
                  }}
                >
                  {entry.clientName}
                </Btn>
              ) : null}
              {entry.rowId ? (
                <Btn
                  variant="secondary"
                  icon="mdi:history"
                  onClick={() => {
                    setScope({
                      kind: "row",
                      table: entry.table,
                      rowId: entry.rowId!,
                      label: `${auditTableLabel(entry.table, locale)} ${entry.rowLabel || `#${entry.rowId}`}`,
                    });
                    setSelectedId(null);
                  }}
                >
                  {copy.showHistory}
                </Btn>
              ) : null}
              <Btn variant="primary" onClick={() => setSelectedId(null)}>
                {copy.close}
              </Btn>
            </>
          ) : null
        }
      >
        {entry ? (
          <div className={s.detail}>
            <div className={s.meta}>
              <MetaItem label={copy.detailWhen}>{formatDate(entry.occurredAt, locale)}</MetaItem>
              <MetaItem label={copy.detailBy}>
                <Actor entry={entry} copy={copy} />
                {entry.actor?.email && entry.actor.name ? (
                  <span className={s.muted}> {entry.actor.email}</span>
                ) : null}
              </MetaItem>
              <MetaItem label={copy.detailOrigin}>
                {copy.sources[entry.source] || entry.source}
                {entry.task ? ` · ${copy.tasks[entry.task] || entry.task}` : ""}
              </MetaItem>
              <MetaItem label={copy.detailCompany}>
                {entry.clientName || (entry.clientId ? `#${entry.clientId}` : "—")}
              </MetaItem>
              <MetaItem label={copy.detailElement}>
                {auditTableLabel(entry.table, locale)}
                {entry.rowId ? ` #${entry.rowId}` : ""}
                <span className={s.technical}>{entry.table}</span>
              </MetaItem>
              <MetaItem label={copy.detailRequest}>
                {entry.method || entry.path ? (
                  <code className={s.code}>
                    {entry.method} {entry.path}
                  </code>
                ) : (
                  "—"
                )}
              </MetaItem>
              <MetaItem label={copy.detailIp}>{entry.ip || "—"}</MetaItem>
              <MetaItem label={copy.detailRequestId}>
                {entry.requestId ? <code className={s.code}>{entry.requestId}</code> : "—"}
              </MetaItem>
            </div>

            <h4 className={s.sectionTitle}>
              {entry.operation === "INSERT"
                ? copy.createdValues
                : entry.operation === "DELETE"
                  ? copy.deletedValues
                  : copy.changedValues}
            </h4>
            {rows.length ? (
              <div className={s.diffWrap}>
                <table className={s.diff}>
                  <thead>
                    <tr>
                      <th className={s.diffField}>{copy.field}</th>
                      {entry.operation === "UPDATE" ? (
                        <>
                          <th>{copy.before}</th>
                          <th>{copy.after}</th>
                        </>
                      ) : (
                        <th>{copy.value}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.key}>
                        <td className={s.diffField} title={row.technical}>
                          {row.field}
                        </td>
                        {entry.operation === "UPDATE" ? (
                          <>
                            <td className={s.before}>
                              <Value value={row.before} copy={copy} locale={locale} />
                            </td>
                            <td className={s.after}>
                              <Value value={row.after} copy={copy} locale={locale} />
                            </td>
                          </>
                        ) : (
                          <td>
                            <Value
                              value={entry.operation === "INSERT" ? row.after : row.before}
                              copy={copy}
                              locale={locale}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className={s.muted}>{copy.noFields}</p>
            )}

            {detail.related.length ? (
              <>
                <h4 className={s.sectionTitle}>
                  {fill(copy.related, { n: detail.related.length })}
                </h4>
                <ul className={s.related}>
                  {detail.related.map((other) => (
                    <li key={other.id}>
                      <button type="button" onClick={() => setSelectedId(other.id)}>
                        <OperationChip operation={other.operation} copy={copy} />
                        <ItemLabel entry={other} locale={locale} />
                        <Icon icon="mdi:chevron-right" className={s.relatedArrow} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        ) : (
          <div className={s.empty}>
            <Icon icon="mdi:loading" className={s.spin} />
          </div>
        )}
      </Modal>

      <Modal
        open={retentionOpen}
        onClose={() => setRetentionOpen(false)}
        icon="mdi:history"
        title={copy.retentionTitle}
        width="480px"
        footer={
          <>
            <Btn variant="secondary" onClick={() => setRetentionOpen(false)}>
              {copy.close}
            </Btn>
            <Btn variant="primary" onClick={handleSaveRetention} disabled={savingRetention}>
              {copy.save}
            </Btn>
          </>
        }
      >
        <p className={s.modalText}>{copy.retentionDescription}</p>
        <Field label={copy.retentionLabel}>
          <Select
            value={String(retentionDraft)}
            onChange={(e) => setRetentionDraft(Number(e.target.value))}
          >
            {(settings?.retentionChoices || [30, 90, 180, 365, 730, 1825, 0]).map((days) => (
              <option key={days} value={days}>
                {copy.retentionChoices[String(days)] || fill(copy.days, { n: days })}
              </option>
            ))}
          </Select>
        </Field>
        <p className={s.modalHint}>
          {settings?.total
            ? fill(copy.retentionStats, {
                total: settings.total.toLocaleString(locale),
                date: settings.oldest
                  ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
                      new Date(settings.oldest),
                    )
                  : "—",
              })
            : copy.retentionEmpty}
        </p>
      </Modal>
    </div>
  );
}
