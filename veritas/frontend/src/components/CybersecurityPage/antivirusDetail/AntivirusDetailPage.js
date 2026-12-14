import { useCallback, useEffect, useMemo, useState } from "react";
import { UiKitButton } from "../../UiKit";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { showError, showSuccess } from "../../../utils/toast";
import { getAntivirusProvider } from "../../EnterprisesPage/solutions/antivirusFormConfig";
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
  daysUntil,
  formatRelative,
  integrationDetailStyles as kit,
  interpolate,
  rateTone,
  useIntegrationCopy,
} from "../../IntegrationDetail";
import { getAntivirusDetailCopy } from "./antivirusDetailI18n";
import { useAntivirusDetail } from "./useAntivirusDetail";
import {
  buildDistributions,
  buildEndpointRows,
  buildInsights,
  buildPolicyRows,
  buildThreatRows,
  humanizeModuleKey,
  listModules,
  resolveLicense,
  summarizeEndpoints,
} from "./antivirusDetailModel";

const ROLE_ICON = { server: "mdi:server", workstation: "mdi:laptop" };
const STATUS_ICON = {
  good: "mdi:shield-check",
  warn: "mdi:shield-alert-outline",
  danger: "mdi:virus",
};
const JOURNAL_META = {
  infected: { icon: "mdi:virus-outline", tone: "danger" },
  cleaned: { icon: "mdi:shield-check-outline", tone: "good" },
  managed: { icon: "mdi:monitor-eye", tone: "info" },
  unmanaged: { icon: "mdi:monitor-off", tone: "warn" },
};

function useCopy() {
  const locale = useAppLocale();
  return useMemo(() => getAntivirusDetailCopy(locale), [locale]);
}

function endpointStatusPill(row, copy) {
  if (row.flags.unmanaged) {
    return (
      <Pill tone="warn" icon="mdi:monitor-off">
        {copy.endpoints.status.unmanaged}
      </Pill>
    );
  }
  return (
    <Pill tone={row.status} icon={STATUS_ICON[row.status]}>
      {copy.endpoints.status[row.status]}
    </Pill>
  );
}

