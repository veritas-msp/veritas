import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { getAllCampaigns } from "../../api/campaigns";
import { useCan } from "../../contexts/PermissionsContext";
import { useAppFormatters, useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";
import {
  DataView,
  IntegrationDetailShell,
  KpiGrid,
  KpiTile,
  MainCell,
  Meter,
  Pill,
  Section,
  formatRelative,
  integrationDetailStyles as kit,
  useIntegrationCopy,
} from "../IntegrationDetail";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import { UiKitButton } from "../UiKit";
import CampaignWizard from "./CampaignWizard";
import { getCampaignCopy, interpolate } from "./campaignI18n";
import {
  ENFORCEMENT_ICONS,
  STATUS_META,
  STATUS_ORDER,
  daysUntilEnd,
  formatRate,
  rateToneForTarget,
} from "./campaignModel";
import { getCampaignsPageCopy } from "./campaignsPageI18n";
import styles from "./CampaignsPage.module.css";

const PRO_FEATURE_KEY = "cyberCampaigns";
const RUNNING = new Set(["active", "suspendue"]);

function toTime(value) {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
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

function ProgressCell({ row, copy }) {
  const current = row.progress?.current;
  if (row.currentRate == null) {
    return <span className={kit.muted}>{copy.progress.notRead}</span>;
  }
  const preparing = row.status === "en_preparation";
  const valueLabel = preparing
    ? interpolate(copy.progress.diagnostic, { rate: formatRate(row.currentRate) })
    : row.startRate != null
      ? interpolate(copy.progress.fromTo, {
          start: formatRate(row.startRate),
          current: formatRate(row.currentRate),
        })
      : formatRate(row.currentRate);
  return (
    <div
      className={styles.progressCell}
      title={interpolate(copy.progress.target, { target: row.objective })}
    >
      <Meter
        value={row.currentRate}
        max={100}
        target={row.objective}
        tone={
          preparing ? "neutral" : rateToneForTarget(row.currentRate, row.objective) || "neutral"
        }
        label={
          current?.population != null
            ? interpolate(copy.progress.accounts, {
                covered: current.covered ?? 0,
                population: current.population,
              })
            : ""
        }
        valueLabel={valueLabel}
      />
    </div>
  );
}

function DeadlineCell({ row, copy, campaignCopy, formatDate }) {
  if (row.status === "inactive") {
    const date = row.finished_at || row.end_date;
    return (
      <span className={kit.muted}>
        {date ? interpolate(copy.deadline.finishedOn, { date: formatDate(date) }) : "—"}
      </span>
    );
  }
  if (row.daysLeft == null) {
    return <span className={kit.muted}>{campaignCopy.common.notScheduled}</span>;
  }
  if (row.daysLeft < 0) {
    return (
      <Pill tone="danger" icon="mdi:calendar-alert">
        {interpolate(campaignCopy.common.overdue, { count: Math.abs(row.daysLeft) })}
      </Pill>
    );
  }
  if (row.daysLeft === 0) {
    return (
      <Pill tone="warn" icon="mdi:calendar-today">
        {campaignCopy.common.dueToday}
      </Pill>
    );
  }
  return (
    <span className={styles.deadline} title={formatDate(row.end_date)}>
      <span className={row.daysLeft <= 7 ? styles.deadlineSoon : undefined}>
        {interpolate(campaignCopy.common.daysLeft, { count: row.daysLeft })}
      </span>
      <small>{formatDate(row.end_date)}</small>
    </span>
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

  const columns = useMemo(
    () => [
      {
        key: "campaign",
        label: copy.columns.campaign,
        sortValue: (row) => String(row.name || "").toLowerCase(),
        render: (row) => (
          <MainCell
            icon={ENFORCEMENT_ICONS[row.enforcementMode] || "mdi:shield-account-outline"}
            tone={STATUS_META[row.status]?.tone === "good" ? "good" : null}
            title={row.name}
            sub={campaignCopy.enforcementModes[row.enforcementMode]?.short}
          />
        ),
      },
      {
        key: "client",
        label: copy.columns.client,
        sortValue: (row) => String(row.client_name || "").toLowerCase(),
        render: (row) => (
          <span className={styles.client}>
            <Icon icon="mdi:domain" aria-hidden />
            {row.client_name || `#${row.client_id}`}
          </span>
        ),
      },
      {
        key: "status",
        label: copy.columns.status,
        className: kit.cellNowrap,
        sortValue: (row) => STATUS_ORDER.indexOf(row.status),
        render: (row) => {
          const meta = STATUS_META[row.status] || {};
          return (
            <Pill tone={meta.tone || "neutral"} icon={meta.icon}>
              {campaignCopy.statuses[row.status] || row.status}
            </Pill>
          );
        },
      },
      {
        key: "progress",
        label: copy.columns.progress,
        className: styles.progressColumn,
        defaultDirection: "desc",
        sortValue: (row) => row.currentRate ?? -1,
        render: (row) => <ProgressCell row={row} copy={copy} />,
      },
      {
        key: "deadline",
        label: copy.columns.deadline,
        className: kit.cellNowrap,
        sortValue: (row) =>
          row.status === "inactive"
            ? Number.MAX_SAFE_INTEGER
            : (toTime(row.end_date) ?? Number.MAX_SAFE_INTEGER - 1),
        render: (row) => (
          <DeadlineCell row={row} copy={copy} campaignCopy={campaignCopy} formatDate={formatDate} />
        ),
      },
      {
        key: "lastReading",
        label: copy.columns.lastReading,
        className: kit.cellNowrap,
        defaultDirection: "desc",
        sortValue: (row) => toTime(row.last_capture_at) ?? 0,
        render: (row) =>
          row.last_capture_at ? (
            <span title={formatDate(row.last_capture_at)}>
              {formatRelative(row.last_capture_at, kitCopy)}
            </span>
          ) : (
            <span className={kit.muted}>{copy.never}</span>
          ),
      },
    ],
    [campaignCopy, copy, formatDate, kitCopy],
  );

  const filters = useMemo(
    () => [
      {
        id: "active",
        label: campaignCopy.statuses.active,
        tone: "good",
        predicate: (row) => row.status === "active",
      },
      {
        id: "suspendue",
        label: campaignCopy.statuses.suspendue,
        tone: "warn",
        predicate: (row) => row.status === "suspendue",
      },
      {
        id: "en_preparation",
        label: campaignCopy.statuses.en_preparation,
        predicate: (row) => row.status === "en_preparation",
      },
      {
        id: "inactive",
        label: campaignCopy.statuses.inactive,
        predicate: (row) => row.status === "inactive",
      },
      {
        id: "overdue",
        label: copy.filters.overdue,
        tone: "danger",
        predicate: (row) => row.overdue,
      },
    ],
    [campaignCopy, copy],
  );

  if (isCommunity && editionLoaded) {
    return (
      <div className={kit.page}>
        <ProFeaturePromoModal
          open={promoOpen}
          featureKey={PRO_FEATURE_KEY}
          onClose={() => setPromoOpen(false)}
        />
      </div>
    );
  }

  const runningSub =
    summary.paused > 0 ? interpolate(copy.kpi.activeSub, { count: summary.paused }) : null;

  return (
    <>
      <IntegrationDetailShell
        brand="campaign"
        brandIcon="mdi:shield-account-outline"
        eyebrow={copy.eyebrow}
        title={copy.title}
        actions={
          canManage ? (
            <UiKitButton variant="primary" icon="mdi:plus" onClick={openWizard}>
              {copy.newCampaign}
            </UiKitButton>
          ) : null
        }
        alert={
          loadError
            ? {
                tone: "danger",
                text: copy.loadError,
                action: (
                  <UiKitButton variant="secondary" onClick={() => load()}>
                    {copy.retry}
                  </UiKitButton>
                ),
              }
            : null
        }
      >
        <div className={kit.stack}>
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

          <KpiGrid min={180}>
            <KpiTile
              icon="mdi:play-circle-outline"
              label={copy.kpi.active}
              value={loading ? null : summary.active}
              sub={runningSub}
              tone={summary.active ? "accent" : "neutral"}
              onClick={() => setStatusFilter("active")}
            />
            <KpiTile
              icon="mdi:clipboard-text-clock-outline"
              label={copy.kpi.preparing}
              value={loading ? null : summary.preparing}
              onClick={() => setStatusFilter("en_preparation")}
            />
            <KpiTile
              icon="mdi:flag-checkered"
              label={copy.kpi.finished}
              value={loading ? null : summary.finished}
              onClick={() => setStatusFilter("inactive")}
            />
            <KpiTile
              icon="mdi:shield-check-outline"
              label={copy.kpi.averageRate}
              value={summary.averageRate ?? null}
              unit={summary.averageRate != null ? "%" : null}
              sub={
                summary.measured
                  ? interpolate(copy.kpi.averageRateSub, { count: summary.measured })
                  : null
              }
            />
            <KpiTile
              icon="mdi:account-clock-outline"
              label={copy.kpi.pendingAccounts}
              value={loading ? null : summary.pendingAccounts}
              sub={copy.kpi.pendingAccountsSub}
              tone={summary.pendingAccounts ? "warn" : "neutral"}
            />
            <KpiTile
              icon="mdi:shield-crown-outline"
              label={copy.kpi.adminsLeft}
              value={loading ? null : summary.adminsLeft}
              sub={copy.kpi.adminsLeftSub}
              tone={summary.adminsLeft ? "danger" : summary.running ? "good" : "neutral"}
            />
          </KpiGrid>

          <Section flush>
            <DataView
              columns={columns}
              rows={scopedRows}
              filters={filters}
              activeFilter={statusFilter}
              onFilterChange={setStatusFilter}
              getSearchText={(row) => `${row.name} ${row.client_name} ${row.description || ""}`}
              onRowClick={openCampaign}
              isAlert={(row) => row.overdue}
              loading={loading}
              emptyIcon="mdi:shield-account-outline"
              emptyLabel={clientFilter ? copy.emptyFiltered : copy.empty}
              searchPlaceholder={copy.searchPlaceholder}
              initialSort={{ key: "deadline", direction: "asc" }}
              toolbarExtra={
                clientFilter ? (
                  <button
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
                ) : null
              }
            />
          </Section>
        </div>
      </IntegrationDetailShell>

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
    </>
  );
}
