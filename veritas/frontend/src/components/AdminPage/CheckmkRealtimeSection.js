import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import {
  checkmkWebhookUrl,
  fetchCheckmkWebhookSettings,
  rotateCheckmkWebhookSecret,
  saveCheckmkWebhookSettings,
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

export default function CheckmkRealtimeSection({ copy }) {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [freshSecret, setFreshSecret] = useState(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const url = checkmkWebhookUrl();

  useEffect(() => {
    let alive = true;
    fetchCheckmkWebhookSettings()
      .then((data) => alive && setSettings(data))
      .catch(() => alive && showError(copy.loadError));
    return () => {
      alive = false;
    };
  }, [copy.loadError]);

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
