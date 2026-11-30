import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { fetchClientsList } from "../../api/clients";
import {
  createRmmEnrollmentToken,
  updateRmmEnrollmentToken,
  downloadRmmWindowsAgentSetupMsi,
  fetchRmmInstallerInfo,
  fetchRmmMetricsStorage,
  fetchRmmAgents,
  fetchRmmEnrollmentTokens,
  fetchRmmSettings,
  revokeRmmEnrollmentToken,
  restoreRmmEnrollmentToken,
  deleteRmmEnrollmentTokenPermanently,
  updateRmmAgentStatus,
  updateRmmSettings,
  rmmAgentsBulkAction,
} from "../../api/rmm";
import { Badge, Btn, ConfirmModal, Table, Pagination, BtnIcon } from "./AdminUi";
import AdminPlatformShell from "./AdminPlatformShell";
import AdminGeneralSettingsLoading from "./AdminGeneralSettingsLoading";
import SettingsSection from "./AdminGeneralSettingsSection";
import { useTablePagination } from "./useTablePagination";
import adminUi from "./AdminUi.module.css";
import { Icon } from "@iconify/react";
import { uiKitLayoutsStyles as kit } from "../UiKit";
import RmmEnrollmentTokenValue from "../Rmm/RmmEnrollmentTokenValue";
import RmmEnrollmentTokenFormModal from "./RmmEnrollmentTokenFormModal";
import RmmEnrollmentTokenCreatedModal from "./RmmEnrollmentTokenCreatedModal";
import RmmAgentBulkUpdateModal from "./RmmAgentBulkUpdateModal";
import RmmUnixDeployInstructions from "./RmmUnixDeployInstructions";
import RmmScriptsPanel from "./RmmScriptsPanel";
import {
  buildDefaultTokenDraft,
  buildEditTokenDraft,
  fromDatetimeLocalValue,
} from "./rmmTokenConstants";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import RmmTokenSettingsPanel from "./RmmTokenSettingsPanel";
import {
  RmmCollectorsSection,
  RmmMetricsStorageSection,
  RmmTimingFields,
} from "./RmmSettingsBlocks";
import RmmConsumptionsPanel from "./RmmConsumptionsPanel";
import { DEFAULT_METRICS } from "./rmmMetricsStorageUtils";
import styles from "./AdminRmm.module.css";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getAdminModalCopy } from "./adminModalsI18n";
import {
  formatRmmClientLabel,
  formatRmmDateTime,
  getAdminRmmCopy,
  interpolate,
} from "./adminRmmI18n";

const PLATFORM_ICONS = {
  windows: "mdi:microsoft-windows",
  linux: "mdi:linux",
  macos: "mdi:apple",
};

