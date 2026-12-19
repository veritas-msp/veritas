import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  createPatchDeployment,
  fetchPatchCves,
  fetchPatchDeployments,
  fetchPatchOverview,
  syncPatchCatalog,
} from "../../../api/cyber/patches";
import { useCan } from "../../../contexts/PermissionsContext";
import { useAppFormatters, useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import ProFeatureBadge from "../../Misc/ProFeature/ProFeatureBadge";
import { notifyProFeature } from "../../Misc/ProFeature/proFeatureUtils";
import SmartTooltip from "../../SmartTooltip";
import { uiKitLayoutsStyles as kit } from "../../UiKit";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import msp from "../AntivirusMspDashboard.module.css";
import s from "./Patches.module.css";
import { fmt, getPatchesCopy } from "./patchesI18n";
import { buildDeploymentPayload } from "./patchUtils";
import PatchDevicesView from "./PatchDevicesView";
import PatchCvesView from "./PatchCvesView";
import PatchDeploymentsView from "./PatchDeploymentsView";
import PatchDeviceDrawer from "./PatchDeviceDrawer";
import PatchDeploymentModal, { emptyDeploymentDraft } from "./PatchDeploymentModal";

const VIEWS = [
  { id: "devices", icon: "mdi:monitor-multiple" },
  { id: "cves", icon: "mdi:bug-outline" },
  { id: "deployments", icon: "mdi:rocket-launch-outline" },
];
const KPIS = [
  { id: "devices", filter: null, icon: "mdi:microsoft-windows", tone: "neutral" },
  { id: "ok", filter: "ok", icon: "mdi:shield-check-outline", tone: "good" },
  { id: "vulnerable", filter: "vulnerable", icon: "mdi:shield-alert-outline", tone: "bad" },
  { id: "exploited", filter: "exploited", icon: "mdi:bug-check-outline", tone: "bad" },
  { id: "unsupported", filter: "unsupported", icon: "mdi:calendar-remove-outline", tone: "warn" },
  { id: "unknown", filter: "unknown", icon: "mdi:help-circle-outline", tone: "neutral" },
];
const MAX_FLEET_CVES = 3000;
const SYNC_POLL_MS = 5000;
const DEPLOYMENTS_POLL_MS = 15_000;

/**
 * Cybersécurité › Correctifs: Windows vulnerabilities of the RMM fleet and update deployments.
 * Community reads vulnerabilities and pending updates; deployments are Veritas Pro (the tab and the
 * deploy buttons open the Pro presentation instead).
 */
export default function PatchManagementDashboard({ onNavigate }) {
  const locale = useAppLocale() || "fr";
  const copy = useMemo(() => getPatchesCopy(locale), [locale]);
  const { formatDate, formatDateTime, timezone } = useAppFormatters();
  const canAct = useCan("rmm.remote_actions");
  const { isCommunity } = useVeritasEdition();
  const deploymentsLocked = isCommunity;
  const promoteDeployments = useCallback(
    () => notifyProFeature(copy.views.deployments, "patchDeployments"),
    [copy],
  );

  const [view, setView] = useState("devices");
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [cves, setCves] = useState(null);
  const [cvesLoading, setCvesLoading] = useState(false);
  const [deployments, setDeployments] = useState([]);
  const [deploymentsLoading, setDeploymentsLoading] = useState(false);
  const [openDeploymentId, setOpenDeploymentId] = useState(null);
  const [statusFilter, setStatusFilter] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [drawerDevice, setDrawerDevice] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [syncRequested, setSyncRequested] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadOverview = useCallback(
    async (signal) => {
      try {
        const data = await fetchPatchOverview(signal);
        if (!mountedRef.current) return;
        setOverview(data);
      } catch (err) {
        if (err?.name === "AbortError") return;
        toast.error(err?.message || copy.toasts.loadError);
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [copy.toasts.loadError],
  );

  const loadCves = useCallback(async () => {
    setCvesLoading(true);
    try {
      const data = await fetchPatchCves();
      if (mountedRef.current) setCves(data.cves || []);
    } catch (err) {
      toast.error(err?.message || copy.toasts.loadError);
    } finally {
      if (mountedRef.current) setCvesLoading(false);
    }
  }, [copy.toasts.loadError]);

  const loadDeployments = useCallback(
    async ({ quiet = false } = {}) => {
      if (!quiet) setDeploymentsLoading(true);
      try {
        const data = await fetchPatchDeployments();
        if (mountedRef.current) setDeployments(data.deployments || []);
      } catch (err) {
        if (!quiet) toast.error(err?.message || copy.toasts.loadError);
      } finally {
        if (mountedRef.current) setDeploymentsLoading(false);
      }
    },
    [copy.toasts.loadError],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadOverview(controller.signal);
    return () => controller.abort();
  }, [loadOverview]);

  useEffect(() => {
    if (view === "cves" && cves == null && !cvesLoading) loadCves();
    if (view === "deployments") loadDeployments();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load each view when it opens
  }, [view]);

  const catalog = overview?.catalog || null;
  const syncing = Boolean(catalog?.syncing) || syncRequested;

  // While the catalog loads, follow its progress; once done, CVE counts change.
  useEffect(() => {
    if (!syncing) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await fetchPatchOverview();
        if (!mountedRef.current) return;
        setOverview(data);
        if (!data.catalog?.syncing) {
          setSyncRequested(false);
          setCves(null);
          if (view === "cves") loadCves();
        }
      } catch {
        /* next tick */
      }
    }, SYNC_POLL_MS);
    return () => clearInterval(timer);
  }, [syncing, view, loadCves]);

  const hasActiveDeployment = deployments.some((d) =>
    ["scheduled", "running", "paused"].includes(d.status),
  );
  useEffect(() => {
    if (view !== "deployments" || openDeploymentId || !hasActiveDeployment) return undefined;
    const timer = setInterval(() => loadDeployments({ quiet: true }), DEPLOYMENTS_POLL_MS);
    return () => clearInterval(timer);
  }, [view, openDeploymentId, hasActiveDeployment, loadDeployments]);

  const devices = useMemo(() => overview?.devices || [], [overview]);
  const kpis = overview?.kpis || {};

  const openEquipment = useCallback(
    (d) => {
      if (!onNavigate || !d?.id) return;
      onNavigate("EquipmentDetail", {
        id: d.id,
        dbId: d.id,
        type: d.family === "serveurs" ? "Servers" : "Ordinateurs",
        clientId: d.clientId,
        clientName: d.clientName,
        name: d.name,
      });
    },
    [onNavigate],
  );

  const openDeploy = useCallback(
    (keys) => {
      if (deploymentsLocked) {
        promoteDeployments();
        return;
      }
      setDrawerDevice(null);
      setDraft(emptyDeploymentDraft(devices, keys));
    },
    [devices, deploymentsLocked, promoteDeployments],
  );

  const submitDeployment = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const payload = buildDeploymentPayload(draft, { locale, timeZone: timezone });
      const created = await createPatchDeployment(payload);
      const n = draft.targetKeys.size - (created.ignored || 0);
      toast.success(fmt(copy.toasts.created, { n }));
      if (created.ignored) toast.warn(fmt(copy.toasts.createdIgnored, { n: created.ignored }));
      setDraft(null);
      setSelected(new Set());
      setView("deployments");
      setOpenDeploymentId(created.id);
      loadDeployments({ quiet: true });
    } catch (err) {
      toast.error(err?.message || copy.toasts.actionError);
    } finally {
      setSaving(false);
    }
  };

  const requestSync = async () => {
    try {
      await syncPatchCatalog();
      setSyncRequested(true);
      toast.info(copy.toasts.catalogSync);
    } catch (err) {
      toast.error(err?.message || copy.toasts.actionError);
    }
  };

  const pickKpi = (kpi) => {
    setStatusFilter((prev) => (prev === kpi.filter ? null : kpi.filter));
    setView("devices");
    setOpenDeploymentId(null);
  };

  const catalogLine = () => {
    if (!catalog) return null;
    if (syncing) {
      const p = catalog.progress;
      return (
        <span className={s.catalogBar}>
          <Icon icon="mdi:loading" className={msp.spin} aria-hidden />
          {p?.total
            ? fmt(copy.catalog.syncingProgress, { done: p.done, total: p.total })
            : copy.catalog.syncing}
        </span>
      );
    }
    return (
      <span className={s.catalogBar}>
        <Icon icon="mdi:database-outline" aria-hidden />
        {catalog.ready ? (
          <>
            <strong>
              {fmt(copy.catalog.summary, { count: catalog.cveCount, months: catalog.months })}
            </strong>
            {catalog.lastSuccessAt ? (
              <>
                <span className={s.dot}>·</span>
                {fmt(copy.catalog.updated, { date: formatDateTime(catalog.lastSuccessAt) })}
              </>
            ) : null}
            {catalog.kev?.count ? (
              <>
                <span className={s.dot}>·</span>
                {fmt(copy.catalog.kev, { count: catalog.kevCount ?? catalog.kev.count })}
              </>
            ) : null}
          </>
        ) : (
          <strong>{copy.catalog.notLoaded}</strong>
        )}
        {catalog.error ? (
          <span className={s.catalogError}>
            <span className={s.dot}>·</span>
            {fmt(copy.catalog.error, { error: catalog.error })}
          </span>
        ) : null}
        <SmartTooltip content={copy.catalog.sources}>
          <span className={s.dot}>
            <Icon icon="mdi:information-outline" aria-label={copy.catalog.sources} />
          </span>
        </SmartTooltip>
      </span>
    );
  };

  return (
    <div className={s.root}>
      <div className={s.kpis}>
        {KPIS.map((kpi) => {
          const active = view === "devices" && kpi.filter != null && statusFilter === kpi.filter;
          return (
            <button
              key={kpi.id}
              type="button"
              className={`${msp.kpiCard} ${s.kpiButton} ${active ? msp.kpiCardActive : ""}`}
              onClick={() => pickKpi(kpi)}
              aria-pressed={active}
              title={copy.kpis.filterHint}
            >
              <span className={`${msp.kpiIcon} ${msp[`kpiIcon_${kpi.tone}`]}`} aria-hidden>
                <Icon icon={kpi.icon} />
              </span>
              <span className={msp.kpiBody}>
                <span className={msp.kpiValue}>{loading ? "…" : (kpis[kpi.id] ?? 0)}</span>
                <span className={s.kpiLabel}>{copy.kpis[kpi.id]}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className={s.topBar}>
        <div className={msp.viewSwitch} role="tablist" aria-label={copy.views.devices}>
          {VIEWS.map((v) => {
            const locked = v.id === "deployments" && deploymentsLocked;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                className={`${msp.viewSwitchBtn} ${view === v.id ? msp.viewSwitchBtnActive : ""}`}
                onClick={() => {
                  if (locked) {
                    promoteDeployments();
                    return;
                  }
                  setView(v.id);
                  setOpenDeploymentId(null);
                }}
              >
                <Icon icon={v.icon} aria-hidden />
                {copy.views[v.id]}
                {locked ? <ProFeatureBadge variant="inline" /> : null}
              </button>
            );
          })}
        </div>
        <div className={s.toolbarFilters}>
          {catalogLine()}
          {canAct && catalog ? (
            <SmartTooltip content={copy.catalog.refresh}>
              <button
                type="button"
                className={`${kit.btnSquare} ${kit.btnSquareSecondary}`}
                onClick={requestSync}
                disabled={syncing}
                aria-label={copy.catalog.refresh}
              >
                <Icon
                  icon={syncing ? "mdi:loading" : "mdi:sync"}
                  className={syncing ? msp.spin : undefined}
                  aria-hidden
                />
              </button>
            </SmartTooltip>
          ) : null}
        </div>
      </div>

      {!canAct ? <p className={s.readOnly}>{copy.readOnly}</p> : null}

      <div className={layout.listBody}>
        <div className={layout.listArea}>
          {view === "devices" ? (
            <PatchDevicesView
              copy={copy}
              devices={devices}
              loading={loading}
              canAct={canAct}
              statusFilter={statusFilter}
              onStatusFilter={setStatusFilter}
              selected={selected}
              onSelectedChange={setSelected}
              onOpenDevice={setDrawerDevice}
              onOpenEquipment={openEquipment}
              formatDateTime={formatDateTime}
            />
          ) : null}
          {view === "cves" ? (
            <PatchCvesView
              copy={copy}
              cves={cves || []}
              truncated={(cves || []).length >= MAX_FLEET_CVES}
              loading={cvesLoading || loading}
              catalogReady={Boolean(catalog?.ready)}
              devices={devices}
              canAct={canAct}
              onDeploy={openDeploy}
              formatDate={formatDate}
            />
          ) : null}
          {view === "deployments" ? (
            <PatchDeploymentsView
              copy={copy}
              deployments={deployments}
              loading={deploymentsLoading}
              canAct={canAct}
              openId={openDeploymentId}
              onOpen={(id) => {
                setOpenDeploymentId(id);
                if (!id) loadDeployments({ quiet: true });
              }}
              onCreate={() => openDeploy([...selected])}
              onChanged={() => loadDeployments({ quiet: true })}
              onOpenEquipment={openEquipment}
              formatDateTime={formatDateTime}
            />
          ) : null}
        </div>
        {view === "devices" && canAct && selected.size > 0 ? (
          <div className={layout.bulkBar}>
            <div className={layout.bulkInfo}>
              <strong>{selected.size}</strong>
              <span>{fmt(copy.bulk.selected, { n: "" }).trim()}</span>
            </div>
            <div className={layout.bulkActions}>
              {selected.size < devices.length ? (
                <button
                  type="button"
                  className={layout.bulkBtnGhost}
                  onClick={() => setSelected(new Set(devices.map((d) => d.key)))}
                >
                  {fmt(copy.bulk.selectAll, { n: devices.length })}
                </button>
              ) : null}
              <button
                type="button"
                className={layout.bulkBtn}
                onClick={() => openDeploy([...selected])}
              >
                <Icon icon="mdi:rocket-launch-outline" aria-hidden />
                {copy.bulk.deploy}
                {deploymentsLocked ? <ProFeatureBadge variant="inline" /> : null}
              </button>
              <button
                type="button"
                className={layout.bulkBtnGhost}
                onClick={() => setSelected(new Set())}
              >
                {copy.bulk.clear}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <PatchDeviceDrawer
        copy={copy}
        device={drawerDevice}
        canAct={canAct}
        onClose={() => setDrawerDevice(null)}
        onDeploy={openDeploy}
        deployLocked={deploymentsLocked}
        onOpenEquipment={openEquipment}
        formatDate={formatDate}
      />
      <PatchDeploymentModal
        open={Boolean(draft)}
        copy={copy}
        devices={devices}
        draft={draft}
        setDraft={setDraft}
        saving={saving}
        timeZone={timezone || "Europe/Paris"}
        onClose={() => setDraft(null)}
        onSubmit={submitDeployment}
      />
    </div>
  );
}
