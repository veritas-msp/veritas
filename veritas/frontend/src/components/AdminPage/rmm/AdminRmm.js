import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { fetchClientsList } from "../../../api/clients/clients";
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
  updateRmmSettings,
} from "../../../api/rmm";
import { Badge, Btn, ConfirmModal, Table, Pagination, BtnIcon } from "../AdminUi";
import AdminPlatformShell from "../AdminPlatformShell";
import AdminGeneralSettingsLoading from "../platform/AdminGeneralSettingsLoading";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import { useTablePagination } from "../useTablePagination";
import { Icon } from "@iconify/react";
import RmmEnrollmentTokenValue from "../../Rmm/RmmEnrollmentTokenValue";
import RmmEnrollmentTokenFormModal from "./RmmEnrollmentTokenFormModal";
import RmmEnrollmentTokenCreatedModal from "./RmmEnrollmentTokenCreatedModal";
import RmmAgentsPanel from "./RmmAgentsPanel";
import RmmUnixDeployInstructions from "./RmmUnixDeployInstructions";
import RmmScriptsPanel from "./RmmScriptsPanel";
import {
  buildDefaultTokenDraft,
  buildEditTokenDraft,
  fromDatetimeLocalValue,
} from "./rmmTokenConstants";
import ProFeaturePromoModal from "../../Misc/ProFeature/ProFeaturePromoModal";
import RmmTokenSettingsPanel from "./RmmTokenSettingsPanel";
import {
  RmmCollectorsSection,
  RmmMetricsStorageSection,
  RmmTimingFields,
} from "./RmmSettingsBlocks";
import RmmConsumptionsPanel from "./RmmConsumptionsPanel";
import { DEFAULT_METRICS } from "./rmmMetricsStorageUtils";
import styles from "./AdminRmm.module.css";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getAdminModalCopy } from "../adminModalsI18n";
import {
  formatRmmClientLabel,
  formatRmmDateTime,
  getAdminRmmCopy,
  interpolate,
} from "../adminRmmI18n";

const DEPLOY_PLATFORM_KEYS = ["windows", "macos", "linux", "ios", "android", "chromeos"];
const RMM_TAB_KEYS = [
  {
    key: "deploy",
    icon: "mdi:download-outline",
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
];
const DEPLOY_PLATFORM_META = {
  windows: {
    icon: "mdi:microsoft-windows",
    available: true,
  },
  // Written but neither released nor tested on real machines: only Windows is delivered.
  macos: {
    icon: "mdi:apple",
    available: false,
    preview: true,
  },
  linux: {
    icon: "mdi:linux",
    available: false,
    preview: true,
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
  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const payload = isCommunity
        ? {
            heartbeatIntervalMinutes: settings.heartbeatIntervalMinutes,
            offlineThresholdMinutes: settings.offlineThresholdMinutes,
            autoUpdateEnabled: settings.autoUpdateEnabled !== false,
            updatesScanIntervalHours: settings.updatesScanIntervalHours,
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
      const windowsPkg = installerInfo?.packages?.find((p) => p.platform === "windows");
      const result = await downloadRmmWindowsAgentSetupMsi(windowsPkg?.downloadName);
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
                            : platform.preview
                              ? copy.common.inPreparation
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
                    updatesScanHours={settings.updatesScanIntervalHours ?? 12}
                    onUpdatesScanChange={(value) =>
                      setSettings((prev) => ({
                        ...prev,
                        updatesScanIntervalHours: value,
                      }))
                    }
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
                <UiKitSlidingIndicator variant="none" className={styles.tokenViewIndicator} />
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
          <RmmAgentsPanel
            copy={copy}
            locale={locale}
            agents={agents}
            setAgents={setAgents}
            loading={loading}
            installerInfo={installerInfo}
          />
        )}

        {tab === "scripts" && <RmmScriptsPanel />}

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

      <ProFeaturePromoModal
        open={Boolean(proPromoFeature)}
        featureKey={proPromoFeature}
        onClose={() => setProPromoFeature(null)}
      />
    </>
  );
}
