import { Icon } from "@iconify/react";
import styles from "./SalesTaskCard.module.css";

/**
 * Carte d'une tâche de ticket prestation : statut et titre en tête, puis une ligne
 * de faits utiles (créneau, temps effectif et jours, assignés, crédits…) sans étiquettes
 * vides, et l'historique discret en pied.
 *
 * @param {{
 *   label: string, description?: string|null, typeLabel?: string|null,
 *   done: boolean, overdue: boolean, selected?: boolean,
 *   schedule: { text: string, empty: boolean },
 *   worked?: { hours: string, days: string, tooltip?: string }|null,
 *   breakLabel?: string|null, breakTitle?: string|null,
 *   assignees: string, assigneesEmpty: boolean,
 *   credits?: { label: string, active: boolean, title?: string }|null,
 *   equipmentLabel?: string|null,
 *   documents?: { key: string, href: string, label: string }[],
 *   meta?: string|null,
 *   copy: object, canManage: boolean, disabled: boolean,
 *   onToggleDone: () => void, onEdit: () => void, onRemove: () => void,
 * }} props
 */
export default function SalesTaskCard({
  label,
  description = null,
  typeLabel = null,
  done,
  overdue,
  selected = false,
  schedule,
  worked = null,
  breakLabel = null,
  breakTitle = null,
  assignees,
  assigneesEmpty,
  credits = null,
  equipmentLabel = null,
  documents = [],
  meta = null,
  statusLabels,
  copy,
  canManage,
  disabled,
  onToggleDone,
  onEdit,
  onRemove,
}) {
  const status = done ? "done" : overdue ? "overdue" : "todo";
  return (
    <article
      className={[styles.card, styles[`card_${status}`], selected ? styles.cardSelected : ""]
        .filter(Boolean)
        .join(" ")}
    >
      <header className={styles.head}>
        <button
          type="button"
          className={`${styles.check} ${done ? styles.checkDone : ""}`.trim()}
          onClick={onToggleDone}
          aria-pressed={done}
          aria-label={done ? copy.markTodo : copy.markDone}
          title={done ? copy.markTodo : copy.markDone}
          disabled={!canManage || disabled}
        >
          <Icon icon={done ? "mdi:check-bold" : "mdi:check"} aria-hidden />
        </button>
        <div className={styles.titleBlock}>
          {canManage ? (
            <button
              type="button"
              className={styles.titleBtn}
              onClick={onEdit}
              disabled={disabled}
              title={copy.edit}
            >
              {label}
            </button>
          ) : (
            <span className={styles.title}>{label}</span>
          )}
          {status === "overdue" ? (
            <span className={`${styles.status} ${styles.status_overdue}`}>
              {statusLabels.overdue}
            </span>
          ) : null}
          {typeLabel ? <span className={styles.type}>{typeLabel}</span> : null}
        </div>
        {canManage ? (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onEdit}
              aria-label={copy.edit}
              title={copy.edit}
              disabled={disabled}
            >
              <Icon icon="mdi:pencil-outline" aria-hidden />
            </button>
            <button
              type="button"
              className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
              onClick={onRemove}
              aria-label={copy.remove}
              title={copy.remove}
              disabled={disabled}
            >
              <Icon icon="mdi:delete-outline" aria-hidden />
            </button>
          </div>
        ) : null}
      </header>

      {description ? <p className={styles.description}>{description}</p> : null}

      <div className={styles.facts}>
        <span className={`${styles.fact} ${schedule.empty ? styles.factMuted : ""}`.trim()}>
          <Icon icon="mdi:calendar-blank-outline" aria-hidden />
          {schedule.text}
        </span>
        {worked ? (
          <span className={`${styles.fact} ${styles.factTime}`} title={worked.tooltip || undefined}>
            <Icon icon="mdi:timer-outline" aria-hidden />
            <strong>{worked.hours}</strong>
            <span className={styles.days}>{worked.days}</span>
          </span>
        ) : null}
        {breakLabel ? (
          <span className={`${styles.fact} ${styles.factMuted}`} title={breakTitle || undefined}>
            <Icon icon="mdi:coffee-outline" aria-hidden />
            {breakLabel}
          </span>
        ) : null}
        <span className={`${styles.fact} ${assigneesEmpty ? styles.factMuted : ""}`.trim()}>
          <Icon icon="mdi:account-outline" aria-hidden />
          {assignees}
        </span>
        {credits ? (
          <span
            className={`${styles.fact} ${credits.active ? styles.factCredit : styles.factMuted}`}
            title={credits.title || undefined}
          >
            <Icon icon="mdi:ticket-percent-outline" aria-hidden />
            {credits.label}
          </span>
        ) : null}
        {equipmentLabel ? (
          <span className={styles.fact} title={copy.equipment}>
            <Icon icon="mdi:desktop-classic" aria-hidden />
            {equipmentLabel}
          </span>
        ) : null}
        {documents.map((doc) => (
          <a
            key={doc.key}
            href={doc.href}
            target="_blank"
            rel="noopener noreferrer"
            className={`${styles.fact} ${styles.factLink}`}
            title={copy.documentsOpen}
          >
            <Icon icon="mdi:paperclip" aria-hidden />
            {doc.label}
          </a>
        ))}
      </div>

      {meta ? <p className={styles.meta}>{meta}</p> : null}
    </article>
  );
}
