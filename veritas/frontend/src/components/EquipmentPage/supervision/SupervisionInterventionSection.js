import { Icon } from "@iconify/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
  addSupervisionInterventionEntry,
  fetchSupervisionIntervention,
  updateSupervisionIntervention,
} from "../../../api/supervision/supervisionAlerts";
import { interpolate } from "../../../i18n/translate";
import { initials } from "./supervisionAlertActions";
import styles from "./SupervisionIntervention.module.css";

const QUICK_MINUTES = [5, 15, 30, 60];

function formatTime(value, localeTag) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString(localeTag || undefined, { hour: "2-digit", minute: "2-digit" });
}

function dayKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** Regroupe le journal (déjà du plus récent au plus ancien) par jour. */
function groupEntriesByDay(entries, localeTag, w) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const groups = [];
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const valid = !Number.isNaN(date.getTime());
    const key = valid ? dayKey(date) : "unknown";
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      let label = "";
      if (valid) {
        if (key === dayKey(today)) label = w.today || "";
        else if (key === dayKey(yesterday)) label = w.yesterday || "";
        if (!label) label = date.toLocaleDateString(localeTag || undefined, { dateStyle: "long" });
      }
      group = { key, label, entries: [] };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

function systemIcon(body = "") {
  const text = String(body).toLowerCase();
  if (/attente|waiting/.test(text)) return "mdi:pause-circle-outline";
  if (/repri|resum|rouvert|reopen/.test(text)) return "mdi:play-circle-outline";
  if (/clos|ferm|closed|résolu|resolved/.test(text)) return "mdi:check-circle-outline";
  if (/prise en charge|pris|took|assign/.test(text)) return "mdi:account-check-outline";
  return "mdi:information-outline";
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
  /** Lecture seule : ni reprise, ni attente, ni note. */
  readOnly = false,
  /** Deux colonnes (fenêtre « Suivi ») : infos et note à gauche, journal à droite. */
  columns = false,
  /** Ligne dépliée de l'historique : mêmes deux colonnes, à la hauteur du contenu. */
  inline = false,
  onChanged,
  /** « Créer un ticket » : reçoit les alertes actives du suivi encore sans ticket. */
  onCreateTicket,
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
      <div className={styles.group}>
        <p className={styles.muted}>
          {error ? interpolate(w.loadError || "{error}", { error }) : w.loading}
        </p>
      </div>
    );
  }

  const { intervention, alerts = [], entries = [] } = detail;
  const status = intervention.status;
  const isMine =
    intervention.assigneeUserId != null &&
    String(intervention.assigneeUserId) === String(currentUserId || "");
  const activeAlerts = alerts.filter((a) => a.status !== "closed").length;
  // Alertes encore actives et sans ticket : celles qu'un nouveau ticket reprendrait (les alertes
  // fusionnées suivent leur parente : le serveur leur reporte le lien).
  const unlinkedAlerts = alerts.filter(
    (a) => a.status !== "closed" && !a.linkedTicketId && !a.parentAlertId,
  );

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
  const minutesValue = Number(minutes) || 0;
  const canAdd = !busy && (note.trim() || minutesValue > 0);
  const groups = groupEntriesByDay([...entries].reverse(), localeTag, w);

  const actionButton = (icon, label, onClick, title) => (
    <button
      type="button"
      className={styles.btnGhost}
      disabled={busy}
      title={title}
      onClick={onClick}
    >
      <Icon icon={icon} aria-hidden />
      {label}
    </button>
  );

  const info = (
    <>
      <div className={styles.summary}>
        <div className={styles.summaryHead}>
          <div className={styles.statusMain}>
            {intervention.assigneeName ? (
              <span className={styles.avatarLg} aria-hidden>
                {initials(intervention.assigneeName)}
              </span>
            ) : (
              <span className={`${styles.avatarLg} ${styles.avatarEmpty}`} aria-hidden>
                <Icon icon="mdi:account-question-outline" />
              </span>
            )}
            <div className={styles.statusText}>
              <span className={styles.statusName}>
                {intervention.assigneeName || w.noAssignee}
                <span className={`${styles.statusPill} ${styles[`status_${status}`] || ""}`}>
                  {w.status?.[status] || status}
                </span>
              </span>
              {intervention.minutesSpent > 0 ? (
                <span className={styles.statusSub}>
                  <Icon icon="mdi:clock-outline" aria-hidden />
                  {interpolate(w.totalTime || "{time}", {
                    time: formatMinutes(intervention.minutesSpent),
                  })}
                </span>
              ) : null}
            </div>
          </div>
          {waitOpen || readOnly ? null : (
            <div className={styles.statusActions}>
              {!isMine && status !== "closed"
                ? actionButton("mdi:account-arrow-left-outline", w.takeOver, () =>
                    patch({ assignToMe: true }),
                  )
                : null}
              {status === "open"
                ? actionButton(
                    "mdi:pause-circle-outline",
                    w.wait,
                    () => setWaitOpen(true),
                    w.waitHint,
                  )
                : null}
              {status === "waiting"
                ? actionButton("mdi:play-circle-outline", w.resume, () => patch({ status: "open" }))
                : null}
              {onCreateTicket && status !== "closed" && unlinkedAlerts.length
                ? actionButton("mdi:ticket-outline", w.createTicket || "Créer un ticket", () =>
                    onCreateTicket({ intervention, alerts: unlinkedAlerts }),
                  )
                : null}
              {status === "closed"
                ? actionButton("mdi:restore", w.reopen, () => patch({ status: "open" }))
                : activeAlerts === 0
                  ? actionButton("mdi:check-circle-outline", w.close, () =>
                      patch({ status: "closed" }),
                    )
                  : null}
            </div>
          )}
        </div>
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
        ) : null}
        {status === "waiting" && intervention.waitingReason && !waitOpen ? (
          <p className={styles.waitingReason}>
            <Icon icon="mdi:timer-sand" aria-hidden />
            <span>{intervention.waitingReason}</span>
          </p>
        ) : null}
        {alerts.length > 1 || alerts.some((a) => a.status === "closed") ? (
          <div className={styles.alertsGroup}>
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
          </div>
        ) : null}
      </div>

      {status !== "closed" && !readOnly ? (
        <div className={styles.group}>
          <div className={styles.groupHead}>
            <h3 className={styles.groupTitle}>{w.noteTitle || w.journal}</h3>
            <span className={styles.composerHint}>{w.submitHint}</span>
          </div>
          <form className={styles.composer} onSubmit={addEntry}>
            <textarea
              ref={noteRef}
              className={styles.noteInput}
              rows={3}
              value={note}
              placeholder={w.notePlaceholder}
              aria-label={w.noteTitle || w.journal}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addEntry(e);
              }}
            />
            <div className={styles.composerBar}>
              <div className={styles.timePicker} role="group" aria-label={w.minutesLabel}>
                <Icon icon="mdi:clock-outline" aria-hidden className={styles.timeIcon} />
                {QUICK_MINUTES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`${styles.timeChip} ${minutesValue === value ? styles.timeChipActive : ""}`}
                    aria-pressed={minutesValue === value}
                    onClick={() => setMinutes(minutesValue === value ? "" : String(value))}
                  >
                    {formatMinutes(value)}
                  </button>
                ))}
                <label className={styles.timeCustom}>
                  <input
                    type="number"
                    min="0"
                    step="5"
                    value={minutes}
                    placeholder="—"
                    aria-label={w.minutesLabel}
                    onChange={(e) => setMinutes(e.target.value)}
                  />
                  <span>{w.minutes}</span>
                </label>
              </div>
              <button type="submit" className={styles.btnPrimary} disabled={!canAdd}>
                <Icon icon="mdi:send-outline" aria-hidden />
                {w.add}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );

  const journal = (
    <div className={`${styles.group} ${styles.journalGroup}`}>
      <div className={styles.groupHead}>
        <h3 className={styles.groupTitle}>{w.journal}</h3>
        {entries.length ? (
          <span className={styles.groupCount}>
            {interpolate(w.entryCount || "{count}", { count: String(entries.length) })}
          </span>
        ) : null}
      </div>
      {groups.length ? (
        <div className={styles.journal}>
          {groups.map((group) => (
            <div key={group.key} className={styles.dayGroup}>
              <p className={styles.dayLabel}>{group.label}</p>
              <ol className={styles.timeline}>
                {group.entries.map((entry) =>
                  entry.kind === "system" ? (
                    <li key={entry.id} className={`${styles.entryRow} ${styles.eventRow}`}>
                      <span className={styles.eventIcon} aria-hidden>
                        <Icon icon={systemIcon(entry.body)} />
                      </span>
                      <span className={styles.eventText}>
                        {entry.body}
                        {entry.authorName ? (
                          <span className={styles.eventBy}> · {entry.authorName}</span>
                        ) : null}
                      </span>
                      <time className={styles.entryTime}>
                        {formatTime(entry.createdAt, localeTag)}
                      </time>
                    </li>
                  ) : (
                    <li key={entry.id} className={`${styles.entryRow} ${styles.noteRow}`}>
                      <span className={styles.avatar} aria-hidden>
                        {initials(entry.authorName || "?")}
                      </span>
                      <div className={styles.noteBody}>
                        <div className={styles.noteHead}>
                          <strong>{entry.authorName}</strong>
                          {entry.minutes ? (
                            <span className={styles.minutesBadge}>
                              <Icon icon="mdi:clock-outline" aria-hidden />
                              {formatMinutes(entry.minutes)}
                            </span>
                          ) : null}
                        </div>
                        {entry.body ? <p>{entry.body}</p> : null}
                      </div>
                      <time className={styles.entryTime}>
                        {formatTime(entry.createdAt, localeTag)}
                      </time>
                    </li>
                  ),
                )}
              </ol>
            </div>
          ))}
        </div>
      ) : (
        <p className={styles.journalEmpty}>
          <Icon icon="mdi:notebook-outline" aria-hidden />
          {w.journalEmpty}
        </p>
      )}
    </div>
  );

  if (columns || inline) {
    return (
      <div className={`${styles.columns} ${inline ? styles.columnsInline : ""}`}>
        <div className={styles.columnInfo}>{info}</div>
        <div className={styles.columnJournal}>{journal}</div>
      </div>
    );
  }

  return (
    <>
      {info}
      {journal}
    </>
  );
}
