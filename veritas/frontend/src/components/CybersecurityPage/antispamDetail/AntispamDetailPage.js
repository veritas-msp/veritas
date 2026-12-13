import { useCallback, useEffect, useMemo, useState } from "react";
import { UiKitButton } from "../../UiKit";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { getAntispamProvider } from "../../EnterprisesPage/solutions/antispamFormConfig";
import { resolveAntispamProviderImage } from "../../EnterprisesPage/solutions/antispamSolutionUtils";
import {
  BarList,
  DataView,
  DetailDrawer,
  DrawerGroup,
  Gauge,
  InsightList,
  IntegrationDetailShell,
  IntegrationDetailSkeleton,
  IntegrationEmptyState,
  KeyValueGrid,
  KpiGrid,
  KpiTile,
  MainCell,
  Meter,
  Pill,
  Section,
  SyncButton,
  Timeline,
  formatRelative,
  integrationDetailStyles as kit,
  interpolate,
  rateTone,
  useIntegrationCopy,
} from "../../IntegrationDetail";
import { getAntispamDetailCopy } from "./antispamDetailI18n";
import { useAntispamDetail } from "./useAntispamDetail";
import {
  EXPIRING_SOON_DAYS,
  buildDistributions,
  buildDomainRows,
  buildEmailRows,
  buildInsights,
  buildSenderRows,
  buildServerRows,
  buildSpoolRows,
  buildUserRows,
  daysUntilDate,
  formatBytes,
  licenseChangeDetail,
  parseLooseDate,
  resolveCustomer,
  resolveLicenses,
  summarize,
} from "./antispamDetailModel";

const MAILINBLACK_IMAGE = resolveAntispamProviderImage("mailinblack");
const SPOOL_TONE = { processed: "good", waiting: "warn", quarantined: "danger" };
const SPOOL_ICON = {
  processed: "mdi:email-check-outline",
  waiting: "mdi:email-sync-outline",
  quarantined: "mdi:email-lock-outline",
  other: "mdi:email-outline",
  unknown: "mdi:email-outline",
};
const DOMAIN_TONE = { valid: "good", pending: "warn", error: "danger" };
const MX_TONE = { ok: "good", invalid: "danger" };
const SENDER_TONE = { authorized: "good", banned: "danger" };
const STATUS_TONE = { active: "good", inactive: "danger" };
const ROLE_ICON = {
  admin: "mdi:shield-account-outline",
  manager: "mdi:account-tie-outline",
  user: "mdi:account-outline",
  other: "mdi:account-question-outline",
};
const JOURNAL_META = {
  user_added: { icon: "mdi:account-plus-outline", tone: "info" },
  user_removed: { icon: "mdi:account-minus-outline", tone: "warn" },
  domain_added: { icon: "mdi:web-plus", tone: "info" },
  domain_removed: { icon: "mdi:web-minus", tone: "warn" },
  license_changed: { icon: "mdi:license", tone: "good" },
};
const TABLE_TABS = new Set(["users", "domains", "spools", "senders"]);
const FILTERED_TABS = ["users", "domains", "spools", "senders"];

function useCopy() {
  const locale = useAppLocale();
  return useMemo(() => getAntispamDetailCopy(locale), [locale]);
}

const toTime = (value) => (value ? new Date(value).getTime() : 0);

function expiryTone(days) {
  if (days == null) return "neutral";
  if (days < 0) return "danger";
  return days <= EXPIRING_SOON_DAYS ? "warn" : "neutral";
}

function ExpiryValue({ date, copy }) {
  const { formatDate } = useAppFormatters();
  if (!date) return copy.overview.notProvided;
  const days = daysUntilDate(date);
  return (
    <>
      {formatDate(date)}{" "}
      {days != null ? (
        <Pill tone={expiryTone(days)}>
          {days < 0
            ? interpolate(copy.overview.expiredSince, { count: -days })
            : interpolate(copy.overview.expiresIn, { count: days })}
        </Pill>
      ) : null}
    </>
  );
}

function StatusPill({ status, raw, copy }) {
  return (
    <Pill tone={STATUS_TONE[status] || "neutral"} title={raw || undefined}>
      {copy.status[status] || copy.status.unknown}
    </Pill>
  );
}

function protectionPill(row, copy) {
  const key =
    row.protectedState === true
      ? "protected"
      : row.protectedState === false
        ? "unprotected"
        : "unknown";
  const tone =
    key === "protected" ? "good" : key === "unprotected" && !row.disabled ? "warn" : "neutral";
  return (
    <Pill
      tone={tone}
      icon={
        key === "protected"
          ? "mdi:shield-check-outline"
          : key === "unprotected"
            ? "mdi:shield-off-outline"
            : null
      }
    >
      {copy.users.protection[key]}
    </Pill>
  );
}

function yesNo(value, kitCopy) {
  if (value == null) return null;
  return value ? kitCopy.yes : kitCopy.no;
}

/** Bandeau discret quand Mailinblack refuse ou échoue sur une section précise. */
function SectionNotice({ dashboard, sectionKey, copy }) {
  const status = dashboard?.sections?.[sectionKey]?.status;
  if (status !== "permission_denied" && status !== "error") return null;
  return (
    <p className={kit.note} style={{ padding: "0 1rem 0.6rem" }}>
      {interpolate(copy.sectionUnavailable, { status: copy.sectionStatus[status] })}
    </p>
  );
}

