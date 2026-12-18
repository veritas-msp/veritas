import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { UiKitButton } from "../../UiKit";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { sanitizeRemediationHtml } from "../../../utils/sanitizeHtml";
import { askConfirm } from "../../Misc/PromptDialog/askText";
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
  daysSince,
  daysUntil,
  formatNumber,
  formatPct,
  formatRelative,
  integrationDetailStyles as kit,
  interpolate,
  rateTone,
  useIntegrationCopy,
} from "../../IntegrationDetail";
import { getTenantDetailCopy } from "./tenantDetailI18n";
import { adminRoleLabel, adminRolesRank, groupAdminRoles } from "./adminRoles";
import { useTenantDetail } from "./useTenantDetail";
import {
  SECRET_WARN_DAYS,
  STRONG_METHODS,
  buildAdminRows,
  buildCollabSummary,
  buildInsights,
  buildLicenseRows,
  buildMailSummary,
  buildRecommendationRows,
  buildSignInBuckets,
  buildUserRows,
  formatBytes,
  normalizeSnapshot,
  resolveMfaCoverage,
  resolvePrimaryDomain,
  resolveSecureScore,
  scoreTone,
  shortTenantId,
  summarizeLicenses,
  summarizeUsers,
} from "./tenantDetailModel";

const TABLE_TABS = new Set(["users", "licenses"]);
const MFA_ISSUES = new Set(["adminNoMfa", "noMfa", "weakMfa"]);
const ISSUE_TONE = {
  adminNoMfa: "danger",
  noMfa: "warn",
  weakMfa: "neutral",
  disabledLicensed: "warn",
  idleLicensed: "warn",
  inactive: "neutral",
  neverSignedIn: "neutral",
};
const STATUS_RANK = { danger: 0, warn: 1, good: 2, neutral: 3 };
const METHOD_ICON = {
  authenticator: "mdi:cellphone-key",
  fido2: "mdi:key-variant",
  windowsHello: "mdi:microsoft-windows",
  softwareOath: "mdi:numeric",
  hardwareOath: "mdi:key-chain-variant",
  phone: "mdi:phone-message-outline",
  email: "mdi:email-outline",
  tap: "mdi:timer-lock-outline",
  platformCredential: "mdi:laptop",
  certificate: "mdi:certificate-outline",
  other: "mdi:help-circle-outline",
};
const RECO_STATE = {
  done: { tone: "good", icon: "mdi:check-circle-outline" },
  inProgress: { tone: "accent", icon: "mdi:progress-wrench" },
  accepted: { tone: "neutral", icon: "mdi:shield-half-full" },
  todo: { tone: "neutral", icon: "mdi:shield-alert-outline" },
};
const PRIORITY_TONE = { 3: "danger", 2: "warn", 1: "neutral", 0: "neutral" };
const CHART_TOOLTIP_STYLE = {
  background: "var(--msp-surface)",
  border: "1px solid var(--msp-border-light)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--msp-text)",
};
const AXIS_TICK = { fill: "var(--msp-muted)", fontSize: 11 };

const tableTone = (status) => (status === "danger" || status === "warn" ? status : null);

function displayIssues(issues, { excludeMfa = false } = {}) {
  let list = issues;
  if (list.includes("idleLicensed")) {
    list = list.filter((issue) => issue !== "inactive" && issue !== "neverSignedIn");
  }
  if (excludeMfa) list = list.filter((issue) => !MFA_ISSUES.has(issue));
  return list;
}

function userIcon(row) {
  if (!row.enabled) return "mdi:account-off-outline";
  if (row.isService) return "mdi:robot-outline";
  if (row.isGuest) return "mdi:account-arrow-right-outline";
  if (row.isAdmin) return "mdi:shield-account-outline";
  return "mdi:account-outline";
}

function mfaRank(mfa) {
  if (!mfa) return 2;
  if (!mfa.has) return 0;
  return mfa.strong ? 3 : 1;
}

function MfaPill({ mfa, copy }) {
  const c = copy.users.mfa;
  if (!mfa) return <Pill tone="neutral">{c.unknown}</Pill>;
  if (!mfa.has) {
    return (
      <Pill tone="danger" icon="mdi:shield-off-outline">
        {c.none}
      </Pill>
    );
  }
  if (!mfa.strong) {
    return (
      <Pill tone="warn" icon="mdi:shield-alert-outline">
        {c.weak}
      </Pill>
    );
  }
  return (
    <Pill tone="good" icon="mdi:shield-check-outline">
      {c.strong}
    </Pill>
  );
}

/**
 * Rôles d'administration en pastilles à icône, du plus large au plus étroit : une par
 * domaine avec son libellé court (Exchange, Teams, Facturation…), le nom Entra en
 * infobulle ; `full` : une par rôle, avec son nom Entra. Au-delà de `max`, « +N ».
 */
function AdminRolePills({ roles, copy, max = 3, full = false }) {
  const labels = copy.users.adminRoles;
  const groups = groupAdminRoles(roles);
  if (!groups.length) {
    return (
      <Pill tone="accent" icon="mdi:shield-account-outline">
        {copy.users.kind.admin}
      </Pill>
    );
  }
  const entries = full
    ? groups.flatMap((group) => group.roles.map((role) => ({ ...group, key: role, roles: [role] })))
    : groups;
  const rest = entries.slice(max);
  return (
    <>
      {entries.slice(0, max).map((entry) => (
        <Pill
          key={entry.key}
          tone={entry.domain === "global" ? "warn" : "accent"}
          icon={entry.icon}
          title={entry.roles.join("\n")}
        >
          {full ? entry.roles[0] : adminRoleLabel(entry, labels)}
        </Pill>
      ))}
      {rest.length ? (
        <Pill tone="neutral" title={rest.flatMap((entry) => entry.roles).join("\n")}>
          +{rest.length}
        </Pill>
      ) : null}
    </>
  );
}

/** Libellés courts des rôles d'un compte, pour la recherche (« facturation », « teams »…). */
function adminRoleSearchText(roles, copy) {
  return groupAdminRoles(roles)
    .map((group) => adminRoleLabel(group, copy.users.adminRoles))
    .join(" ");
}

function KindPill({ row, copy }) {
  const k = copy.users.kind;
  if (!row.enabled) {
    return (
      <>
        <Pill tone="neutral">{k.disabled}</Pill>
        {row.isAdmin ? <AdminRolePills roles={row.roles} copy={copy} max={2} /> : null}
      </>
    );
  }
  if (row.isAdmin) return <AdminRolePills roles={row.roles} copy={copy} />;
  if (row.isService) return <Pill tone="neutral">{k.service}</Pill>;
  if (row.isGuest) return <Pill tone="neutral">{k.guest}</Pill>;
  return null;
}

function MoreList({ items, render, max = 1 }) {
  if (!items.length) return null;
  const rest = items.length - max;
  return (
    <span className={kit.cellPills}>
      {items.slice(0, max).map(render)}
      {rest > 0 ? <Pill tone="neutral">+{rest}</Pill> : null}
    </span>
  );
}

