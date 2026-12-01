import { Icon } from "@iconify/react";
import { interpolate } from "../../i18n/translate";
import styles from "./RmmAgentUpdateTracker.module.css";

/** Index of the step being worked on, from the update state (see getAgentUpdateState). */
export function trackerStepIndex(info) {
  if (!info) return -1;
  if (info.state === "queued") return 0;
  if (info.state === "updated") return 5;
  if (info.state !== "installing") return -1;
  switch (info.stage) {
    case "downloading":
    case "verifying":
      return 2;
    case "installing":
      return 3;
    case "restarting":
      return 4;
    default:
      return 1;
  }
}

function relative(iso, locale, now) {
  const ms = Date.parse(iso || "");
  if (!Number.isFinite(ms)) return "";
  // Never in the future: the page clock ticks every few seconds behind the server stamps.
  const seconds = Math.min(0, Math.round((ms - now) / 1000));
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(seconds, "second");
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), "hour");
  return rtf.format(Math.round(seconds / 86400), "day");
}

function statusLine(info, t, locale, now) {
  if (info.state === "queued") return info.waitingOffline ? t.queuedOffline : t.queued;
  if (info.state === "updated") {
    return interpolate(t.updated, {
      version: info.target || "?",
      time: relative(info.at, locale, now),
    });
  }
  if (info.state === "failed") return interpolate(t.failed, { error: info.error || "?" });
  if (info.stalled) {
    return interpolate(t.stalled, {
      time: relative(info.stageAt || info.deliveredAt, locale, now),
    });
  }
  switch (info.stage) {
    case "downloading":
      return interpolate(t.downloading, { percent: info.percent ?? 0 });
    case "verifying":
      return t.verifying;
    case "installing":
      return t.installing;
    case "restarting":
      return t.restarting;
    default:
      return t.receivedOld;
  }
}

/**
 * Live follow-up of a remote agent update on the equipment page.
 * @param {{ info: object, copy: { tracker: object }, locale: string, now: number,
 *   busy?: boolean, onCancel?: () => void, onRetry?: () => void, onDismiss?: () => void }} props
 */
export default function RmmAgentUpdateTracker({
  info,
  copy,
  locale,
  now,
  busy,
  onCancel,
  onRetry,
  onDismiss,
}) {
  if (!info || !["queued", "installing", "updated", "failed"].includes(info.state)) return null;
  const t = copy.tracker;
  const failed = info.state === "failed";
  const done = info.state === "updated";
  const active = trackerStepIndex(info);
  const steps = [t.requested, t.received, t.download, t.install, t.restart, t.done];
  const tone = failed ? "danger" : done ? "success" : info.stalled ? "warn" : "info";
  const versions =
    info.from && info.target && info.from !== info.target
      ? interpolate(t.versions, { from: info.from, to: info.target })
      : null;

  return (
    <section className={styles.tracker} data-tone={tone} aria-live="polite">
      <div className={styles.head}>
        <Icon
          icon={
            failed
              ? "mdi:alert-circle-outline"
              : done
                ? "mdi:check-circle-outline"
                : "mdi:progress-download"
          }
          className={`${styles.headIcon} ${!failed && !done && !info.stalled ? styles.pulse : ""}`}
          aria-hidden
        />
        <div className={styles.headText}>
          <p className={styles.title}>
            {t.title}
            {versions ? <span className={styles.versions}>{versions}</span> : null}
          </p>
          <p className={styles.status}>{statusLine(info, t, locale, now)}</p>
        </div>
        <div className={styles.actions}>
          {(info.state === "queued" || info.state === "installing") && onCancel ? (
            <button type="button" className={styles.btn} disabled={busy} onClick={onCancel}>
              <Icon icon="mdi:close" aria-hidden /> {t.cancel}
            </button>
          ) : null}
          {failed && onRetry ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              disabled={busy}
              onClick={onRetry}
            >
              <Icon icon="mdi:restart" aria-hidden /> {t.retry}
            </button>
          ) : null}
          {(failed || done) && onDismiss ? (
            <button type="button" className={styles.btn} onClick={onDismiss}>
              {t.dismiss}
            </button>
          ) : null}
        </div>
      </div>

      {!failed ? (
        <ol className={styles.steps}>
          {steps.map((label, index) => {
            const state = index < active || done ? "done" : index === active ? "current" : "todo";
            const showPercent = index === 2 && state === "current" && info.stage === "downloading";
            return (
              <li key={label} className={styles.step} data-state={state}>
                <span className={styles.bar}>
                  {showPercent ? (
                    <span
                      className={styles.barFill}
                      style={{ width: `${Math.max(4, info.percent ?? 0)}%` }}
                    />
                  ) : null}
                </span>
                <span className={styles.stepLabel}>
                  {label}
                  {showPercent && info.percent != null ? ` ${info.percent} %` : ""}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