function OverviewTab({
  copy,
  kitCopy,
  summary,
  licenses,
  customer,
  distributions,
  insights,
  journal,
  onTarget,
}) {
  const licenseTone =
    licenses.total && licenses.used != null
      ? licenses.used > licenses.total
        ? "danger"
        : licenses.used / licenses.total >= 0.9
          ? "warn"
          : "good"
      : "neutral";
  const coverageLabel = !summary.users
    ? copy.overview.coverageEmpty
    : summary.coverage == null
      ? copy.overview.coverageUnknown
      : interpolate(copy.overview.coverageCaption, {
          protected: summary.protectedUsers,
          total: summary.activeUsers,
        });
  return (
    <div className={kit.stack}>
      <KpiGrid min={180}>
        <KpiTile
          icon="mdi:account-lock-outline"
          label={copy.kpi.users}
          value={summary.protectedUsers}
          sub={interpolate(copy.kpi.usersSub, summary)}
          tone={rateTone(summary.coverage)}
          onClick={() => onTarget("users", summary.unprotectedUsers ? "unprotected" : "all")}
        />
        <KpiTile
          icon="mdi:web-check"
          label={copy.kpi.domains}
          value={summary.domainsMxOk}
          sub={interpolate(copy.kpi.domainsSub, summary)}
          tone={summary.domainsMxInvalid ? "danger" : summary.domains ? "good" : "neutral"}
          onClick={() => onTarget("domains", summary.domainsMxInvalid ? "mxInvalid" : "all")}
        />
        <KpiTile
          icon="mdi:license"
          label={copy.kpi.licenses}
          value={licenses.used ?? "–"}
          unit={licenses.total != null ? `/ ${licenses.total}` : undefined}
          sub={
            licenses.available != null
              ? interpolate(copy.kpi.licensesSub, { available: licenses.available })
              : copy.kpi.licensesUnknown
          }
          tone={licenseTone === "good" ? "neutral" : licenseTone}
          onClick={() => onTarget("config")}
        />
        <KpiTile
          icon="mdi:email-lock-outline"
          label={copy.kpi.quarantine}
          value={summary.quarantined}
          sub={interpolate(copy.kpi.quarantineSub, summary)}
          tone={summary.waiting ? "warn" : "neutral"}
          onClick={() => onTarget("spools", summary.waiting ? "waiting" : "quarantined")}
        />
        <KpiTile
          icon="mdi:account-check-outline"
          label={copy.kpi.senders}
          value={summary.authorized}
          sub={interpolate(copy.kpi.sendersSub, summary)}
          onClick={() => onTarget("senders", "all")}
        />
      </KpiGrid>

      <div className={kit.gridMain}>
        <Section
          title={copy.overview.attentionTitle}
          description={copy.overview.attentionDescription}
          icon="mdi:clipboard-alert-outline"
        >
          <InsightList
            items={insights.map((insight) => ({
              id: insight.id,
              tone: insight.tone,
              title: interpolate(copy.insights[insight.id]?.title || insight.id, insight),
              detail: interpolate(copy.insights[insight.id]?.detail || "", insight),
              onAction: () => onTarget(insight.target[0], insight.target[1]),
            }))}
          />
        </Section>
        <div className={kit.stack}>
          <Section title={copy.overview.coverageTitle} icon="mdi:shield-half-full">
            <Gauge
              value={summary.coverage}
              tone={rateTone(summary.coverage)}
              label={coverageLabel}
            />
          </Section>
          <Section title={copy.overview.licenseTitle} icon="mdi:license">
            <div className={kit.stack}>
              {licenses.total ? (
                <Meter
                  label={copy.overview.licenseUsed}
                  value={licenses.used ?? 0}
                  max={licenses.total}
                  valueLabel={`${licenses.used ?? "–"} / ${licenses.total}`}
                />
              ) : null}
              <KeyValueGrid
                min={120}
                items={[
                  {
                    key: "available",
                    label: copy.overview.licenseFree,
                    value: licenses.available,
                    hidden: licenses.available == null,
                  },
                  {
                    key: "expiration",
                    label: copy.overview.expiration,
                    value: <ExpiryValue date={licenses.contractExpiration} copy={copy} />,
                  },
                ]}
              />
            </div>
          </Section>
        </div>
      </div>

      <div className={kit.grid2}>
        <Section title={copy.overview.customerTitle} icon="mdi:card-account-mail-outline">
          <KeyValueGrid
            min={150}
            items={[
              { key: "name", label: copy.overview.customerName, value: customer.name },
              { key: "id", label: copy.overview.customerId, value: customer.id, mono: true },
              {
                key: "domain",
                label: copy.overview.customerDomain,
                value: customer.domain,
                mono: true,
              },
              {
                key: "status",
                label: copy.overview.customerStatus,
                value:
                  customer.status === "unknown" ? null : (
                    <StatusPill status={customer.status} raw={customer.statusLabel} copy={copy} />
                  ),
              },
              {
                key: "expiration",
                label: copy.overview.expiration,
                value: customer.expiration ? (
                  <ExpiryValue date={customer.expiration} copy={copy} />
                ) : null,
              },
            ]}
          />
        </Section>
        <Section title={copy.overview.rolesTitle} icon="mdi:account-group-outline">
          <BarList
            items={distributions.userRole.map((entry) => ({
              ...entry,
              label: copy.users.role[entry.key] || entry.key,
              icon: ROLE_ICON[entry.key],
            }))}
            onSelect={(entry) =>
              entry.key === "admin" ? onTarget("users", "admins") : onTarget("users", "all")
            }
            emptyLabel={kitCopy.noData}
          />
        </Section>
      </div>

      <div className={kit.grid2}>
        <Section title={copy.overview.spoolStatusTitle} icon="mdi:email-fast-outline">
          <BarList
            items={distributions.spoolStatus.map((entry) => ({
              ...entry,
              label: copy.spools.status[entry.key] || entry.key,
              icon: SPOOL_ICON[entry.key],
              tone: SPOOL_TONE[entry.key],
            }))}
            onSelect={(entry) => onTarget("spools", SPOOL_TONE[entry.key] ? entry.key : "all")}
            emptyLabel={copy.spools.empty}
          />
        </Section>
        <Section title={copy.overview.spoolCategoryTitle} icon="mdi:tag-multiple-outline">
          <BarList
            items={distributions.spoolCategory.map((entry) => ({
              ...entry,
              label: copy.spools.category[entry.key] || entry.key,
            }))}
            max={6}
            otherLabel="…"
            emptyLabel={copy.spools.empty}
          />
        </Section>
      </div>

      <Section
        title={copy.overview.activityTitle}
        icon="mdi:history"
        action={
          journal.length ? (
            <button type="button" className={kit.linkBtn} onClick={() => onTarget("journal")}>
              {copy.overview.seeJournal}
            </button>
          ) : null
        }
      >
        <Timeline items={journal.slice(0, 6)} limit={6} emptyLabel={copy.overview.activityEmpty} />
      </Section>
    </div>
  );
}