/** One server request for the whole list: the server checks each agent against its own platform package. */
async function runAgentUpdates(agentList) {
  const ids = agentList.map((agent) => agent.id).filter(Boolean);
  if (!ids.length)
    return { ok: 0, skipped: 0, failed: 0, succeededIds: [], requestedAtById: new Map() };
  const result = await rmmAgentsBulkAction({ action: "update", agentIds: ids });
  return {
    ok: result.requested || 0,
    skipped: result.skipped || 0,
    failed: result.unavailable || 0,
    succeededIds: result.agentIds || [],
    requestedAtById: new Map(),
  };
}
const DEPLOY_PLATFORM_KEYS = ["windows", "macos", "linux", "ios", "android", "chromeos"];
const RMM_TAB_KEYS = [
  {
    key: "deploy",
    icon: "mdi:download-outline",
  },
  {
    key: "settings",
    icon: "mdi:cog-outline",
  },
  {
    key: "tokenSettings",
    icon: "mdi:key-chain-variant",
    proOnly: true,
    promoKey: "adminRmmTokenSettings",
  },
  {
    key: "tokens",
    icon: "mdi:key-outline",
  },
  {
    key: "agents",
    icon: "mdi:laptop",
  },
  {
    key: "scripts",
    icon: "mdi:script-text-outline",
  },
  {
    key: "consumptions",
    icon: "mdi:chart-box-outline",
  },
];
const DEPLOY_PLATFORM_META = {
  windows: {
    icon: "mdi:microsoft-windows",
    available: true,
  },
  macos: {
    icon: "mdi:apple",
    available: true,
  },
  linux: {
    icon: "mdi:linux",
    available: true,
  },
  ios: {
    icon: "mdi:apple-ios",
    available: false,
    mdm: true,
  },
  android: {
    icon: "mdi:android",
    available: false,
    mdm: true,
  },
  chromeos: {
    icon: "mdi:google-chrome",
    available: false,
    mdm: true,
  },
};
function DeployPlatformInstructions({
  platformKey,
  copy,
  installerInfo,
  downloading,
  onDownloadWindows,
}) {
  if (platformKey === "windows") {
    return (
      <>
        <strong>{copy.deploy.windows.title}</strong>
        <div className={styles.instructionsDownloads}>
          <Btn
            icon="mdi:download"
            onClick={() => onDownloadWindows()}
            disabled={!!downloading}
            title={copy.deploy.windows.downloadMsi}
          >
            {downloading === "msi" ? copy.common.downloading : copy.deploy.windows.downloadMsi}
          </Btn>
          {installerInfo?.version ? (
            <Badge variant="muted">
              {copy.common.build} {installerInfo.version}
            </Badge>
          ) : null}
        </div>
        {installerInfo?.msiAvailable === false ? (
          <p className={styles.msiUnavailable}>
            {installerInfo?.canBuild
              ? copy.deploy.windows.msiWillBuild
              : copy.deploy.windows.msiUnavailable}
          </p>
        ) : null}
        <p className={styles.msiArgsIntro}>{copy.deploy.windows.argsIntro}</p>
        <div className={styles.msiArgsTableWrap}>
          <table className={styles.msiArgsTable}>
            <thead>
              <tr>
                <th>{copy.deploy.windows.colProperty}</th>
                <th>{copy.deploy.windows.colDescription}</th>
                <th>{copy.deploy.windows.colExample}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>APIURL</code>
                </td>
                <td>{copy.deploy.windows.propApiUrl}</td>
                <td>
                  <code>http://host:3001/api</code>
                </td>
              </tr>
              <tr>
                <td>
                  <code>TOKEN</code>
                </td>
                <td>{copy.deploy.windows.propToken}</td>
                <td>
                  <code>&lt;enrollment-token&gt;</code>
                </td>
              </tr>
              <tr>
                <td>
                  <code>FAMILY</code>
                </td>
                <td>{copy.deploy.windows.propFamily}</td>
                <td>
                  <code>ordinateurs</code> | <code>serveurs</code>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className={styles.msiArgsLabel}>{copy.deploy.windows.silentLabel}</p>
        <pre className={styles.msiArgsCode}>{copy.deploy.windows.silentCmd}</pre>
        <p className={styles.msiArgsLabel}>{copy.deploy.windows.uninstallLabel}</p>
        <pre className={styles.msiArgsCode}>{copy.deploy.windows.uninstallCmd}</pre>
        <p className={styles.msiArgsHint}>{copy.deploy.windows.interactiveHint}</p>
      </>
    );
  }
  if (platformKey === "linux" || platformKey === "macos") {
    return (
      <RmmUnixDeployInstructions
        platformKey={platformKey}
        copy={copy}
        installerInfo={installerInfo}
      />
    );
  }
  const platformCopy = copy.deploy.platforms[platformKey];
  const title = platformCopy?.title || copy.deploy.soon.defaultPlatform;
  return (
    <>
      <strong>
        {interpolate(copy.deploy.soon.title, {
          platform: title,
        })}
      </strong>
      <p className={styles.instructionsSoon}>
        {interpolate(copy.deploy.soon.mdmMessage, {
          platform: title,
        })}
      </p>
    </>
  );
}
function mapTokenTableRow(token, locale) {
  return {
    id: token.id,
    client_name: token.client_name || "-",
    token: token.token,
    label: token.label || "-",
    uses_count:
      token.max_uses != null
        ? `${token.uses_count} / ${token.max_uses}`
        : String(token.uses_count ?? 0),
    expires_at: token.expires_at ? formatRmmDateTime(token.expires_at, locale) : "-",
    created_at: token.created_at ? formatRmmDateTime(token.created_at, locale) : "-",
    revoked_at: token.revoked_at ? formatRmmDateTime(token.revoked_at, locale) : "-",
  };
}
export default function AdminRmm({ isCommunity = false }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminRmmCopy(locale), [locale]);
  const rmmCopy = useMemo(() => getAdminModalCopy(locale, "rmmToken"), [locale]);
  const [tab, setTab] = useState("deploy");
  const [settings, setSettings] = useState(null);
  const [activeTokens, setActiveTokens] = useState([]);
  const [trashedTokens, setTrashedTokens] = useState([]);
  const [agents, setAgents] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [proPromoFeature, setProPromoFeature] = useState(null);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [tokenDraft, setTokenDraft] = useState(buildDefaultTokenDraft());
  const [creatingToken, setCreatingToken] = useState(false);
  const [createdToken, setCreatedToken] = useState(null);
  const [confirmRevoke, setConfirmRevoke] = useState(null);
  const [confirmRestore, setConfirmRestore] = useState(null);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(null);
  const [tokenListView, setTokenListView] = useState("active");
  const [downloading, setDownloading] = useState(null);
  const [installerInfo, setInstallerInfo] = useState(null);
  const [metricsStorage, setMetricsStorage] = useState(null);
  const [selectedDeployPlatform, setSelectedDeployPlatform] = useState("windows");
  const [agentSearch, setAgentSearch] = useState("");
  const [selectedAgentIds, setSelectedAgentIds] = useState(() => new Set());
  const [bulkUpdateMode, setBulkUpdateMode] = useState(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const rmmTabs = useMemo(
    () =>
      RMM_TAB_KEYS.map((item) => ({
        key: item.key,
        label: copy.tabs[item.key],
        icon: item.icon,
        proOnly: isCommunity && Boolean(item.proOnly),
      })),
    [isCommunity, copy.tabs],
  );
  const deployPlatforms = useMemo(
    () =>
      DEPLOY_PLATFORM_KEYS.map((key) => ({
        key,
        ...DEPLOY_PLATFORM_META[key],
        title: copy.deploy.platforms[key]?.title || key,
        hint: copy.deploy.platforms[key]?.hint || "",
      })),
    [copy.deploy.platforms],
  );
  useEffect(() => {
    if (isCommunity && tab === "tokenSettings") {
      setTab("settings");
    }
  }, [isCommunity, tab]);
  const handleTabChange = (key) => {
    const item = RMM_TAB_KEYS.find((entry) => entry.key === key);
    if (isCommunity && item?.proOnly) {
      setProPromoFeature(item.promoKey || "adminRmmTokenSettings");
      return;
    }
    setTab(key);
  };
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const results = await Promise.allSettled([
        fetchRmmSettings(),
        fetchRmmEnrollmentTokens(undefined, {
          status: "active",
        }),
        fetchRmmEnrollmentTokens(undefined, {
          status: "revoked",
        }),
        fetchRmmAgents(),
        fetchClientsList(),
        fetchRmmInstallerInfo(),
        fetchRmmMetricsStorage(),
      ]);
      const valueOr = (index, fallback) => {
        const result = results[index];
        return result.status === "fulfilled" ? result.value : fallback;
      };
      const settingsData = valueOr(0, null);
      const activeTokensData = valueOr(1, []);
      const trashedTokensData = valueOr(2, []);
      const agentsData = valueOr(3, []);
      const clientsData = valueOr(4, []);
      const installerData = valueOr(5, null);
      const storageData = valueOr(6, null);
      const firstError = results.find((r) => r.status === "rejected")?.reason;
      setSettings(settingsData);
      setActiveTokens(Array.isArray(activeTokensData) ? activeTokensData : []);
      setTrashedTokens(Array.isArray(trashedTokensData) ? trashedTokensData : []);
      setAgents(Array.isArray(agentsData) ? agentsData : []);
      setClients(Array.isArray(clientsData) ? clientsData : []);
      setInstallerInfo(installerData);
      setMetricsStorage(storageData);
      if (firstError) {
        toast.error(firstError.message || copy.toast.loadError);
      }
    } catch (err) {
      toast.error(err.message || copy.toast.loadError);
    } finally {
      setLoading(false);
    }
  }, [copy.toast.loadError]);
  useEffect(() => {
    loadAll();
  }, [loadAll]);
  const clientOptions = useMemo(
    () =>
      [...clients]
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), locale))
        .map((c) => ({
          value: String(c.id),
          label: c.name || formatRmmClientLabel(c.id, copy),
        })),
    [clients, locale, copy],
  );
  const displayedTokens = tokenListView === "trash" ? trashedTokens : activeTokens;
  const tokensPagination = useTablePagination(displayedTokens, {
    resetDeps: [tokenListView],
  });
  const filteredAgents = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter((a) => {
      const haystack = [
        a.client_name,
        a.hostname,
        a.machine_id,
        a.agent_version,
        a.platform,
        a.enrollment_token_label,
        a.settings_scope,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [agents, agentSearch]);
  const filteredAgentIds = useMemo(() => filteredAgents.map((agent) => agent.id), [filteredAgents]);
  const allFilteredSelected =
    filteredAgentIds.length > 0 && filteredAgentIds.every((id) => selectedAgentIds.has(id));
  // One target per platform (Windows MSI, Linux / macOS packages): "Windows 1.1.0 · Linux 1.1.0".
  const latestAgentVersion = useMemo(() => {
    const byPlatform = new Map();
    for (const pkg of installerInfo?.packages || []) {
      if (!byPlatform.has(pkg.platform)) byPlatform.set(pkg.platform, pkg.version);
    }
    if (!byPlatform.size) return installerInfo?.version || null;
    return [...byPlatform.entries()]
      .map(([platform, version]) => `${copy.agents.platformNames[platform] || platform} ${version}`)
      .join(" · ");
  }, [installerInfo, copy.agents.platformNames]);

  const [syncing, setSyncing] = useState(false);
  const handleBulkSync = useCallback(
    async (payload) => {
      setSyncing(true);
      try {
        const result = await rmmAgentsBulkAction({ action: "sync", ...payload });
        const ids = new Set(result.agentIds || []);
        const nowIso = new Date().toISOString();
        setAgents((prev) =>
          prev.map((agent) =>
            ids.has(agent.id) ? { ...agent, sync_requested_at: nowIso } : agent,
          ),
        );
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
        setSyncing(false);
      }
    },
    [copy.toast.syncError, copy.toast.syncOk, copy.toast.syncStaggered],
  );

  const toggleSelectAgent = useCallback((agentId) => {
    setSelectedAgentIds((prev) => {
      const next = new Set(prev);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  }, []);

  const toggleSelectAllFiltered = useCallback(() => {
    setSelectedAgentIds((prev) => {
      const next = new Set(prev);
      if (filteredAgentIds.length > 0 && filteredAgentIds.every((id) => next.has(id))) {
        filteredAgentIds.forEach((id) => next.delete(id));
      } else {
        filteredAgentIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }, [filteredAgentIds]);

  const openBulkUpdate = useCallback(
    (mode) => {
      if (mode === "selection" && selectedAgentIds.size === 0) {
        toast.info(copy.agents?.update?.selectFirst || "Sélectionnez au moins un agent.");
        return;
      }
      setBulkUpdateMode(mode);
    },
    [copy.agents?.update?.selectFirst, selectedAgentIds.size],
  );

  const applyUpdateResults = useCallback(
    (result) => {
      const { ok, skipped, failed, succeededIds, requestedAtById } = result;
      if (succeededIds.length) {
        const nowIso = new Date().toISOString();
        setAgents((prev) =>
          prev.map((agent) => {
            if (!succeededIds.includes(agent.id)) return agent;
            return {
              ...agent,
              update_requested_at: requestedAtById.get(agent.id) || nowIso,
            };
          }),
        );
      }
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
    },
    [copy.toast.agentUpdateNone, copy.toast.agentUpdateOk, copy.toast.agentUpdatePartial],
  );

  const handleBulkUpdateConfirm = useCallback(
    async (targets) => {
      if (!targets?.length) return;
      setBulkUpdating(true);
      try {
        const result = await runAgentUpdates(targets);
        applyUpdateResults(result);
        setBulkUpdateMode(null);
        setSelectedAgentIds(new Set());
      } catch (err) {
        toast.error(err.message || copy.toast.agentUpdateError);
      } finally {
        setBulkUpdating(false);
      }
    },
    [applyUpdateResults, copy.toast.agentUpdateError],
  );

  const handleUpdateOneAgent = useCallback(
    async (agent) => {
      if (!agent?.id) return;
      setBulkUpdating(true);
      try {
        const result = await runAgentUpdates([agent]);
        applyUpdateResults(result);
      } catch (err) {
        toast.error(err.message || copy.toast.agentUpdateError);
      } finally {
        setBulkUpdating(false);
      }
    },
    [applyUpdateResults, copy.toast.agentUpdateError],
  );

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const payload = isCommunity
        ? {
            heartbeatIntervalMinutes: settings.heartbeatIntervalMinutes,
            offlineThresholdMinutes: settings.offlineThresholdMinutes,
            autoUpdateEnabled: settings.autoUpdateEnabled !== false,
            metrics: settings.metrics,
          }
        : settings;
      const updated = await updateRmmSettings(payload);
      setSettings(updated);
      const storageData = await fetchRmmMetricsStorage().catch(() => null);
      setMetricsStorage(storageData);
      toast.success(copy.toast.settingsSaved);
    } catch (err) {
      toast.error(err.message || copy.toast.saveError);
    } finally {
      setSaving(false);
    }
  };
  const openCreateTokenModal = () => {
    setTokenDraft(buildDefaultTokenDraft());
    setTokenModalOpen(true);
  };
  const openEditTokenModal = (token) => {
    if (!token) return;
    setTokenDraft(buildEditTokenDraft(token));
    setTokenModalOpen(true);
  };
  const closeTokenModal = () => {
    if (creatingToken) return;
    setTokenModalOpen(false);
    setTokenDraft(buildDefaultTokenDraft());
  };
  const handleSaveToken = async () => {
    if (!tokenDraft.clientId) {
      toast.warn(copy.toast.selectCompany);
      return;
    }
    const isEdit = Boolean(tokenDraft.id);
    const expiresAtIso = fromDatetimeLocalValue(tokenDraft.expiresAt);
    if (String(tokenDraft.expiresAt || "").trim() && !expiresAtIso) {
      toast.warn(copy.toast.invalidExpiresAt);
      return;
    }
    if (!isEdit && expiresAtIso && new Date(expiresAtIso).getTime() <= Date.now()) {
      toast.warn(copy.toast.expiresInPast);
      return;
    }
    setCreatingToken(true);
    try {
      if (isEdit) {
        await updateRmmEnrollmentToken(tokenDraft.id, {
          label: String(tokenDraft.label || "").trim() || null,
          expiresAt: expiresAtIso,
        });
        setTokenModalOpen(false);
        setTokenDraft(buildDefaultTokenDraft());
        await loadAll();
        toast.success(copy.toast.enrollmentTokenUpdated);
      } else {
        const created = await createRmmEnrollmentToken({
          clientId: Number(tokenDraft.clientId),
          label: String(tokenDraft.label || "").trim() || null,
          expiresAt: expiresAtIso,
        });
        setCreatedToken(created.token);
        setTokenModalOpen(false);
        setTokenDraft(buildDefaultTokenDraft());
        await loadAll();
        toast.success(copy.toast.tokenCreated);
      }
    } catch (err) {
      toast.error(
        err.message ||
          (isEdit ? copy.toast.enrollmentTokenUpdateError : copy.toast.tokenCreateError),
      );
    } finally {
      setCreatingToken(false);
    }
  };
  const handleCopyCreatedToken = async () => {
    if (!createdToken) return;
    try {
      await navigator.clipboard?.writeText(createdToken);
      toast.success(copy.toast.tokenCopied);
    } catch {
      toast.error(copy.toast.tokenCopyError);
    }
  };
  const handleRevokeToken = async () => {
    if (!confirmRevoke) return;
    try {
      await revokeRmmEnrollmentToken(confirmRevoke);
      setConfirmRevoke(null);
      await loadAll();
      toast.success(copy.toast.tokenRevoked);
    } catch (err) {
      toast.error(err.message || copy.toast.tokenRevokeError);
    }
  };
  const handleRestoreToken = async () => {
    if (!confirmRestore) return;
    try {
      await restoreRmmEnrollmentToken(confirmRestore);
      setConfirmRestore(null);
      await loadAll();
      toast.success(copy.toast.tokenRestored);
    } catch (err) {
      toast.error(err.message || copy.toast.tokenRestoreError);
    }
  };
  const handlePermanentDeleteToken = async () => {
    if (!confirmPermanentDelete) return;
    try {
      await deleteRmmEnrollmentTokenPermanently(confirmPermanentDelete);
      setConfirmPermanentDelete(null);
      await loadAll();
      toast.success(copy.toast.tokenDeleted);
    } catch (err) {
      toast.error(err.message || copy.toast.tokenDeleteError);
    }
  };
  const handleRevokeAgent = async (agentId) => {
    try {
      await updateRmmAgentStatus(agentId, "revoked");
      setAgents((prev) => prev.filter((a) => a.id !== agentId));
      toast.success(copy.toast.agentRevoked);
    } catch (err) {
      toast.error(err.message || copy.toast.agentRevokeError);
    }
  };
  const patchCollector = (key, value) => {
    setSettings((prev) => ({
      ...prev,
      collectors: {
        ...prev.collectors,
        [key]: value,
      },
    }));
  };
  const patchMetric = (key, value) => {
    setSettings((prev) => ({
      ...prev,
      metrics: {
        ...(prev.metrics || {}),
        [key]: value,
      },
    }));
  };
  const metricsAgentCount =
    metricsStorage?.stats?.activeAgents ??
    agents.length ??
    metricsStorage?.stats?.agentCountWithData ??
    0;
  const metricsAvgDisks = metricsStorage?.stats?.avgDisksPerAgent ?? 3;
  const handleDownloadWindows = async () => {
    setDownloading("msi");
    try {
      const result = await downloadRmmWindowsAgentSetupMsi();
      const version = result?.version || installerInfo?.version;
      toast.success(
        version
          ? interpolate(copy.toast.downloadWithVersion, {
              filename: result?.filename || "VeritasAgent-Windows-Setup.msi",
              version,
            })
          : copy.toast.downloadStarted,
      );
    } catch (err) {
      toast.error(err.message || copy.toast.downloadError);
    } finally {
      setDownloading(null);
    }
  };
  if (loading && !settings) {
    return (
      <AdminPlatformShell
        tabs={rmmTabs}
        activeTab={tab}
        onTabChange={handleTabChange}
        tabsAriaLabel={copy.tabs.deploy}
        fill
        loading
        loadingMessage={copy.common.loading}
      />
    );
  }
  return (
    <>
      <AdminPlatformShell
        tabs={rmmTabs}
        activeTab={tab}
        onTabChange={handleTabChange}
        tabsAriaLabel={copy.tabs.deploy}
        fill
      >
        {tab === "deploy" && (
          <SettingsSection
            title={copy.deploy.cardTitle}
            description={copy.deploy.cardDescription}
            icon="mdi:download-outline"
          >
            <div className={styles.deployGrid}>
              {deployPlatforms.map((platform) => {
                const isSelected = selectedDeployPlatform === platform.key;
                return (
                  <button
                    key={platform.key}
                    type="button"
                    className={`${styles.platformCard} ${isSelected ? styles.platformCardActive : ""} ${!platform.available ? styles.platformCardSoon : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedDeployPlatform(platform.key)}
                  >
                    <div className={styles.platformHeader}>
                      <Icon icon={platform.icon} className={styles.platformIcon} aria-hidden />
                      <div className={styles.platformTitleRow}>
                        <div className={styles.platformTitle}>{platform.title}</div>
                        <Badge variant={platform.available ? "success" : "muted"}>
                          {platform.available
                            ? copy.common.available
                            : platform.mdm
                              ? "MDM"
                              : copy.common.comingSoon}
                        </Badge>
                      </div>
                    </div>
                    <p className={styles.platformHint}>{platform.hint}</p>
                  </button>
                );
              })}
            </div>

            <div className={styles.instructions}>
              <DeployPlatformInstructions
                platformKey={selectedDeployPlatform}
                copy={copy}
                installerInfo={installerInfo}
                downloading={downloading}
                onDownloadWindows={handleDownloadWindows}
              />
            </div>
          </SettingsSection>
        )}

        {tab === "settings" && settings && (
          <SettingsSection
            title={copy.settings.globalTitle}
            description={copy.settings.globalDescription}
            icon="mdi:cog-outline"
            action={
              <Btn icon="mdi:content-save-outline" onClick={handleSaveSettings} disabled={saving}>
                {saving ? copy.common.saving : copy.common.save}
              </Btn>
            }
          >
            <div className={styles.settingsLayout}>
              <div className={styles.settingsTopGrid}>
                <section className={styles.settingsSection}>
                  <h3 className={styles.settingsSectionTitle}>
                    {copy.settings.communicationTitle}
                  </h3>
                  <RmmTimingFields
                    copy={copy}
                    heartbeatMinutes={settings.heartbeatIntervalMinutes}
                    offlineThresholdMinutes={settings.offlineThresholdMinutes}
                    autoUpdateEnabled={settings.autoUpdateEnabled !== false}
                    onHeartbeatChange={(value) =>
                      setSettings((prev) => ({
                        ...prev,
                        heartbeatIntervalMinutes: value,
                      }))
                    }
                    onOfflineChange={(value) =>
                      setSettings((prev) => ({
                        ...prev,
                        offlineThresholdMinutes: value,
                      }))
                    }
                    onAutoUpdateChange={(checked) =>
                      setSettings((prev) => ({
                        ...prev,
                        autoUpdateEnabled: checked,
                      }))
                    }
                  />
                  <p className={styles.settingsApplyHint}>{copy.settings.applyHint}</p>
                </section>

                <RmmMetricsStorageSection
                  copy={copy}
                  locale={locale}
                  metrics={settings.metrics || DEFAULT_METRICS}
                  collectors={settings.collectors}
                  onMetricChange={patchMetric}
                  storageStats={metricsStorage?.stats}
                  agentCount={metricsAgentCount}
                  avgDisksPerAgent={metricsAvgDisks}
                />
              </div>

              <RmmCollectorsSection
                copy={copy}
                isCommunity={isCommunity}
                onProClick={() => setProPromoFeature("adminRmmCollectors")}
                getChecked={(key) => !!settings.collectors?.[key]}
                onToggle={(key, checked) => patchCollector(key, checked)}
              />
            </div>
          </SettingsSection>
        )}

        {tab === "tokenSettings" && settings && !isCommunity && (
          <RmmTokenSettingsPanel
            copy={copy}
            locale={locale}
            globalSettings={settings}
            metricsStorageStats={metricsStorage?.stats}
            activeAgentCount={metricsAgentCount}
            onProClick={() => setProPromoFeature("adminRmmCollectors")}
          />
        )}

        {tab === "tokens" && (
          <SettingsSection
            title={copy.tokens.title}
            description={copy.tokens.description}
            icon="mdi:key-outline"
            action={
              tokenListView === "active" ? (
                <Btn icon="mdi:plus" onClick={openCreateTokenModal}>
                  {copy.tokens.newToken}
                </Btn>
              ) : null
            }
          >
            <div className={styles.tokensToolbar}>
              <div
                className={styles.tokenViewToggle}
                role="tablist"
                aria-label={copy.tokens.viewAria}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tokenListView === "active"}
                  className={`${styles.tokenViewBtn} ${tokenListView === "active" ? styles.tokenViewBtnActive : ""}`}
                  onClick={() => setTokenListView("active")}
                >
                  {copy.tokens.viewActive}
                  {activeTokens.length > 0 ? (
                    <span className={styles.tokenViewCount}>{activeTokens.length}</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tokenListView === "trash"}
                  className={`${styles.tokenViewBtn} ${tokenListView === "trash" ? styles.tokenViewBtnActive : ""}`}
                  onClick={() => setTokenListView("trash")}
                >
                  <Icon icon="mdi:trash-can-outline" aria-hidden />
                  {copy.tokens.viewTrash}
                  {trashedTokens.length > 0 ? (
                    <span className={styles.tokenViewCount}>{trashedTokens.length}</span>
                  ) : null}
                </button>
              </div>
            </div>

            {loading ? (
              <AdminGeneralSettingsLoading message={copy.common.loadingShort} />
            ) : (
              <>
                <Table
                  columns={
                    tokenListView === "trash"
                      ? [
                          {
                            key: "client_name",
                            label: copy.tokens.colCompany,
                          },
                          {
                            key: "token",
                            label: copy.tokens.colToken,
                            render: (row) => <RmmEnrollmentTokenValue token={row.token} compact />,
                          },
                          {
                            key: "label",
                            label: copy.tokens.colLabel,
                          },
                          {
                            key: "uses_count",
                            label: copy.tokens.colUses,
                          },
                          {
                            key: "revoked_at",
                            label: copy.tokens.colRevoked,
                          },
                          {
                            key: "actions",
                            label: "",
                            render: (row) => (
                              <div className={styles.tokenRowActions}>
                                <BtnIcon
                                  icon="mdi:restore"
                                  title={copy.common.restore}
                                  onClick={() => setConfirmRestore(row.id)}
                                />
                                <BtnIcon
                                  icon="mdi:delete-forever-outline"
                                  title={copy.common.deletePermanently}
                                  variant="danger"
                                  onClick={() => setConfirmPermanentDelete(row.id)}
                                />
                              </div>
                            ),
                          },
                        ]
                      : [
                          {
                            key: "client_name",
                            label: copy.tokens.colCompany,
                          },
                          {
                            key: "token",
                            label: copy.tokens.colToken,
                            render: (row) => <RmmEnrollmentTokenValue token={row.token} compact />,
                          },
                          {
                            key: "label",
                            label: copy.tokens.colLabel,
                          },
                          {
                            key: "uses_count",
                            label: copy.tokens.colUses,
                          },
                          {
                            key: "expires_at",
                            label: copy.tokens.colExpires,
                          },
                          {
                            key: "created_at",
                            label: copy.tokens.colCreated,
                          },
                          {
                            key: "actions",
                            label: "",
                            render: (row) => (
                              <div className={styles.tokenRowActions}>
                                <BtnIcon
                                  icon="mdi:pencil-outline"
                                  title={copy.common.edit}
                                  onClick={() =>
                                    openEditTokenModal(
                                      displayedTokens.find((token) => token.id === row.id),
                                    )
                                  }
                                />
                                <Btn
                                  variant="ghost"
                                  icon="mdi:trash-can-outline"
                                  onClick={() => setConfirmRevoke(row.id)}
                                >
                                  {copy.common.trash}
                                </Btn>
                              </div>
                            ),
                          },
                        ]
                  }
                  rows={tokensPagination.paginatedItems.map((t) => mapTokenTableRow(t, locale))}
                  emptyMessage={
                    tokenListView === "trash" ? copy.tokens.emptyTrash : copy.tokens.emptyActive
                  }
                />
                {displayedTokens.length > 0 && (
                  <Pagination
                    page={tokensPagination.page}
                    totalPages={tokensPagination.totalPages}
                    onPageChange={tokensPagination.setPage}
                    pageSize={tokensPagination.pageSize}
                    onPageSizeChange={tokensPagination.setPageSize}
                    rangeLabel={tokensPagination.rangeLabel}
                  />
                )}
              </>
            )}
          </SettingsSection>
        )}

        {tab === "agents" && (
          <SettingsSection
            title={copy.agents.title}
            description={copy.agents.description}
            icon="mdi:laptop"
          >
            {loading ? (
              <AdminGeneralSettingsLoading message={copy.common.loadingShort} />
            ) : (
              <>
                <div className={styles.agentsToolbar}>
                  <div className={styles.agentsToolbarMain}>
                    <div className={`${kit.searchBox} ${styles.agentsSearch}`}>
                      <Icon icon="mdi:magnify" className={kit.searchIcon} aria-hidden />
                      <input
                        type="search"
                        className={kit.searchInput}
                        value={agentSearch}
                        onChange={(e) => setAgentSearch(e.target.value)}
                        placeholder={copy.agents.searchPlaceholder}
                        aria-label={copy.agents.searchAria}
                        autoComplete="off"
                      />
                      {agentSearch ? (
                        <button
                          type="button"
                          className={kit.searchClear}
                          onClick={() => setAgentSearch("")}
                          aria-label={copy.agents.searchClear}
                        >
                          <Icon icon="mdi:close" aria-hidden />
                        </button>
                      ) : null}
                    </div>
                    <span className={adminUi.count}>
                      {filteredAgents.length}/{agents.length}
                      {selectedAgentIds.size > 0 ? ` · ${selectedAgentIds.size}` : ""}
                    </span>
                  </div>
                  <div className={styles.agentsToolbarActions}>
                    <Btn
                      icon="mdi:sync"
                      variant="secondary"
                      disabled={syncing || selectedAgentIds.size === 0}
                      onClick={() => handleBulkSync({ agentIds: [...selectedAgentIds] })}
                      title={copy.agents.syncHint}
                    >
                      {copy.agents.syncSelected}
                    </Btn>
                    <Btn
                      icon="mdi:sync-circle"
                      variant="secondary"
                      disabled={syncing || agents.length === 0}
                      onClick={() => handleBulkSync({ all: true })}
                      title={copy.agents.syncHint}
                    >
                      {copy.agents.syncAll}
                    </Btn>
                    <Btn
                      icon="mdi:checkbox-marked-outline"
                      variant="secondary"
                      disabled={bulkUpdating || selectedAgentIds.size === 0}
                      onClick={() => openBulkUpdate("selection")}
                    >
                      {copy.agents.updateSelected}
                    </Btn>
                    <Btn
                      icon="mdi:domain"
                      variant="secondary"
                      disabled={bulkUpdating || agents.length === 0}
                      onClick={() => openBulkUpdate("company")}
                    >
                      {copy.agents.updateByCompany}
                    </Btn>
                    <Btn
                      icon="mdi:waves"
                      variant="secondary"
                      disabled={bulkUpdating || agents.length === 0}
                      onClick={() => openBulkUpdate("wave")}
                    >
                      {copy.agents.updateByWave}
                    </Btn>
                  </div>
                </div>
                <Table
                  columns={[
                    {
                      key: "select",
                      label: (
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          aria-label={copy.agents.selectAll}
                        />
                      ),
                      width: 40,
                      render: (row) => (
                        <div className={styles.agentSelectCell}>
                          <input
                            type="checkbox"
                            checked={selectedAgentIds.has(row.id)}
                            onChange={() => toggleSelectAgent(row.id)}
                            aria-label={copy.agents.selectRow}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                      ),
                    },
                    {
                      key: "client_name",
                      label: copy.agents.colCompany,
                    },
                    {
                      key: "hostname",
                      label: copy.agents.colHostname,
                    },
                    {
                      key: "platform",
                      label: copy.agents.colPlatform,
                      render: (row) => (
                        <span className={styles.agentPlatformCell}>
                          <Icon
                            icon={PLATFORM_ICONS[row.platform] || "mdi:help-circle-outline"}
                            className={styles.agentPlatformIcon}
                            aria-hidden
                          />
                          {copy.agents.platformNames[row.platform] || row.platform}
                          {row.os_arch ? (
                            <span className={styles.agentPlatformArch}>{row.os_arch}</span>
                          ) : null}
                        </span>
                      ),
                    },
                    {
                      key: "agent_version",
                      label: copy.agents.colVersion,
                      render: (row) => {
                        const behind =
                          row.latest_agent_version &&
                          row.agent_version !== "-" &&
                          row.agent_version !== row.latest_agent_version;
                        return (
                          <span className={styles.agentVersionCell}>
                            <span>{row.agent_version}</span>
                            {behind ? (
                              <span className={styles.agentVersionTarget}>
                                {interpolate(copy.agents.versionAvailable, {
                                  version: row.latest_agent_version,
                                })}
                              </span>
                            ) : null}
                          </span>
                        );
                      },
                    },
                    {
                      key: "settings_scope",
                      label: copy.agents.colSettingsScope,
                      render: (row) => (
                        <Badge variant={row.settings_scope === "token" ? "success" : "muted"}>
                          {row.settings_scope === "token"
                            ? copy.agents.scopeToken
                            : copy.agents.scopeGlobal}
                        </Badge>
                      ),
                    },
                    {
                      key: "heartbeat_interval_minutes",
                      label: copy.agents.colHeartbeat,
                    },
                    {
                      key: "auto_update_enabled",
                      label: copy.agents.colAutoUpdate,
                      render: (row) => (
                        <Badge variant={row.auto_update_enabled ? "success" : "muted"}>
                          {row.auto_update_enabled ? copy.common.enabled : copy.common.disabled}
                        </Badge>
                      ),
                    },
                    {
                      key: "online",
                      label: copy.agents.colStatus,
                      render: (row) => {
                        const failed = row.update_status?.state === "failed";
                        return (
                          <span className={styles.agentStatusCell}>
                            {row.update_requested_at ? (
                              <Badge variant="warn">{copy.agents.statusUpdatePending}</Badge>
                            ) : row.online ? (
                              <Badge variant="success">{copy.agents.statusOnline}</Badge>
                            ) : (
                              <Badge variant="warn">{copy.agents.statusOffline}</Badge>
                            )}
                            {row.sync_requested_at ? (
                              <span title={copy.agents.syncPendingHint}>
                                <Badge variant="muted">{copy.agents.statusSyncPending}</Badge>
                              </span>
                            ) : null}
                            {failed ? (
                              <span
                                title={interpolate(copy.agents.updateFailedHint, {
                                  version: row.update_status.targetVersion || "?",
                                  error: row.update_status.error || "?",
                                })}
                              >
                                <Badge variant="warn">{copy.agents.statusUpdateFailed}</Badge>
                              </span>
                            ) : null}
                          </span>
                        );
                      },
                    },
                    {
                      key: "last_seen_at",
                      label: copy.agents.colLastSeen,
                    },
                    {
                      key: "actions",
                      label: "",
                      render: (row) => (
                        <div className={styles.agentRowActions}>
                          <BtnIcon
                            icon="mdi:sync"
                            title={copy.agents.syncOne}
                            disabled={syncing || Boolean(row.sync_requested_at)}
                            onClick={() => handleBulkSync({ agentIds: [row.id] })}
                          />
                          <BtnIcon
                            icon="mdi:cloud-download-outline"
                            title={copy.agents.updateOne}
                            disabled={bulkUpdating || Boolean(row.update_requested_at)}
                            onClick={() => handleUpdateOneAgent(row._raw || row)}
                          />
                          <Btn variant="ghost" onClick={() => handleRevokeAgent(row.id)}>
                            {copy.common.revoke}
                          </Btn>
                        </div>
                      ),
                    },
                  ]}
                  rows={filteredAgents.map((a) => ({
                    id: a.id,
                    _raw: a,
                    client_name: a.client_name || "-",
                    hostname: a.hostname || a.machine_id || "-",
                    platform: a.platform || "windows",
                    os_arch: a.os_arch || null,
                    agent_version: a.agent_version || "-",
                    latest_agent_version: a.latest_agent_version || null,
                    sync_requested_at: a.sync_requested_at || null,
                    update_status: a.update_status || null,
                    settings_scope: a.settings_scope || "global",
                    heartbeat_interval_minutes:
                      a.heartbeat_interval_minutes != null
                        ? `${a.heartbeat_interval_minutes} min`
                        : "-",
                    auto_update_enabled: a.auto_update_enabled !== false,
                    online: a.online,
                    update_requested_at: a.update_requested_at || null,
                    status: a.status,
                    last_seen_at: a.last_seen_at ? formatRmmDateTime(a.last_seen_at, locale) : "-",
                  }))}
                  emptyMessage={agentSearch.trim() ? copy.agents.emptySearch : copy.agents.empty}
                />
              </>
            )}
          </SettingsSection>
        )}

        {tab === "scripts" && (
          <SettingsSection
            title={copy.tabs.scripts}
            description={copy.scriptsTabDescription}
            icon="mdi:script-text-outline"
          >
            <RmmScriptsPanel />
          </SettingsSection>
        )}

        {tab === "consumptions" && settings && (
          <SettingsSection
            title={copy.consumptions.cardTitle}
            description={copy.consumptions.cardDescription}
            icon="mdi:chart-box-outline"
          >
            <RmmConsumptionsPanel
              copy={copy}
              locale={locale}
              settings={settings}
              agentCount={agents.length}
              metricsStorage={metricsStorage}
            />
          </SettingsSection>
        )}
      </AdminPlatformShell>

      <RmmEnrollmentTokenFormModal
        open={tokenModalOpen}
        copy={copy}
        draft={tokenDraft}
        setDraft={setTokenDraft}
        saving={creatingToken}
        clientOptions={clientOptions}
        onClose={closeTokenModal}
        onSave={handleSaveToken}
      />

      <RmmEnrollmentTokenCreatedModal
        open={Boolean(createdToken)}
        copy={copy}
        token={createdToken}
        onClose={() => setCreatedToken(null)}
        onCopy={handleCopyCreatedToken}
      />

      <ConfirmModal
        open={!!confirmRevoke}
        title={rmmCopy.revokeTitle}
        message={rmmCopy.revokeMessage}
        confirmLabel={rmmCopy.revokeConfirm}
        onConfirm={handleRevokeToken}
        onClose={() => setConfirmRevoke(null)}
      />

      <ConfirmModal
        open={!!confirmRestore}
        title={rmmCopy.restoreTitle}
        message={rmmCopy.restoreMessage}
        confirmLabel={rmmCopy.restoreConfirm}
        onConfirm={handleRestoreToken}
        onClose={() => setConfirmRestore(null)}
      />

      <ConfirmModal
        open={!!confirmPermanentDelete}
        title={rmmCopy.purgeTitle}
        icon="mdi:delete-forever-outline"
        message={rmmCopy.purgeMessage}
        confirmLabel={rmmCopy.purgeConfirm}
        confirmVariant="dangerSolid"
        onConfirm={handlePermanentDeleteToken}
        onClose={() => setConfirmPermanentDelete(null)}
      />

      <RmmAgentBulkUpdateModal
        open={Boolean(bulkUpdateMode)}
        mode={bulkUpdateMode || "selection"}
        copy={copy}
        agents={agents}
        selectedIds={selectedAgentIds}
        latestVersion={latestAgentVersion}
        saving={bulkUpdating}
        onClose={() => {
          if (!bulkUpdating) setBulkUpdateMode(null);
        }}
        onConfirm={handleBulkUpdateConfirm}
      />

      <ProFeaturePromoModal
        open={Boolean(proPromoFeature)}
        featureKey={proPromoFeature}
        onClose={() => setProPromoFeature(null)}
      />
    </>
  );
}
