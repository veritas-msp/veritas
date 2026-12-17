import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { getAllCampaigns } from "../../api/campaigns";
import { useCan } from "../../contexts/PermissionsContext";
import { useAppFormatters, useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import { useIntegrationCopy } from "../IntegrationDetail";
import PageSkeleton from "../Misc/Skeleton/PageSkeleton";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import { UiKitButton, UiKitCrmListToolbar, UiKitEmptyState } from "../UiKit";
import cyberStyles from "../CybersecurityPage/CybersecuritePage.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import projectStyles from "../ProjectsPage/Projects.module.css";
import CampaignWizard from "./CampaignWizard";
import CampaignsTable, { CAMPAIGN_STATUS_TONE } from "./CampaignsTable";
import { getCampaignCopy, interpolate } from "./campaignI18n";
import { STATUS_META, STATUS_ORDER, daysUntilEnd } from "./campaignModel";
import { getCampaignsPageCopy } from "./campaignsPageI18n";
import styles from "./CampaignsPage.module.css";

const PRO_FEATURE_KEY = "cyberCampaigns";
const RUNNING = new Set(["active", "suspendue"]);

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function matchesStatus(row, filter) {
  if (filter === "all") return true;
  if (filter === "overdue") return row.overdue;
  return row.status === filter;
}

/** Ligne de liste enrichie des valeurs dérivées (échéance, taux). */
export function decorateCampaign(campaign) {
  const current = campaign.progress?.current || null;
  const start = campaign.progress?.start || null;
  const daysLeft = campaign.status === "inactive" ? null : daysUntilEnd(campaign.end_date);
  const adminsLeft =
    current?.admins > 0 && current.adminRate != null
      ? Math.max(0, current.admins - Math.round((current.admins * current.adminRate) / 100))
      : 0;
  return {
    ...campaign,
    objective: Number(campaign.objective ?? 95),
    currentRate: current?.rate ?? null,
    startRate: start?.rate ?? null,
    pendingAccounts: current ? Math.max(0, (current.population || 0) - (current.covered || 0)) : 0,
    adminsLeft,
    daysLeft,
    overdue: daysLeft != null && daysLeft < 0,
  };
}

export function summarizeCampaigns(rows) {
  const running = rows.filter((row) => RUNNING.has(row.status));
  const measured = running.filter((row) => row.currentRate != null);
  return {
    active: rows.filter((row) => row.status === "active").length,
    paused: rows.filter((row) => row.status === "suspendue").length,
    preparing: rows.filter((row) => row.status === "en_preparation").length,
    finished: rows.filter((row) => row.status === "inactive").length,
    averageRate: measured.length
      ? Math.round(measured.reduce((sum, row) => sum + row.currentRate, 0) / measured.length)
      : null,
    measured: measured.length,
    pendingAccounts: running.reduce((sum, row) => sum + row.pendingAccounts, 0),
    adminsLeft: running.reduce((sum, row) => sum + row.adminsLeft, 0),
    running: running.length,
  };
}

function CampaignKpiRow({ items }) {
  return (
    <div className={`${projectStyles.kpiRow} ${styles.kpiRow}`}>
      {items.map((kpi) => {
        const className = [
          projectStyles.kpiCard,
          kpi.warn ? projectStyles.kpiCardWarn : "",
          kpi.onClick ? styles.kpiButton : "",
          kpi.active ? styles.kpiActive : "",
        ]
          .filter(Boolean)
          .join(" ");
        const body = (
          <>
            <span className={projectStyles.kpiIcon} aria-hidden>
              <Icon icon={kpi.icon} />
            </span>
            <span className={projectStyles.kpiText}>
              <strong className={projectStyles.kpiValue}>{kpi.value}</strong>
              <span className={projectStyles.kpiLabel}>{kpi.label}</span>
            </span>
          </>
        );
        return kpi.onClick ? (
          <button
            key={kpi.key}
            type="button"
            className={className}
            title={kpi.hint || undefined}
            aria-pressed={kpi.active}
            onClick={kpi.onClick}
          >
            {body}
          </button>
        ) : (
          <div key={kpi.key} className={className} title={kpi.hint || undefined}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

function WorkflowSteps({ copy }) {
  return (
    <section className={styles.workflow} aria-label={copy.workflowTitle}>
      <h2 className={styles.workflowTitle}>{copy.workflowTitle}</h2>
      <ol className={styles.workflowList}>
        {copy.workflow.map((phase, index) => (
          <li key={phase.title} className={styles.workflowStep}>
            <span className={styles.workflowIcon} aria-hidden>
              <Icon icon={phase.icon} />
            </span>
            <span className={styles.workflowText}>
              <strong>
                <span className={styles.workflowIndex}>{index + 1}.</span> {phase.title}
              </strong>
              <span>{phase.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function CampaignsPage({ onNavigate, pageParams }) {
  const locale = useAppLocale();
  const { formatDate } = useAppFormatters();
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();
  const canManage = useCan("clients_detail.campaigns");
  const copy = useMemo(() => getCampaignsPageCopy(locale), [locale]);
  const campaignCopy = useMemo(() => getCampaignCopy(locale), [locale]);
  const kitCopy = useIntegrationCopy();

  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState(
    pageParams?.clientId != null ? String(pageParams.clientId) : null,
  );
  const [wizardOpen, setWizardOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  const controllerRef = useRef(null);
  const handledParamsRef = useRef(null);

  const load = useCallback(async ({ soft = false } = {}) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    if (!soft) setLoading(true);
    setLoadError(false);
    try {
      const data = await getAllCampaigns({}, { signal: controller.signal });
      setCampaigns(data);
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.error("Error while loading campaigns:", error);
      setLoadError(true);
    } finally {
      if (controllerRef.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!editionLoaded) return undefined;
    if (isCommunity) {
      setPromoOpen(true);
      return undefined;
    }
    load();
    return () => controllerRef.current?.abort();
  }, [editionLoaded, isCommunity, load]);

  // Paramètres de navigation : filtre client, rafraîchissement, ouverture de l'assistant.
  useEffect(() => {
    if (!pageParams || handledParamsRef.current === pageParams) return;
    const firstPass = handledParamsRef.current === null;
    handledParamsRef.current = pageParams;
    if (pageParams.clientId != null) setClientFilter(String(pageParams.clientId));
    if (!firstPass && pageParams.refresh != null && !isCommunity) load({ soft: true });
    if (pageParams.create && canManage && !isCommunity) setWizardOpen(true);
  }, [pageParams, canManage, isCommunity, load]);

  const rows = useMemo(() => campaigns.map(decorateCampaign), [campaigns]);
  const scopedRows = useMemo(
    () =>
      clientFilter ? rows.filter((row) => String(row.client_id) === String(clientFilter)) : rows,
    [rows, clientFilter],
  );
  const summary = useMemo(() => summarizeCampaigns(scopedRows), [scopedRows]);
  const clientFilterName = useMemo(() => {
    if (!clientFilter) return "";
    return (
      rows.find((row) => String(row.client_id) === String(clientFilter))?.client_name ||
      pageParams?.clientName ||
      `#${clientFilter}`
    );
  }, [clientFilter, pageParams?.clientName, rows]);

  const openCampaign = useCallback(
    (campaign) => {
      onNavigate?.("CampaignDetail", {
        id: campaign.id,
        campaignId: campaign.id,
        client_id: campaign.client_id,
        client_name: campaign.client_name,
        name: campaign.name,
      });
    },
    [onNavigate],
  );

  const openWizard = () => {
    if (isCommunity) {
      setPromoOpen(true);
      return;
    }
    setWizardOpen(true);
  };

  const [search, setSearch] = useState("");
  const searchedRows = useMemo(() => {
    const needle = normalize(search.trim());
    if (!needle) return scopedRows;
    return scopedRows.filter((row) =>
      normalize(`${row.name} ${row.client_name} ${row.description || ""}`).includes(needle),
    );
  }, [scopedRows, search]);
  const statusCounts = useMemo(() => {
    const counts = { overdue: 0 };
    for (const row of searchedRows) {
      counts[row.status] = (counts[row.status] || 0) + 1;
      if (row.overdue) counts.overdue += 1;
    }
    return counts;
  }, [searchedRows]);
  const filteredRows = useMemo(
    () => searchedRows.filter((row) => matchesStatus(row, statusFilter)),
    [searchedRows, statusFilter],
  );
  const toggleStatus = (status) =>
    setStatusFilter((current) => (current === status ? "all" : status));

  if (isCommunity && editionLoaded) {
    return (
      <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
        <ProFeaturePromoModal
          open={promoOpen}
          featureKey={PRO_FEATURE_KEY}
          onClose={() => setPromoOpen(false)}
        />
      </div>
    );
  }

  const dash = "–";
  const kpis = [
    {
      key: "active",
      icon: "mdi:play-circle-outline",
      label:
        summary.paused > 0
          ? `${copy.kpi.active} · ${interpolate(copy.kpi.activeSub, { count: summary.paused })}`
          : copy.kpi.active,
      value: loading ? dash : String(summary.active),
      active: statusFilter === "active",
      onClick: () => toggleStatus("active"),
    },
    {
      key: "preparing",
      icon: "mdi:clipboard-text-clock-outline",
      label: copy.kpi.preparing,
      value: loading ? dash : String(summary.preparing),
      active: statusFilter === "en_preparation",
      onClick: () => toggleStatus("en_preparation"),
    },
    {
      key: "finished",
      icon: "mdi:flag-checkered",
      label: copy.kpi.finished,
      value: loading ? dash : String(summary.finished),
      active: statusFilter === "inactive",
      onClick: () => toggleStatus("inactive"),
    },
    {
      key: "rate",
      icon: "mdi:shield-check-outline",
      label: copy.kpi.averageRate,
      value: summary.averageRate != null ? `${summary.averageRate} %` : dash,
      hint: summary.measured
        ? interpolate(copy.kpi.averageRateSub, { count: summary.measured })
        : null,
    },
    {
      key: "pending",
      icon: "mdi:account-clock-outline",
      label: copy.kpi.pendingAccounts,
      value: loading ? dash : String(summary.pendingAccounts),
      hint: copy.kpi.pendingAccountsSub,
    },
    {
      key: "admins",
      icon: "mdi:shield-crown-outline",
      label: copy.kpi.adminsLeft,
      value: loading ? dash : String(summary.adminsLeft),
      hint: copy.kpi.adminsLeftSub,
      warn: summary.adminsLeft > 0,
    },
  ];

  const statusChip = (id, label, icon, tone) => {
    const count = statusCounts[id] || 0;
    const active = statusFilter === id;
    return (
      <button
        key={id}
        type="button"
        className={`${layout.statusChip} ${active ? layout.statusChipActive : ""} ${count === 0 && !active ? layout.statusChipDisabled : ""}`}
        onClick={() => toggleStatus(id)}
        disabled={count === 0 && !active}
        aria-pressed={active}
      >
        <span className={`${layout.statusChipIcon} ${layout[`kpiIcon_${tone}`] || ""}`}>
          <Icon icon={icon} />
        </span>
        <span className={layout.statusChipLabel}>{label}</span>
        <span className={layout.statusChipCount}>{count}</span>
      </button>
    );
  };

  const filters = [
    clientFilter ? (
      <button
        key="client"
        type="button"
        className={styles.clientChip}
        onClick={() => setClientFilter(null)}
        aria-label={copy.clearClientFilter}
        title={copy.clearClientFilter}
      >
        <Icon icon="mdi:domain" aria-hidden />
        {interpolate(copy.clientFilter, { name: clientFilterName })}
        <Icon icon="mdi:close" aria-hidden />
      </button>
    ) : null,
    ...STATUS_ORDER.map((status) =>
      statusChip(
        status,
        campaignCopy.statuses[status] || status,
        STATUS_META[status]?.icon || "mdi:circle-outline",
        CAMPAIGN_STATUS_TONE[status] || "gray",
      ),
    ),
    statusChip("overdue", copy.filters.overdue, "mdi:calendar-alert", "red"),
  ].filter(Boolean);

  const noCampaignYet = scopedRows.length === 0;
  let body;
  if (loadError && campaigns.length === 0) {
    body = (
      <div className={layout.emptyStateInCard}>
        <UiKitEmptyState bare icon="mdi:cloud-alert-outline" title={copy.loadError} text="" />
        <UiKitButton variant="secondary" onClick={() => load()}>
          {copy.retry}
        </UiKitButton>
      </div>
    );
  } else if (filteredRows.length === 0) {
    body = (
      <div className={`${layout.emptyStateInCard} ${styles.emptyState}`}>
        <UiKitEmptyState
          bare
          icon="mdi:shield-account-outline"
          title={noCampaignYet ? copy.emptyTitle : copy.noResultsTitle}
          text={
            noCampaignYet ? (clientFilter ? copy.emptyFiltered : copy.empty) : copy.noResultsText
          }
        />
        {noCampaignYet && canManage ? (
          <button type="button" className={layout.primaryBtn} onClick={openWizard}>
            <Icon icon="mdi:plus" aria-hidden />
            {copy.newCampaign}
          </button>
        ) : null}
        {noCampaignYet ? <WorkflowSteps copy={copy} /> : null}
      </div>
    );
  } else {
    body = (
      <CampaignsTable
        rows={filteredRows}
        copy={copy}
        campaignCopy={campaignCopy}
        kitCopy={kitCopy}
        locale={locale}
        formatDate={formatDate}
        onOpen={openCampaign}
        resetKey={`${search}|${statusFilter}|${clientFilter || ""}`}
      />
    );
  }

  return (
    <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={cyberStyles.mspLayout}>
        <div className={cyberStyles.mspMain}>
          <main
            className={`${cyberStyles.mspContent} ${cyberStyles.mspContentList} ${layout.contentNoHero}`}
          >
            <h1 className={layout.srOnly}>{copy.title}</h1>
            <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull}`}>
              <div className={`${cyberStyles.tabContent} ${projectStyles.pageStack}`}>
                {loading && campaigns.length === 0 ? (
                  <PageSkeleton variant="list" rows={8} label={copy.loading} />
                ) : (
                  <>
                    <CampaignKpiRow items={kpis} />
                    <div className={layout.listBody}>
                      <div className={layout.listArea}>
                        <div className={layout.panelCard}>
                          <UiKitCrmListToolbar
                            searchValue={search}
                            onSearchChange={setSearch}
                            onSearchClear={() => setSearch("")}
                            searchPlaceholder={copy.searchPlaceholder}
                            searchAriaLabel={copy.searchPlaceholder}
                            filters={filters}
                            filtersAriaLabel={copy.filtersLabel}
                            createAction={
                              canManage
                                ? {
                                    label: copy.newCampaign,
                                    ariaLabel: copy.newCampaign,
                                    onClick: openWizard,
                                    icon: "mdi:plus",
                                  }
                                : null
                            }
                          />
                          {loadError && campaigns.length > 0 ? (
                            <div className={styles.errorBar} role="alert">
                              <Icon icon="mdi:alert-circle-outline" aria-hidden />
                              <span>{copy.loadError}</span>
                              <UiKitButton variant="secondary" onClick={() => load()}>
                                {copy.retry}
                              </UiKitButton>
                            </div>
                          ) : null}
                          {body}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>

      {canManage ? (
        <CampaignWizard
          open={wizardOpen}
          onClose={() => setWizardOpen(false)}
          initialClientId={clientFilter}
          onCreated={(campaign) => {
            setWizardOpen(false);
            load({ soft: true });
            if (campaign?.id) openCampaign(campaign);
          }}
        />
      ) : null}

      <ProFeaturePromoModal
        open={promoOpen}
        featureKey={PRO_FEATURE_KEY}
        onClose={() => setPromoOpen(false)}
      />
    </div>
  );
}