function UserDrawer({ row, emails, copy, onClose }) {
  const { formatDateTime } = useAppFormatters();
  if (!row) return null;
  const d = copy.users.drawer;
  const id = row.id.toLowerCase();
  const email = row.email.toLowerCase();
  const addresses = emails.filter(
    (entry) => entry.userId && (entry.userId === id || entry.userId === email),
  );
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={ROLE_ICON[row.role]}
      iconTone={row.unprotected ? "warn" : row.isProtected ? "good" : null}
      title={row.name}
      subtitle={row.email !== row.name ? row.email : null}
    >
      <div className={kit.cellPills}>
        {protectionPill(row, copy)}
        <Pill tone={row.disabled ? "neutral" : "good"}>{copy.users.status[row.status]}</Pill>
      </div>
      <DrawerGroup title={d.identity}>
        <KeyValueGrid
          min={150}
          items={[
            { key: "email", label: d.email, value: row.email, mono: true },
            { key: "firstName", label: d.firstName, value: row.firstName, hidden: !row.firstName },
            { key: "lastName", label: d.lastName, value: row.lastName, hidden: !row.lastName },
            {
              key: "role",
              label: d.role,
              value:
                row.role === "other" && row.roleLabel ? row.roleLabel : copy.users.role[row.role],
            },
            {
              key: "lastLogin",
              label: d.lastLogin,
              value: row.lastLogin ? formatDateTime(row.lastLogin) : copy.users.never,
            },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.addresses}>
        {addresses.length ? (
          <div className={kit.cellPills}>
            {addresses.map((entry) => (
              <Pill key={entry.id} tone={entry.primary ? "accent" : "neutral"} icon="mdi:at">
                {entry.email}
                {entry.typeKey && !entry.primary
                  ? ` · ${copy.config.emailType[entry.typeKey]}`
                  : ""}
              </Pill>
            ))}
          </div>
        ) : (
          <p className={kit.note}>{d.noAddress}</p>
        )}
      </DrawerGroup>
      {row.disabledProtected ? (
        <DrawerGroup title={d.protection}>
          <p className={kit.note}>{copy.insights.disabledProtected.detail}</p>
        </DrawerGroup>
      ) : null}
    </DetailDrawer>
  );
}

