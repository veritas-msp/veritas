import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { UiKitButton } from "../../UiKit";
import { useAppFormatters } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { updateCampaignExclusions } from "../../../api/campaigns";
import {
  DataView,
  DetailDrawer,
  DrawerGroup,
  IntegrationEmptyState,
  KeyValueGrid,
  ListPager,
  MainCell,
  Pill,
  Section,
  daysSince,
  formatRelative,
  integrationDetailStyles as kit,
  useIntegrationCopy,
  useListPage,
} from "../../IntegrationDetail";
import { campaignErrorMessage, interpolate } from "../campaignI18n";
import {
  EXCLUSION_REASONS,
  LEVEL_META,
  METHOD_META,
  METHOD_ORDER,
  OUTCOME_META,
} from "../campaignModel";
import styles from "./campaignDetail.module.css";

const STALE_DAYS = 90;

function isStale(row) {
  if (!row.lastSignIn) return true;
  return (daysSince(row.lastSignIn) ?? 0) > STALE_DAYS;
}

function inScope(row) {
  return row.outcome !== "outOfScope" && row.outcome !== "left";
}

function isPending(row) {
  return row.outcome === "pending" || row.outcome === "regressed";
}

export const ACCOUNT_FILTERS = [
  { id: "actionable", tone: "warn", predicate: (row) => isPending(row) },
  { id: "adminsPending", tone: "danger", predicate: (row) => row.admin && isPending(row) },
  { id: "regressed", tone: "danger", predicate: (row) => row.outcome === "regressed" },
  { id: "phoneOnly", tone: "warn", predicate: (row) => inScope(row) && row.level === "phone" },
  { id: "stale", tone: "warn", predicate: (row) => isPending(row) && isStale(row) },
  {
    id: "enrolled",
    tone: "good",
    predicate: (row) => row.outcome === "enrolled" || row.outcome === "upgraded",
  },
  { id: "covered", tone: "good", predicate: (row) => inScope(row) && !isPending(row) },
  { id: "excluded", predicate: (row) => row.scopeReason === "excluded" },
  {
    id: "outOfScope",
    predicate: (row) => row.outcome === "outOfScope" && row.scopeReason !== "excluded",
  },
];

export function MethodIcons({ methods, shared }) {
  const ordered = METHOD_ORDER.filter((key) => methods?.includes(key));
  if (!ordered.length) return <span className={kit.muted}>—</span>;
  return (
    <span className={styles.methodIcons}>
      {ordered.map((key) => (
        <Icon
          key={key}
          icon={METHOD_META[key]?.icon || "mdi:key-outline"}
          className={styles[`methodIcon_${METHOD_META[key]?.level}`] || ""}
          title={shared.methods[key] || key}
          aria-label={shared.methods[key] || key}
        />
      ))}
    </span>
  );
}

export function LevelPill({ level, shared, short = true }) {
  const meta = LEVEL_META[level] || LEVEL_META.none;
  return (
    <Pill tone={meta.tone} icon={meta.icon} title={shared.levelHints[level]}>
      {(short ? shared.levelsShort : shared.levels)[level] || level}
    </Pill>
  );
}