/** Série temporelle quotidienne : une seule échelle, tons de série du kit. */
function DailyChart({ data, series, locale }) {
  const { formatDate } = useAppFormatters();
  const dateLocale = locale === "en" ? "en-GB" : "fr-FR";
  const tick = (value) =>
    new Date(value).toLocaleDateString(dateLocale, { day: "2-digit", month: "short" });
  return (
    <div style={{ width: "100%", height: 240 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--msp-border-light)" />
          <XAxis
            dataKey="date"
            tickFormatter={tick}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            minTickGap={28}
          />
          <YAxis
            width={48}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
            tickFormatter={(value) => formatNumber(value, locale)}
          />
          <Tooltip
            labelFormatter={(value) => formatDate(value)}
            formatter={(value, name) => [formatNumber(value, locale), name]}
            contentStyle={CHART_TOOLTIP_STYLE}
            labelStyle={{ color: "var(--msp-text)", fontWeight: 600 }}
            itemStyle={{ color: "var(--msp-text)" }}
            cursor={{ stroke: "var(--msp-border-light)", strokeWidth: 1 }}
          />
          {series.length > 1 ? (
            <Legend
              iconType="plainline"
              wrapperStyle={{ fontSize: 12 }}
              formatter={(value) => <span style={{ color: "var(--msp-text)" }}>{value}</span>}
            />
          ) : null}
          {series.map((serie) => (
            <Line
              key={serie.key}
              dataKey={serie.key}
              name={serie.label}
              type="monotone"
              stroke={serie.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--msp-surface)" }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vue d'ensemble                                                      */
/* ------------------------------------------------------------------ */

function OverviewTab({ copy, kitCopy, locale, model, secret, tenant, credential, onTarget }) {
  const { formatDate, formatDateTime } = useAppFormatters();
  const { users, mfa, licenses, licenseRows, secureScore, insights, mail, collab, domain } = model;
  const fmt = (value) => formatNumber(value, locale);
  const k = copy.kpi;
  const o = copy.overview;
  const s = copy.services;
  const paidRows = licenseRows.filter((row) => !row.free).slice(0, 4);
  const buckets = buildSignInBuckets(model.userRows);
  const methodItems = Object.entries(users.methods).map(([family, value]) => ({
    key: family,
    label: copy.methods[family] || family,
    value,
    icon: METHOD_ICON[family],
  }));
  const secretDays = secret.status === "ready" ? daysUntil(secret.expirationDate) : null;
  let secretValue = null;
  if (secret.status === "ready") {
    secretValue = (
      <>
        {formatDate(secret.expirationDate)}{" "}
        {secretDays != null ? (
          <Pill
            tone={secretDays < 0 ? "danger" : secretDays <= SECRET_WARN_DAYS ? "warn" : "neutral"}
          >
            {secretDays < 0
              ? interpolate(o.expiredSince, { count: -secretDays })
              : interpolate(o.expiresIn, { count: secretDays })}
          </Pill>
        ) : null}
      </>
    );
  } else if (secret.status === "forbidden") {
    secretValue = <span className={kit.muted}>{o.secretForbidden}</span>;
  } else if (secret.status === "error") {
    secretValue = <span className={kit.muted}>{o.secretUnknown}</span>;
  } else if (secret.status === "none") {
    secretValue = <span className={kit.muted}>{o.secretNone}</span>;
  } else if (secret.status === "loading") {
    secretValue = "…";
  }

  return (
    <div className={kit.stack}>
      <KpiGrid min={180}>
        <KpiTile
          icon="mdi:account-multiple-outline"
          label={k.users}
          value={fmt(users.members)}
          sub={interpolate(k.usersSub, { guests: users.guests, disabled: users.disabled })}
          tone="accent"
          onClick={() => onTarget("users", "all")}
        />
        <KpiTile
          icon="mdi:two-factor-authentication"
          label={k.mfa}
          value={mfa.rate != null ? formatNumber(mfa.rate, locale) : "–"}
          unit={mfa.rate != null ? "%" : null}
          sub={
            mfa.rate != null
              ? interpolate(k.mfaSub, { covered: mfa.covered, total: mfa.total })
              : k.mfaUnknown
          }
          tone={rateTone(mfa.rate)}
          onClick={users.noMfa ? () => onTarget("users", "noMfa") : undefined}
        />
        <KpiTile
          icon="mdi:shield-account-outline"
          label={k.admins}
          value={users.admins}
          sub={interpolate(k.adminsSub, {
            covered: users.adminsCovered,
            total: users.adminsKnown,
            global: users.globalAdmins,
          })}
          tone={users.adminNoMfa ? "danger" : users.admins ? "good" : "neutral"}
          onClick={() => onTarget("users", users.adminNoMfa ? "adminNoMfa" : "admins")}
        />
        <KpiTile
          icon="mdi:shield-star-outline"
          label={k.secureScore}
          value={secureScore ? formatNumber(Math.round(secureScore.pct), locale) : "–"}
          unit={secureScore ? "%" : null}
          sub={
            secureScore
              ? interpolate(k.secureScoreSub, {
                  current: fmt(secureScore.current),
                  max: fmt(secureScore.max),
                })
              : k.notCollected
          }
          tone={scoreTone(secureScore?.pct)}
          onClick={() => onTarget("security")}
        />
        <KpiTile
          icon="mdi:license"
          label={k.licenses}
          value={`${fmt(licenses.used)} / ${fmt(licenses.total)}`}
          sub={interpolate(k.licensesSub, {
            available: licenses.available,
            skus: licenses.paidSkus,
          })}
          tone={licenses.overAllocated ? "danger" : "neutral"}
          onClick={() => onTarget("licenses", licenses.overAllocated ? "overAllocated" : "all")}
        />
      </KpiGrid>

      <div className={kit.gridMain}>
        <Section
          title={o.attentionTitle}
          description={o.attentionDescription}
          icon="mdi:clipboard-alert-outline"
        >
          <InsightList
            items={insights.map((insight) => ({
              id: insight.id,
              tone: insight.tone,
              title: interpolate(copy.insights[insight.id]?.title || insight.id, insight),
              detail: interpolate(copy.insights[insight.id]?.detail || "", insight),
              onAction: insight.target
                ? () => onTarget(insight.target[0], insight.target[1])
                : undefined,
            }))}
          />
        </Section>
        <div className={kit.stack}>
          <Section title={o.identityTitle} icon="mdi:shield-lock-outline">
            <div className={kit.grid2}>
              <Gauge
                value={mfa.rate}
                tone={rateTone(mfa.rate)}
                label={o.mfaGauge}
                caption={
                  mfa.rate != null
                    ? interpolate(k.mfaSub, { covered: mfa.covered, total: mfa.total })
                    : null
                }
              />
              <Gauge
                value={secureScore?.pct ?? null}
                tone={scoreTone(secureScore?.pct)}
                label={o.scoreGauge}
                caption={
                  secureScore
                    ? interpolate(k.secureScoreSub, {
                        current: fmt(secureScore.current),
                        max: fmt(secureScore.max),
                      })
                    : k.notCollected
                }
              />
            </div>
          </Section>
          <Section
            title={o.licensesTitle}
            icon="mdi:license"
            action={
              <button
                type="button"
                className={kit.linkBtn}
                onClick={() => onTarget("licenses", "all")}
              >
                {o.seeLicenses}
              </button>
            }
          >
            {paidRows.length ? (
              <div className={kit.stack}>
                {paidRows.map((row) => (
                  <Meter
                    key={row.key}
                    label={row.name}
                    value={row.used}
                    max={row.total}
                    tone={row.flags.overAllocated ? "danger" : undefined}
                    valueLabel={`${fmt(row.used)} / ${fmt(row.total)}`}
                  />
                ))}
              </div>
            ) : (
              <p className={kit.note}>{o.noPaidLicenses}</p>
            )}
          </Section>
        </div>
      </div>

      <div className={kit.grid3}>
        <Section title={o.methodsTitle} icon="mdi:cellphone-key">
          <BarList items={methodItems} total={users.mfaKnown} emptyLabel={o.methodsEmpty} />
        </Section>
        <Section title={o.signInTitle} icon="mdi:login-variant">
          {users.signInAvailable ? (
            <BarList
              items={["week", "month", "quarter", "older", "never"].map((key) => ({
                key,
                label: copy.signIn[key],
                value: buckets[key],
                tone: key === "older" ? "warn" : key === "never" ? "muted" : undefined,
              }))}
              total={users.members}
              onSelect={(item) => {
                if (item.key === "older") onTarget("users", "inactive");
                else if (item.key === "never") onTarget("users", "neverSignedIn");
              }}
              emptyLabel={kitCopy.noData}
            />
          ) : (
            <p className={kit.note}>{o.signInUnavailable}</p>
          )}
        </Section>
        <Section title={o.servicesTitle} icon="mdi:apps">
          <KeyValueGrid
            min={130}
            items={[
              { key: "mailSent", label: s.mailSent, value: fmt(mail?.sent), hidden: !mail },
              {
                key: "mailboxes",
                label: s.mailboxes,
                value: mail
                  ? [fmt(mail.mailboxCount), mail.totalSize].filter(Boolean).join(" · ")
                  : null,
                hidden: !mail,
              },
              {
                key: "teams",
                label: s.teams,
                value: fmt(collab.teams.total),
                hidden: !collab.hasTeams,
              },
              {
                key: "teamsMessages",
                label: s.teamsMessages,
                value: fmt(collab.teams.messages),
                hidden: !collab.hasTeams,
              },
              {
                key: "onedrive",
                label: s.onedrive,
                value: collab.onedrive.totalUsed,
                hidden: !collab.hasOneDrive,
              },
              {
                key: "sharepoint",
                label: s.sharepoint,
                value: fmt(collab.sharepoint.total),
                hidden: !collab.hasSharePoint,
              },
            ]}
          />
        </Section>
      </div>

      <Section title={o.tenantTitle} icon="mdi:microsoft">
        <KeyValueGrid
          min={200}
          items={[
            { key: "tenantId", label: o.tenantId, value: tenant.tenantId, mono: true },
            { key: "domain", label: o.primaryDomain, value: domain.primary },
            { key: "appId", label: o.appId, value: credential?.clientIdAzure, mono: true },
            { key: "secret", label: o.secret, value: secretValue, hidden: !credential },
            {
              key: "created",
              label: o.credentialCreated,
              value: credential?.createdAt ? formatDate(credential.createdAt) : null,
              hidden: !credential,
            },
            {
              key: "lastSync",
              label: o.lastSync,
              value: model.lastUpdate ? formatDateTime(model.lastUpdate) : kitCopy.neverSynced,
            },
            {
              key: "period",
              label: o.reportPeriod,
              value:
                mail?.from && mail?.to
                  ? interpolate(o.periodRange, {
                      from: formatDate(mail.from),
                      to: formatDate(mail.to),
                    })
                  : null,
              hidden: !mail?.from,
            },
          ]}
        />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Utilisateurs                                                        */
/* ------------------------------------------------------------------ */

function UserDrawer({ row, copy, kitCopy, onClose }) {
  const { formatDate, formatDateTime } = useAppFormatters();
  if (!row) return null;
  const c = copy.users;
  const d = c.drawer;
  const issues = displayIssues(row.issues);
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={userIcon(row)}
      iconTone={tableTone(row.status)}
      title={row.name}
      subtitle={row.upn}
    >
      <div className={kit.cellPills}>
        <KindPill row={row} copy={copy} />
        <MfaPill mfa={row.mfa} copy={copy} />
      </div>
      <DrawerGroup title={d.issues}>
        {issues.length ? (
          <div className={kit.cellPills}>
            {issues.map((issue) => (
              <Pill key={issue} tone={ISSUE_TONE[issue]}>
                {c.issues[issue]}
              </Pill>
            ))}
          </div>
        ) : (
          <p className={kit.note}>{d.noIssue}</p>
        )}
      </DrawerGroup>
      <DrawerGroup title={d.authentication}>
        {row.mfa ? (
          <div className={kit.stack}>
            {row.mfa.methods.length ? (
              <div className={kit.cellPills}>
                {row.mfa.methods.map((method) => (
                  <Pill
                    key={method}
                    tone={STRONG_METHODS.has(method) ? "accent" : "neutral"}
                    icon={METHOD_ICON[method]}
                  >
                    {copy.methods[method] || method}
                  </Pill>
                ))}
              </div>
            ) : (
              <p className={kit.note}>{d.noMethod}</p>
            )}
            <KeyValueGrid
              min={150}
              items={[
                {
                  key: "registeredAt",
                  label: d.registeredAt,
                  value: row.mfa.registeredAt ? formatDateTime(row.mfa.registeredAt) : null,
                },
              ]}
            />
          </div>
        ) : (
          <p className={kit.note}>{d.mfaUnknown}</p>
        )}
      </DrawerGroup>
      {row.roles.length ? (
        <DrawerGroup title={d.roles}>
          <div className={kit.cellPills}>
            <AdminRolePills roles={row.roles} copy={copy} max={Infinity} full />
          </div>
        </DrawerGroup>
      ) : null}
      <DrawerGroup title={d.licenses}>
        {row.licenses.length ? (
          <div className={kit.cellPills}>
            {row.licenses.map((license) => (
              <Pill key={license.sku} icon="mdi:license" title={license.sku}>
                {license.name}
              </Pill>
            ))}
          </div>
        ) : (
          <p className={kit.note}>{c.noLicense}</p>
        )}
      </DrawerGroup>
      <DrawerGroup title={d.activity}>
        <KeyValueGrid
          min={150}
          items={[
            {
              key: "lastSignIn",
              label: d.lastSignIn,
              value: row.lastSignIn
                ? `${formatDateTime(row.lastSignIn)} · ${formatRelative(row.lastSignIn, kitCopy)}`
                : null,
            },
            {
              key: "createdAt",
              label: d.createdAt,
              value: row.createdAt ? formatDate(row.createdAt) : null,
            },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.identity}>
        <KeyValueGrid
          min={150}
          items={[
            { key: "upn", label: d.upn, value: row.upn, mono: true },
            { key: "email", label: d.email, value: row.email, hidden: row.email === row.upn },
            { key: "department", label: d.department, value: row.department },
            { key: "jobTitle", label: d.jobTitle, value: row.jobTitle },
            { key: "id", label: d.objectId, value: row.id, mono: true },
          ]}
        />
      </DrawerGroup>
    </DetailDrawer>
  );
}

function UsersTab({ copy, kitCopy, rows, signInAvailable, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.users;
  const filters = useMemo(
    () => [
      {
        id: "attention",
        label: c.filters.attention,
        tone: "warn",
        predicate: (r) => r.status === "danger" || r.status === "warn",
      },
      {
        id: "adminNoMfa",
        label: c.filters.adminNoMfa,
        tone: "danger",
        predicate: (r) => r.flags.adminNoMfa,
      },
      { id: "noMfa", label: c.filters.noMfa, tone: "warn", predicate: (r) => r.flags.noMfa },
      { id: "weakMfa", label: c.filters.weakMfa, predicate: (r) => r.flags.weakMfa },
      { id: "admins", label: c.filters.admins, predicate: (r) => r.isAdmin },
      { id: "idleLicensed", label: c.filters.idleLicensed, predicate: (r) => r.flags.idleLicensed },
      { id: "inactive", label: c.filters.inactive, predicate: (r) => r.flags.inactive },
      {
        id: "neverSignedIn",
        label: c.filters.neverSignedIn,
        predicate: (r) => r.flags.neverSignedIn,
      },
      {
        id: "disabledLicensed",
        label: c.filters.disabledLicensed,
        predicate: (r) => r.flags.disabledLicensed,
      },
      { id: "unlicensed", label: c.filters.unlicensed, predicate: (r) => r.flags.unlicensed },
      { id: "guests", label: c.filters.guests, predicate: (r) => r.isGuest },
      { id: "service", label: c.filters.service, predicate: (r) => r.isService },
      { id: "disabled", label: c.filters.disabled, predicate: (r) => !r.enabled },
    ],
    [c],
  );
  const columns = useMemo(
    () => [
      {
        key: "name",
        label: c.columns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => (
          <MainCell icon={userIcon(r)} tone={tableTone(r.status)} title={r.name} sub={r.upn} />
        ),
      },
      {
        key: "mfa",
        label: c.columns.mfa,
        sortValue: (r) => mfaRank(r.mfa),
        render: (r) => <MfaPill mfa={r.mfa} copy={copy} />,
      },
      {
        key: "licenses",
        label: c.columns.licenses,
        defaultDirection: "desc",
        sortValue: (r) => r.licenses.length,
        render: (r) =>
          r.licenses.length ? (
            <span title={r.licenses.map((l) => l.name).join("\n")}>
              <MoreList
                items={r.licenses}
                render={(license) => <span key={license.sku}>{license.name}</span>}
              />
            </span>
          ) : (
            <span className={kit.muted}>{c.noLicense}</span>
          ),
      },
      {
        key: "lastSignIn",
        label: c.columns.lastSignIn,
        defaultDirection: "desc",
        sortValue: (r) => (r.lastSignIn ? new Date(r.lastSignIn).getTime() : 0),
        render: (r) => (
          <span className={`${kit.cellNowrap} ${r.flags.inactive ? kit.muted : ""}`}>
            {r.lastSignIn ? formatRelative(r.lastSignIn, kitCopy) : signInAvailable ? c.never : "–"}
          </span>
        ),
      },
      {
        key: "role",
        label: c.columns.role,
        // Admins d'abord, du rôle le plus large (admin général) au plus étroit.
        sortValue: (r) =>
          `${r.isAdmin ? String(adminRolesRank(r.roles)).padStart(2, "0") : "99"}${
            r.jobTitle || r.department
          }`.toLowerCase(),
        render: (r) => (
          <span className={kit.cellPills}>
            <KindPill row={r} copy={copy} />
            {r.jobTitle || r.department ? (
              <span className={kit.muted}>{r.jobTitle || r.department}</span>
            ) : null}
          </span>
        ),
      },
      {
        key: "issues",
        label: c.columns.issues,
        sortValue: (r) => STATUS_RANK[r.status] * 10 + (9 - Math.min(9, r.issues.length)),
        render: (r) => {
          const issues = displayIssues(r.issues, { excludeMfa: true });
          if (!issues.length) return <span className={kit.muted}>–</span>;
          return (
            <span title={issues.map((issue) => c.issues[issue]).join(", ")}>
              <MoreList
                items={issues}
                render={(issue) => (
                  <Pill key={issue} tone={ISSUE_TONE[issue]}>
                    {c.issues[issue]}
                  </Pill>
                )}
              />
            </span>
          );
        },
      },
    ],
    [c, copy, kitCopy, signInAvailable],
  );
  return (
    <Section flush fill>
      <DataView
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) =>
          `${r.name} ${r.upn} ${r.email} ${r.department} ${r.jobTitle} ${r.roles.join(" ")} ${adminRoleSearchText(r.roles, copy)}`
        }
        onRowClick={setSelected}
        isAlert={(r) => r.flags.adminNoMfa}
        initialSort={{ key: "issues", direction: "asc" }}
        emptyIcon="mdi:account-off-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <UserDrawer row={selected} copy={copy} kitCopy={kitCopy} onClose={() => setSelected(null)} />
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Licences                                                            */
/* ------------------------------------------------------------------ */

function humanizePlan(name) {
  return String(name || "")
    .replace(/_/g, " ")
    .trim();
}

function LicenseDrawer({ row, copy, locale, onClose }) {
  if (!row) return null;
  const d = copy.licenses.drawer;
  const fmt = (value) => formatNumber(value, locale);
  const toReview = row.holders.filter((h) => h.flags.disabledLicensed || h.flags.idleLicensed);
  const others = row.holders.length - toReview.length;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={row.free ? "mdi:gift-outline" : "mdi:license"}
      iconTone={tableTone(row.status)}
      title={row.name}
      subtitle={row.sku}
    >
      {row.total > 0 ? (
        <Meter
          value={row.used}
          max={row.total}
          tone={row.flags.overAllocated ? "danger" : undefined}
          valueLabel={`${fmt(row.used)} / ${fmt(row.total)}`}
        />
      ) : null}
      <DrawerGroup title={d.summary}>
        <KeyValueGrid
          min={130}
          items={[
            { key: "total", label: d.total, value: fmt(row.total) },
            { key: "used", label: d.used, value: fmt(row.used) },
            { key: "available", label: d.available, value: fmt(row.available) },
            { key: "rate", label: d.usageRate, value: formatPct(row.usageRate, 1) },
            { key: "sku", label: d.sku, value: row.sku, mono: true },
            { key: "skuId", label: d.skuId, value: row.skuId, mono: true },
          ]}
        />
      </DrawerGroup>
      {!row.free ? (
        <DrawerGroup title={d.holders}>
          {toReview.length ? (
            <div style={{ display: "grid", gap: "0.55rem" }}>
              {toReview.map((holder) => (
                <MainCell
                  key={holder.key}
                  icon={userIcon(holder)}
                  tone="warn"
                  title={holder.name}
                  sub={displayIssues(holder.issues, { excludeMfa: true })
                    .map((issue) => copy.users.issues[issue])
                    .join(" · ")}
                />
              ))}
            </div>
          ) : (
            <p className={kit.note}>{d.holdersNone}</p>
          )}
          {toReview.length && others > 0 ? (
            <p className={kit.note}>{interpolate(d.holdersOthers, { count: others })}</p>
          ) : null}
        </DrawerGroup>
      ) : null}
      <DrawerGroup title={d.plans}>
        {row.plans.length ? (
          <div className={kit.cellPills}>
            {row.plans.map((plan) => (
              <Pill
                key={plan.id}
                tone={plan.enabled ? "accent" : "neutral"}
                icon={plan.enabled ? "mdi:check" : "mdi:minus"}
                title={plan.status || undefined}
              >
                {humanizePlan(plan.name)}
              </Pill>
            ))}
          </div>
        ) : (
          <p className={kit.note}>{d.plansEmpty}</p>
        )}
      </DrawerGroup>
    </DetailDrawer>
  );
}

function LicensesTab({ copy, locale, rows, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.licenses;
  const fmt = useCallback((value) => formatNumber(value, locale), [locale]);
  const filters = useMemo(
    () => [
      { id: "paid", label: c.filters.paid, predicate: (r) => !r.free },
      {
        id: "overAllocated",
        label: c.filters.overAllocated,
        tone: "danger",
        predicate: (r) => r.flags.overAllocated,
      },
      { id: "idle", label: c.filters.idle, tone: "warn", predicate: (r) => r.flags.idle },
      { id: "unused", label: c.filters.unused, predicate: (r) => r.flags.unused },
      { id: "full", label: c.filters.full, predicate: (r) => r.flags.full },
      { id: "free", label: c.filters.free, predicate: (r) => r.free },
    ],
    [c],
  );
  const columns = useMemo(
    () => [
      {
        key: "name",
        label: c.columns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => (
          <MainCell
            icon={r.free ? "mdi:gift-outline" : "mdi:license"}
            tone={tableTone(r.status)}
            title={r.name}
            sub={r.name !== r.sku ? r.sku : null}
          />
        ),
      },
      {
        key: "usage",
        label: c.columns.usage,
        defaultDirection: "desc",
        sortValue: (r) => (r.free ? -1 : (r.usageRate ?? 0)),
        render: (r) =>
          r.free ? (
            <span className={kit.cellPills}>
              <Pill tone="neutral" icon="mdi:gift-outline">
                {c.free}
              </Pill>
              <span className={kit.muted}>{fmt(r.used)}</span>
            </span>
          ) : (
            <div style={{ minWidth: 170 }}>
              <Meter
                value={r.used}
                max={r.total}
                tone={r.flags.overAllocated ? "danger" : undefined}
                valueLabel={`${fmt(r.used)} / ${fmt(r.total)}`}
              />
            </div>
          ),
      },
      {
        key: "available",
        label: c.columns.available,
        defaultDirection: "desc",
        sortValue: (r) => (r.free ? -1 : r.available),
        render: (r) => {
          if (r.free) return <span className={kit.muted}>–</span>;
          if (r.flags.overAllocated) {
            return <Pill tone="danger">{fmt(r.total - r.used)}</Pill>;
          }
          return r.available > 0 ? fmt(r.available) : <span className={kit.muted}>0</span>;
        },
      },
      {
        key: "idle",
        label: c.columns.idle,
        defaultDirection: "desc",
        sortValue: (r) => r.disabledHolders + r.idleHolders,
        render: (r) =>
          !r.free && r.disabledHolders + r.idleHolders > 0 ? (
            <Pill tone="warn" icon="mdi:account-clock-outline">
              {interpolate(c.idleCount, { count: r.disabledHolders + r.idleHolders })}
            </Pill>
          ) : (
            <span className={kit.muted}>–</span>
          ),
      },
      {
        key: "plans",
        label: c.columns.plans,
        defaultDirection: "desc",
        sortValue: (r) => r.plans.length,
        render: (r) =>
          r.plans.length ? (
            <span className={kit.cellNowrap}>
              {interpolate(c.plansCount, {
                enabled: r.plans.filter((plan) => plan.enabled).length,
                total: r.plans.length,
              })}
            </span>
          ) : (
            <span className={kit.muted}>–</span>
          ),
      },
    ],
    [c, fmt],
  );
  return (
    <Section flush fill>
      <DataView
        columns={columns}
        rows={rows}
        rowKey={(r) => r.key}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.name} ${r.sku} ${r.plans.map((plan) => plan.name).join(" ")}`}
        onRowClick={setSelected}
        isAlert={(r) => r.flags.overAllocated}
        emptyIcon="mdi:license"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <LicenseDrawer row={selected} copy={copy} locale={locale} onClose={() => setSelected(null)} />
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Sécurité                                                            */
/* ------------------------------------------------------------------ */

function RichText({ html }) {
  return (
    <div className={kit.note} dangerouslySetInnerHTML={{ __html: sanitizeRemediationHtml(html) }} />
  );
}

function RecommendationDrawer({ row, copy, locale, onClose }) {
  if (!row) return null;
  const c = copy.security;
  const d = c.drawer;
  const fmt = (value) => formatNumber(value, locale);
  const state = RECO_STATE[row.state] || RECO_STATE.todo;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={state.icon}
      iconTone={row.state === "done" ? "good" : row.priority === 3 ? "warn" : null}
      title={row.title}
      subtitle={row.category}
    >
      <div className={kit.cellPills}>
        <Pill tone={PRIORITY_TONE[row.priority]}>{c.priority[row.priority]}</Pill>
        <Pill tone={state.tone} icon={state.icon}>
          {c.state[row.state]}
        </Pill>
        {row.gap > 0 ? (
          <Pill tone="accent">{interpolate(c.gain, { count: fmt(row.gap) })}</Pill>
        ) : null}
      </div>
      <DrawerGroup title={d.summary}>
        <KeyValueGrid
          min={140}
          items={[
            { key: "category", label: d.category, value: row.category },
            { key: "service", label: d.service, value: row.service },
            {
              key: "points",
              label: d.points,
              value: row.max > 0 ? `${fmt(row.current)} / ${fmt(row.max)}` : null,
            },
            { key: "license", label: d.license, value: row.licenseRequirement },
            { key: "tier", label: d.tier, value: row.tier, hidden: !row.tier },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.remediation}>
        {row.remediation ? (
          <RichText html={row.remediation} />
        ) : (
          <p className={kit.note}>{d.noRemediation}</p>
        )}
      </DrawerGroup>
      {row.userImpact ? (
        <DrawerGroup title={d.userImpact}>
          <RichText html={row.userImpact} />
        </DrawerGroup>
      ) : null}
      {row.threats.length ? (
        <DrawerGroup title={d.threats}>
          <div className={kit.cellPills}>
            {row.threats.map((threat) => (
              <Pill key={threat} tone="neutral">
                {threat}
              </Pill>
            ))}
          </div>
        </DrawerGroup>
      ) : null}
    </DetailDrawer>
  );
}

function SecurityTab({ copy, kitCopy, locale, model, recommendations }) {
  const [selectedReco, setSelectedReco] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const { users, mfa, secureScore, adminRows, security } = model;
  const c = copy.security;
  const fmt = useCallback((value) => formatNumber(value, locale), [locale]);
  const methodItems = Object.entries(users.methods).map(([family, value]) => ({
    key: family,
    label: copy.methods[family] || family,
    value,
    icon: METHOD_ICON[family],
  }));
  const recoLoading = recommendations.status === "loading" || recommendations.status === "idle";
  const recoRows = useMemo(() => {
    if (recoLoading) return [];
    const source =
      recommendations.status === "ready"
        ? recommendations.items
        : security?.secureScoreRecommendations || security?.controlScores || [];
    return buildRecommendationRows(source, locale);
  }, [recoLoading, recommendations, security, locale]);

  const adminFilters = useMemo(
    () => [
      {
        id: "noMfa",
        label: c.adminFilters.noMfa,
        tone: "danger",
        predicate: (r) => r.mfa && !r.mfa.has,
      },
      { id: "global", label: c.adminFilters.global, predicate: (r) => r.isGlobalAdmin },
    ],
    [c],
  );
  const adminColumns = useMemo(
    () => [
      {
        key: "name",
        label: c.adminColumns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => (
          <MainCell
            icon={r.isGlobalAdmin ? "mdi:shield-crown-outline" : "mdi:shield-account-outline"}
            tone={r.mfa && !r.mfa.has ? "danger" : null}
            title={r.name}
            sub={r.email}
          />
        ),
      },
      {
        key: "roles",
        label: c.adminColumns.roles,
        sortValue: (r) => adminRolesRank(r.roles),
        render: (r) => (
          <span className={kit.cellPills}>
            <AdminRolePills roles={r.roles} copy={copy} max={2} full />
          </span>
        ),
      },
      {
        key: "mfa",
        label: c.adminColumns.mfa,
        sortValue: (r) => mfaRank(r.mfa),
        render: (r) => <MfaPill mfa={r.mfa} copy={copy} />,
      },
      {
        key: "state",
        label: c.adminColumns.state,
        sortValue: (r) => (r.enabled ? 0 : 1),
        render: (r) => (
          <Pill tone={r.enabled ? "good" : "neutral"}>{r.enabled ? c.enabled : c.disabled}</Pill>
        ),
      },
    ],
    [c, copy],
  );

  const recoFilters = useMemo(
    () => [
      { id: "todo", label: c.recoFilters.todo, tone: "warn", predicate: (r) => r.state === "todo" },
      {
        id: "high",
        label: c.recoFilters.high,
        predicate: (r) => r.priority === 3 && r.state !== "done",
      },
      {
        id: "inProgress",
        label: c.recoFilters.inProgress,
        predicate: (r) => r.state === "inProgress",
      },
      { id: "accepted", label: c.recoFilters.accepted, predicate: (r) => r.state === "accepted" },
      { id: "done", label: c.recoFilters.done, tone: "good", predicate: (r) => r.state === "done" },
    ],
    [c],
  );
  const recoColumns = useMemo(
    () => [
      {
        key: "title",
        label: c.recoColumns.title,
        sortValue: (r) => r.title.toLowerCase(),
        render: (r) => {
          const state = RECO_STATE[r.state] || RECO_STATE.todo;
          return (
            <MainCell
              icon={state.icon}
              tone={
                r.state === "done" ? "good" : r.state === "todo" && r.priority === 3 ? "warn" : null
              }
              title={r.title}
              sub={r.category}
            />
          );
        },
      },
      {
        key: "priority",
        label: c.recoColumns.priority,
        defaultDirection: "desc",
        sortValue: (r) =>
          (r.state === "done" || r.state === "accepted" ? 0 : 10000) + r.priority * 1000 + r.gap,
        render: (r) => <Pill tone={PRIORITY_TONE[r.priority]}>{c.priority[r.priority]}</Pill>,
      },
      {
        key: "state",
        label: c.recoColumns.state,
        sortValue: (r) => r.state,
        render: (r) => {
          const state = RECO_STATE[r.state] || RECO_STATE.todo;
          return (
            <Pill tone={state.tone} icon={state.icon}>
              {c.state[r.state]}
            </Pill>
          );
        },
      },
      {
        key: "points",
        label: c.recoColumns.points,
        defaultDirection: "desc",
        sortValue: (r) => r.gap,
        render: (r) =>
          r.max > 0 ? (
            <span className={kit.cellPills}>
              {r.gap > 0 ? (
                <Pill tone="accent">{interpolate(c.gain, { count: fmt(r.gap) })}</Pill>
              ) : null}
              <span className={kit.muted}>
                {fmt(r.current)} / {fmt(r.max)}
              </span>
            </span>
          ) : (
            <span className={kit.muted}>–</span>
          ),
      },
      {
        key: "license",
        label: c.recoColumns.license,
        sortValue: (r) => r.licenseRequirement || "",
        render: (r) => r.licenseRequirement || <span className={kit.muted}>–</span>,
      },
    ],
    [c, fmt],
  );

  return (
    <div className={kit.stack}>
      <div className={kit.grid3}>
        <Section title={c.scoreTitle} icon="mdi:shield-star-outline">
          {secureScore ? (
            <Gauge
              value={secureScore.pct}
              tone={scoreTone(secureScore.pct)}
              label={c.scoreTitle}
              caption={interpolate(c.scoreCaption, {
                current: fmt(secureScore.current),
                max: fmt(secureScore.max),
              })}
            />
          ) : (
            <p className={kit.note}>{c.scoreMissing}</p>
          )}
        </Section>
        <Section title={c.mfaTitle} icon="mdi:two-factor-authentication">
          <div className={kit.stack}>
            <Gauge
              value={mfa.rate}
              tone={rateTone(mfa.rate)}
              label={c.mfaTitle}
              caption={
                mfa.rate != null
                  ? interpolate(c.mfaCaption, { covered: mfa.covered, total: mfa.total })
                  : copy.kpi.mfaUnknown
              }
            />
            {users.mfaKnown ? (
              <Meter
                label={c.strongShare}
                value={users.strongCovered}
                max={users.mfaKnown}
                tone={rateTone((users.strongCovered / users.mfaKnown) * 100)}
                valueLabel={`${users.strongCovered} / ${users.mfaKnown}`}
              />
            ) : null}
          </div>
        </Section>
        <Section title={c.methodsTitle} icon="mdi:cellphone-key">
          <BarList
            items={methodItems}
            total={users.mfaKnown}
            emptyLabel={copy.overview.methodsEmpty}
          />
        </Section>
      </div>

      <Section
        title={c.adminsTitle}
        description={c.adminsDescription}
        icon="mdi:shield-account-outline"
        flush
      >
        <DataView
          columns={adminColumns}
          rows={adminRows}
          rowKey={(r) => r.key}
          filters={adminFilters}
          getSearchText={(r) =>
            `${r.name} ${r.email} ${r.roles.join(" ")} ${adminRoleSearchText(r.roles, copy)}`
          }
          onRowClick={(r) => (r.user ? setSelectedUser(r.user) : null)}
          isAlert={(r) => Boolean(r.mfa && !r.mfa.has)}
          initialSort={{ key: "mfa", direction: "asc" }}
          emptyIcon="mdi:shield-account-outline"
          emptyLabel={c.adminsEmpty}
          searchPlaceholder={c.adminsSearch}
        />
      </Section>

      <Section
        title={c.recoTitle}
        description={c.recoDescription}
        icon="mdi:clipboard-check-outline"
        flush
      >
        {recommendations.status === "fallback" ? (
          <p className={kit.note} style={{ padding: "0 1rem 0.6rem" }}>
            {interpolate(c.recoFallback, { error: recommendations.error || kitCopy.unknown })}
          </p>
        ) : null}
        <DataView
          columns={recoColumns}
          rows={recoRows}
          rowKey={(r) => r.key}
          filters={recoFilters}
          getSearchText={(r) => `${r.title} ${r.category || ""} ${r.service || ""}`}
          onRowClick={setSelectedReco}
          initialSort={{ key: "priority", direction: "desc" }}
          emptyIcon="mdi:shield-check-outline"
          emptyLabel={c.recoEmpty}
          searchPlaceholder={c.recoSearch}
          loading={recoLoading}
        />
      </Section>
      <RecommendationDrawer
        row={selectedReco}
        copy={copy}
        locale={locale}
        onClose={() => setSelectedReco(null)}
      />
      <UserDrawer
        row={selectedUser}
        copy={copy}
        kitCopy={kitCopy}
        onClose={() => setSelectedUser(null)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Messagerie                                                          */
/* ------------------------------------------------------------------ */

function MailTab({ copy, locale, mail }) {
  const { formatDate } = useAppFormatters();
  const c = copy.mail;
  const fmt = useCallback((value) => formatNumber(value, locale), [locale]);
  const boxColumns = useMemo(
    () => [
      {
        key: "name",
        label: c.boxColumns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => <MainCell icon="mdi:email-outline" title={r.name} sub={r.email} />,
      },
      {
        key: "size",
        label: c.boxColumns.size,
        defaultDirection: "desc",
        sortValue: (r) => r.bytes,
        render: (r) => <span className={kit.cellNowrap}>{formatBytes(r.bytes, locale)}</span>,
      },
      {
        key: "items",
        label: c.boxColumns.items,
        defaultDirection: "desc",
        sortValue: (r) => r.items,
        render: (r) => fmt(r.items),
      },
    ],
    [c, fmt, locale],
  );
  if (!mail) {
    return (
      <Section icon="mdi:email-off-outline" title={copy.tabs.mail}>
        <p className={kit.note}>{c.missing}</p>
      </Section>
    );
  }
  const range =
    mail.from && mail.to
      ? interpolate(copy.overview.periodRange, {
          from: formatDate(mail.from),
          to: formatDate(mail.to),
        })
      : c.periodSub;
  return (
    <div className={kit.stack}>
      <KpiGrid min={170}>
        <KpiTile
          icon="mdi:email-send-outline"
          label={c.sent}
          value={fmt(mail.sent)}
          sub={range}
          tone="accent"
        />
        <KpiTile
          icon="mdi:email-receive-outline"
          label={c.received}
          value={fmt(mail.received)}
          sub={range}
        />
        <KpiTile
          icon="mdi:email-open-outline"
          label={c.readRate}
          value={mail.readRate != null ? formatNumber(mail.readRate, locale) : "–"}
          unit={mail.readRate != null ? "%" : null}
          sub={interpolate(c.readRateSub, { read: fmt(mail.read) })}
        />
        <KpiTile
          icon="mdi:mailbox-outline"
          label={c.mailboxes}
          value={fmt(mail.mailboxCount)}
          sub={mail.totalSize ? interpolate(c.mailboxesSub, { size: mail.totalSize }) : null}
        />
        <KpiTile
          icon="mdi:archive-outline"
          label={c.items}
          value={fmt(mail.totalItems)}
          sub={mail.averageSize ? interpolate(c.itemsSub, { size: mail.averageSize }) : null}
        />
      </KpiGrid>

      <Section title={c.activityTitle} description={range} icon="mdi:chart-line">
        {mail.daily.length ? (
          <DailyChart
            data={mail.daily}
            locale={locale}
            series={[
              { key: "sent", label: copy.chart.sent, color: "var(--id-series-1)" },
              { key: "received", label: copy.chart.received, color: "var(--id-series-2)" },
            ]}
          />
        ) : (
          <p className={kit.note}>{c.activityEmpty}</p>
        )}
      </Section>

      <div className={kit.grid2}>
        <Section title={c.weekdayTitle} description={c.weekdayDescription} icon="mdi:calendar-week">
          <BarList
            items={mail.weekdays.map((day) => ({
              key: String(day.weekday),
              label: copy.weekdays[day.weekday],
              value: day.sent + day.received,
              title: `${copy.chart.sent} : ${fmt(day.sent)} · ${copy.chart.received} : ${fmt(day.received)}`,
            }))}
            max={7}
          />
        </Section>
        <Section title={c.topTitle} description={c.topDescription} icon="mdi:account-star-outline">
          <BarList
            items={mail.topUsers.map((user) => ({
              key: user.key,
              label: user.name,
              value: user.total,
              title: interpolate(c.topDetail, {
                sent: fmt(user.sent),
                received: fmt(user.received),
              }),
            }))}
          />
        </Section>
      </div>

      <Section title={c.boxesTitle} icon="mdi:mailbox-outline" flush>
        <DataView
          columns={boxColumns}
          rows={mail.mailboxes}
          rowKey={(r) => r.key}
          getSearchText={(r) => `${r.name} ${r.email}`}
          initialSort={{ key: "size", direction: "desc" }}
          emptyIcon="mdi:mailbox-outline"
          emptyLabel={c.boxesEmpty}
          searchPlaceholder={c.boxesSearch}
        />
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Collaboration                                                       */
/* ------------------------------------------------------------------ */

function CollabTab({ copy, kitCopy, locale, collab }) {
  const { formatDate } = useAppFormatters();
  const c = copy.collab;
  const fmt = useCallback((value) => formatNumber(value, locale), [locale]);
  const teamFilters = useMemo(
    () => [{ id: "empty", label: c.teamFilters.empty, predicate: (r) => r.empty }],
    [c],
  );
  const teamColumns = useMemo(
    () => [
      {
        key: "name",
        label: c.teamColumns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => (
          <MainCell
            icon="mdi:microsoft-teams"
            tone={r.empty ? "warn" : null}
            title={r.name}
            sub={r.description || null}
          />
        ),
      },
      {
        key: "members",
        label: c.teamColumns.members,
        defaultDirection: "desc",
        sortValue: (r) => r.members,
        render: (r) => fmt(r.members),
      },
      {
        key: "channels",
        label: c.teamColumns.channels,
        defaultDirection: "desc",
        sortValue: (r) => r.channels,
        render: (r) => fmt(r.channels),
      },
    ],
    [c, fmt],
  );
  const siteFilters = useMemo(
    () => [
      { id: "dormant", label: c.siteFilters.dormant, tone: "warn", predicate: (r) => r.dormant },
    ],
    [c],
  );
  const siteColumns = useMemo(
    () => [
      {
        key: "name",
        label: c.siteColumns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => (
          <MainCell
            icon="mdi:microsoft-sharepoint"
            tone={r.dormant ? "warn" : null}
            title={r.name}
            sub={r.url ? r.url.replace(/^https?:\/\//, "") : null}
          />
        ),
      },
      {
        key: "created",
        label: c.siteColumns.created,
        defaultDirection: "desc",
        sortValue: (r) => (r.createdAt ? new Date(r.createdAt).getTime() : 0),
        render: (r) => (
          <span className={kit.cellNowrap}>{r.createdAt ? formatDate(r.createdAt) : "–"}</span>
        ),
      },
      {
        key: "activity",
        label: c.siteColumns.activity,
        defaultDirection: "desc",
        sortValue: (r) => (r.lastActivity ? new Date(r.lastActivity).getTime() : 0),
        render: (r) => (
          <span className={kit.cellPills}>
            <span className={kit.cellNowrap}>
              {r.lastActivity ? formatRelative(r.lastActivity, kitCopy) : "–"}
            </span>
            {r.dormant ? <Pill tone="warn">{c.dormant}</Pill> : null}
          </span>
        ),
      },
    ],
    [c, formatDate, kitCopy],
  );

  if (!collab.hasTeams && !collab.hasOneDrive && !collab.hasSharePoint) {
    return (
      <Section icon="mdi:account-group-outline" title={copy.tabs.collab}>
        <p className={kit.note}>{c.missing}</p>
      </Section>
    );
  }
  const { teams, onedrive, sharepoint } = collab;
  return (
    <div className={kit.stack}>
      <KpiGrid min={170}>
        {collab.hasTeams ? (
          <>
            <KpiTile
              icon="mdi:microsoft-teams"
              label={c.teams}
              value={fmt(teams.total)}
              sub={interpolate(c.teamsSub, { count: fmt(teams.activeUsers) })}
              tone="accent"
            />
            <KpiTile
              icon="mdi:message-text-outline"
              label={c.messages}
              value={fmt(teams.messages)}
              sub={interpolate(c.messagesSub, {
                channel: fmt(teams.channelMessages),
                chat: fmt(teams.chatMessages),
              })}
            />
            <KpiTile
              icon="mdi:video-outline"
              label={c.meetings}
              value={fmt(teams.meetings)}
              sub={interpolate(c.meetingsSub, { count: fmt(teams.meetingsOrganized) })}
            />
            <KpiTile
              icon="mdi:phone-outline"
              label={c.calls}
              value={fmt(teams.calls)}
              sub={
                teams.callDuration
                  ? interpolate(c.callsSub, { duration: teams.callDuration })
                  : null
              }
            />
          </>
        ) : null}
        {collab.hasOneDrive ? (
          <KpiTile
            icon="mdi:microsoft-onedrive"
            label={c.onedrive}
            value={onedrive.totalUsed || "–"}
            sub={interpolate(c.onedriveSub, {
              files: fmt(onedrive.totalFiles),
              avg: onedrive.averagePerUser || "–",
            })}
          />
        ) : null}
        {collab.hasSharePoint ? (
          <KpiTile
            icon="mdi:microsoft-sharepoint"
            label={c.sites}
            value={fmt(sharepoint.total)}
            sub={interpolate(c.sitesSub, { count: sharepoint.dormant })}
            tone={sharepoint.dormant ? "warn" : "neutral"}
          />
        ) : null}
      </KpiGrid>

      {collab.hasTeams ? (
        <Section title={c.teamsActivity} icon="mdi:chart-line">
          {teams.daily.length ? (
            <DailyChart
              data={teams.daily}
              locale={locale}
              series={[
                { key: "messages", label: copy.chart.messages, color: "var(--id-series-1)" },
              ]}
            />
          ) : (
            <p className={kit.note}>{c.teamsActivityEmpty}</p>
          )}
        </Section>
      ) : null}

      <div className={kit.grid2}>
        {collab.hasTeams ? (
          <Section
            title={c.teamsListTitle}
            description={teams.listTruncated ? c.teamsListTruncated : null}
            icon="mdi:microsoft-teams"
            flush
          >
            <DataView
              columns={teamColumns}
              rows={teams.list}
              rowKey={(r) => r.key}
              filters={teamFilters}
              getSearchText={(r) => `${r.name} ${r.description}`}
              initialSort={{ key: "members", direction: "desc" }}
              emptyIcon="mdi:microsoft-teams"
              emptyLabel={c.teamsEmpty}
              searchPlaceholder={c.teamsSearch}
            />
          </Section>
        ) : null}
        {collab.hasOneDrive ? (
          <Section title={c.nearQuotaTitle} icon="mdi:microsoft-onedrive">
            {onedrive.nearQuota.length ? (
              <div className={kit.stack}>
                {onedrive.nearQuota.map((user) => (
                  <Meter
                    key={user.key}
                    label={user.name}
                    value={user.usagePercent}
                    max={100}
                    tone={user.usagePercent >= 95 ? "danger" : "warn"}
                    valueLabel={[user.used, `${user.usagePercent} %`].filter(Boolean).join(" · ")}
                  />
                ))}
              </div>
            ) : (
              <p className={kit.note}>{c.nearQuotaEmpty}</p>
            )}
          </Section>
        ) : null}
      </div>

      {collab.hasSharePoint ? (
        <Section title={c.sitesTitle} icon="mdi:microsoft-sharepoint" flush>
          <DataView
            columns={siteColumns}
            rows={sharepoint.sites}
            rowKey={(r) => r.key}
            filters={siteFilters}
            getSearchText={(r) => `${r.name} ${r.url}`}
            initialSort={{ key: "activity", direction: "desc" }}
            emptyIcon="mdi:microsoft-sharepoint"
            emptyLabel={c.sitesEmpty}
            searchPlaceholder={c.sitesSearch}
          />
        </Section>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function TenantDetailPage({ onNavigate, tenantData }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getTenantDetailCopy(locale), [locale]);
  const kitCopy = useIntegrationCopy();
  const { formatDateTime } = useAppFormatters();
  const detail = useTenantDetail(tenantData);
  const {
    tenant,
    credential,
    client,
    snapshot: record,
    mfaDetails,
    secret,
    recommendations,
    loading,
    syncing,
    removing,
    missing,
    error,
    loadRecommendations,
  } = detail;
  const [tab, setTab] = useState("overview");
  const [filters, setFilters] = useState({ users: "all", licenses: "all" });

  const snapshot = useMemo(() => normalizeSnapshot(record), [record]);
  const model = useMemo(() => {
    const security = snapshot?.security || null;
    const userRows = buildUserRows({
      users: snapshot?.users || [],
      mfaDetails,
      administrators: security?.administrators,
    });
    const users = summarizeUsers(userRows);
    const licenseRows = buildLicenseRows(snapshot?.licences || [], userRows);
    return {
      security,
      userRows,
      users,
      mfa: resolveMfaCoverage(users, security),
      licenseRows,
      licenses: summarizeLicenses(licenseRows),
      secureScore: resolveSecureScore(security),
      adminRows: buildAdminRows(security, userRows),
      mail: buildMailSummary(snapshot?.exchange),
      collab: buildCollabSummary({
        teams: snapshot?.teams,
        onedrive: snapshot?.onedrive,
        sharepoint: snapshot?.sharepoint,
      }),
      domain: resolvePrimaryDomain(snapshot?.users || []),
      lastUpdate: snapshot?.lastUpdate || null,
    };
  }, [snapshot, mfaDetails]);

  const secretDays = secret.status === "ready" ? daysUntil(secret.expirationDate) : null;
  const insights = useMemo(
    () =>
      buildInsights({
        users: model.users,
        mfa: model.mfa,
        licenses: model.licenses,
        secureScore: model.secureScore,
        secret: { daysLeft: secretDays },
        snapshotAge: model.lastUpdate ? daysSince(model.lastUpdate) : null,
        collab: model.collab,
      }),
    [model, secretDays],
  );

  useEffect(() => {
    if (!window.updateTabTitle || !client.id || !client.name) return;
    window.updateTabTitle(
      "TenantDetail",
      {
        clientId: client.id,
        clientName: client.name,
        azureCredentialId: tenant.azureCredentialId,
        tenantId: tenant.tenantId,
      },
      interpolate(copy.tabTitle, { client: client.name }),
    );
  }, [client.id, client.name, tenant.azureCredentialId, tenant.tenantId, copy.tabTitle]);

  useEffect(() => {
    if (tab === "security" && record && recommendations.status === "idle") loadRecommendations();
  }, [tab, record, recommendations.status, loadRecommendations]);

  const goTo = useCallback((nextTab, filter) => {
    setTab(nextTab);
    if (filter && (nextTab === "users" || nextTab === "licenses")) {
      setFilters((prev) => ({ ...prev, [nextTab]: filter }));
    }
  }, []);

  const openClient = useCallback(() => {
    if (client.id && onNavigate)
      onNavigate("ContratDetail", { clientId: client.id, name: client.name });
  }, [client.id, client.name, onNavigate]);

  const backToTenants = useCallback(() => {
    onNavigate?.("Service", { activeTab: "microsoft" });
  }, [onNavigate]);

  // Le libellé de navigation retombe sur le nom de l'entreprise : on ne le garde que s'il est propre.
  const payloadLabel = tenantData?.displayName;
  const title =
    model.domain.primary ||
    (payloadLabel && payloadLabel !== client.name && payloadLabel !== "Tenant Microsoft"
      ? payloadLabel
      : null) ||
    copy.fallbackTitle;

  const handleSync = async () => {
    const result = await detail.sync();
    if (result.ok) showSuccess(copy.sync.done);
    else if (result.mismatch) showError(interpolate(copy.sync.mismatch, result.mismatch));
    else if (result.error) showError(interpolate(copy.sync.error, { error: result.error }));
  };

  const handleRemove = async () => {
    const confirmed = await askConfirm(
      interpolate(copy.remove.confirm, {
        tenant: title,
        client: client.name || copy.remove.fallbackClient,
      }),
      { danger: true },
    );
    if (!confirmed) return;
    const result = await detail.remove();
    if (result.ok) {
      showSuccess(copy.remove.done);
      onNavigate?.(
        "Service",
        { activeTab: "microsoft", refresh: Date.now() },
        { closeCurrent: true },
      );
    } else if (result.ambiguous) {
      showError(copy.remove.ambiguous);
    } else if (result.error) {
      showError(interpolate(copy.remove.error, { error: result.error }));
    }
  };

  if (!tenantData?.clientId || missing) {
    return (
      <IntegrationEmptyState
        icon="mdi:microsoft"
        title={copy.missing.title}
        text={copy.missing.text}
        action={
          onNavigate ? (
            <UiKitButton variant="secondary" onClick={backToTenants}>
              {copy.missing.back}
            </UiKitButton>
          ) : null
        }
      />
    );
  }

  const busy = loading || syncing || removing;
  const hasData = Boolean(record);
  const lastUpdate = model.lastUpdate;
  const users = model.users;

  const tabs = hasData
    ? [
        { id: "overview", label: copy.tabs.overview, icon: "mdi:view-dashboard-outline" },
        {
          id: "users",
          label: copy.tabs.users,
          icon: "mdi:account-multiple-outline",
          count: users.total,
          countTone: users.adminNoMfa ? "danger" : users.noMfa ? "warn" : null,
        },
        {
          id: "licenses",
          label: copy.tabs.licenses,
          icon: "mdi:license",
          count: model.licenseRows.length,
          countTone: model.licenses.overAllocated ? "danger" : null,
        },
        { id: "security", label: copy.tabs.security, icon: "mdi:shield-lock-outline" },
        { id: "mail", label: copy.tabs.mail, icon: "mdi:email-outline" },
        { id: "collab", label: copy.tabs.collab, icon: "mdi:account-group-outline" },
      ]
    : [];

  let alert = null;
  if (error) {
    alert = {
      tone: hasData ? "warn" : "danger",
      text: interpolate(copy.loadError, { error }),
      action: (
        <UiKitButton variant="ghost" onClick={detail.reload} disabled={busy}>
          {copy.retry}
        </UiKitButton>
      ),
    };
  }

  let body;
  if (loading && !hasData) {
    body = <IntegrationDetailSkeleton />;
  } else if (!hasData) {
    body = error ? null : (
      <div className={kit.emptyPage}>
        <div className={kit.emptyCard}>
          <Icon icon="mdi:cloud-sync-outline" aria-hidden />
          <h2>{copy.noSnapshot.title}</h2>
          <p>{copy.noSnapshot.text}</p>
          {credential ? (
            <SyncButton
              busy={syncing}
              disabled={busy}
              onClick={handleSync}
              label={copy.noSnapshot.action}
              busyLabel={copy.actions.syncing}
            />
          ) : null}
        </div>
      </div>
    );
  } else if (tab === "users") {
    body = (
      <UsersTab
        copy={copy}
        kitCopy={kitCopy}
        rows={model.userRows}
        signInAvailable={users.signInAvailable}
        filter={filters.users}
        onFilterChange={(id) => setFilters((prev) => ({ ...prev, users: id }))}
      />
    );
  } else if (tab === "licenses") {
    body = (
      <LicensesTab
        copy={copy}
        locale={locale}
        rows={model.licenseRows}
        filter={filters.licenses}
        onFilterChange={(id) => setFilters((prev) => ({ ...prev, licenses: id }))}
      />
    );
  } else if (tab === "security") {
    body = (
      <SecurityTab
        copy={copy}
        kitCopy={kitCopy}
        locale={locale}
        model={model}
        recommendations={recommendations}
      />
    );
  } else if (tab === "mail") {
    body = <MailTab copy={copy} locale={locale} mail={model.mail} />;
  } else if (tab === "collab") {
    body = <CollabTab copy={copy} kitCopy={kitCopy} locale={locale} collab={model.collab} />;
  } else {
    body = (
      <OverviewTab
        copy={copy}
        kitCopy={kitCopy}
        locale={locale}
        model={{ ...model, insights }}
        secret={secret}
        tenant={tenant}
        credential={credential}
        onTarget={goTo}
      />
    );
  }

  return (
    <IntegrationDetailShell
      brand="microsoft"
      brandIcon="mdi:microsoft"
      eyebrow={copy.eyebrow}
      title={title}
      client={client}
      onOpenClient={client.id && onNavigate ? openClient : null}
      meta={[
        tenant.tenantId
          ? {
              key: "tenant",
              icon: "mdi:identifier",
              label: interpolate(copy.meta.tenant, { id: shortTenantId(tenant.tenantId) }),
              title: tenant.tenantId,
            }
          : null,
        model.domain.domains > 1
          ? {
              key: "domains",
              icon: "mdi:web",
              label: interpolate(copy.meta.domains, { count: model.domain.domains }),
            }
          : null,
        {
          key: "sync",
          icon: lastUpdate ? "mdi:cloud-check-outline" : "mdi:cloud-off-outline",
          label: lastUpdate
            ? interpolate(kitCopy.lastSync, { when: formatRelative(lastUpdate, kitCopy) })
            : kitCopy.neverSynced,
          title: lastUpdate ? formatDateTime(lastUpdate) : undefined,
        },
        !loading && !credential
          ? { key: "credential", icon: "mdi:key-remove", label: copy.meta.noCredential }
          : null,
        secretDays != null && secretDays <= SECRET_WARN_DAYS
          ? {
              key: "secret",
              icon: "mdi:key-alert-outline",
              label:
                secretDays < 0
                  ? copy.meta.secretExpired
                  : interpolate(copy.meta.secret, {
                      when: interpolate(kitCopy.inDays, { count: secretDays }),
                    }),
            }
          : null,
      ]}
      actions={
        <>
          {credential && onNavigate ? (
            <UiKitButton
              variant="ghost"
              icon="mdi:delete-outline"
              onClick={handleRemove}
              disabled={busy}
              title={copy.actions.removeTitle}
            >
              {copy.actions.remove}
            </UiKitButton>
          ) : null}
          <SyncButton
            busy={syncing}
            disabled={busy || !credential}
            onClick={handleSync}
            label={copy.actions.sync}
            busyLabel={copy.actions.syncing}
          />
        </>
      }
      alert={alert}
      tabs={tabs}
      activeTab={tab}
      onTabChange={setTab}
      tabsLabel={copy.tabsLabel}
      fill={hasData && TABLE_TABS.has(tab)}
    >
      {body}
    </IntegrationDetailShell>
  );
}