function UsersTab({ copy, kitCopy, rows, emails, dashboard, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.users;
  const hasLogin = rows.some((r) => r.lastLogin);
  const hasAliases = rows.some((r) => r.aliasCount > 0);
  const filters = useMemo(
    () => [
      {
        id: "unprotected",
        label: c.filters.unprotected,
        tone: "warn",
        predicate: (r) => r.unprotected,
      },
      {
        id: "protected",
        label: c.filters.protected,
        tone: "good",
        predicate: (r) => r.isProtected,
      },
      { id: "disabled", label: c.filters.disabled, predicate: (r) => r.disabled },
      {
        id: "disabledProtected",
        label: c.filters.disabledProtected,
        predicate: (r) => r.disabledProtected,
      },
      { id: "admins", label: c.filters.admins, predicate: (r) => r.role === "admin" },
      ...(hasLogin
        ? [{ id: "neverLogged", label: c.filters.neverLogged, predicate: (r) => !r.lastLogin }]
        : []),
    ],
    [c, hasLogin],
  );
  const columns = useMemo(
    () =>
      [
        {
          key: "name",
          label: c.columns.name,
          sortValue: (r) => r.name.toLowerCase(),
          render: (r) => (
            <MainCell
              icon={ROLE_ICON[r.role]}
              tone={r.unprotected ? "warn" : null}
              title={r.name}
              sub={r.email !== r.name ? r.email : null}
            />
          ),
        },
        {
          key: "protection",
          label: c.columns.protection,
          sortValue: (r) => (r.unprotected ? 0 : r.protectedState == null ? 1 : 2),
          render: (r) => protectionPill(r, copy),
        },
        {
          key: "status",
          label: c.columns.status,
          sortValue: (r) => r.status,
          render: (r) =>
            r.disabled ? (
              <Pill tone="neutral" icon="mdi:account-off-outline">
                {c.status.disabled}
              </Pill>
            ) : (
              <span className={r.status === "unknown" ? kit.muted : undefined}>
                {c.status[r.status]}
              </span>
            ),
        },
        {
          key: "role",
          label: c.columns.role,
          sortValue: (r) => r.role,
          render: (r) => (r.role === "other" && r.roleLabel ? r.roleLabel : c.role[r.role]),
        },
        hasAliases
          ? {
              key: "aliases",
              label: c.columns.aliases,
              defaultDirection: "desc",
              sortValue: (r) => r.aliasCount,
              render: (r) =>
                r.aliasCount ? (
                  interpolate(c.aliasCount, { count: r.aliasCount })
                ) : (
                  <span className={kit.muted}>–</span>
                ),
            }
          : null,
        hasLogin
          ? {
              key: "lastLogin",
              label: c.columns.lastLogin,
              defaultDirection: "desc",
              sortValue: (r) => toTime(r.lastLogin),
              render: (r) => (
                <span className={kit.cellNowrap}>
                  {r.lastLogin ? (
                    formatRelative(r.lastLogin, kitCopy)
                  ) : (
                    <span className={kit.muted}>{c.never}</span>
                  )}
                </span>
              ),
            }
          : null,
      ].filter(Boolean),
    [c, copy, kitCopy, hasAliases, hasLogin],
  );
  return (
    <Section flush fill>
      <SectionNotice dashboard={dashboard} sectionKey="users" copy={copy} />
      <DataView
        columns={columns}
        rows={rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.name} ${r.email} ${r.roleLabel}`}
        onRowClick={setSelected}
        isAlert={(r) => r.unprotected}
        initialSort={{ key: "protection", direction: "asc" }}
        emptyIcon="mdi:account-off-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <UserDrawer row={selected} emails={emails} copy={copy} onClose={() => setSelected(null)} />
    </Section>
  );
}

function domainExpiryCell(row, copy) {
  if (!row.expiration) return <span className={kit.muted}>–</span>;
  return <ExpiryValue date={row.expiration} copy={copy} />;
}

function DomainDrawer({ row, copy, kitCopy, onClose }) {
  if (!row) return null;
  const c = copy.domains;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon="mdi:web"
      iconTone={row.issue ? "danger" : row.expiringSoon ? "warn" : "good"}
      title={row.name}
    >
      <div className={kit.cellPills}>
        <Pill tone={DOMAIN_TONE[row.status] || "neutral"} title={row.statusLabel || undefined}>
          {c.status[row.status]}
        </Pill>
        <Pill tone={MX_TONE[row.mx] || "neutral"} icon="mdi:email-arrow-right-outline">
          {c.mx[row.mx]}
        </Pill>
      </div>
      <DrawerGroup title={c.drawer.status}>
        <KeyValueGrid
          min={150}
          items={[
            {
              key: "mxRecords",
              label: c.drawer.mxRecords,
              value: row.mxRecords,
              mono: true,
              hidden: !row.mxRecords,
            },
            { key: "expiration", label: c.drawer.expiration, value: domainExpiryCell(row, copy) },
            { key: "autoRenew", label: c.drawer.autoRenew, value: yesNo(row.autoRenew, kitCopy) },
            { key: "dns", label: c.drawer.dns, value: yesNo(row.dnsManaged, kitCopy) },
          ]}
        />
      </DrawerGroup>
    </DetailDrawer>
  );
}

function DomainsTab({ copy, kitCopy, rows, dashboard, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.domains;
  const filters = useMemo(
    () => [
      {
        id: "issues",
        label: c.filters.issues,
        tone: "danger",
        predicate: (r) => r.issue || r.expiringSoon,
      },
      {
        id: "mxInvalid",
        label: c.filters.mxInvalid,
        tone: "danger",
        predicate: (r) => r.mx === "invalid",
      },
      { id: "expired", label: c.filters.expired, tone: "danger", predicate: (r) => r.expired },
      { id: "expiring", label: c.filters.expiring, tone: "warn", predicate: (r) => r.expiringSoon },
      { id: "error", label: c.filters.error, predicate: (r) => r.status === "error" },
      { id: "pending", label: c.filters.pending, predicate: (r) => r.status === "pending" },
      { id: "noAutoRenew", label: c.filters.noAutoRenew, predicate: (r) => r.autoRenew === false },
    ],
    [c],
  );
  const hasAutoRenew = rows.some((r) => r.autoRenew != null);
  const hasDns = rows.some((r) => r.dnsManaged != null);
  const columns = useMemo(
    () =>
      [
        {
          key: "name",
          label: c.columns.name,
          sortValue: (r) => r.name.toLowerCase(),
          render: (r) => (
            <MainCell
              icon="mdi:web"
              tone={r.issue ? "danger" : r.expiringSoon ? "warn" : null}
              title={r.name}
            />
          ),
        },
        {
          key: "status",
          label: c.columns.status,
          sortValue: (r) => (r.issue ? 0 : r.expiringSoon ? 1 : 2),
          render: (r) => (
            <Pill tone={DOMAIN_TONE[r.status] || "neutral"} title={r.statusLabel || undefined}>
              {c.status[r.status]}
            </Pill>
          ),
        },
        {
          key: "mx",
          label: c.columns.mx,
          sortValue: (r) => r.mx,
          render: (r) => (
            <Pill tone={MX_TONE[r.mx] || "neutral"} title={r.mxRecords || undefined}>
              {c.mx[r.mx]}
            </Pill>
          ),
        },
        {
          key: "expiration",
          label: c.columns.expiration,
          sortValue: (r) => (r.expiration ? toTime(r.expiration) : Number.MAX_SAFE_INTEGER),
          render: (r) => <span className={kit.cellNowrap}>{domainExpiryCell(r, copy)}</span>,
        },
        hasAutoRenew
          ? {
              key: "autoRenew",
              label: c.columns.autoRenew,
              sortValue: (r) => (r.autoRenew == null ? 1 : r.autoRenew ? 2 : 0),
              render: (r) => yesNo(r.autoRenew, kitCopy) || <span className={kit.muted}>–</span>,
            }
          : null,
        hasDns
          ? {
              key: "dns",
              label: c.columns.dns,
              sortValue: (r) => (r.dnsManaged == null ? 1 : r.dnsManaged ? 2 : 0),
              render: (r) => yesNo(r.dnsManaged, kitCopy) || <span className={kit.muted}>–</span>,
            }
          : null,
      ].filter(Boolean),
    [c, copy, kitCopy, hasAutoRenew, hasDns],
  );
  return (
    <Section flush fill>
      <SectionNotice dashboard={dashboard} sectionKey="domains" copy={copy} />
      <DataView
        columns={columns}
        rows={rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.name} ${r.mxRecords}`}
        onRowClick={setSelected}
        isAlert={(r) => r.issue}
        initialSort={{ key: "status", direction: "asc" }}
        emptyIcon="mdi:web-off"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <DomainDrawer
        row={selected}
        copy={copy}
        kitCopy={kitCopy}
        onClose={() => setSelected(null)}
      />
    </Section>
  );
}

function categoryLabel(row, copy) {
  return row.categoryKey ? copy.spools.category[row.categoryKey] : row.category;
}

