import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { testCheckmkConnection } from "../../../api/integrations/integrationConnectionTests";
import {
  fetchCheckmkSyncLogs,
  triggerCheckmkFleetSync,
} from "../../../api/supervision/checkmkSyncLogs";
import { showError, showSuccess } from "../../../utils/toast";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getCheckmkIntegrationModalCopy } from "./adminIntegrationModalsI18n";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./BitdefenderIntegrationModal.module.css";
import checkmkStyles from "./CheckmkIntegrationModal.module.css";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import { getCheckmkLot1Copy } from "./checkmkLot1I18n";
import CheckmkRealtimeSection from "./CheckmkRealtimeSection";
import lot1Styles from "./CheckmkLot1.module.css";
import CheckmkWebhookCalls, { formatDuration } from "./CheckmkWebhookCalls";
import CheckmkMappingAssistant from "./CheckmkMappingAssistant";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";

const SECTION_ICONS = {
  connection: "mdi:key-variant",
  realtime: "mdi:lightning-bolt",
  sync: "mdi:sync",
  mapping: "mdi:link-variant",
  logs: "mdi:text-box-outline",
};

const SYNC_INTERVAL_PRESETS = [2, 5, 15, 30, 60, 120, 360, 720, 1440];

function parseSyncIntervalMinutes(value) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return 30;
  return Math.min(10080, Math.max(2, n));
}

function isSettingTrue(value) {
  return `${value ?? ""}`.toLowerCase() === "true";
}

function formatSyncRunTime(value, locale) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat(locale || "fr-FR", {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(value));
  } catch {
    return String(value);
  }
}

function syncRunStatusClass(status) {
  const key = String(status || "").toLowerCase();
  if (key === "success") return checkmkStyles.logStatusSuccess;
  if (key === "partial") return checkmkStyles.logStatusPartial;
  if (key === "error") return checkmkStyles.logStatusError;
  if (key === "skipped" || key === "running") return checkmkStyles.logStatusMuted;
  return checkmkStyles.logStatusMuted;
}