function OutcomePill({ row, shared }) {
  const meta = OUTCOME_META[row.outcome] || OUTCOME_META.pending;
  const label =
    row.outcome === "outOfScope"
      ? shared.scopeReasons[row.scopeReason] || shared.outcomesShort.outOfScope
      : shared.outcomesShort[row.outcome];
  return (
    <Pill tone={meta.tone} icon={meta.icon} title={shared.outcomes[row.outcome]}>
      {label}
    </Pill>
  );
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportCsv(rows, copy, shared, fileName) {
  const header = [
    copy.accounts.columns.account,
    copy.accounts.drawer.upn,
    copy.accounts.drawer.department,
    copy.accounts.admin,
    copy.accounts.columns.level,
    copy.accounts.columns.methods,
    copy.accounts.columns.outcome,
    copy.accounts.columns.lastSignIn,
  ];
  const lines = rows.map((row) =>
    [
      row.name,
      row.upn,
      row.department || "",
      row.admin ? row.roles.join(" / ") || copy.accounts.admin : "",
      shared.levels[row.level] || row.level,
      row.methods.map((m) => shared.methods[m] || m).join(" / "),
      row.outcome === "outOfScope"
        ? shared.scopeReasons[row.scopeReason] || ""
        : shared.outcomes[row.outcome] || row.outcome,
      row.lastSignIn ? String(row.lastSignIn).slice(0, 10) : "",
    ]
      .map(csvCell)
      .join(";"),
  );
  const blob = new Blob([`﻿${[header.join(";"), ...lines].join("\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function AccountDrawer({ row, copy, shared, canManage, campaignId, onDetail, onClose }) {
  const { formatDate } = useAppFormatters();
  const kitCopy = useIntegrationCopy();
  const [reason, setReason] = useState("breakGlass");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const d = copy.accounts.drawer;
  if (!row) return null;

  const submit = async (action) => {
    setSaving(true);
    try {
      const payload =
        action === "exclude"
          ? { add: [{ id: row.id, upn: row.upn, name: row.name }], reason, note }
          : { remove: [row.id] };
      const next = await updateCampaignExclusions(campaignId, payload);
      onDetail(next);
      showSuccess(action === "exclude" ? copy.accounts.excluded : copy.accounts.included);
      onClose();
    } catch (err) {
      showError(campaignErrorMessage(err, shared));
    } finally {
      setSaving(false);
    }
  };

  const levelMeta = LEVEL_META[row.level] || LEVEL_META.none;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={row.admin ? "mdi:shield-account-outline" : "mdi:account-outline"}
      iconTone={levelMeta.tone}
      title={row.name || row.upn}
      subtitle={row.upn}
    >
      <DrawerGroup title={d.protection}>
        <KeyValueGrid
          min={140}
          items={[
            {
              key: "start",
              label: d.startLevel,
              value: row.startLevel ? <LevelPill level={row.startLevel} shared={shared} /> : "—",
              hidden: !row.startLevel,
            },
            {
              key: "current",
              label: d.currentLevel,
              value: <LevelPill level={row.level} shared={shared} />,
            },
            {
              key: "outcome",
              label: copy.accounts.columns.outcome,
              value: <OutcomePill row={row} shared={shared} />,
            },
            {
              key: "default",
              label: d.defaultMethod,
              value: row.defaultMethod
                ? shared.methods[row.defaultMethod] || row.defaultMethod
                : "—",
            },
            {
              key: "pwdless",
              label: d.passwordless,
              value: row.passwordless ? kitCopy.yes : kitCopy.no,
            },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.methods}>
        {row.methods.length ? (
          <ul className={styles.inlineList}>
            {METHOD_ORDER.filter((key) => row.methods.includes(key)).map((key) => (
              <li key={key}>
                <Icon icon={METHOD_META[key]?.icon} aria-hidden /> {shared.methods[key] || key}
                {row.startMethods && !row.startMethods.includes(key) ? (
                  <>
                    {" "}
                    <Pill tone="good">{copy.accounts.newAccount}</Pill>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className={kit.muted}>{d.noMethods}</p>
        )}
      </DrawerGroup>
      <DrawerGroup title={d.identity}>
        <KeyValueGrid
          min={140}
          items={[
            { key: "upn", label: d.upn, value: row.upn, mono: true },
            {
              key: "mail",
              label: d.mail,
              value: row.mail,
              hidden: !row.mail || row.mail === row.upn,
            },
            { key: "dept", label: d.department, value: row.department, hidden: !row.department },
            {
              key: "roles",
              label: d.roles,
              value: row.roles.join(", "),
              hidden: !row.roles.length,
            },
            {
              key: "created",
              label: d.created,
              value: row.created ? formatDate(row.created) : "—",
            },
            {
              key: "signin",
              label: d.lastSignIn,
              value: row.lastSignIn
                ? `${formatDate(row.lastSignIn)} · ${formatRelative(row.lastSignIn, kitCopy)}`
                : copy.accounts.neverSignedIn,
            },
          ]}
        />
      </DrawerGroup>
      {canManage && row.outcome !== "left" ? (
        <DrawerGroup title={row.scopeReason === "excluded" ? d.scope : d.excludeTitle}>
          {row.scopeReason === "excluded" ? (
            <div className={styles.form}>
              <p className={kit.muted}>
                {shared.exclusionReasons[row.exclusion?.reason] || ""}
                {row.exclusion?.note ? ` — ${row.exclusion.note}` : ""}
              </p>
              {row.exclusion?.by ? (
                <p className={kit.muted}>
                  {interpolate(d.excludedBy, {
                    by: row.exclusion.by,
                    date: row.exclusion.at ? formatDate(row.exclusion.at) : "—",
                  })}
                </p>
              ) : null}
              <div>
                <UiKitButton
                  variant="secondary"
                  onClick={() => submit("include")}
                  disabled={saving}
                >
                  {d.include}
                </UiKitButton>
              </div>
            </div>
          ) : row.outcome === "outOfScope" ? (
            <p className={kit.muted}>{shared.scopeReasons[row.scopeReason]}</p>
          ) : (
            <div className={styles.form}>
              <p className={kit.muted}>{d.excludeHint}</p>
              <label className={styles.field}>
                {d.reason}
                <select
                  className={styles.select}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                >
                  {EXCLUSION_REASONS.map((key) => (
                    <option key={key} value={key}>
                      {shared.exclusionReasons[key]}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                {d.note}
                <input
                  className={styles.input}
                  value={note}
                  maxLength={500}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <div>
                <UiKitButton
                  variant="secondary"
                  onClick={() => submit("exclude")}
                  disabled={saving}
                >
                  {d.exclude}
                </UiKitButton>
              </div>
            </div>
          )}
        </DrawerGroup>
      ) : null}
    </DetailDrawer>
  );
}

export default function CampaignAccountsTab({
  copy,
  shared,
  usersData,
  usersLoading,
  campaign,
  canManage,
  filter,
  onFilterChange,
  onDetail,
}) {
  const kitCopy = useIntegrationCopy();
  const [selectedId, setSelectedId] = useState(null);
  const rows = useMemo(() => usersData?.rows || [], [usersData]);
  const filters = useMemo(
    () =>
      ACCOUNT_FILTERS.map((entry) => ({
        ...entry,
        label: copy.accounts.filters[entry.id],
      })),
    [copy],
  );
  const activeFilter =
    filter === "all" || filters.some((entry) => entry.id === filter) ? filter : "actionable";
  const selected = rows.find((row) => row.id === selectedId) || null;
  const exclusions = Object.entries(campaign.config?.scope?.exclusions || {});
  const exclusionsPager = useListPage(exclusions.length);
  const shownExclusions = exclusions.slice(
    exclusionsPager.start,
    exclusionsPager.start + exclusionsPager.pageSize,
  );

  if (!usersLoading && !usersData?.available) {
    return (
      <IntegrationEmptyState
        icon="mdi:account-search-outline"
        title={copy.tabs.accounts}
        text={copy.accounts.unavailable}
      />
    );
  }

  const columns = [
    {
      key: "account",
      label: copy.accounts.columns.account,
      sortValue: (row) => (row.name || row.upn || "").toLowerCase(),
      render: (row) => (
        <MainCell
          icon={
            row.admin
              ? "mdi:shield-account-outline"
              : row.type === "guest"
                ? "mdi:account-arrow-right-outline"
                : "mdi:account-outline"
          }
          tone={isPending(row) ? (row.admin ? "danger" : "warn") : inScope(row) ? "good" : null}
          title={row.name || row.upn}
          sub={
            <span className={kit.cellPills}>
              <span>{row.upn}</span>
              {row.admin ? <Pill tone="accent">{copy.accounts.admin}</Pill> : null}
              {row.type === "guest" ? <Pill>{copy.accounts.guest}</Pill> : null}
              {row.isNew ? <Pill tone="accent">{copy.accounts.newAccount}</Pill> : null}
            </span>
          }
        />
      ),
    },
    {
      key: "level",
      label: copy.accounts.columns.level,
      sortValue: (row) => ["none", "other", "phone", "app", "phishingResistant"].indexOf(row.level),
      render: (row) => <LevelPill level={row.level} shared={shared} />,
      className: kit.cellNowrap,
    },
    {
      key: "methods",
      label: copy.accounts.columns.methods,
      sortValue: (row) => row.methods.length,
      render: (row) => <MethodIcons methods={row.methods} shared={shared} />,
    },
    {
      key: "outcome",
      label: copy.accounts.columns.outcome,
      sortValue: (row) => row.outcome,
      render: (row) => <OutcomePill row={row} shared={shared} />,
      className: kit.cellNowrap,
    },
    {
      key: "lastSignIn",
      label: copy.accounts.columns.lastSignIn,
      sortValue: (row) => (row.lastSignIn ? new Date(row.lastSignIn).getTime() : 0),
      defaultDirection: "desc",
      render: (row) =>
        row.lastSignIn ? (
          <span className={isStale(row) ? kit.muted : ""}>
            {formatRelative(row.lastSignIn, kitCopy)}
          </span>
        ) : (
          <span className={kit.muted}>{copy.accounts.neverSignedIn}</span>
        ),
      className: kit.cellNowrap,
    },
  ];

  const filtered = rows.filter(
    (row) => filters.find((entry) => entry.id === activeFilter)?.predicate(row) ?? true,
  );

  return (
    <div className={kit.stack}>
      <Section flush fill>
        <DataView
          columns={columns}
          rows={rows}
          filters={filters}
          activeFilter={activeFilter}
          onFilterChange={onFilterChange}
          getSearchText={(row) =>
            `${row.name} ${row.upn} ${row.mail || ""} ${row.department || ""} ${row.roles.join(" ")}`
          }
          onRowClick={(row) => setSelectedId(row.id)}
          rowKey={(row) => row.id}
          isAlert={(row) => row.admin && isPending(row)}
          emptyIcon="mdi:account-check-outline"
          emptyLabel={kitCopy.noMatch}
          initialSort={{ key: "account", direction: "asc" }}
          searchPlaceholder={copy.accounts.searchPlaceholder}
          loading={usersLoading && !rows.length}
          paginate
          toolbarExtra={
            <UiKitButton
              variant="ghost"
              icon="mdi:file-delimited-outline"
              disabled={!filtered.length}
              onClick={() =>
                exportCsv(filtered, copy, shared, `${copy.accounts.exportName}-${activeFilter}`)
              }
            >
              {copy.accounts.export}
            </UiKitButton>
          }
        />
      </Section>
      <Section
        title={interpolate(copy.accounts.exclusionsTitle, { count: exclusions.length })}
        icon="mdi:account-cancel-outline"
        flush
      >
        {exclusions.length ? (
          <div>
            {shownExclusions.map(([id, entry]) => (
              <div key={id} className={styles.exclusionItem}>
                <MainCell
                  icon={
                    entry.reason === "breakGlass"
                      ? "mdi:key-alert-outline"
                      : "mdi:account-cancel-outline"
                  }
                  title={entry.name || entry.upn || id}
                  sub={`${shared.exclusionReasons[entry.reason] || ""}${entry.note ? ` — ${entry.note}` : ""}`}
                />
                {rows.some((row) => row.id === id) ? (
                  <button type="button" className={kit.linkBtn} onClick={() => setSelectedId(id)}>
                    {kitCopy.see}
                  </button>
                ) : null}
              </div>
            ))}
            <ListPager pager={exclusionsPager} />
          </div>
        ) : (
          <p className={kit.note}>{copy.accounts.exclusionsEmpty}</p>
        )}
      </Section>
      {selected ? (
        <AccountDrawer
          key={selected.id}
          row={selected}
          copy={copy}
          shared={shared}
          canManage={canManage}
          campaignId={campaign.id}
          onDetail={onDetail}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </div>
  );
}
