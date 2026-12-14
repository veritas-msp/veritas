import { Fragment, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { fetchCheckmkWebhookSettings } from "../../../api/supervision/checkmkAssistant";
import formStyles from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import styles from "./CheckmkLot1.module.css";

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
  return date.toDateString() === new Date().toDateString()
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

/** Ce que Veritas a fait de l'appel : libellé court, ton, et explication. */
function callOutcome(call, wt, lg) {
  const c = wt.calls || {};
  const why = lg.why || {};
  if (call.status === "rejected") {
    const disabled = call.rejected === "disabled";
    return {
      tone: "ko",
      label: disabled ? c.rejectedDisabled : c.rejectedSecret,
      why: disabled ? why.rejectedDisabled : why.rejectedSecret,
    };
  }
  if (call.status === "ignored") return { tone: "warn", label: c.ignored, why: why.ignored };
  if (call.status === "failed") return { tone: "ko", label: c.failed, why: why.failed };
  if (call.status === "pending") return { tone: "muted", label: c.pending };
  if (call.created > 0) return { tone: "ok", label: c.created?.(call.created), why: why.created };
  if (call.created === 0) return { tone: "muted", label: c.noNewAlert, why: why.noNewAlert };
  return { tone: "ok", label: c.processed };
}

/** Durée entre deux dates, en clair (« 3 s », « 1 min 12 s »). */
export function formatDuration(from, to, lg) {
  if (!from || !to) return null;
  const total = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
  if (!Number.isFinite(total)) return null;
  return total < 60 ? lg.seconds?.(total) : lg.minutes?.(Math.floor(total / 60), total % 60);
}

/** Les derniers appels du webhook ; un clic sur une ligne en montre le détail. */
export default function CheckmkWebhookCalls({ copy }) {
  const wt = copy.webhookTest || {};
  const c = wt.calls || {};
  const lg = copy.logs || {};
  const [calls, setCalls] = useState(null);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchCheckmkWebhookSettings();
      setCalls(Array.isArray(data?.recent) ? data.recent : []);
    } catch {
      setCalls((prev) => prev || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15000);
    return () => clearInterval(timer);
  }, [load]);

  if (calls == null) {
    return (
      <p className={styles.muted}>
        <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden /> {lg.running}
      </p>
    );
  }
  if (!calls.length) {
    return (
      <p className={styles.muted}>
        {c.empty}
        {c.emptyHint ? ` ${c.emptyHint}` : ""}
      </p>
    );
  }

  return (
    <div className={styles.calls}>
      <p className={styles.muted}>
        {c.hint}
        {loading ? <Icon icon="mdi:loading" className={formStyles.spinning} aria-hidden /> : null}
      </p>
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.callsTable}`}>
          <thead>
            <tr>
              <th>{c.received}</th>
              <th>{c.host}</th>
              <th>{c.service}</th>
              <th>{c.result}</th>
              <th aria-hidden />
            </tr>
          </thead>
          <tbody>
            {calls.map((call) => {
              const outcome = callOutcome(call, wt, lg);
              const state = String(call.state || "").toUpperCase();
              const tone = STATE_TONE[state];
              const open = openId === call.id;
              const kind =
                String(call.what || "").toUpperCase() === "HOST" || !call.service
                  ? lg.kindHost
                  : lg.kindService;
              return (
                <Fragment key={call.id}>
                  <tr
                    className={open ? styles.callRowOpen : ""}
                    onClick={() => setOpenId(open ? null : call.id)}
                    aria-expanded={open}
                  >
                    <td className={styles.callWhen} title={formatWhen(call.receivedAt)}>
                      {formatTime(call.receivedAt)}
                    </td>
                    <td>
                      <strong>{call.host || "?"}</strong>
                    </td>
                    <td>
                      {call.service || c.hostState}
                      {state ? (
                        <span
                          className={`${styles.callState} ${tone ? styles[`tone_${tone}`] : ""}`}
                        >
                          {state}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <span className={`${styles.callOutcome} ${styles[`tone_${outcome.tone}`]}`}>
                        {outcome.label}
                      </span>
                    </td>
                    <td className={styles.callChevron}>
                      <Icon icon={open ? "mdi:chevron-up" : "mdi:chevron-down"} aria-hidden />
                    </td>
                  </tr>
                  {open ? (
                    <tr className={styles.callDetailRow}>
                      <td colSpan={5}>
                        {outcome.why ? (
                          <p className={`${styles.callWhy} ${styles[`tone_${outcome.tone}`]}`}>
                            {outcome.why}
                          </p>
                        ) : null}
                        <dl className={styles.detailGrid}>
                          <dt>{lg.received}</dt>
                          <dd>{formatWhen(call.receivedAt)}</dd>
                          {call.processedAt && call.status !== "rejected" ? (
                            <>
                              <dt>{lg.processedAt}</dt>
                              <dd>
                                {formatWhen(call.processedAt)}
                                {formatDuration(call.receivedAt, call.processedAt, lg)
                                  ? ` (${formatDuration(call.receivedAt, call.processedAt, lg)})`
                                  : ""}
                              </dd>
                            </>
                          ) : null}
                          <dt>{lg.host}</dt>
                          <dd>{call.host || "?"}</dd>
                          <dt>{lg.kind}</dt>
                          <dd>{kind}</dd>
                          {call.service ? (
                            <>
                              <dt>{lg.service}</dt>
                              <dd>{call.service}</dd>
                            </>
                          ) : null}
                          <dt>{lg.state}</dt>
                          <dd>{state || "—"}</dd>
                          {call.equipments != null ? (
                            <>
                              <dt>{lg.equipments}</dt>
                              <dd>{call.equipments}</dd>
                            </>
                          ) : null}
                          {call.created != null ? (
                            <>
                              <dt>{lg.created}</dt>
                              <dd>{call.created}</dd>
                            </>
                          ) : null}
                        </dl>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
