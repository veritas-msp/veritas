import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import {
  checkmkWebhookUrl,
  fetchCheckmkWebhookSettings,
  rotateCheckmkWebhookSecret,
  saveCheckmkWebhookSettings,
  testCheckmkWebhook,
} from "../../api/checkmkAssistant";
import { showError, showSuccess } from "../../utils/toast";
import { CHECKMK_NOTIFY_SCRIPT } from "./checkmkLot1I18n";
import formStyles from "../EnterprisesPage/EnterpriseFormModal.module.css";
import checkmkStyles from "./CheckmkIntegrationModal.module.css";
import styles from "./CheckmkLot1.module.css";

function CopyButton({ value, copy }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={formStyles.ghostBtn}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard refused: the value stays selectable */
        }
      }}
    >
      <Icon icon={done ? "mdi:check" : "mdi:content-copy"} aria-hidden />
      {done ? copy.copied : copy.copy}
    </button>
  );
}

function formatWhen(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { timeStyle: "medium" })
    : date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

const STATE_TONE = {
  CRITICAL: "ko",
  CRIT: "ko",
  DOWN: "ko",
  UNREACHABLE: "ko",
  WARNING: "warn",
  WARN: "warn",
  UNKNOWN: "warn",
  OK: "ok",
  UP: "ok",
};

/** Ce que Veritas a fait de l'appel, en clair. */
function callOutcome(call, wt) {
  const calls = wt.calls || {};
  if (call.status === "rejected") {
    return {
      tone: "ko",
      label: call.rejected === "disabled" ? calls.rejectedDisabled : calls.rejectedSecret,
    };
  }
  if (call.status === "ignored") return { tone: "warn", label: calls.ignored };
  if (call.status === "failed") return { tone: "ko", label: calls.failed };
  if (call.status === "pending") return { tone: "muted", label: calls.pending };
  if (call.created > 0) return { tone: "ok", label: calls.created?.(call.created) };
  if (call.created === 0) return { tone: "muted", label: calls.noNewAlert };
  return { tone: "ok", label: calls.processed };
}