function SpoolDrawer({ row, copy, onClose }) {
  const { formatDateTime } = useAppFormatters();
  const locale = useAppLocale();
  if (!row) return null;
  const d = copy.spools.drawer;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={SPOOL_ICON[row.status]}
      iconTone={SPOOL_TONE[row.status] || null}
      title={row.subject}
      subtitle={row.receivedAt ? formatDateTime(row.receivedAt) : null}
    >
      <div className={kit.cellPills}>
        <Pill tone={SPOOL_TONE[row.status] || "neutral"} title={row.statusLabel || undefined}>
          {copy.spools.status[row.status]}
        </Pill>
      </div>
      <DrawerGroup title={d.routing}>
        <KeyValueGrid
          min={150}
          items={[
            { key: "sender", label: d.sender, value: row.sender, mono: true },
            { key: "recipient", label: d.recipient, value: row.recipient, mono: true },
            {
              key: "receivedAt",
              label: d.receivedAt,
              value: row.receivedAt ? formatDateTime(row.receivedAt) : null,
            },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.analysis}>
        <KeyValueGrid
          min={150}
          items={[
            { key: "category", label: d.category, value: categoryLabel(row, copy) },
            {
              key: "threat",
              label: d.threat,
              value: row.threat,
              hidden: !row.threat || row.threat === row.category,
            },
            { key: "score", label: d.score, value: row.score, hidden: row.score == null },
            {
              key: "size",
              label: d.size,
              value: formatBytes(row.size, locale),
              hidden: row.size == null,
            },
          ]}
        />
      </DrawerGroup>
    </DetailDrawer>
  );
}

function SpoolsTab({ copy, kitCopy, rows, total, dashboard, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.spools;
  const filters = useMemo(
    () => [
      {
        id: "quarantined",
        label: c.filters.quarantined,
        tone: "danger",
        predicate: (r) => r.status === "quarantined",
      },
      {
        id: "waiting",
        label: c.filters.waiting,
        tone: "warn",
        predicate: (r) => r.status === "waiting",
      },
      {
        id: "processed",
        label: c.filters.processed,
        tone: "good",
        predicate: (r) => r.status === "processed",
      },
      {
        id: "threats",
        label: c.filters.threats,
        predicate: (r) => r.categoryKey === "malware" || r.categoryKey === "phishing",
      },
    ],
    [c],
  );
  const columns = useMemo(
    () => [
      {
        key: "subject",
        label: c.columns.subject,
        sortValue: (r) => r.subject.toLowerCase(),
        render: (r) => (
          <MainCell
            icon={SPOOL_ICON[r.status]}
            tone={r.status === "waiting" ? "warn" : r.status === "quarantined" ? "danger" : null}
            title={r.subject}
            sub={r.threat && r.threat !== r.category ? r.threat : null}
          />
        ),
      },
      {
        key: "status",
        label: c.columns.status,
        sortValue: (r) => r.status,
        render: (r) => (
          <Pill tone={SPOOL_TONE[r.status] || "neutral"} title={r.statusLabel || undefined}>
            {c.status[r.status]}
          </Pill>
        ),
      },
      {
        key: "category",
        label: c.columns.category,
        sortValue: (r) => categoryLabel(r, copy) || "",
        render: (r) => categoryLabel(r, copy) || <span className={kit.muted}>–</span>,
      },
      {
        key: "sender",
        label: c.columns.sender,
        sortValue: (r) => r.sender.toLowerCase(),
        render: (r) => <span className={kit.mono}>{r.sender || "–"}</span>,
      },
      {
        key: "recipient",
        label: c.columns.recipient,
        sortValue: (r) => r.recipient.toLowerCase(),
        render: (r) => <span className={kit.mono}>{r.recipient || "–"}</span>,
      },
      {
        key: "receivedAt",
        label: c.columns.receivedAt,
        defaultDirection: "desc",
        sortValue: (r) => toTime(r.receivedAt),
        render: (r) => (
          <span className={kit.cellNowrap}>
            {r.receivedAt ? formatRelative(r.receivedAt, kitCopy) : "–"}
          </span>
        ),
      },
    ],
    [c, copy, kitCopy],
  );
  return (
    <Section flush fill>
      <SectionNotice dashboard={dashboard} sectionKey="spools" copy={copy} />
      {total > rows.length ? (
        <p className={kit.note} style={{ padding: "0 1rem 0.6rem" }}>
          {interpolate(c.truncated, { count: total })}
        </p>
      ) : null}
      <DataView
        columns={columns}
        rows={rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.subject} ${r.sender} ${r.recipient} ${r.category} ${r.threat}`}
        onRowClick={setSelected}
        isAlert={(r) => r.categoryKey === "malware" || r.categoryKey === "phishing"}
        initialSort={{ key: "receivedAt", direction: "desc" }}
        emptyIcon="mdi:email-off-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <SpoolDrawer row={selected} copy={copy} onClose={() => setSelected(null)} />
    </Section>
  );
}

function SendersTab({ copy, kitCopy, rows, dashboard, filter, onFilterChange }) {
  const c = copy.senders;
  const hasLastSeen = rows.some((r) => r.lastSeen);
  const filters = useMemo(
    () => [
      {
        id: "authorized",
        label: c.filters.authorized,
        tone: "good",
        predicate: (r) => r.status === "authorized",
      },
      {
        id: "banned",
        label: c.filters.banned,
        tone: "danger",
        predicate: (r) => r.status === "banned",
      },
    ],
    [c],
  );
  const columns = useMemo(
    () =>
      [
        {
          key: "email",
          label: c.columns.email,
          sortValue: (r) => r.email.toLowerCase(),
          render: (r) => (
            <MainCell
              icon={
                r.status === "banned" ? "mdi:account-cancel-outline" : "mdi:account-check-outline"
              }
              tone={r.status === "banned" ? "danger" : null}
              title={r.email}
            />
          ),
        },
        {
          key: "status",
          label: c.columns.status,
          sortValue: (r) => r.status,
          render: (r) => (
            <Pill tone={SENDER_TONE[r.status] || "neutral"} title={r.statusLabel || undefined}>
              {c.status[r.status]}
            </Pill>
          ),
        },
        {
          key: "domain",
          label: c.columns.domain,
          sortValue: (r) => r.domain,
          render: (r) => <span className={kit.mono}>{r.domain || "–"}</span>,
        },
        hasLastSeen
          ? {
              key: "lastSeen",
              label: c.columns.lastSeen,
              defaultDirection: "desc",
              sortValue: (r) => toTime(r.lastSeen),
              render: (r) => (
                <span className={kit.cellNowrap}>
                  {r.lastSeen ? formatRelative(r.lastSeen, kitCopy) : "–"}
                </span>
              ),
            }
          : null,
      ].filter(Boolean),
    [c, kitCopy, hasLastSeen],
  );
  return (
    <Section flush fill>
      <SectionNotice dashboard={dashboard} sectionKey="senders" copy={copy} />
      <DataView
        columns={columns}
        rows={rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.email} ${r.domain}`}
        initialSort={{ key: "email", direction: "asc" }}
        emptyIcon="mdi:account-multiple-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
    </Section>
  );
}

