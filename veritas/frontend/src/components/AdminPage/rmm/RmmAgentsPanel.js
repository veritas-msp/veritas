import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Icon } from "@iconify/react";
import { fetchRmmAgents, rmmAgentsBulkAction, updateRmmAgentStatus } from "../../../api/rmm";
import { Badge, Btn, BtnIcon, ConfirmModal, Pagination, Table } from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "../platform/AdminGeneralSettingsLoading";
import RmmAgentBulkUpdateModal from "./RmmAgentBulkUpdateModal";
import { useTablePagination } from "../useTablePagination";
import { uiKitLayoutsStyles as kit } from "../../UiKit";
import { createLocaleGetter } from "../../../i18n/translate";
import { formatRmmDateTime, interpolate } from "../adminRmmI18n";
import {
  canRequestAgentUpdate,
  getAgentUpdateState,
  summarizeUpdateStates,
} from "./rmmAgentUpdateState";
import { AGENTS_PANEL_COPY } from "./rmmAgentsPanelI18n";
import styles from "./AdminRmm.module.css";

const getPanelCopy = createLocaleGetter(AGENTS_PANEL_COPY);

const PLATFORM_ICONS = {
  windows: "mdi:microsoft-windows",
  linux: "mdi:linux",
  macos: "mdi:apple",
};
const FAMILY_ICONS = {
  ordinateurs: "mdi:laptop",
  serveurs: "mdi:server",
};
/** Progress bar / legend order (left to right). */
const BAR_STATES = ["upToDate", "updated", "installing", "queued", "outdated", "failed", "unknown"];
const POLL_MS = 15000;
const EMPTY_FILTERS = {
  search: "",
  clientId: "",
  family: "",
  platform: "",
  connection: "",
  updateState: "",
};

function relativeTime(value, locale, now) {
  const ms = Date.parse(value || "");
  if (!Number.isFinite(ms)) return "";
  const seconds = Math.round((ms - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(Math.round(seconds), "second");
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), "hour");
  return rtf.format(Math.round(seconds / 86400), "day");
}

function agentFamily(agent) {
  return agent?.equipment_family || agent?.config?.equipmentFamily || "ordinateurs";
}