function WebhookCalls({ calls = [], wt }) {
  const c = wt.calls || {};
  if (!calls.length) return null;
  return (
    <div className={styles.calls}>
      <h4 className={styles.setupTitle}>{c.title}</h4>
      <p className={styles.muted}>{c.hint}</p>
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.callsTable}`}>
          <thead>
            <tr>
              <th>{c.received}</th>
              <th>{c.host}</th>
              <th>{c.service}</th>
              <th>{c.result}</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((call) => {
              const outcome = callOutcome(call, wt);
              const state = String(call.state || "").toUpperCase();
              const tone = STATE_TONE[state];
              const seconds =
                call.processedAt && call.receivedAt
                  ? Math.max(
                      0,
                      Math.round((new Date(call.processedAt) - new Date(call.receivedAt)) / 1000),
                    )
                  : null;
              return (
                <tr key={call.id}>
                  <td className={styles.callWhen} title={formatWhen(call.receivedAt)}>
                    {formatTime(call.receivedAt)}
                  </td>
                  <td>
                    <strong>{call.host || "?"}</strong>
                  </td>
                  <td>
                    {call.service || (call.what === "HOST" ? c.hostState : "—")}
                    {state ? (
                      <span className={`${styles.callState} ${tone ? styles[`tone_${tone}`] : ""}`}>
                        {state}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <span className={`${styles.callOutcome} ${styles[`tone_${outcome.tone}`]}`}>
                      {outcome.label}
                    </span>
                    {seconds != null && call.status !== "rejected" ? (
                      <span className={styles.sub}>{c.took?.(seconds)}</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CheckmkRealtimeSection({ copy, onEnabledChange }) {
  const onEnabledRef = useRef(onEnabledChange);
  onEnabledRef.current = onEnabledChange;
  const [settings, setSettings] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [freshSecret, setFreshSecret] = useState(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const url = checkmkWebhookUrl();

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchCheckmkWebhookSettings()
        .then((data) => {
          if (!alive) return;
          setSettings(data);
          onEnabledRef.current?.(Boolean(data?.enabled), { initial: true });
        })
        .catch(() => alive && showError(copy.loadError));
    load();
    // « Dernier appel reçu » se met à jour pendant qu'on teste depuis Checkmk.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchCheckmkWebhookSettings()
          .then((data) => alive && setSettings(data))
          .catch(() => {});
      }
    }, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [copy.loadError]);

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testCheckmkWebhook());
    } catch (err) {
      setTestResult({ ok: false, reason: err.message });
    } finally {
      setTesting(false);
    }
  };
  const wt = copy.webhookTest || {};
  const testMessage = !testResult
    ? null
    : testResult.ok
      ? wt.ok?.(testResult.ms)
      : testResult.reason === "disabled"
        ? wt.disabled
        : testResult.reason === "no_secret"
          ? wt.noSecret
          : wt.failed?.(testResult.reason || testResult.status);

  const save = async (patch) => {
    setBusy(true);
    try {
      const next = await saveCheckmkWebhookSettings({
        enabled: settings?.enabled,
        triggerSync: settings?.triggerSync,
        ...patch,
      });
      setSettings(next);
      if (next.secret) setFreshSecret(next.secret);
      if ("enabled" in patch) onEnabledRef.current?.(Boolean(next.enabled), { initial: false });
      showSuccess(copy.saved);
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    setConfirmRotate(false);
    setBusy(true);
    try {
      const next = await rotateCheckmkWebhookSecret();
      setSettings(next);
      setFreshSecret(next.secret || null);
    } catch (err) {
      showError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key, title, hint) => (
    <div className={checkmkStyles.toggleRow}>
      <div className={checkmkStyles.toggleCopy}>
        <span className={checkmkStyles.toggleTitle}>{title}</span>
        <p className={checkmkStyles.toggleHint}>{hint}</p>
      </div>
      <label className={formStyles.switchWrap}>
        <input
          type="checkbox"
          className={formStyles.switchInput}
          checked={Boolean(settings?.[key])}
          onChange={(e) => save({ [key]: e.target.checked })}
          disabled={busy || !settings}
        />
        <span className={formStyles.switchTrack} aria-hidden>
          <span className={formStyles.switchThumb} />
        </span>
      </label>
    </div>
  );

  return (
    <>
      <div className={`${formStyles.sectionHead} ${checkmkStyles.sectionHead}`}>
        <h3 className={checkmkStyles.sectionTitle}>{copy.realtimeTitle}</h3>
        <p className={checkmkStyles.sectionSubtitle}>{copy.realtimeDesc}</p>
      </div>
      <div className={`${formStyles.fieldStack} ${checkmkStyles.monitoringStack}`}>
        {toggle("enabled", copy.enable, copy.enableHint)}
        {settings?.enabled ? toggle("triggerSync", copy.triggerSync, copy.triggerSyncHint) : null}

        <div className={styles.kv}>
          <span className={styles.kvLabel}>{copy.url}</span>
          <code className={styles.code}>{url}</code>
          <CopyButton value={url} copy={copy} />
        </div>

        <div className={styles.kv}>
          <span className={styles.kvLabel}>{copy.secret}</span>
          {freshSecret ? (
            <>
              <code className={styles.code}>{freshSecret}</code>
              <CopyButton value={freshSecret} copy={copy} />
            </>
          ) : (
            <span className={styles.muted}>
              {settings?.hasSecret ? copy.secretSet(settings.secretHint || "") : copy.secretNone}
            </span>
          )}
          {settings?.hasSecret ? (
            confirmRotate ? (
              <span className={styles.confirm}>
                <span className={styles.muted}>{copy.rotateConfirm}</span>
                <button
                  type="button"
                  className={formStyles.primaryBtn}
                  onClick={rotate}
                  disabled={busy}
                >
                  {copy.rotate}
                </button>
                <button
                  type="button"
                  className={formStyles.ghostBtn}
                  onClick={() => setConfirmRotate(false)}
                >
                  {copy.cancel}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className={formStyles.ghostBtn}
                onClick={() => setConfirmRotate(true)}
                disabled={busy}
              >
                <Icon icon="mdi:key-change" aria-hidden />
                {copy.rotate}
              </button>
            )
          ) : null}
        </div>
        {freshSecret ? (
          <p className={styles.notice}>
            <Icon icon="mdi:alert-outline" aria-hidden /> {copy.secretShownOnce}
          </p>
        ) : null}

        <div className={styles.setup}>
          <h4 className={styles.setupTitle}>{wt.title}</h4>
          <div className={styles.testRow}>
            <button
              type="button"
              className={formStyles.primaryBtn}
              onClick={runTest}
              disabled={testing || !settings}
            >
              <Icon
                icon={testing ? "mdi:loading" : "mdi:connection"}
                className={testing ? formStyles.spinning : ""}
                aria-hidden
              />
              {testing ? wt.testing : wt.button}
            </button>
            {testMessage ? (
              <span
                className={`${styles.testResult} ${testResult?.ok ? styles.testOk : styles.testKo}`}
                role="status"
              >
                <Icon icon={testResult?.ok ? "mdi:check-circle" : "mdi:alert-circle"} aria-hidden />
                {testMessage}
              </span>
            ) : null}
          </div>
          <div className={styles.kv}>
            <span className={styles.kvLabel}>{wt.lastTitle}</span>
            {settings?.lastReceivedAt ? (
              <span>
                {wt.last?.({
                  when: formatWhen(settings.lastReceivedAt),
                  host: settings.lastHost,
                  state: [settings.lastService, settings.lastState].filter(Boolean).join(" · "),
                })}
                {settings.lastStatus ? (
                  <span className={styles.muted}>
                    {" "}
                    ({wt.statuses?.[settings.lastStatus] || settings.lastStatus})
                  </span>
                ) : null}
              </span>
            ) : (
              <span className={styles.muted}>{wt.never}</span>
            )}
            <span className={styles.muted}>{wt.count?.(settings?.last24h || 0)}</span>
          </div>
          <p className={styles.muted}>{wt.fromCheckmk}</p>
          <WebhookCalls calls={settings?.recent} wt={wt} />
        </div>

        <div className={styles.setup}>
          <h4 className={styles.setupTitle}>{copy.setupTitle}</h4>
          <ol className={styles.steps}>
            {copy.setupSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className={styles.scriptHead}>
            <span className={styles.kvLabel}>veritas</span>
            <CopyButton value={CHECKMK_NOTIFY_SCRIPT} copy={copy} />
          </div>
          <pre className={styles.script}>{CHECKMK_NOTIFY_SCRIPT}</pre>
        </div>
      </div>
    </>
  );
}
