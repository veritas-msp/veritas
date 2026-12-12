import { Icon } from "@iconify/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
  addSupervisionInterventionEntry,
  fetchSupervisionIntervention,
  updateSupervisionIntervention,
} from "../../api/supervisionAlerts";
import { interpolate } from "../../i18n/translate";
import { initials } from "./supervisionAlertActions";
import styles from "./SupervisionIntervention.module.css";

function formatDate(value, localeTag) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeTag || undefined, { dateStyle: "short", timeStyle: "short" });
}

export function formatMinutes(total) {
  const m = Math.max(0, Math.round(Number(total) || 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest}` : `${h} h`;
}

export function alertLifecycle(alert) {
  if (!alert) return "active";
  if (alert.status === "closed") return "resolved";
  if (alert.recoveringSince) return "recovering";
  return "active";
}

/**
 * Suivi d'une alerte : intervenant, état, notes et actions (avec le temps passé), journal.
 * Affiché dans la fenêtre « Suivi » et dans l'historique.
 */
export default function SupervisionInterventionSection({
  interventionId,
  copy,
  localeTag,
  currentUserId,
  refreshKey = 0,
  /** Curseur dans la note dès l'ouverture (fenêtre « Suivi »). */
  autoFocusNote = false,
  onChanged,
}) {
  const w = copy.intervention || {};
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [minutes, setMinutes] = useState("");
  const [waitOpen, setWaitOpen] = useState(false);
  const [waitReason, setWaitReason] = useState("");
  const loadedFor = useRef(null);
  const noteRef = useRef(null);
  const focusedRef = useRef(false);

  const load = useCallback(
    async (signal) => {
      if (!interventionId) return;
      try {
        const data = await fetchSupervisionIntervention(interventionId, { signal });
        if (signal?.aborted) return;
        loadedFor.current = interventionId;
        setDetail(data);
        setError(null);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setError(err?.message || "Error");
      }
    },
    [interventionId],
  );

  useEffect(() => {
    if (loadedFor.current !== interventionId) setDetail(null);
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, interventionId, refreshKey]);

  useEffect(() => {
    if (!autoFocusNote || !detail || focusedRef.current) return;
    focusedRef.current = true;
    requestAnimationFrame(() => noteRef.current?.focus());
  }, [autoFocusNote, detail]);

  const run = async (fn, successMsg) => {
    setBusy(true);
    try {
      const result = await fn();
      if (successMsg) toast.success(successMsg);
      await load();
      onChanged?.(result);
      return result;
    } catch (err) {
      toast.error(err?.message || copy.toasts?.error);
      return null;
    } finally {
      setBusy(false);
    }
  };

  if (!interventionId) return null;
  if (!detail) {
    return (
      <section className={styles.section}>
        <p className={styles.muted}>
          {error ? interpolate(w.loadError || "{error}", { error }) : w.loading}
        </p>
      </section>
    );
  }

  const { intervention, alerts = [], entries = [] } = detail;
  const status = intervention.status;
  const isMine =
    intervention.assigneeUserId != null &&
    String(intervention.assigneeUserId) === String(currentUserId || "");
  const activeAlerts = alerts.filter((a) => a.status !== "closed").length;

  const addEntry = async (e) => {
    e.preventDefault();
    const mins = minutes === "" ? null : Number(minutes);
    if (!note.trim() && !(mins > 0)) return;
    const ok = await run(
      () =>
        addSupervisionInterventionEntry(intervention.id, {
          body: note.trim(),
          minutes: mins,
          kind: mins > 0 ? "action" : "note",
        }),
      copy.toasts?.entryAdded,
    );
    if (ok) {
      setNote("");
      setMinutes("");
    }
  };

  const patch = (body) => run(() => updateSupervisionIntervention(intervention.id, body));

  return (
    <>
      <section className={`${styles.section} ${styles.interventionCard}`}>
        <div className={styles.interventionHead}>
          <p className={styles.interventionMeta}>
            {intervention.assigneeName ? (
              <span className={styles.owner}>
                <span className={styles.avatar} aria-hidden>
                  {initials(intervention.assigneeName)}
                </span>
                {intervention.assigneeName}
              </span>
            ) : (
              <span>{w.noAssignee}</span>
            )}
            {intervention.minutesSpent > 0 ? (
              <span>
                <Icon icon="mdi:clock-outline" aria-hidden />
                {formatMinutes(intervention.minutesSpent)}
              </span>
            ) : null}
          </p>
          <span className={`${styles.statusPill} ${styles[`status_${status}`] || ""}`}>
            {w.status?.[status] || status}
          </span>
        </div>
        {status === "waiting" && intervention.waitingReason ? (
          <p className={styles.waitingReason}>
            <Icon icon="mdi:timer-sand" aria-hidden />
            {intervention.waitingReason}
          </p>
        ) : null}
        {waitOpen ? (
          <form
            className={styles.inlineForm}
            onSubmit={async (e) => {
              e.preventDefault();
              await patch({ status: "waiting", waitingReason: waitReason.trim() || null });
              setWaitOpen(false);
              setWaitReason("");
            }}
          >
            <input
              type="text"
              value={waitReason}
              placeholder={w.waitPlaceholder}
              onChange={(e) => setWaitReason(e.target.value)}
              autoFocus
            />
            <button type="submit" className={styles.btnPrimary} disabled={busy}>
              {w.waitConfirm}
            </button>
            <button type="button" className={styles.btnGhost} onClick={() => setWaitOpen(false)}>
              {w.cancel}
            </button>
          </form>
        ) : (
          <div className={styles.buttonRow}>
            {!isMine && status !== "closed" ? (
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                onClick={() => patch({ assignToMe: true })}
              >
                <Icon icon="mdi:account-arrow-left-outline" aria-hidden />
                {w.takeOver}
              </button>
            ) : null}
            {status === "open" ? (
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                title={w.waitHint}
                onClick={() => setWaitOpen(true)}
              >
                <Icon icon="mdi:pause-circle-outline" aria-hidden />
                {w.wait}
              </button>
            ) : null}
            {status === "waiting" ? (
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                onClick={() => patch({ status: "open" })}
              >
                <Icon icon="mdi:play-circle-outline" aria-hidden />
                {w.resume}
              </button>
            ) : null}
            {status === "closed" ? (
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                onClick={() => patch({ status: "open" })}
              >
                <Icon icon="mdi:restore" aria-hidden />
                {w.reopen}
              </button>
            ) : activeAlerts === 0 ? (
              <button
                type="button"
                className={styles.btnGhost}
                disabled={busy}
                onClick={() => patch({ status: "closed" })}
              >
                <Icon icon="mdi:check-circle-outline" aria-hidden />
                {w.close}
              </button>
            ) : null}
          </div>
        )}
        {alerts.length > 1 || alerts.some((a) => a.status === "closed") ? (
          <>
            <h4 className={styles.subTitle}>{w.alerts}</h4>
            <ul className={styles.alertList}>
              {alerts.map((alert) => {
                const life = alertLifecycle(alert);
                return (
                  <li key={alert.id}>
                    <span className={`${styles.lifeDot} ${styles[`life_${life}`]}`} aria-hidden />
                    <span className={styles.alertTitle}>{alert.title}</span>
                    <span className={styles.lifeLabel}>{copy.alertState?.[life]}</span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </section>

      {status !== "closed" ? (
        <section className={styles.section}>
          <h3>{w.noteTitle || w.journal}</h3>
          <form className={styles.entryForm} onSubmit={addEntry}>
            <textarea
              ref={noteRef}
              rows={3}
              value={note}
              placeholder={w.notePlaceholder}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addEntry(e);
              }}
            />
            <div className={styles.entryControls}>
              <label className={styles.minutes} title={w.minutesLabel}>
                <Icon icon="mdi:clock-outline" aria-hidden />
                <input
                  type="number"
                  min="0"
                  step="5"
                  value={minutes}
                  placeholder="0"
                  aria-label={w.minutesLabel}
                  onChange={(e) => setMinutes(e.target.value)}
                />
                <span>{w.minutes}</span>
              </label>
              <button
                type="submit"
                className={styles.btnPrimary}
                disabled={busy || (!note.trim() && !(Number(minutes) > 0))}
              >
                {w.add}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className={styles.section}>
        <h3>{w.journal}</h3>
        {entries.length ? (
          <ol className={styles.timeline}>
            {[...entries].reverse().map((entry) => (
              <li
                key={entry.id}
                className={`${styles.entry} ${entry.kind === "system" ? styles.entrySystem : ""}`}
              >
                <span className={styles.entryDot} aria-hidden>
                  <Icon
                    icon={
                      entry.kind === "system"
                        ? "mdi:robot-outline"
                        : entry.kind === "action"
                          ? "mdi:wrench-outline"
                          : "mdi:note-text-outline"
                    }
                  />
                </span>
                <div className={styles.entryBody}>
                  {entry.body ? <p>{entry.body}</p> : null}
                  <span className={styles.entryMeta}>
                    {[
                      entry.authorName,
                      formatDate(entry.createdAt, localeTag),
                      entry.minutes ? formatMinutes(entry.minutes) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>{w.journalEmpty}</p>
        )}
      </section>
    </>
  );
}
