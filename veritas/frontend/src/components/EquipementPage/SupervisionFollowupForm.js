import { Icon } from "@iconify/react";
import { useState } from "react";

import styles from "./SupervisionIntervention.module.css";

export const FOLLOWUP_KIND_ICONS = {
  task: "mdi:checkbox-marked-circle-outline",
  quote: "mdi:file-document-edit-outline",
  client_ticket: "mdi:ticket-outline",
  watch: "mdi:eye-outline",
};

export const FOLLOWUP_KINDS = ["task", "quote", "client_ticket", "watch"];
const KINDS = FOLLOWUP_KINDS;

function pad(n) {
  return String(n).padStart(2, "0");
}

/** Valeur d'un <input type="datetime-local"> dans `hours` heures (arrondie à l'heure). */
export function dueInputFromHours(hours) {
  if (hours == null || !Number.isFinite(Number(hours))) return "";
  const d = new Date(Date.now() + Number(hours) * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export function dueInputFromIso(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Formulaire d'une suite : type, intitulé, détails, échéance. Pré-rempli par une suggestion
 * de playbook ou vide.
 */
export default function SupervisionFollowupForm({
  copy,
  initial = {},
  busy = false,
  onSubmit,
  onCancel,
}) {
  const f = copy.followups || {};
  const [kind, setKind] = useState(initial.kind || "task");
  const [title, setTitle] = useState(initial.title || "");
  const [description, setDescription] = useState(initial.description || "");
  const [due, setDue] = useState(
    initial.due != null ? initial.due : dueInputFromHours(initial.dueInHours ?? 24),
  );
  const submit = (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    onSubmit?.({
      kind,
      title: title.trim(),
      description: description.trim() || null,
      dueAt: due ? new Date(due).toISOString() : null,
      playbookKey: initial.playbookKey || null,
      alertId: initial.alertId || null,
    });
  };
  return (
    <form className={styles.followupForm} onSubmit={submit}>
      <div className={styles.kindPicker} role="radiogroup" aria-label={f.fields?.kind}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className={`${styles.kindOption} ${kind === k ? styles.kindOptionActive : ""}`}
            title={f.kindHints?.[k]}
            onClick={() => setKind(k)}
          >
            <Icon icon={FOLLOWUP_KIND_ICONS[k]} aria-hidden />
            {f.kinds?.[k] || k}
          </button>
        ))}
      </div>
      <p className={styles.hint}>{f.kindHints?.[kind]}</p>
      <label className={styles.field}>
        <span>{f.fields?.title}</span>
        <input
          type="text"
          value={title}
          maxLength={255}
          onChange={(e) => setTitle(e.target.value)}
          required
          autoFocus
        />
      </label>
      <label className={styles.field}>
        <span>{f.fields?.description}</span>
        <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      {kind !== "client_ticket" ? (
        <label className={styles.field}>
          <span>{f.fields?.due}</span>
          <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      ) : null}
      <div className={styles.formActions}>
        <button type="button" className={styles.btnGhost} onClick={onCancel} disabled={busy}>
          {f.cancel}
        </button>
        <button type="submit" className={styles.btnPrimary} disabled={busy || !title.trim()}>
          <Icon icon={busy ? "mdi:loading" : FOLLOWUP_KIND_ICONS[kind]} aria-hidden />
          {f.create}
        </button>
      </div>
    </form>
  );
}