function ConfigTab({ copy, licenses, emails, servers, users, dashboard }) {
  const { formatDate } = useAppFormatters();
  const c = copy.config;
  const owners = useMemo(() => {
    const map = new Map();
    for (const user of users) {
      map.set(user.id.toLowerCase(), user.name);
      if (user.email) map.set(user.email.toLowerCase(), user.name);
    }
    return map;
  }, [users]);
  const licenseColumns = useMemo(
    () => [
      {
        key: "product",
        label: c.product,
        sortValue: (r) => r.product,
        render: (r) => <MainCell icon="mdi:package-variant-closed" title={r.product} />,
      },
      {
        key: "seats",
        label: c.seats,
        defaultDirection: "desc",
        sortValue: (r) => r.used ?? 0,
        render: (r) =>
          r.total ? (
            <div style={{ minWidth: 160 }}>
              <Meter
                value={r.used ?? 0}
                max={r.total}
                valueLabel={`${r.used ?? "–"} / ${r.total}`}
              />
            </div>
          ) : (
            (r.used ?? "–")
          ),
      },
      {
        key: "status",
        label: c.status,
        sortValue: (r) => r.status,
        render: (r) =>
          r.status === "unknown" ? (
            <span className={kit.muted}>–</span>
          ) : (
            <StatusPill status={r.status} raw={r.statusLabel} copy={copy} />
          ),
      },
      {
        key: "expiration",
        label: c.expiration,
        sortValue: (r) => toTime(r.expiration),
        render: (r) => (
          <span className={kit.cellNowrap}>{r.expiration ? formatDate(r.expiration) : "–"}</span>
        ),
      },
    ],
    [c, copy, formatDate],
  );
  const emailColumns = useMemo(
    () => [
      {
        key: "email",
        label: c.email,
        sortValue: (r) => r.email.toLowerCase(),
        render: (r) => <MainCell icon="mdi:at" title={r.email} />,
      },
      {
        key: "type",
        label: c.type,
        sortValue: (r) => r.typeKey || r.type,
        render: (r) =>
          r.typeKey ? (
            <Pill tone={r.primary ? "accent" : "neutral"}>{c.emailType[r.typeKey]}</Pill>
          ) : (
            r.type || <span className={kit.muted}>–</span>
          ),
      },
      {
        key: "owner",
        label: c.owner,
        sortValue: (r) => owners.get(r.userId) || "",
        render: (r) => owners.get(r.userId) || <span className={kit.muted}>–</span>,
      },
      {
        key: "domain",
        label: c.domain,
        sortValue: (r) => r.domain,
        render: (r) => <span className={kit.mono}>{r.domain || "–"}</span>,
      },
    ],
    [c, owners],
  );
  const serverColumns = useMemo(
    () => [
      {
        key: "name",
        label: c.server,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => <MainCell icon="mdi:server-network" title={r.name} />,
      },
      {
        key: "ip",
        label: c.ip,
        sortValue: (r) => r.ip,
        render: (r) => <span className={kit.mono}>{r.ip || "–"}</span>,
      },
      { key: "type", label: c.serverType, sortValue: (r) => r.type, render: (r) => r.type || "–" },
      {
        key: "domain",
        label: c.domain,
        sortValue: (r) => r.domain,
        render: (r) => <span className={kit.mono}>{r.domain || "–"}</span>,
      },
      {
        key: "status",
        label: c.status,
        sortValue: (r) => r.status,
        render: (r) =>
          r.status === "unknown" ? (
            <span className={kit.muted}>–</span>
          ) : (
            <Pill tone={DOMAIN_TONE[r.status] || "neutral"} title={r.statusLabel || undefined}>
              {copy.domains.status[r.status]}
            </Pill>
          ),
      },
    ],
    [c, copy],
  );
  return (
    <div className={kit.stack}>
      <Section title={c.licenseTitle} icon="mdi:license">
        <div className={kit.stack}>
          {licenses.total ? (
            <Meter
              label={copy.overview.licenseUsed}
              value={licenses.used ?? 0}
              max={licenses.total}
              valueLabel={`${licenses.used ?? "–"} / ${licenses.total}`}
            />
          ) : null}
          <KeyValueGrid
            min={150}
            items={[
              { key: "used", label: copy.overview.licenseUsed, value: licenses.used },
              { key: "free", label: copy.overview.licenseFree, value: licenses.available },
              {
                key: "expiration",
                label: copy.overview.expiration,
                value: <ExpiryValue date={licenses.contractExpiration} copy={copy} />,
              },
              {
                key: "status",
                label: c.contractStatus,
                value: (
                  <StatusPill
                    status={licenses.contractStatus}
                    raw={licenses.contractStatusLabel}
                    copy={copy}
                  />
                ),
                hidden: licenses.contractStatus === "unknown",
              },
            ]}
          />
          {!licenses.items.length && licenses.total == null ? (
            <p className={kit.note}>{c.noLicense}</p>
          ) : null}
        </div>
      </Section>
      {licenses.items.length ? (
        <Section title={c.licenseItems} icon="mdi:package-variant-closed" flush>
          <DataView
            columns={licenseColumns}
            rows={licenses.items}
            getSearchText={(r) => r.product}
            initialSort={{ key: "seats", direction: "desc" }}
            emptyIcon="mdi:license"
            emptyLabel={c.noLicense}
          />
        </Section>
      ) : null}
      <Section title={c.emailsTitle} description={c.emailsDescription} icon="mdi:at" flush>
        <SectionNotice dashboard={dashboard} sectionKey="emails" copy={copy} />
        <DataView
          columns={emailColumns}
          rows={emails}
          getSearchText={(r) => `${r.email} ${r.domain} ${owners.get(r.userId) || ""}`}
          initialSort={{ key: "email", direction: "asc" }}
          emptyIcon="mdi:email-off-outline"
          emptyLabel={c.emailsEmpty}
          searchPlaceholder={c.emailsSearch}
        />
      </Section>
      <Section
        title={c.serversTitle}
        description={c.serversDescription}
        icon="mdi:server-network"
        flush
      >
        <SectionNotice dashboard={dashboard} sectionKey="servers" copy={copy} />
        <DataView
          columns={serverColumns}
          rows={servers}
          getSearchText={(r) => `${r.name} ${r.ip} ${r.domain} ${r.type}`}
          initialSort={{ key: "name", direction: "asc" }}
          emptyIcon="mdi:server-off"
          emptyLabel={c.serversEmpty}
          searchPlaceholder={c.serversSearch}
        />
      </Section>
    </div>
  );
}