function CheckmkTestResultModal({ result, error, onClose, copy }) {
  const isSuccess = Boolean(result?.success);
  const errorMessage =
    (typeof error === "string" ? error : error?.message) || result?.error || null;
  const errorDetails =
    (typeof error === "object" ? error?.details : null) || result?.details || null;
  return createPortal(
    <div
      className={`${formStyles.overlay} ${formStyles.overlayStacked}`}
      onClick={onClose}
      role="presentation"
    >
      <div
        className={`${formStyles.shell} ${styles.testResultShell}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className={`${formStyles.accentBar} ${checkmkStyles.accentBarCheckmk}`} aria-hidden />
        <header className={formStyles.header}>
          <div className={formStyles.headerMain}>
            <div
              className={`${formStyles.headerIconWrap} ${checkmkStyles.headerIconCheckmk}`}
              aria-hidden
            >
              <Icon icon="simple-icons:checkmk" />
            </div>
            <div className={formStyles.headerText}>
              <p className={formStyles.eyebrow}>{copy.eyebrow}</p>
              <h2 className={formStyles.title}>{copy.testResultTitle}</h2>
              <p className={formStyles.subtitle}>
                {isSuccess ? copy.testSubtitleSuccess : copy.testSubtitleFail}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={formStyles.closeBtn}
            onClick={onClose}
            aria-label={copy.closeAria}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={formStyles.bodySingle}>
          <div className={formStyles.content}>
            <div
              className={`${styles.resultNotice} ${isSuccess ? styles.resultNoticeSuccess : styles.resultNoticeError}`}
            >
              <Icon
                icon={isSuccess ? "mdi:check-circle-outline" : "mdi:alert-circle-outline"}
                className={styles.resultNoticeIcon}
                aria-hidden
              />
              <div>
                <strong>{isSuccess ? copy.connectionSuccess : copy.connectionFailed}</strong>
                <p>
                  {isSuccess
                    ? result.message || copy.testApiSuccess
                    : errorMessage || copy.apiUnreachable}
                </p>
                {errorDetails ? <pre className={styles.errorDetails}>{errorDetails}</pre> : null}
              </div>
            </div>
            {isSuccess ? (
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <div className={styles.kpiValue}>{result.hostsCount ?? 0}</div>
                  <div className={styles.kpiLabel}>{copy.hosts}</div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <footer className={formStyles.footer}>
          <span className={formStyles.footerHint}>
            {isSuccess ? copy.testSuccessShort : copy.checkCredentials}
          </span>
          <div className={formStyles.footerActions}>
            <button type="button" className={formStyles.primaryBtn} onClick={onClose}>
              {copy.close}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.getElementById("modal-root") || document.body,
  );
}

export default function CheckmkIntegrationModal({
  open,
  enabled,
  apiUrl,
  username,
  password,
  site,
  verifyTls = "false",
  syncIntervalMinutes = "30",
  syncSuspended = false,
  surveillanceSuspended = false,
  onEnabledChange,
  onApiUrlChange,
  onUsernameChange,
  onPasswordChange,
  onSiteChange,
  onVerifyTlsChange,
  onSyncIntervalChange,
  onSyncSuspendedChange,
  onSurveillanceSuspendedChange,
  onClose,
  onSave,
  saving = false,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getCheckmkIntegrationModalCopy(locale), [locale]);
  const lot1Copy = useMemo(() => getCheckmkLot1Copy(locale), [locale]);
  const sections = useMemo(
    () =>
      ["connection", "realtime", "sync", "mapping", "logs"].map((id) => ({
        id,
        label: lot1Copy.sections[id]?.label || copy.sections[id]?.label || id,
        description: lot1Copy.sections[id]?.description || copy.sections[id]?.description,
        icon: SECTION_ICONS[id],
      })),
    [copy, lot1Copy],
  );
  const [activeSection, setActiveSection] = useState("connection");
  // État du webhook (lu par la section Synchronisation) : décide du conseil d'intervalle.
  const [webhookOn, setWebhookOn] = useState(false);
  const [intervalBumped, setIntervalBumped] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [showTestModal, setShowTestModal] = useState(false);
  const [syncLogs, setSyncLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsRunning, setLogsRunning] = useState(false);
  const [logsView, setLogsView] = useState("syncs");
  const [openRunId, setOpenRunId] = useState(null);
  const intervalValue = parseSyncIntervalMinutes(syncIntervalMinutes);
  const intervalPresets =
    copy.syncIntervalPresets ||
    SYNC_INTERVAL_PRESETS.map((value) => ({
      value,
      label: `${value} min`,
    }));

  const loadSyncLogs = async () => {
    setLogsLoading(true);
    try {
      const data = await fetchCheckmkSyncLogs(40);
      setSyncLogs(Array.isArray(data?.runs) ? data.runs : []);
    } catch (err) {
      showError(err.message || copy.logsLoadError);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setActiveSection("connection");
      setTestResult(null);
      setTestError(null);
      setShowTestModal(false);
      setSyncLogs([]);
      setLogsView("syncs");
      setOpenRunId(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && activeSection === "logs") {
      loadSyncLogs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeSection]);

  const handleTest = async () => {
    if (!(apiUrl || "").trim() || !(username || "").trim() || !(password || "").trim()) {
      showError(copy.fillCredentialsBeforeTest);
      return;
    }
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const data = await testCheckmkConnection({
        apiUrl: (apiUrl || "").trim(),
        username: (username || "").trim(),
        password: password || "",
        site: (site || "").trim(),
        verifyTls: String(verifyTls || "false"),
      });
      setTestResult(data);
      setShowTestModal(true);
    } catch (err) {
      setTestError({
        message: err.message,
        details: err.details || null,
      });
      setTestResult({
        success: false,
        error: err.message,
        details: err.details,
      });
      setShowTestModal(true);
    } finally {
      setTesting(false);
    }
  };

  const renderConnection = () => (
    <>
      <div className={styles.statusRow}>
        <span className={styles.statusLabel}>
          {enabled ? copy.integrationActive : copy.integrationInactive}
        </span>
        <label className={formStyles.switchWrap}>
          <input
            type="checkbox"
            className={formStyles.switchInput}
            checked={enabled}
            onChange={(e) => onEnabledChange(e.target.checked)}
            disabled={saving || testing}
          />
          <span className={formStyles.switchTrack} aria-hidden>
            <span className={formStyles.switchThumb} />
          </span>
        </label>
      </div>

      <div className={formStyles.sectionHead}>
        <h3 className={formStyles.sectionTitle}>{copy.apiCredentials}</h3>
        <p className={formStyles.sectionDesc}>{copy.connectionDesc}</p>
      </div>

      <div className={formStyles.fieldStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="checkmk-api-url">
            {copy.apiUrl}
          </label>
          <input
            id="checkmk-api-url"
            type="url"
            className={formStyles.input}
            value={apiUrl || ""}
            placeholder="https://checkmk.example.com/site/check_mk/api/1.0"
            onChange={(e) => onApiUrlChange(e.target.value)}
            disabled={saving || testing}
            autoComplete="off"
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="checkmk-username">
            {copy.username}
          </label>
          <input
            id="checkmk-username"
            type="text"
            className={formStyles.input}
            value={username || ""}
            onChange={(e) => onUsernameChange(e.target.value)}
            disabled={saving || testing}
            autoComplete="off"
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="checkmk-password">
            {copy.password}
          </label>
          <input
            id="checkmk-password"
            type="password"
            className={formStyles.input}
            value={password || ""}
            onChange={(e) => onPasswordChange(e.target.value)}
            disabled={saving || testing}
            autoComplete="off"
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="checkmk-site">
            {copy.site}
          </label>
          <input
            id="checkmk-site"
            type="text"
            className={formStyles.input}
            value={site || ""}
            placeholder={copy.sitePlaceholder}
            onChange={(e) => onSiteChange(e.target.value)}
            disabled={saving || testing}
            autoComplete="off"
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="checkmk-verify-tls">
            {copy.verifyTls}
          </label>
          <select
            id="checkmk-verify-tls"
            className={formStyles.input}
            value={String(verifyTls || "false")}
            onChange={(e) => onVerifyTlsChange?.(e.target.value)}
            disabled={saving || testing}
          >
            <option value="false">{copy.verifyTlsNo}</option>
            <option value="true">{copy.verifyTlsYes}</option>
          </select>
        </div>
      </div>
      <p className={formStyles.sectionDesc}>{copy.testUsesFormHint}</p>
    </>
  );

  const bumpInterval = (delta) => {
    onSyncIntervalChange?.(String(parseSyncIntervalMinutes(intervalValue + delta)));
  };

  /** Webhook activé avec une synchro fréquente : la synchro de secours passe à 60 min. */
  const handleWebhookEnabled = (on, { initial } = {}) => {
    setWebhookOn(on);
    if (on && !initial && intervalValue < 60) {
      onSyncIntervalChange?.("60");
      setIntervalBumped(true);
    }
    if (!on) setIntervalBumped(false);
  };

  const renderMonitoring = () => (
    <>
      <div className={`${formStyles.sectionHead} ${checkmkStyles.sectionHead}`}>
        <h3 className={checkmkStyles.sectionTitle}>{lot1Copy.backupTitle}</h3>
        <p className={checkmkStyles.sectionSubtitle}>{lot1Copy.backupDesc}</p>
      </div>

      <div className={`${formStyles.fieldStack} ${checkmkStyles.monitoringStack}`}>
        <p className={checkmkStyles.backupAdvice} role="status">
          <Icon icon={webhookOn ? "mdi:lightning-bolt" : "mdi:information-outline"} aria-hidden />
          {intervalBumped
            ? lot1Copy.backupBumped
            : webhookOn
              ? lot1Copy.backupWithWebhook
              : lot1Copy.backupWithoutWebhook}
        </p>
        <div className={`${formStyles.field} ${checkmkStyles.intervalField}`}>
          <label className={formStyles.label} htmlFor="checkmk-sync-interval">
            {copy.syncInterval}
          </label>
          <div className={checkmkStyles.intervalRow}>
            <div
              className={checkmkStyles.intervalStepper}
              role="group"
              aria-label={copy.syncInterval}
            >
              <div className={checkmkStyles.intervalCenter}>
                <input
                  id="checkmk-sync-interval"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  className={checkmkStyles.intervalInput}
                  value={intervalValue}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/\D/g, "");
                    if (raw === "") return;
                    onSyncIntervalChange?.(String(parseSyncIntervalMinutes(raw)));
                  }}
                  disabled={saving || testing}
                />
                <span className={checkmkStyles.intervalUnit}>{copy.syncIntervalUnit}</span>
              </div>
              <div className={checkmkStyles.intervalBtns}>
                <button
                  type="button"
                  className={checkmkStyles.intervalBtn}
                  onClick={() => bumpInterval(1)}
                  disabled={saving || testing || intervalValue >= 10080}
                  aria-label="+"
                >
                  <Icon icon="mdi:chevron-up" aria-hidden />
                </button>
                <button
                  type="button"
                  className={checkmkStyles.intervalBtn}
                  onClick={() => bumpInterval(-1)}
                  disabled={saving || testing || intervalValue <= 5}
                  aria-label="-"
                >
                  <Icon icon="mdi:chevron-down" aria-hidden />
                </button>
              </div>
            </div>
          </div>
          <div className={checkmkStyles.presetRow} role="group" aria-label={copy.syncInterval}>
            {intervalPresets.map((preset) => (
              <button
                key={preset.value}
                type="button"
                className={`${checkmkStyles.presetChip} ${intervalValue === preset.value ? checkmkStyles.presetChipActive : ""}`}
                onClick={() => onSyncIntervalChange?.(String(preset.value))}
                disabled={saving || testing}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <h4 className={checkmkStyles.subTitle}>{lot1Copy.suspendTitle}</h4>
        <div className={checkmkStyles.toggleRow}>
          <div className={checkmkStyles.toggleCopy}>
            <span className={checkmkStyles.toggleTitle}>{copy.syncSuspended}</span>
            <p className={checkmkStyles.toggleHint}>{copy.syncSuspendedHint}</p>
          </div>
          <label className={formStyles.switchWrap}>
            <input
              type="checkbox"
              className={formStyles.switchInput}
              checked={isSettingTrue(syncSuspended) || syncSuspended === true}
              onChange={(e) => onSyncSuspendedChange?.(e.target.checked)}
              disabled={saving || testing}
            />
            <span className={formStyles.switchTrack} aria-hidden>
              <span className={formStyles.switchThumb} />
            </span>
          </label>
        </div>

        <div className={checkmkStyles.toggleRow}>
          <div className={checkmkStyles.toggleCopy}>
            <span className={checkmkStyles.toggleTitle}>{copy.surveillanceSuspended}</span>
            <p className={checkmkStyles.toggleHint}>{copy.surveillanceSuspendedHint}</p>
          </div>
          <label className={formStyles.switchWrap}>
            <input
              type="checkbox"
              className={formStyles.switchInput}
              checked={isSettingTrue(surveillanceSuspended) || surveillanceSuspended === true}
              onChange={(e) => onSurveillanceSuspendedChange?.(e.target.checked)}
              disabled={saving || testing}
            />
            <span className={formStyles.switchTrack} aria-hidden>
              <span className={formStyles.switchThumb} />
            </span>
          </label>
        </div>
      </div>
    </>
  );

  const handleRunFleetSync = async () => {
    setLogsRunning(true);
    try {
      const result = await triggerCheckmkFleetSync({ force: false, wait: true });
      if (result?.skipped) {
        showSuccess(copy.logsRunSkipped || result.reason || "Sync skipped");
      } else {
        showSuccess(copy.logsRunSuccess || "Fleet sync completed");
      }
      await loadSyncLogs();
    } catch (err) {
      showError(err.message || copy.logsRunError);
    } finally {
      setLogsRunning(false);
    }
  };

  const lg = lot1Copy.logs || {};

  const renderRunDetail = (run) => {
    const d = run.details || {};
    const failures = Array.isArray(d.failures) ? d.failures : [];
    const duration = formatDuration(run.startedAt, run.finishedAt, lg);
    return (
      <div className={checkmkStyles.logDetail}>
        <dl className={lot1Styles.detailGrid}>
          <dt>{lg.started}</dt>
          <dd>{formatSyncRunTime(run.startedAt, locale)}</dd>
          <dt>{lg.finished}</dt>
          <dd>
            {run.finishedAt ? formatSyncRunTime(run.finishedAt, locale) : lg.running}
            {duration ? ` (${duration})` : ""}
          </dd>
          <dt>{lg.trigger}</dt>
          <dd>{copy.logsTrigger?.[run.trigger] || run.trigger}</dd>
          {d.syncMode ? (
            <>
              <dt>{lg.mode}</dt>
              <dd>{d.syncMode}</dd>
            </>
          ) : null}
          <dt>{lg.hosts}</dt>
          <dd>{run.targetsTotal}</dd>
          <dt>{lg.synced}</dt>
          <dd>{run.synced}</dd>
          <dt>{lg.skipped}</dt>
          <dd>{run.skipped}</dd>
          <dt>{lg.failed}</dt>
          <dd>{run.failed}</dd>
          <dt>{lg.alerts}</dt>
          <dd>{lg.alertsValue?.(run.alertsCreated || 0, run.alertsResolved || 0)}</dd>
          {d.syncIntervalMinutes ? (
            <>
              <dt>{lg.interval}</dt>
              <dd>{lg.intervalValue?.(d.syncIntervalMinutes)}</dd>
            </>
          ) : null}
        </dl>
        {d.surveillanceSuspended ? (
          <p className={lot1Styles.muted}>{lg.surveillanceSuspended}</p>
        ) : null}
        {run.failed > 0 ? (
          <>
            <h5 className={checkmkStyles.logDetailTitle}>
              {lg.failuresTitle}
              {failures.length < run.failed ? (
                <span className={lot1Styles.muted}>
                  {" "}
                  · {lg.failuresCapped?.(failures.length, run.failed)}
                </span>
              ) : null}
            </h5>
            <ul className={checkmkStyles.failureList}>
              {failures.map((f, index) => {
                const cause = f.code ? lg.failureCauses?.[f.code] : null;
                return (
                  <li key={`${f.equipmentId || f.hostName}-${index}`}>
                    <strong>{f.hostName || "?"}</strong>
                    {f.family ? <span className={lot1Styles.muted}> · {f.family}</span> : null}
                    {cause ? (
                      <span className={checkmkStyles.failureCause}>
                        <span className={checkmkStyles.failureCauseLabel}>{cause.label}</span>
                        {cause.fix}
                      </span>
                    ) : null}
                    <code>{f.error || "—"}</code>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className={lot1Styles.muted}>{lg.noFailure}</p>
        )}
      </div>
    );
  };

  const renderSyncRuns = () => (
    <>
      <div className={checkmkStyles.logsToolbar}>
        <button
          type="button"
          className={formStyles.ghostBtn}
          onClick={loadSyncLogs}
          disabled={logsLoading || logsRunning || saving || testing}
        >
          <Icon
            icon={logsLoading ? "mdi:loading" : "mdi:refresh"}
            className={logsLoading ? formStyles.spinning : ""}
            aria-hidden
          />
          {copy.logsRefresh}
        </button>
        <button
          type="button"
          className={formStyles.primaryBtn}
          onClick={handleRunFleetSync}
          disabled={logsLoading || logsRunning || saving || testing}
        >
          <Icon
            icon={logsRunning ? "mdi:loading" : "mdi:sync"}
            className={logsRunning ? formStyles.spinning : ""}
            aria-hidden
          />
          {logsRunning ? copy.logsRunning : copy.logsRunNow}
        </button>
      </div>
      {logsLoading && !syncLogs.length ? (
        <p className={formStyles.sectionDesc}>{copy.logsLoading}</p>
      ) : !syncLogs.length ? (
        <p className={formStyles.sectionDesc}>{copy.logsEmpty}</p>
      ) : (
        <ul className={checkmkStyles.logsList}>
          {syncLogs.map((run) => {
            const isOpen = openRunId === run.id;
            return (
              <li
                key={run.id}
                className={`${checkmkStyles.logCard} ${isOpen ? checkmkStyles.logCardOpen : ""}`}
              >
                <button
                  type="button"
                  className={checkmkStyles.logCardButton}
                  onClick={() => setOpenRunId(isOpen ? null : run.id)}
                  aria-expanded={isOpen}
                >
                  <span className={checkmkStyles.logCardTop}>
                    <span
                      className={`${checkmkStyles.logStatus} ${syncRunStatusClass(run.status)}`}
                    >
                      {copy.logsStatus?.[run.status] || run.status}
                    </span>
                    <span className={checkmkStyles.logTrigger}>
                      {copy.logsTrigger?.[run.trigger] || run.trigger}
                    </span>
                    <time className={checkmkStyles.logTime} dateTime={run.startedAt || undefined}>
                      {formatSyncRunTime(run.startedAt, locale)}
                    </time>
                    <Icon
                      icon={isOpen ? "mdi:chevron-up" : "mdi:chevron-down"}
                      className={checkmkStyles.logChevron}
                      aria-hidden
                    />
                  </span>
                  <span className={checkmkStyles.logMeta}>
                    <span>
                      {copy.formatLogCounts?.(run) ||
                        `✓ ${run.synced} · ⏭ ${run.skipped} · ✕ ${run.failed}`}
                    </span>
                    <span>
                      {copy.formatLogAlerts?.(run) ||
                        `alerts +${run.alertsCreated}/-${run.alertsResolved}`}
                    </span>
                  </span>
                </button>
                {isOpen ? renderRunDetail(run) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  const renderLogs = () => (
    <>
      <div className={`${formStyles.sectionHead} ${checkmkStyles.sectionHead}`}>
        <h3 className={checkmkStyles.sectionTitle}>{copy.logsTitle}</h3>
        <p className={checkmkStyles.sectionSubtitle}>{copy.logsDesc}</p>
      </div>
      <div className={checkmkStyles.logsTabs} role="tablist">
        <UiKitSlidingIndicator variant="none" className={checkmkStyles.logsTabIndicator} />
        {[
          { id: "syncs", icon: "mdi:sync", label: lg.tabSyncs },
          { id: "webhook", icon: "mdi:webhook", label: lg.tabWebhook },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={logsView === tab.id}
            className={`${checkmkStyles.logsTab} ${logsView === tab.id ? checkmkStyles.logsTabActive : ""}`}
            onClick={() => setLogsView(tab.id)}
          >
            <Icon icon={tab.icon} aria-hidden />
            {tab.label}
          </button>
        ))}
      </div>
      {logsView === "webhook" ? <CheckmkWebhookCalls copy={lot1Copy} /> : renderSyncRuns()}
    </>
  );

  if (!open) return null;

  return createPortal(
    <>
      <div
        className={formStyles.overlay}
        onClick={saving || testing ? undefined : onClose}
        role="presentation"
      >
        <div
          className={formStyles.shell}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkmk-integration-modal-title"
        >
          <div className={checkmkStyles.accentBarCheckmk} aria-hidden />
          <header className={formStyles.header}>
            <div className={formStyles.headerMain}>
              <div
                className={`${formStyles.headerIconWrap} ${checkmkStyles.headerIconCheckmk}`}
                aria-hidden
              >
                <Icon icon="simple-icons:checkmk" />
              </div>
              <div className={formStyles.headerText}>
                <p className={formStyles.eyebrow}>{copy.eyebrow}</p>
                <h2 className={formStyles.title} id="checkmk-integration-modal-title">
                  {copy.title}
                </h2>
                <p className={formStyles.subtitle}>{copy.subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              className={formStyles.closeBtn}
              onClick={onClose}
              disabled={saving || testing}
              aria-label={copy.closeAria}
            >
              <CloseIcon />
            </button>
          </header>

          <div className={formStyles.body}>
            <nav className={formStyles.nav} aria-label={copy.configNavAria}>
              <UiKitSlidingIndicator variant="none" className={formStyles.navIndicator} />
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`${formStyles.navItem} ${activeSection === section.id ? formStyles.navItemActive : ""}`}
                  onClick={() => setActiveSection(section.id)}
                  aria-current={activeSection === section.id ? "step" : undefined}
                >
                  <Icon icon={section.icon} className={formStyles.navItemIcon} aria-hidden />
                  <span className={formStyles.navItemText}>
                    <span className={formStyles.navItemLabel}>{section.label}</span>
                    <span className={formStyles.navItemHint}>{section.description}</span>
                  </span>
                </button>
              ))}
            </nav>
            <div className={formStyles.content}>
              {/*
                Monté même caché : l'état du webhook décide du conseil d'intervalle.
                Une <section> et non une <div> : affichée, c'est le seul enfant du panneau, et
                la règle partagée « .content > div:only-child » (overflow: hidden) la coupait
                sans défilement, « Mise en place dans Checkmk » restait illisible.
              */}
              <section hidden={activeSection !== "realtime"}>
                <CheckmkRealtimeSection copy={lot1Copy} onEnabledChange={handleWebhookEnabled} />
              </section>
              {activeSection === "realtime" ? null : activeSection === "sync" ? (
                renderMonitoring()
              ) : activeSection === "logs" ? (
                renderLogs()
              ) : activeSection === "mapping" ? (
                <CheckmkMappingAssistant copy={lot1Copy} disabled={saving} />
              ) : (
                renderConnection()
              )}
            </div>
          </div>

          <footer className={formStyles.footer}>
            <span className={formStyles.footerHint}>
              {enabled ? copy.footerActive : copy.footerInactive}
            </span>
            <div className={formStyles.footerActions}>
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={handleTest}
                disabled={saving || testing}
              >
                <Icon
                  icon={testing ? "mdi:loading" : "mdi:connection"}
                  className={testing ? formStyles.spinning : ""}
                  aria-hidden
                />
                {testing ? copy.testing : copy.testConnection}
              </button>
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={onClose}
                disabled={saving || testing}
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                className={formStyles.primaryBtn}
                onClick={onSave}
                disabled={saving || testing}
              >
                {saving ? copy.saving : copy.save}
              </button>
            </div>
          </footer>
        </div>
      </div>
      {showTestModal ? (
        <CheckmkTestResultModal
          result={testResult}
          error={testError}
          onClose={() => setShowTestModal(false)}
          copy={copy}
        />
      ) : null}
    </>,
    document.getElementById("modal-root") || document.body,
  );
}
