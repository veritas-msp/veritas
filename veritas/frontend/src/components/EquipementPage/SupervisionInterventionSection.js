import { Icon } from "@iconify/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
  addSupervisionInterventionEntry,
  fetchSupervisionIntervention,
  updateSupervisionFollowup,
  updateSupervisionIntervention,
} from "../../api/supervisionAlerts";
import { interpolate } from "../../i18n/translate";
import SupervisionFollowupForm, {
  FOLLOWUP_KIND_ICONS,
  FOLLOWUP_KINDS,
} from "./SupervisionFollowupForm";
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

/** Une suite dans une liste (panneau d'intervention). */
export function FollowupRow({ followup, copy, localeTag, busy, onDone, onReopen, onOpenTicket }) {
  const f = copy.followups || {};
  const open = followup.status === "open";
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(
        [followup.title, followup.description].filter(Boolean).join("\n\n"),
      );
      toast.success(f.copied);
    } catch {
      /* presse-papiers indisponible */
    }
  };
  return (
    <li className={`${styles.followup} ${open ? "" : styles.followupClosed}`}>
      <span className={`${styles.kindIcon} ${styles[`kind_${followup.kind}`] || ""}`} aria-hidden>
        <Icon icon={FOLLOWUP_KIND_ICONS[followup.kind] || "mdi:circle-small"} />
      </span>
      <div className={styles.followupBody}>
        <span className={styles.followupTitle}>{followup.title}</span>
        <span className={styles.followupMeta}>
          <span>{f.kinds?.[followup.kind]}</span>
          {open && followup.dueAt ? (
            <span className={followup.overdue ? styles.overdue : ""}>
              {followup.overdue
                ? f.overdue
                : interpolate(f.due || "{date}", {
                    date: formatDate(followup.dueAt, localeTag),
                  })}
            </span>
          ) : null}
          {!open ? <span>{f.status?.[followup.status]}</span> : null}
          {followup.linkedTicketId ? (
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => onOpenTicket?.(followup)}
            >
              {interpolate(f.openTicket || "#{number}", {
                number: followup.linkedTicketNumber || "—",
              })}
            </button>
          ) : null}
        </span>
      </div>
      <div className={styles.followupActions}>
        {followup.kind === "quote" && followup.description ? (
          <button type="button" className={styles.iconBtn} title={f.copy} onClick={copyText}>
            <Icon icon="mdi:content-copy" aria-hidden />
          </button>
        ) : null}
        {open ? (
          <button
            type="button"
            className={styles.doneBtn}
            disabled={busy}
            onClick={() => onDone?.(followup)}
            title={f.done}
          >
            <Icon icon="mdi:check" aria-hidden />
            {f.done}
          </button>
        ) : onReopen ? (
          <button
            type="button"
            className={styles.iconBtn}
            disabled={busy}
            title={f.reopen}
            onClick={() => onReopen(followup)}
          >
            <Icon icon="mdi:restore" aria-hidden />
          </button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Intervention d'une alerte dans le panneau de détail : état, intervenant, alertes,
 * journal (notes, actions, temps passé) et suites (avec les suggestions du playbook).
 */
export default function SupervisionInterventionSection({
  interventionId,
  copy,
  localeTag,
  currentUserId,
  refreshKey = 0,
  openFollowupForm = 0,
  /** Change à chaque « Noter » sur la ligne : curseur dans la note. */
  focusNote = 0,
  onCreateFollowup,
  onOpenTicket,
  onChanged,
}) {
  const w = copy.intervention || {};
  const f = copy.followups || {};
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [minutes, setMinutes] = useState("");
  const [waitOpen, setWaitOpen] = useState(false);
  const [waitReason, setWaitReason] = useState("");
  const [form, setForm] = useState(null);
  const loadedFor = useRef(null);
  const noteRef = useRef(null);
  const followupRef = useRef(null);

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

  // « Créer une suite… » depuis le menu de la ligne : le formulaire s'ouvre directement.
  useEffect(() => {
    if (!openFollowupForm) return;
    setForm(null);
    // Le panneau vient de s'ouvrir : on montre les choix de suite.
    requestAnimationFrame(() =>
      followupRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  }, [openFollowupForm]);

  useEffect(() => {
    if (!focusNote || !detail) return;
    requestAnimationFrame(() => {
      noteRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      noteRef.current?.focus();
    });
  }, [focusNote, detail]);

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

  const { intervention, alerts = [], entries = [], followups = [], suggestions = [] } = detail;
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

  const submitFollowup = async (payload) => {
    setBusy(true);
    try {
      await onCreateFollowup?.({ ...payload, interventionId: intervention.id }, detail);
      setForm(null);
      await load();
    } catch (err) {
      toast.error(err?.message || copy.toasts?.error);
    } finally {
      setBusy(false);
    }
  };

  const closeFollowup = (followup, nextStatus = "done") =>
    run(() => updateSupervisionFollowup(followup.id, { status: nextStatus }), f.closed);

  const startFollowup = (kind) => setForm({ kind, dueInHours: kind === "watch" ? 72 : 24 });

  return (
    <>
      <section className={`${styles.section} ${styles.interventionCard}`}>
        <div className={styles.interventionHead}>
          <h3 className={styles.interventionTitle}>
            {interpolate(w.title || "#{number}", { number: String(intervention.number ?? "") })}
          </h3>
          <span className={`${styles.statusPill} ${styles[`status_${status}`] || ""}`}>
            {w.status?.[status] || status}
          </span>
        </div>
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
        {status === "waiting" ? <p className={styles.hint}>{w.waitingHint}</p> : null}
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
              {f.cancel}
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

      <section className={styles.section} ref={followupRef}>
        <h3>{f.nextTitle || f.title}</h3>
        {form ? (
          <SupervisionFollowupForm
            key={form.playbookKey || form.kind}
            copy={copy}
            initial={form}
            busy={busy}
            onSubmit={submitFollowup}
            onCancel={() => setForm(null)}
          />
        ) : (
          <>
            {suggestions.length ? (
              <div className={styles.suggestions}>
                <span className={styles.suggestionsLabel}>{f.suggestions}</span>
                {suggestions.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={styles.suggestion}
                    title={s.description || s.title}
                    onClick={() =>
                      setForm({
                        kind: s.kind,
                        title: s.title,
                        description: s.description,
                        dueInHours: s.dueInHours,
                        playbookKey: s.key,
                        alertId: s.alertId,
                      })
                    }
                  >
                    <Icon icon={FOLLOWUP_KIND_ICONS[s.kind]} aria-hidden />
                    {s.title}
                  </button>
                ))}
              </div>
            ) : null}
            <div className={styles.kindGrid}>
              {FOLLOWUP_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={styles.kindTile}
                  title={f.kindHints?.[k]}
                  onClick={() => startFollowup(k)}
                >
                  <span className={`${styles.kindIcon} ${styles[`kind_${k}`] || ""}`} aria-hidden>
                    <Icon icon={FOLLOWUP_KIND_ICONS[k]} />
                  </span>
                  <span className={styles.kindTileText}>
                    <strong>{f.kinds?.[k]}</strong>
                    <span>{f.kindHints?.[k]}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {followups.length ? (
          <ul className={styles.followupList}>
            {followups.map((followup) => (
              <FollowupRow
                key={followup.id}
                followup={followup}
                copy={copy}
                localeTag={localeTag}
                busy={busy}
                onDone={(fu) => closeFollowup(fu, "done")}
                onReopen={(fu) => closeFollowup(fu, "open")}
                onOpenTicket={onOpenTicket}
              />
            ))}
          </ul>
        ) : null}
      </section>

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