function UpdateProgressCell({ info, pc, locale, now }) {
  const stageLabel =
    info.state === "installing" && info.stage ? pc.stages[info.stage] || info.stage : null;
  const label = stageLabel
    ? info.stage === "downloading" && info.percent != null
      ? `${stageLabel} ${info.percent} %`
      : stageLabel
    : pc.states[info.state] || info.state;
  const versions =
    info.from && info.target && info.from !== info.target ? `${info.from} → ${info.target}` : null;
  let hint = null;
  if (info.state === "queued") {
    hint = info.waitingOffline ? pc.hints.queuedOffline : pc.hints.queued;
  } else if (info.state === "installing") {
    hint = info.stalled
      ? interpolate(pc.hints.stalled, { time: relativeTime(info.deliveredAt, locale, now) })
      : pc.hints.installing;
  } else if (info.state === "failed") {
    hint = interpolate(pc.hints.failed, { error: info.error || "?" });
  } else if (info.state === "updated") {
    hint = interpolate(pc.hints.updated, { time: relativeTime(info.at, locale, now) });
  }
  const when =
    info.state === "queued"
      ? relativeTime(info.requestedAt, locale, now)
      : info.state === "installing"
        ? relativeTime(info.stageAt || info.deliveredAt, locale, now)
        : info.state === "failed"
          ? relativeTime(info.at, locale, now)
          : null;
  const showSteps = ["queued", "installing", "updated", "failed"].includes(info.state);
  const stepTitles = [pc.steps.requested, pc.steps.received, pc.steps.installed];

  return (
    <div
      className={styles.updCell}
      data-state={info.state}
      data-stalled={info.stalled ? "true" : undefined}
      title={hint || undefined}
    >
      <div className={styles.updHead}>
        <span className={styles.updLabel}>
          <span className={styles.updDot} aria-hidden />
          {info.stalled ? pc.states.stalled : label}
        </span>
        {when ? <span className={styles.updWhen}>{when}</span> : null}
      </div>
      {showSteps ? (
        <ol className={styles.updSteps} aria-label={label}>
          {stepTitles.map((title, index) => {
            const step = index + 1;
            const done = info.step >= step;
            const current = info.step === step && info.state !== "updated";
            return (
              <li
                key={title}
                className={`${styles.updStep} ${done ? styles.updStepDone : ""} ${current ? styles.updStepCurrent : ""}`}
                title={title}
              >
                <span className={styles.updStepBar} />
                <span className={styles.updStepLabel}>{title}</span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {versions ? <span className={styles.updVersions}>{versions}</span> : null}
    </div>
  );
}

export default function RmmAgentsPanel({
  copy,
  locale,
  agents,
  setAgents,
  loading,
  installerInfo,
}) {
  const pc = useMemo(() => getPanelCopy(locale), [locale]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [busy, setBusy] = useState(null); // "sync" | "update" | "cancel"
  const [modalMode, setModalMode] = useState(null);
  const [refreshedAt, setRefreshedAt] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [revokeTarget, setRevokeTarget] = useState(null);

  const setFilter = (key, value) => setFilters((prev) => ({ ...prev, [key]: value }));
  const filtersActive = Object.entries(filters).some(([, value]) => value !== "");

  // ---------- data ----------
  const withState = useMemo(
    () => agents.map((agent) => ({ agent, info: getAgentUpdateState(agent, now) })),
    [agents, now],
  );

  const companyOptions = useMemo(() => {
    const map = new Map();
    for (const agent of agents) {
      if (agent?.client_id && !map.has(String(agent.client_id))) {
        map.set(String(agent.client_id), agent.client_name || String(agent.client_id));
      }
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) =>
        String(a.name).localeCompare(String(b.name), locale, { sensitivity: "base" }),
      );
  }, [agents, locale]);

  const familyOptions = useMemo(() => [...new Set(agents.map(agentFamily))].sort(), [agents]);
  const platformOptions = useMemo(
    () => [...new Set(agents.map((a) => a.platform || "windows"))].sort(),
    [agents],
  );

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return withState.filter(({ agent, info }) => {
      if (filters.clientId && String(agent.client_id) !== filters.clientId) return false;
      if (filters.family && agentFamily(agent) !== filters.family) return false;
      if (filters.platform && (agent.platform || "windows") !== filters.platform) return false;
      if (filters.connection === "online" && !agent.online) return false;
      if (filters.connection === "offline" && agent.online) return false;
      if (filters.updateState) {
        if (filters.updateState === "inProgress") {
          if (info.state !== "queued" && info.state !== "installing") return false;
        } else if (info.state !== filters.updateState) return false;
      }
      if (!q) return true;
      return [
        agent.client_name,
        agent.hostname,
        agent.machine_id,
        agent.agent_version,
        agent.platform,
        agent.enrollment_token_label,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [withState, filters]);

  const filteredAgents = useMemo(() => filtered.map((entry) => entry.agent), [filtered]);
  const counts = useMemo(() => summarizeUpdateStates(filteredAgents, now), [filteredAgents, now]);
  const inProgressAll = useMemo(
    () => withState.some(({ info }) => info.state === "queued" || info.state === "installing"),
    [withState],
  );

  const pagination = useTablePagination(filtered, { resetDeps: [filters] });

  // Drop selected ids that are no longer listed (revoked, filtered out by a reload).
  const selectedAgents = useMemo(
    () => agents.filter((agent) => selectedIds.has(agent.id)),
    [agents, selectedIds],
  );
  const filteredIds = useMemo(() => filteredAgents.map((a) => a.id), [filteredAgents]);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedIds.has(id));

  const latestVersions = useMemo(() => {
    const byPlatform = new Map();
    for (const pkg of installerInfo?.packages || []) {
      if (!byPlatform.has(pkg.platform)) byPlatform.set(pkg.platform, pkg.version);
    }
    // Servers that only expose the Windows MSI version.
    if (!byPlatform.size && installerInfo?.version)
      byPlatform.set("windows", installerInfo.version);
    return [...byPlatform.entries()];
  }, [installerInfo]);

  // ---------- live refresh while updates are running ----------
  const refresh = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setRefreshing(true);
      try {
        const list = await fetchRmmAgents();
        if (Array.isArray(list)) setAgents(list);
        setRefreshedAt(Date.now());
        setNow(Date.now());
      } catch (err) {
        if (!silent) toast.error(err.message || copy.toast.loadError);
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [copy.toast.loadError, setAgents],
  );

  useEffect(() => {
    if (!inProgressAll) return undefined;
    const timer = setInterval(() => refresh({ silent: true }), POLL_MS);
    return () => clearInterval(timer);
  }, [inProgressAll, refresh]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // ---------- actions ----------
  const toggleOne = (id) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllFiltered = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filteredIds.forEach((id) => next.delete(id));
      else filteredIds.forEach((id) => next.add(id));
      return next;
    });

  const markAgents = (ids, patch) => {
    const set = new Set(ids);
    setAgents((prev) => prev.map((agent) => (set.has(agent.id) ? { ...agent, ...patch } : agent)));
  };

  const runSync = async (list) => {
    const ids = list.map((a) => a.id);
    if (!ids.length) return;
    setBusy("sync");
    try {
      const result = await rmmAgentsBulkAction({ action: "sync", agentIds: ids });
      markAgents(result.agentIds || [], { sync_requested_at: new Date().toISOString() });
      const minutes = Math.ceil((result.spreadSeconds || 0) / 60);
      toast.success(
        minutes > 0
          ? interpolate(copy.toast.syncStaggered, {
              count: String(result.requested),
              minutes: String(minutes),
            })
          : interpolate(copy.toast.syncOk, { count: String(result.requested) }),
      );
    } catch (err) {
      toast.error(err.message || copy.toast.syncError);
    } finally {
      setBusy(null);
    }
  };

  const runUpdate = async (list) => {
    const ids = list.map((a) => a.id);
    if (!ids.length) return;
    setBusy("update");
    try {
      const result = await rmmAgentsBulkAction({ action: "update", agentIds: ids });
      const ok = result.requested || 0;
      const skipped = result.skipped || 0;
      const failed = result.unavailable || 0;
      markAgents(result.agentIds || [], {
        update_requested_at: new Date().toISOString(),
        update_delivered_at: null,
        update_status: null,
      });
      if (ok > 0 && failed === 0 && skipped === 0) {
        toast.success(interpolate(copy.toast.agentUpdateOk, { count: String(ok) }));
      } else if (ok > 0 || skipped > 0 || failed > 0) {
        toast[failed > 0 ? "warn" : "success"](
          interpolate(copy.toast.agentUpdatePartial, {
            ok: String(ok),
            skipped: String(skipped),
            failed: String(failed),
          }),
        );
      } else {
        toast.info(copy.toast.agentUpdateNone);
      }
      setModalMode(null);
      setSelectedIds(new Set());
      setNow(Date.now());
    } catch (err) {
      toast.error(err.message || copy.toast.agentUpdateError);
    } finally {
      setBusy(null);
    }
  };

  const runCancelUpdate = async (list) => {
    const ids = list.filter((a) => a.update_requested_at).map((a) => a.id);
    if (!ids.length) return;
    setBusy("cancel");
    try {
      const result = await rmmAgentsBulkAction({ action: "cancel-update", agentIds: ids });
      markAgents(result.agentIds || [], { update_requested_at: null, update_delivered_at: null });
      toast.success(interpolate(pc.toast.cancelOk, { count: String(result.requested || 0) }));
    } catch (err) {
      toast.error(err.message || pc.toast.cancelError);
    } finally {
      setBusy(null);
    }
  };

  const revokeAgent = async (agentId) => {
    try {
      await updateRmmAgentStatus(agentId, "revoked");
      setAgents((prev) => prev.filter((a) => a.id !== agentId));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(agentId);
        return next;
      });
      toast.success(copy.toast.agentRevoked);
    } catch (err) {
      toast.error(err.message || copy.toast.agentRevokeError);
    }
  };

  const outdatedInView = filteredAgents.filter(
    (a) => canRequestAgentUpdate(a) && getAgentUpdateState(a, now).state === "outdated",
  );
  const failedInView = filteredAgents.filter((a) => getAgentUpdateState(a, now).state === "failed");
  const pendingInView = filteredAgents.filter((a) => a.update_requested_at);
  const pendingInSelection = selectedAgents.filter((a) => a.update_requested_at);
  const modalAgents =
    modalMode === "outdated"
      ? outdatedInView
      : modalMode === "failed"
        ? failedInView
        : selectedAgents;

  const total = filteredAgents.length;
  const inFlight = counts.queued + counts.installing;

  // ---------- render ----------
  return (
    <SettingsSection title={copy.agents.title} description={pc.description} icon="mdi:laptop">
      {loading && !agents.length ? (
        <AdminGeneralSettingsLoading message={copy.common.loadingShort} />
      ) : (
        <div className={styles.agentsLayout}>
          {/* Remote update tools: act on the agents listed below. */}
          <section className={styles.toolPanel} aria-labelledby="rmm-fleet-update-title">
            <header className={styles.toolPanelHead}>
              <span className={styles.toolPanelIcon} aria-hidden>
                <Icon icon="mdi:cloud-sync-outline" />
              </span>
              <div className={styles.toolPanelTitleBlock}>
                <h4 id="rmm-fleet-update-title" className={styles.toolPanelTitle}>
                  {pc.fleet.title}
                </h4>
                <p className={styles.toolPanelHint}>
                  {latestVersions.length
                    ? interpolate(pc.fleet.targets, {
                        versions: latestVersions
                          .map(
                            ([platform, version]) =>
                              `${copy.agents.platformNames[platform] || platform} ${version}`,
                          )
                          .join(" · "),
                      })
                    : pc.fleet.noTargets}
                </p>
              </div>
              <div className={styles.toolPanelRefresh}>
                {inProgressAll ? (
                  <span className={styles.liveDot} title={pc.fleet.autoRefresh}>
                    {pc.fleet.live}
                  </span>
                ) : null}
                <span className={styles.toolPanelMuted}>
                  {interpolate(pc.fleet.refreshedAt, {
                    time: relativeTime(new Date(refreshedAt).toISOString(), locale, now),
                  })}
                </span>
                <BtnIcon
                  icon="mdi:refresh"
                  title={pc.fleet.refresh}
                  disabled={refreshing}
                  onClick={() => refresh()}
                />
              </div>
            </header>

            <div className={styles.fleetProgress}>
              <div className={styles.fleetBar} role="img" aria-label={pc.fleet.title}>
                {total > 0
                  ? BAR_STATES.filter((state) => counts[state] > 0).map((state) => (
                      <span
                        key={state}
                        className={styles.fleetBarSeg}
                        data-state={state}
                        style={{ flexGrow: counts[state] }}
                        title={`${pc.states[state]} : ${counts[state]}`}
                      />
                    ))
                  : null}
              </div>
              <ul className={styles.fleetLegend}>
                {BAR_STATES.filter((state) => counts[state] > 0 || state === "upToDate").map(
                  (state) => (
                    <li key={state} data-state={state}>
                      <span className={styles.updDot} aria-hidden />
                      {pc.states[state]}
                      <strong>{counts[state]}</strong>
                    </li>
                  ),
                )}
                <li className={styles.fleetScope}>
                  {interpolate(pc.fleet.scope, { count: String(total) })}
                  {filtersActive ? (
                    <em className={styles.fleetFiltered}> · {pc.fleet.filtered}</em>
                  ) : null}
                  {inFlight > 0 ? (
                    <strong className={styles.fleetInFlight}>
                      · {interpolate(pc.fleet.inFlight, { count: String(inFlight) })}
                    </strong>
                  ) : null}
                </li>
              </ul>
            </div>

            <div className={styles.toolActions}>
              <Btn
                icon="mdi:cloud-download-outline"
                disabled={busy !== null || outdatedInView.length === 0}
                onClick={() => setModalMode("outdated")}
              >
                {interpolate(pc.fleet.updateOutdated, { count: String(outdatedInView.length) })}
              </Btn>
              <Btn
                icon="mdi:restart"
                variant="secondary"
                disabled={busy !== null || failedInView.length === 0}
                onClick={() => setModalMode("failed")}
              >
                {interpolate(pc.fleet.retryFailed, { count: String(failedInView.length) })}
              </Btn>
              <Btn
                icon="mdi:close-circle-outline"
                variant="secondary"
                disabled={busy !== null || pendingInView.length === 0}
                onClick={() => runCancelUpdate(pendingInView)}
              >
                {interpolate(pc.fleet.cancelPending, { count: String(pendingInView.length) })}
              </Btn>
              <span className={styles.toolActionsSep} aria-hidden />
              <Btn
                icon="mdi:sync"
                variant="ghost"
                disabled={busy !== null || total === 0}
                onClick={() => runSync(filteredAgents)}
                title={copy.agents.syncHint}
              >
                {interpolate(pc.fleet.syncInView, { count: String(total) })}
              </Btn>
            </div>
          </section>

          {/* Filters: only change what is listed. */}
          <div className={styles.filterBar} role="search" aria-label={pc.filters.title}>
            <span className={styles.filterBarLabel}>
              <Icon icon="mdi:filter-variant" aria-hidden />
              {pc.filters.title}
            </span>
            <div className={`${kit.searchBox} ${styles.filterSearch}`}>
              <Icon icon="mdi:magnify" className={kit.searchIcon} aria-hidden />
              <input
                type="search"
                className={kit.searchInput}
                value={filters.search}
                onChange={(e) => setFilter("search", e.target.value)}
                placeholder={copy.agents.searchPlaceholder}
                aria-label={copy.agents.searchAria}
                autoComplete="off"
              />
            </div>
            <select
              className={styles.filterSelect}
              value={filters.clientId}
              onChange={(e) => setFilter("clientId", e.target.value)}
              aria-label={pc.filters.company}
              data-active={filters.clientId ? "true" : undefined}
            >
              <option value="">{pc.filters.allCompanies}</option>
              {companyOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
            <select
              className={styles.filterSelect}
              value={filters.family}
              onChange={(e) => setFilter("family", e.target.value)}
              aria-label={pc.filters.type}
              data-active={filters.family ? "true" : undefined}
            >
              <option value="">{pc.filters.allTypes}</option>
              {familyOptions.map((family) => (
                <option key={family} value={family}>
                  {pc.families[family] || family}
                </option>
              ))}
            </select>
            <select
              className={styles.filterSelect}
              value={filters.platform}
              onChange={(e) => setFilter("platform", e.target.value)}
              aria-label={pc.filters.platform}
              data-active={filters.platform ? "true" : undefined}
            >
              <option value="">{pc.filters.allPlatforms}</option>
              {platformOptions.map((platform) => (
                <option key={platform} value={platform}>
                  {copy.agents.platformNames[platform] || platform}
                </option>
              ))}
            </select>
            <select
              className={styles.filterSelect}
              value={filters.connection}
              onChange={(e) => setFilter("connection", e.target.value)}
              aria-label={pc.filters.connection}
              data-active={filters.connection ? "true" : undefined}
            >
              <option value="">{pc.filters.allConnections}</option>
              <option value="online">{copy.agents.statusOnline}</option>
              <option value="offline">{copy.agents.statusOffline}</option>
            </select>
            <select
              className={styles.filterSelect}
              value={filters.updateState}
              onChange={(e) => setFilter("updateState", e.target.value)}
              aria-label={pc.filters.updateState}
              data-active={filters.updateState ? "true" : undefined}
            >
              <option value="">{pc.filters.allStates}</option>
              <option value="inProgress">{pc.filters.inProgress}</option>
              {BAR_STATES.map((state) => (
                <option key={state} value={state}>
                  {pc.states[state]}
                </option>
              ))}
            </select>
            {filtersActive ? (
              <button
                type="button"
                className={styles.filterReset}
                onClick={() => setFilters(EMPTY_FILTERS)}
              >
                <Icon icon="mdi:filter-remove-outline" aria-hidden />
                {pc.filters.reset}
              </button>
            ) : null}
            <span className={styles.filterCount}>
              {interpolate(pc.filters.count, {
                shown: String(filtered.length),
                total: String(agents.length),
              })}
            </span>
          </div>

          {/* Selection: actions on the checked rows only. */}
          {selectedAgents.length > 0 ? (
            <div className={styles.selectionBar}>
              <span className={styles.selectionCount}>
                <Icon icon="mdi:checkbox-multiple-marked-outline" aria-hidden />
                {interpolate(pc.selection.count, { count: String(selectedAgents.length) })}
              </span>
              <div className={styles.selectionActions}>
                <Btn
                  icon="mdi:cloud-download-outline"
                  disabled={busy !== null || !selectedAgents.some(canRequestAgentUpdate)}
                  onClick={() => setModalMode("selection")}
                >
                  {pc.selection.update}
                </Btn>
                <Btn
                  icon="mdi:sync"
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => runSync(selectedAgents)}
                  title={copy.agents.syncHint}
                >
                  {pc.selection.sync}
                </Btn>
                {pendingInSelection.length ? (
                  <Btn
                    icon="mdi:close-circle-outline"
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() => runCancelUpdate(pendingInSelection)}
                  >
                    {pc.selection.cancel}
                  </Btn>
                ) : null}
                <Btn variant="ghost" onClick={() => setSelectedIds(new Set())}>
                  {pc.selection.clear}
                </Btn>
              </div>
            </div>
          ) : null}

          <div className={styles.agentsTableArea}>
            <Table
              columns={[
                {
                  key: "select",
                  label: (
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleAllFiltered}
                      aria-label={copy.agents.selectAll}
                    />
                  ),
                  width: "40px",
                  render: (row) => (
                    <div className={styles.agentSelectCell}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.id)}
                        onChange={() => toggleOne(row.id)}
                        aria-label={copy.agents.selectRow}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </div>
                  ),
                },
                {
                  key: "device",
                  label: pc.cols.device,
                  render: ({ agent }) => {
                    const family = agentFamily(agent);
                    return (
                      <div className={styles.deviceCell}>
                        <strong>{agent.hostname || agent.machine_id || "-"}</strong>
                        <span className={styles.deviceMeta}>
                          <Icon icon={FAMILY_ICONS[family] || "mdi:devices"} aria-hidden />
                          {pc.familySingular[family] || family}
                          {" · "}
                          {agent.client_name || "-"}
                        </span>
                      </div>
                    );
                  },
                },
                {
                  key: "platform",
                  label: copy.agents.colPlatform,
                  render: ({ agent }) => (
                    <span className={styles.agentPlatformCell}>
                      <Icon
                        icon={
                          PLATFORM_ICONS[agent.platform || "windows"] || "mdi:help-circle-outline"
                        }
                        className={styles.agentPlatformIcon}
                        aria-hidden
                      />
                      {copy.agents.platformNames[agent.platform || "windows"] || agent.platform}
                      {agent.os_arch ? (
                        <span className={styles.agentPlatformArch}>{agent.os_arch}</span>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: "version",
                  label: copy.agents.colVersion,
                  render: ({ agent }) => (
                    <span className={styles.agentVersionCell}>
                      <span>{agent.agent_version || "-"}</span>
                      {agent.auto_update_enabled === false ? (
                        <span className={styles.agentVersionTarget}>{pc.row.autoUpdateOff}</span>
                      ) : null}
                    </span>
                  ),
                },
                {
                  key: "update",
                  label: pc.cols.update,
                  render: ({ info }) => (
                    <UpdateProgressCell info={info} pc={pc} locale={locale} now={now} />
                  ),
                },
                {
                  key: "connection",
                  label: pc.cols.connection,
                  render: ({ agent }) => (
                    <span className={styles.agentStatusCell}>
                      <Badge variant={agent.online ? "success" : "warn"}>
                        {agent.online ? copy.agents.statusOnline : copy.agents.statusOffline}
                      </Badge>
                      {agent.sync_requested_at ? (
                        <span title={copy.agents.syncPendingHint}>
                          <Badge variant="muted">{copy.agents.statusSyncPending}</Badge>
                        </span>
                      ) : null}
                      <span className={styles.agentVersionTarget}>
                        {agent.last_seen_at ? formatRmmDateTime(agent.last_seen_at, locale) : "-"}
                      </span>
                    </span>
                  ),
                },
                {
                  key: "actions",
                  label: "",
                  render: ({ agent, info }) => (
                    <div className={styles.agentRowActions}>
                      <BtnIcon
                        icon="mdi:sync"
                        title={copy.agents.syncOne}
                        disabled={busy !== null || Boolean(agent.sync_requested_at)}
                        onClick={() => runSync([agent])}
                      />
                      {agent.update_requested_at ? (
                        <BtnIcon
                          icon="mdi:close-circle-outline"
                          title={pc.row.cancelUpdate}
                          disabled={busy !== null}
                          onClick={() => runCancelUpdate([agent])}
                        />
                      ) : (
                        <BtnIcon
                          icon={
                            info.state === "failed" ? "mdi:restart" : "mdi:cloud-download-outline"
                          }
                          title={info.state === "failed" ? pc.row.retry : copy.agents.updateOne}
                          disabled={busy !== null || !canRequestAgentUpdate(agent)}
                          onClick={() => runUpdate([agent])}
                        />
                      )}
                      <BtnIcon
                        icon="mdi:link-variant-off"
                        variant="danger"
                        title={copy.common.revoke}
                        onClick={() => setRevokeTarget(agent)}
                      />
                    </div>
                  ),
                },
              ]}
              rows={pagination.paginatedItems.map((entry) => ({
                id: entry.agent.id,
                agent: entry.agent,
                info: entry.info,
              }))}
              emptyMessage={filtersActive ? copy.agents.emptySearch : copy.agents.empty}
            />
            {filtered.length > 0 ? (
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                onPageChange={pagination.setPage}
                pageSize={pagination.pageSize}
                onPageSizeChange={pagination.setPageSize}
                rangeLabel={pagination.rangeLabel}
              />
            ) : null}
          </div>
        </div>
      )}

      <RmmAgentBulkUpdateModal
        open={Boolean(modalMode)}
        mode={modalMode || "selection"}
        copy={pc}
        agents={modalAgents}
        saving={busy === "update"}
        onClose={() => {
          if (busy !== "update") setModalMode(null);
        }}
        onConfirm={runUpdate}
      />

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={pc.row.revokeTitle}
        message={interpolate(pc.row.revokeMessage, {
          name: revokeTarget?.hostname || revokeTarget?.machine_id || "",
        })}
        confirmLabel={copy.common.revoke}
        confirmVariant="dangerSolid"
        onConfirm={async () => {
          const target = revokeTarget;
          setRevokeTarget(null);
          if (target) await revokeAgent(target.id);
        }}
        onClose={() => setRevokeTarget(null)}
      />
    </SettingsSection>
  );
}