function OverviewTab({
  copy,
  kitCopy,
  summary,
  license,
  threats,
  distributions,
  insights,
  journal,
  onTarget,
}) {
  const { formatDate } = useAppFormatters();
  const expirationDays = daysUntil(license.expirationDate);
  const kindLabels = copy.endpoints.kind;
  return (
    <div className={kit.stack}>
      <KpiGrid min={180}>
        <KpiTile
          icon="mdi:desktop-classic"
          label={copy.kpi.endpoints}
          value={summary.total}
          sub={interpolate(copy.kpi.endpointsSub, summary)}
          tone="accent"
          onClick={() => onTarget("endpoints", "all")}
        />
        <KpiTile
          icon="mdi:shield-check-outline"
          label={copy.kpi.protected}
          value={summary.protectedCount}
          sub={interpolate(copy.kpi.protectedSub, summary)}
          tone={rateTone(summary.protectionRate)}
        />
        <KpiTile
          icon="mdi:virus-outline"
          label={copy.kpi.infected}
          value={summary.infected}
          sub={copy.kpi.infectedSub}
          tone={summary.infected ? "danger" : "good"}
          onClick={summary.infected ? () => onTarget("endpoints", "infected") : undefined}
        />
        <KpiTile
          icon="mdi:lan-connect"
          label={copy.kpi.online}
          value={summary.online}
          sub={interpolate(copy.kpi.onlineSub, summary)}
          onClick={summary.offline ? () => onTarget("endpoints", "offline") : undefined}
        />
        <KpiTile
          icon="mdi:alert-decagram-outline"
          label={copy.kpi.threats}
          value={threats.incidentTotal + threats.quarantineTotal}
          sub={interpolate(copy.kpi.threatsSub, {
            incidents: threats.incidentTotal,
            quarantine: threats.quarantineTotal,
          })}
          tone={threats.incidentTotal ? "warn" : "neutral"}
          onClick={() => onTarget("threats", "all")}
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
              value={summary.protectionRate}
              tone={rateTone(summary.protectionRate)}
              label={
                summary.total
                  ? interpolate(copy.overview.coverageCaption, {
                      protected: summary.protectedCount,
                      total: summary.total,
                    })
                  : copy.overview.coverageEmpty
              }
            />
          </Section>
          <Section title={copy.overview.licenseTitle} icon="mdi:license">
            <div className={kit.stack}>
              <Meter
                label={copy.overview.licenseUsed}
                value={license.used ?? 0}
                max={license.total ?? 0}
                valueLabel={`${license.used ?? "–"} / ${license.total ?? "–"}`}
              />
              <KeyValueGrid
                min={120}
                items={[
                  {
                    key: "available",
                    label: copy.overview.licenseFree,
                    value: license.available,
                  },
                  {
                    key: "expiration",
                    label: copy.overview.expiration,
                    value: license.expirationDate ? (
                      <>
                        {formatDate(license.expirationDate)}{" "}
                        {expirationDays != null ? (
                          <Pill
                            tone={
                              expirationDays < 0
                                ? "danger"
                                : expirationDays <= 30
                                  ? "warn"
                                  : "neutral"
                            }
                          >
                            {expirationDays < 0
                              ? interpolate(copy.overview.expiredSince, { count: -expirationDays })
                              : interpolate(copy.overview.expiresIn, { count: expirationDays })}
                          </Pill>
                        ) : null}
                      </>
                    ) : (
                      copy.overview.notProvided
                    ),
                  },
                  {
                    key: "subscription",
                    label: copy.overview.subscriptionType,
                    value: copy.subscription[license.subscriptionType] || null,
                    hidden: license.subscriptionType == null,
                  },
                ]}
              />
            </div>
          </Section>
        </div>
      </div>

      <div className={kit.grid3}>
        <Section title={copy.overview.osTitle} icon="mdi:microsoft-windows">
          <BarList items={distributions.os} max={6} otherLabel="…" emptyLabel={kitCopy.noData} />
        </Section>
        <Section title={copy.overview.kindTitle} icon="mdi:server-network">
          <BarList
            items={[
              ...distributions.role.map((entry) => ({
                ...entry,
                label: copy.endpoints.role[entry.key] || entry.key,
                icon: ROLE_ICON[entry.key],
              })),
              ...distributions.kind.map((entry) => ({
                ...entry,
                key: `kind:${entry.key}`,
                label: kindLabels[entry.key] || entry.key,
                tone: "muted",
              })),
            ]}
            total={summary.total}
            emptyLabel={kitCopy.noData}
          />
        </Section>
        <Section title={copy.overview.agentTitle} icon="mdi:package-variant-closed">
          <BarList
            items={distributions.agentVersion}
            max={5}
            otherLabel="…"
            emptyLabel={kitCopy.noData}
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

function EndpointDrawer({ row, copy, kitCopy, onClose }) {
  const { formatDateTime } = useAppFormatters();
  if (!row) return null;
  const d = copy.endpoints.drawer;
  const yesNo = (value) => (value ? kitCopy.yes : kitCopy.no);
  const modules = listModules(row.modules);
  return (
    <DetailDrawer
      open
      onClose={onClose}
      icon={ROLE_ICON[row.role]}
      iconTone={row.status}
      title={row.name}
      subtitle={row.fqdn || row.ip}
    >
      <div className={kit.cellPills}>
        {endpointStatusPill(row, copy)}
        <Pill tone={row.state === "online" ? "good" : "neutral"} icon="mdi:lan">
          {copy.endpoints.state[row.state]}
        </Pill>
      </div>
      <DrawerGroup title={copy.endpoints.drawer.protection}>
        {row.issues.length ? (
          <div className={kit.cellPills}>
            {row.issues.map((issue) => (
              <Pill key={issue} tone={issue === "infected" ? "danger" : "warn"}>
                {copy.endpoints.issues[issue]}
              </Pill>
            ))}
          </div>
        ) : (
          <p className={kit.note}>{d.noIssue}</p>
        )}
        <KeyValueGrid
          min={150}
          items={[
            {
              key: "lastScan",
              label: d.lastScan,
              value: row.lastScan ? formatDateTime(row.lastScan) : null,
            },
            {
              key: "lastSeen",
              label: d.lastSeen,
              value: row.lastSeen ? formatDateTime(row.lastSeen) : null,
            },
            {
              key: "policy",
              label: d.policy,
              value: row.policy?.name ? (
                <>
                  {row.policy.name}{" "}
                  <Pill tone={row.policy.applied ? "good" : "warn"}>
                    {row.policy.applied ? d.policyApplied : d.policyPending}
                  </Pill>
                </>
              ) : null,
            },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.identity}>
        <KeyValueGrid
          min={150}
          items={[
            { key: "fqdn", label: d.fqdn, value: row.fqdn, mono: true },
            { key: "ip", label: d.ip, value: row.ip, mono: true },
            { key: "os", label: d.os, value: row.os },
            { key: "role", label: d.role, value: copy.endpoints.role[row.role] },
            { key: "kind", label: d.kind, value: copy.endpoints.kind[row.kind] },
            { key: "managed", label: d.managed, value: yesNo(row.managed) },
          ]}
        />
      </DrawerGroup>
      <DrawerGroup title={d.agent}>
        {row.agent ? (
          <KeyValueGrid
            min={150}
            items={[
              {
                key: "product",
                label: d.productVersion,
                value: row.agent.productVersion,
                mono: true,
              },
              { key: "engine", label: d.engineVersion, value: row.agent.engineVersion, mono: true },
              {
                key: "update",
                label: d.lastUpdate,
                value: row.agent.lastUpdate ? formatDateTime(row.agent.lastUpdate) : null,
              },
              {
                key: "signatures",
                label: d.signatures,
                value: (
                  <Pill tone={row.agent.signatureOutdated ? "warn" : "good"}>
                    {row.agent.signatureOutdated ? d.outdated : d.upToDate}
                  </Pill>
                ),
              },
              {
                key: "licensed",
                label: d.licensed,
                value: row.agent.licensed == null ? null : yesNo(row.agent.licensed),
              },
            ]}
          />
        ) : (
          <p className={kit.note}>{d.noAgent}</p>
        )}
      </DrawerGroup>
      {modules.length ? (
        <DrawerGroup title={d.modules}>
          <div className={kit.cellPills}>
            {modules.map((module) => (
              <Pill
                key={module.key}
                tone={module.enabled ? "accent" : "neutral"}
                icon={module.enabled ? "mdi:check" : "mdi:minus"}
              >
                {humanizeModuleKey(module.key)}
              </Pill>
            ))}
          </div>
        </DrawerGroup>
      ) : null}
    </DetailDrawer>
  );
}

function EndpointsTab({ copy, kitCopy, rows, filter, onFilterChange }) {
  const [selected, setSelected] = useState(null);
  const c = copy.endpoints;
  const filters = useMemo(
    () => [
      {
        id: "attention",
        label: c.filters.attention,
        tone: "warn",
        predicate: (r) => r.status !== "good",
      },
      {
        id: "infected",
        label: c.filters.infected,
        tone: "danger",
        predicate: (r) => r.flags.infected,
      },
      { id: "unmanaged", label: c.filters.unmanaged, predicate: (r) => r.flags.unmanaged },
      {
        id: "signatureOutdated",
        label: c.filters.signatureOutdated,
        predicate: (r) => r.flags.signatureOutdated,
      },
      { id: "scanStale", label: c.filters.scanStale, predicate: (r) => r.flags.scanStale },
      {
        id: "productOutdated",
        label: c.filters.productOutdated,
        predicate: (r) => r.flags.productOutdated,
      },
      {
        id: "policyPending",
        label: c.filters.policyPending,
        predicate: (r) => r.flags.policyPending,
      },
      { id: "unlicensed", label: c.filters.unlicensed, predicate: (r) => r.flags.unlicensed },
      { id: "longOffline", label: c.filters.longOffline, predicate: (r) => r.flags.longOffline },
      { id: "offline", label: c.filters.offline, predicate: (r) => r.state === "offline" },
      { id: "servers", label: c.filters.servers, predicate: (r) => r.role === "server" },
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
            icon={ROLE_ICON[r.role]}
            tone={r.status === "good" ? null : r.status}
            title={r.name}
            sub={`${c.role[r.role]} · ${c.kind[r.kind]}`}
          />
        ),
      },
      {
        key: "status",
        label: c.columns.status,
        sortValue: (r) => (r.status === "danger" ? 0 : r.status === "warn" ? 1 : 2),
        render: (r) => {
          const extra = r.issues.filter((i) => i !== "infected" && i !== "unmanaged");
          return (
            <span className={kit.cellPills}>
              {endpointStatusPill(r, copy)}
              {extra.length ? (
                <Pill tone="neutral" title={extra.map((i) => c.issues[i]).join(", ")}>
                  {extra.length > 1
                    ? `${c.issues[extra[0]]} +${extra.length - 1}`
                    : c.issues[extra[0]]}
                </Pill>
              ) : null}
            </span>
          );
        },
      },
      { key: "os", label: c.columns.os, sortValue: (r) => r.os || "", render: (r) => r.os || "–" },
      {
        key: "ip",
        label: c.columns.ip,
        sortValue: (r) => r.ip || "",
        render: (r) => <span className={kit.mono}>{r.ip || "–"}</span>,
      },
      {
        key: "lastSeen",
        label: c.columns.lastSeen,
        defaultDirection: "desc",
        sortValue: (r) => (r.lastSeen ? new Date(r.lastSeen).getTime() : 0),
        render: (r) => (
          <span className={kit.cellNowrap}>
            {r.state === "online" ? c.state.online : formatRelative(r.lastSeen, kitCopy)}
          </span>
        ),
      },
      {
        key: "lastScan",
        label: c.columns.lastScan,
        defaultDirection: "desc",
        sortValue: (r) => (r.lastScan ? new Date(r.lastScan).getTime() : 0),
        render: (r) => (
          <span className={`${kit.cellNowrap} ${r.flags.scanStale ? kit.muted : ""}`}>
            {r.lastScan ? formatRelative(r.lastScan, kitCopy) : "–"}
          </span>
        ),
      },
      {
        key: "policy",
        label: c.columns.policy,
        sortValue: (r) => r.policy?.name || "",
        render: (r) => r.policy?.name || "–",
      },
    ],
    [c, copy, kitCopy],
  );
  return (
    <Section flush fill>
      <DataView
        columns={columns}
        rows={rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.name} ${r.fqdn} ${r.ip} ${r.os} ${r.policy?.name || ""}`}
        onRowClick={setSelected}
        isAlert={(r) => r.flags.infected}
        initialSort={{ key: "status", direction: "asc" }}
        emptyIcon="mdi:monitor-off"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
      <EndpointDrawer
        row={selected}
        copy={copy}
        kitCopy={kitCopy}
        onClose={() => setSelected(null)}
      />
    </Section>
  );
}

function ThreatsTab({ copy, threats, filter, onFilterChange }) {
  const { formatDateTime } = useAppFormatters();
  const c = copy.threats;
  const filters = useMemo(
    () => [
      {
        id: "incident",
        label: c.filters.incident,
        tone: "warn",
        predicate: (r) => r.kind === "incident",
      },
      { id: "quarantine", label: c.filters.quarantine, predicate: (r) => r.kind === "quarantine" },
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
            icon={r.kind === "incident" ? "mdi:alert-decagram-outline" : "mdi:file-lock-outline"}
            tone={r.kind === "incident" ? "warn" : null}
            title={r.name}
            sub={r.fileName && r.fileName !== r.name ? r.fileName : null}
          />
        ),
      },
      {
        key: "kind",
        label: c.columns.kind,
        sortValue: (r) => r.kind,
        render: (r) => (
          <Pill tone={r.kind === "incident" ? "warn" : "neutral"}>{c.kind[r.kind]}</Pill>
        ),
      },
      {
        key: "endpoint",
        label: c.columns.endpoint,
        sortValue: (r) => r.endpoint,
        render: (r) => r.endpoint || "–",
      },
      {
        key: "at",
        label: c.columns.at,
        defaultDirection: "desc",
        sortValue: (r) => (r.at ? new Date(r.at).getTime() : 0),
        render: (r) => <span className={kit.cellNowrap}>{r.at ? formatDateTime(r.at) : "–"}</span>,
      },
      {
        key: "details",
        label: c.columns.details,
        sortValue: (r) => r.path || String(r.severity || ""),
        render: (r) => (
          <span className={kit.muted} title={r.path}>
            {r.path ||
              [r.severity, r.status].filter((v) => v != null && v !== "").join(" · ") ||
              "–"}
          </span>
        ),
      },
    ],
    [c, formatDateTime],
  );
  const truncated = threats.incidentTotal > 30 || threats.quarantineTotal > 30;
  return (
    <Section flush fill>
      {truncated ? (
        <p className={kit.note} style={{ padding: "0 1rem 0.6rem" }}>
          {c.truncated}
        </p>
      ) : null}
      <DataView
        columns={columns}
        rows={threats.rows}
        filters={filters}
        activeFilter={filter}
        onFilterChange={onFilterChange}
        getSearchText={(r) => `${r.name} ${r.fileName || ""} ${r.endpoint} ${r.path}`}
        initialSort={{ key: "at", direction: "desc" }}
        emptyIcon="mdi:shield-check-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
    </Section>
  );
}

function PoliciesTab({ copy, policies }) {
  const c = copy.policies;
  const columns = useMemo(
    () => [
      {
        key: "name",
        label: c.columns.name,
        sortValue: (r) => r.name.toLowerCase(),
        render: (r) => <MainCell icon="mdi:shield-account-outline" title={r.name} />,
      },
      {
        key: "endpoints",
        label: c.columns.endpoints,
        defaultDirection: "desc",
        sortValue: (r) => r.endpoints,
        render: (r) => (r.endpoints ? r.endpoints : <span className={kit.muted}>{c.unused}</span>),
      },
      {
        key: "applied",
        label: c.columns.applied,
        defaultDirection: "desc",
        sortValue: (r) => r.appliedRate ?? -1,
        render: (r) =>
          r.endpoints ? (
            <div style={{ minWidth: 160 }}>
              <Meter
                value={r.applied}
                max={r.endpoints}
                tone={r.pending ? "warn" : "good"}
                valueLabel={`${r.applied} / ${r.endpoints}`}
              />
            </div>
          ) : (
            "–"
          ),
      },
    ],
    [c],
  );
  return (
    <Section flush fill>
      <DataView
        columns={columns}
        rows={policies}
        getSearchText={(r) => r.name}
        initialSort={{ key: "endpoints", direction: "desc" }}
        emptyIcon="mdi:shield-account-outline"
        emptyLabel={c.empty}
        searchPlaceholder={c.search}
      />
    </Section>
  );
}

function ManualAntivirusView({ item, client, copy, onOpenClient }) {
  const { formatDate } = useAppFormatters();
  const provider = getAntivirusProvider(item?.providerId || "manual");
  const license = resolveLicense(item, null);
  const days = daysUntil(license.expirationDate);
  const label = item?.nom || item?.name || item?.solution;
  return (
    <IntegrationDetailShell
      brand="neutral"
      brandIcon={provider?.icon || "mdi:shield-plus-outline"}
      brandImage={provider?.image || null}
      eyebrow={copy.eyebrow}
      title={label || provider?.label || copy.manual.title}
      client={client}
      onOpenClient={onOpenClient}
      meta={[{ key: "mode", icon: "mdi:pencil-outline", label: copy.modes.manual }]}
    >
      <div className={kit.stack}>
        <KpiGrid>
          <KpiTile
            icon="mdi:license"
            label={copy.overview.licenseUsed}
            value={license.used ?? "–"}
            sub={`/ ${license.total ?? "–"}`}
          />
          <KpiTile
            icon="mdi:calendar-end"
            label={copy.overview.expiration}
            value={license.expirationDate ? formatDate(license.expirationDate) : "–"}
            sub={
              days == null
                ? copy.overview.notProvided
                : days < 0
                  ? interpolate(copy.overview.expiredSince, { count: -days })
                  : interpolate(copy.overview.expiresIn, { count: days })
            }
            tone={days == null ? "neutral" : days < 0 ? "danger" : days <= 30 ? "warn" : "good"}
          />
        </KpiGrid>
        {license.total ? (
          <Section title={copy.overview.licenseTitle} icon="mdi:license">
            <Meter
              label={copy.overview.licenseUsed}
              value={license.used ?? 0}
              max={license.total}
            />
          </Section>
        ) : null}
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

export default function AntivirusDetailPage({ onNavigate, antivirusData }) {
  const copy = useCopy();
  const kitCopy = useIntegrationCopy();
  const { formatDateTime } = useAppFormatters();
  const detail = useAntivirusDetail(antivirusData);
  const { item, client, live, resolving, missing, isManual, loading, syncing, error } = detail;
  const [tab, setTab] = useState("overview");
  const [filters, setFilters] = useState({ endpoints: "all", threats: "all" });

  useEffect(() => {
    if (!window.updateTabTitle || !item) return;
    window.updateTabTitle("AntivirusDetail", {
      clientId: client.id,
      clientName: client.name,
      productName: item.productName,
      companyId: item.companyId,
    });
  }, [client.id, client.name, item]);

  const rows = useMemo(
    () =>
      buildEndpointRows({
        dashboard: live.dashboard,
        enrichedEndpoints: live.enrichedEndpoints,
        syncData: item?.syncData,
      }),
    [live.dashboard, live.enrichedEndpoints, item?.syncData],
  );
  const summary = useMemo(() => summarizeEndpoints(rows), [rows]);
  const license = useMemo(() => resolveLicense(item, live.dashboard), [item, live.dashboard]);
  const threats = useMemo(() => buildThreatRows(live.dashboard), [live.dashboard]);
  const policies = useMemo(() => buildPolicyRows(live.dashboard, rows), [live.dashboard, rows]);
  const distributions = useMemo(() => buildDistributions(rows), [rows]);
  const insights = useMemo(
    () => buildInsights({ summary, license, threats }),
    [summary, license, threats],
  );
  const journal = useMemo(
    () =>
      live.eventLog.map((event) => ({
        id: event.id,
        at: event.at,
        icon: JOURNAL_META[event.type]?.icon,
        tone: JOURNAL_META[event.type]?.tone || "info",
        title: copy.journal.types[event.type] || event.message,
        detail: event.endpointName,
      })),
    [live.eventLog, copy],
  );

  const openClient = useCallback(() => {
    if (client.id && onNavigate)
      onNavigate("ContratDetail", { clientId: client.id, name: client.name });
  }, [client.id, client.name, onNavigate]);

  const goTo = useCallback((nextTab, filter) => {
    setTab(nextTab);
    if (filter && (nextTab === "endpoints" || nextTab === "threats")) {
      setFilters((prev) => ({ ...prev, [nextTab]: filter }));
    }
  }, []);

  const handleSync = async () => {
    const result = await detail.syncAndSave();
    if (result?.ok) showSuccess(copy.syncDone);
    else if (result?.error) showError(interpolate(copy.liveErrorNoCache, { error: result.error }));
  };

  if (missing) {
    return (
      <IntegrationEmptyState
        icon="mdi:shield-off-outline"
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
      <ManualAntivirusView
        item={item}
        client={client}
        copy={copy}
        onOpenClient={client.id ? openClient : null}
      />
    );
  }

  const hasData = Boolean(live.dashboard || rows.length);
  const syncedAt = live.lastSync;
  const companyName = live.dashboard?.sections?.company?.data?.name || item?.companyName;
  const tabs = [
    { id: "overview", label: copy.tabs.overview, icon: "mdi:view-dashboard-outline" },
    {
      id: "endpoints",
      label: copy.tabs.endpoints,
      icon: "mdi:desktop-classic",
      count: summary.total,
    },
    {
      id: "threats",
      label: copy.tabs.threats,
      icon: "mdi:virus-outline",
      count: threats.rows.length,
      countTone: threats.incidentTotal ? "warn" : null,
    },
    {
      id: "policies",
      label: copy.tabs.policies,
      icon: "mdi:shield-account-outline",
      count: policies.length,
    },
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
  } else if (tab === "endpoints") {
    body = (
      <EndpointsTab
        copy={copy}
        kitCopy={kitCopy}
        rows={rows}
        filter={filters.endpoints}
        onFilterChange={(id) => setFilters((prev) => ({ ...prev, endpoints: id }))}
      />
    );
  } else if (tab === "threats") {
    body = (
      <ThreatsTab
        copy={copy}
        threats={threats}
        filter={filters.threats}
        onFilterChange={(id) => setFilters((prev) => ({ ...prev, threats: id }))}
      />
    );
  } else if (tab === "policies") {
    body = <PoliciesTab copy={copy} policies={policies} />;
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
        license={license}
        threats={threats}
        distributions={distributions}
        insights={insights}
        journal={journal}
        onTarget={goTo}
      />
    );
  }

  return (
    <IntegrationDetailShell
      brand="gravityzone"
      brandIcon="simple-icons:bitdefender"
      eyebrow={copy.eyebrow}
      title={companyName || "GravityZone"}
      client={client}
      onOpenClient={client.id && onNavigate ? openClient : null}
      meta={[
        {
          key: "mode",
          icon: "mdi:link-variant",
          label: copy.modes[item?.mappingMode] || copy.modes.reseller,
        },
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
      fill={tab === "endpoints" || tab === "threats" || tab === "policies"}
    >
      {body}
    </IntegrationDetailShell>
  );
}