function ManualAntispamView({ item, client, copy, onOpenClient }) {
  const { formatDate } = useAppFormatters();
  const provider = getAntispamProvider(item?.providerId || "manual");
  const image = resolveAntispamProviderImage(item?.providerId, provider);
  const expiration = parseLooseDate(item?.expiration);
  const days = daysUntilDate(expiration);
  const label = item?.nom || item?.name || item?.solution;
  const users = item?.utilisateursProteges;
  const domains = item?.domainesSurveilles;
  const shown = (value) => (value == null || value === "" ? "–" : value);
  return (
    <IntegrationDetailShell
      brand="neutral"
      brandIcon={provider?.icon || "mdi:email-plus-outline"}
      brandImage={image}
      eyebrow={copy.eyebrow}
      title={label || provider?.label || copy.manual.title}
      client={client}
      onOpenClient={onOpenClient}
      meta={[{ key: "mode", icon: "mdi:pencil-outline", label: copy.modes.manual }]}
    >
      <div className={kit.stack}>
        <KpiGrid>
          <KpiTile icon="mdi:account-lock-outline" label={copy.manual.users} value={shown(users)} />
          <KpiTile icon="mdi:web" label={copy.manual.domains} value={shown(domains)} />
          <KpiTile
            icon="mdi:calendar-end"
            label={copy.overview.expiration}
            value={expiration ? formatDate(expiration) : "–"}
            sub={
              days == null
                ? copy.overview.notProvided
                : days < 0
                  ? interpolate(copy.overview.expiredSince, { count: -days })
                  : interpolate(copy.overview.expiresIn, { count: days })
            }
            tone={
              days == null
                ? "neutral"
                : days < 0
                  ? "danger"
                  : days <= EXPIRING_SOON_DAYS
                    ? "warn"
                    : "good"
            }
          />
        </KpiGrid>
        <Section title={copy.manual.title} icon="mdi:information-outline">
          <p className={kit.note}>{copy.manual.text}</p>
          <div style={{ marginTop: "0.75rem" }}>
            <KeyValueGrid
              items={[
                { key: "provider", label: copy.manual.provider, value: provider?.label },
                { key: "label", label: copy.manual.label, value: label },
              ]}
            />
          </div>
        </Section>
      </div>
    </IntegrationDetailShell>
  );
}

export default function AntispamDetailPage({ onNavigate, antispamData }) {
  const copy = useCopy();
  const kitCopy = useIntegrationCopy();
  const { formatDateTime } = useAppFormatters();
  const detail = useAntispamDetail(antispamData);
  const { item, client, live, resolving, missing, isManual, loading, syncing, error } = detail;
  const [tab, setTab] = useState("overview");
  const [filters, setFilters] = useState({
    users: "all",
    domains: "all",
    spools: "all",
    senders: "all",
  });

  useEffect(() => {
    if (!window.updateTabTitle || !item) return;
    window.updateTabTitle("AntispamDetail", {
      clientId: client.id,
      clientName: client.name,
      productName: item.productName,
      customerId: item.customerId,
    });
  }, [client.id, client.name, item]);

  const dashboard = live.dashboard;
  const users = useMemo(() => buildUserRows(dashboard), [dashboard]);
  const domains = useMemo(() => buildDomainRows(dashboard), [dashboard]);
  const spools = useMemo(() => buildSpoolRows(dashboard), [dashboard]);
  const senders = useMemo(() => buildSenderRows(dashboard), [dashboard]);
  const emails = useMemo(() => buildEmailRows(dashboard), [dashboard]);
  const servers = useMemo(() => buildServerRows(dashboard), [dashboard]);
  const licenses = useMemo(() => resolveLicenses(item, dashboard), [item, dashboard]);
  const customer = useMemo(() => resolveCustomer(item, dashboard), [item, dashboard]);
  const summary = useMemo(
    () => summarize({ users, domains, spools, senders, dashboard }),
    [users, domains, spools, senders, dashboard],
  );
  const distributions = useMemo(() => buildDistributions({ users, spools }), [users, spools]);
  const insights = useMemo(
    () => buildInsights({ summary, licenses, customer }),
    [summary, licenses, customer],
  );
  const journal = useMemo(
    () =>
      live.eventLog.map((event) => ({
        id: event.id,
        at: event.at,
        icon: JOURNAL_META[event.type]?.icon || "mdi:history",
        tone: JOURNAL_META[event.type]?.tone || "info",
        title: copy.journal.types[event.type] || event.message,
        detail:
          event.type === "license_changed" ? licenseChangeDetail(event.message) : event.subjectName,
      })),
    [live.eventLog, copy],
  );

  const openClient = useCallback(() => {
    if (client.id && onNavigate)
      onNavigate("ContratDetail", { clientId: client.id, name: client.name });
  }, [client.id, client.name, onNavigate]);

  const goTo = useCallback((nextTab, filter) => {
    setTab(nextTab);
    if (filter && FILTERED_TABS.includes(nextTab)) {
      setFilters((prev) => ({ ...prev, [nextTab]: filter }));
    }
  }, []);

  const setFilter = (key) => (id) => setFilters((prev) => ({ ...prev, [key]: id }));

  const handleSync = async () => {
    const result = await detail.syncAndSave();
    if (result?.ok) showSuccess(copy.syncDone);
    else if (result?.error) showError(interpolate(copy.liveErrorNoCache, { error: result.error }));
  };

  if (missing) {
    return (
      <IntegrationEmptyState
        icon="mdi:email-off-outline"
        title={copy.missing.title}
        text={copy.missing.text}
        action={
          onNavigate ? (
            <UiKitButton variant="secondary" onClick={() => onNavigate("Cybersecurite")}>
              {copy.missing.back}
            </UiKitButton>
          ) : null
        }
      />
    );
  }
  if (!resolving && isManual) {
    return (
      <ManualAntispamView
        item={item}
        client={client}
        copy={copy}
        onOpenClient={client.id && onNavigate ? openClient : null}
      />
    );
  }

  const hasData = Boolean(dashboard);
  const syncedAt = live.lastSync;
  const tabs = [
    { id: "overview", label: copy.tabs.overview, icon: "mdi:view-dashboard-outline" },
    {
      id: "users",
      label: copy.tabs.users,
      icon: "mdi:account-group-outline",
      count: users.length,
      countTone: summary.unprotectedUsers ? "warn" : null,
    },
    {
      id: "domains",
      label: copy.tabs.domains,
      icon: "mdi:web",
      count: domains.length,
      countTone:
        summary.domainsMxInvalid || summary.domainsExpired
          ? "danger"
          : summary.domainsExpiring
            ? "warn"
            : null,
    },
    {
      id: "spools",
      label: copy.tabs.spools,
      icon: "mdi:email-fast-outline",
      count: spools.length,
      countTone: summary.waiting ? "warn" : null,
    },
    {
      id: "senders",
      label: copy.tabs.senders,
      icon: "mdi:account-check-outline",
      count: senders.length,
    },
    { id: "config", label: copy.tabs.config, icon: "mdi:cog-outline" },
    { id: "journal", label: copy.tabs.journal, icon: "mdi:history", count: journal.length || null },
  ];

  let alert = null;
  if (error) {
    alert = {
      tone: hasData ? "warn" : "danger",
      text: interpolate(hasData ? copy.liveError : copy.liveErrorNoCache, { error }),
      action: (
        <UiKitButton variant="ghost" onClick={detail.reload} disabled={loading || syncing}>
          {copy.retry}
        </UiKitButton>
      ),
    };
  }

  const busy = loading || syncing;
  let body;
  if ((resolving || (loading && !hasData)) && !error) {
    body = <IntegrationDetailSkeleton />;
  } else if (tab === "users") {
    body = (
      <UsersTab
        copy={copy}
        kitCopy={kitCopy}
        rows={users}
        emails={emails}
        dashboard={dashboard}
        filter={filters.users}
        onFilterChange={setFilter("users")}
      />
    );
  } else if (tab === "domains") {
    body = (
      <DomainsTab
        copy={copy}
        kitCopy={kitCopy}
        rows={domains}
        dashboard={dashboard}
        filter={filters.domains}
        onFilterChange={setFilter("domains")}
      />
    );
  } else if (tab === "spools") {
    body = (
      <SpoolsTab
        copy={copy}
        kitCopy={kitCopy}
        rows={spools}
        total={summary.spoolsTotal}
        dashboard={dashboard}
        filter={filters.spools}
        onFilterChange={setFilter("spools")}
      />
    );
  } else if (tab === "senders") {
    body = (
      <SendersTab
        copy={copy}
        kitCopy={kitCopy}
        rows={senders}
        dashboard={dashboard}
        filter={filters.senders}
        onFilterChange={setFilter("senders")}
      />
    );
  } else if (tab === "config") {
    body = (
      <ConfigTab
        copy={copy}
        licenses={licenses}
        emails={emails}
        servers={servers}
        users={users}
        dashboard={dashboard}
      />
    );
  } else if (tab === "journal") {
    body = (
      <Section title={copy.journal.title} description={copy.journal.description} icon="mdi:history">
        <Timeline items={journal} emptyLabel={copy.journal.empty} />
      </Section>
    );
  } else {
    body = (
      <OverviewTab
        copy={copy}
        kitCopy={kitCopy}
        summary={summary}
        licenses={licenses}
        customer={customer}
        distributions={distributions}
        insights={insights}
        journal={journal}
        onTarget={goTo}
      />
    );
  }

  return (
    <IntegrationDetailShell
      brand="mailinblack"
      brandIcon="mdi:email-lock-outline"
      brandImage={MAILINBLACK_IMAGE}
      eyebrow={copy.eyebrow}
      title={customer.name || item?.customerName || "Mailinblack"}
      client={client}
      onOpenClient={client.id && onNavigate ? openClient : null}
      meta={[
        {
          key: "mode",
          icon: "mdi:link-variant",
          label: copy.modes[item?.mappingMode] || copy.modes.reseller,
        },
        customer.domain ? { key: "domain", icon: "mdi:web", label: customer.domain } : null,
        {
          key: "sync",
          icon: syncedAt ? "mdi:cloud-check-outline" : "mdi:cloud-off-outline",
          label: syncedAt
            ? interpolate(kitCopy.lastSync, { when: formatRelative(syncedAt, kitCopy) })
            : kitCopy.neverSynced,
          title: syncedAt ? formatDateTime(syncedAt) : undefined,
        },
        loading ? { key: "live", icon: "mdi:loading", label: copy.loading } : null,
      ]}
      actions={
        <SyncButton
          busy={syncing}
          disabled={busy || !client.id}
          onClick={handleSync}
          label={copy.syncSave}
          busyLabel={copy.syncing}
        />
      }
      alert={alert}
      tabs={tabs}
      activeTab={tab}
      onTabChange={setTab}
      tabsLabel={copy.tabsLabel}
      fill={TABLE_TABS.has(tab)}
    >
      {body}
    </IntegrationDetailShell>
  );
}
