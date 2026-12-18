import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

import { interpolate } from "../../../i18n/translate";
import { usePersistedUiState } from "../../../utils/persistedUiState";
import {
  SALES_EXPORT_PERIODS,
  resolveSalesExportPeriod,
  salesTaskAssigneeIds,
  salesTaskKey,
  selectSalesTasks,
} from "../../../utils/tickets/salesTaskReportExport";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import frame from "./SalesCreditDebitModal.module.css";
import styles from "./SalesTaskExportModal.module.css";

/** Format et contenu du PDF retrouvés d'un export à l'autre, par utilisateur. */
const UI_SCOPE = "sales_task_export";
const DEFAULT_PDF_OPTIONS = { stats: true, details: true, internal: true };

const FORMAT_ICONS = { pdf: "mdi:file-pdf-box", csv: "mdi:file-delimited-outline" };

function dayInput(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isPdfOptions(value) {
  return (
    value &&
    typeof value === "object" &&
    ["stats", "details", "internal"].every((key) => typeof value[key] === "boolean")
  );
}

/**
 * « Exporter les tâches » d'une demande de prestation : format (PDF ou CSV), période
 * (selon la plage des tâches), statut, assignés, puis les tâches cochées une à une.
 * `onExport({ format, selection, period, periodText, pdfOptions })` reçoit les tâches
 * retenues avec leur numéro d'origine (selectSalesTasks).
 */
export default function SalesTaskExportModal({
  open,
  tasks = [],
  users = [],
  userLabel,
  copy,
  formatDate,
  busy = false,
  userId = null,
  onClose,
  onExport,
}) {
  const [format, setFormat] = usePersistedUiState(
    UI_SCOPE,
    userId,
    "format",
    "pdf",
    (value) => value === "pdf" || value === "csv",
  );
  const [pdfOptions, setPdfOptions] = usePersistedUiState(
    UI_SCOPE,
    userId,
    "pdfOptions",
    DEFAULT_PDF_OPTIONS,
    isPdfOptions,
  );
  const [preset, setPreset] = useState("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [includeUnscheduled, setIncludeUnscheduled] = useState(false);
  const [status, setStatus] = useState("all");
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [excluded, setExcluded] = useState(() => new Set());

  // Chaque ouverture repart de toute la demande ; format et contenu restent ceux d'avant.
  useEffect(() => {
    if (!open) return;
    setPreset("all");
    setCustomFrom("");
    setCustomTo("");
    setIncludeUnscheduled(false);
    setStatus("all");
    setAssigneeIds([]);
    setExcluded(new Set());
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, busy, onClose]);

  const list = useMemo(() => (Array.isArray(tasks) ? tasks : []), [tasks]);
  const period = useMemo(
    () => resolveSalesExportPeriod(preset, { from: customFrom, to: customTo }),
    [preset, customFrom, customTo],
  );
  const periodInvalid = Boolean(period?.invalid);
  const activePeriod = period && !period.invalid ? period : null;

  // Assignés présents dans la demande, « Non assignée » en dernier.
  const assigneeOptions = useMemo(() => {
    const byId = new Map((Array.isArray(users) ? users : []).map((u) => [String(u.id), u]));
    const options = new Map();
    let unassigned = false;
    list.forEach((task) => {
      const ids = salesTaskAssigneeIds(task);
      if (!ids.length) unassigned = true;
      ids.forEach((id) => {
        if (options.has(id)) return;
        const entry = (task.assignees || []).find((a) => String(a?.id) === id);
        const user = byId.get(id);
        const label =
          (user && typeof userLabel === "function" ? userLabel(user) : "") ||
          entry?.label ||
          (String(task.assigneeId) === id ? task.assigneeLabel : "") ||
          id;
        options.set(id, String(label));
      });
    });
    const sorted = [...options.entries()]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
    if (unassigned) sorted.push({ id: "__none__", label: copy.noAssignee });
    return sorted;
  }, [list, users, userLabel, copy.noAssignee]);

  const filters = { status, assigneeIds };
  const candidates = selectSalesTasks(list, {
    ...filters,
    period: activePeriod,
    includeUnscheduled,
  });
  const selection = candidates.filter(
    ({ task, index }) => !excluded.has(salesTaskKey(task, index)),
  );
  const unscheduledCount = activePeriod
    ? selectSalesTasks(list, filters).filter(({ task }) => !task?.startAt && !task?.endAt).length
    : 0;
  const pdfContentMissing = format === "pdf" && !pdfOptions.stats && !pdfOptions.details;
  const canExport = !busy && !periodInvalid && selection.length > 0 && !pdfContentMissing;

  if (!open) return null;

  const choosePreset = (next) => {
    setPreset(next);
    if (next === "custom" && !customFrom && !customTo) {
      const now = new Date();
      setCustomFrom(dayInput(new Date(now.getFullYear(), now.getMonth(), 1)));
      setCustomTo(dayInput(now));
    }
  };
  const toggleAssignee = (id) =>
    setAssigneeIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  const toggleTask = (key) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const setAllChecked = (checked) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      candidates.forEach(({ task, index }) => {
        const key = salesTaskKey(task, index);
        if (checked) next.delete(key);
        else next.add(key);
      });
      return next;
    });
  const togglePdfOption = (key) => setPdfOptions((prev) => ({ ...prev, [key]: !prev[key] }));

  const submit = () => {
    if (!canExport) return;
    const periodText = activePeriod
      ? interpolate(copy.periodText, {
          from: formatDate(activePeriod.from),
          to: formatDate(activePeriod.to),
        })
      : "";
    onExport?.({ format, selection, period: activePeriod, periodText, pdfOptions });
  };

  const submitLabel = busy
    ? copy.exporting
    : selection.length === 0
      ? copy.submitNone
      : selection.length === 1
        ? copy.submitOne
        : interpolate(copy.submitMany, { count: String(selection.length) });

  return createPortal(
    <div className={frame.overlay} onClick={busy ? undefined : onClose} role="presentation">
      <div
        className={`${frame.shell} ${styles.shell}`}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sales-task-export-title"
      >
        <div className={frame.accentBar} aria-hidden />
        <header className={frame.header}>
          <div className={frame.headerMain}>
            <div className={frame.iconWrap} aria-hidden>
              <Icon icon="mdi:tray-arrow-down" />
            </div>
            <div className={frame.headerText}>
              <h2 id="sales-task-export-title" className={frame.title}>
                {copy.title}
              </h2>
              <p className={frame.subtitle}>{copy.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className={frame.closeBtn}
            onClick={onClose}
            disabled={busy}
            aria-label={copy.close}
          >
            <CloseIcon />
          </button>
        </header>

        <div className={`${frame.body} ${styles.body}`}>
          <section className={styles.section} aria-labelledby="sales-export-format">
            <h3 id="sales-export-format" className={styles.sectionTitle}>
              {copy.format}
            </h3>
            <div className={styles.formatGrid} role="radiogroup" aria-label={copy.format}>
              {["pdf", "csv"].map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={format === key}
                  className={`${styles.formatCard} ${format === key ? styles.formatCardOn : ""}`}
                  onClick={() => setFormat(key)}
                  disabled={busy}
                >
                  <Icon icon={FORMAT_ICONS[key]} className={styles.formatIcon} aria-hidden />
                  <span className={styles.formatText}>
                    <span className={styles.formatLabel}>{copy.formats[key].label}</span>
                    <span className={styles.formatHint}>{copy.formats[key].hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className={styles.section} aria-labelledby="sales-export-period">
            <h3 id="sales-export-period" className={styles.sectionTitle}>
              {copy.period}
              <span className={styles.sectionHint}>{copy.periodHint}</span>
            </h3>
            <div className={styles.chips} role="radiogroup" aria-label={copy.period}>
              {SALES_EXPORT_PERIODS.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={preset === key}
                  className={`${styles.chip} ${preset === key ? styles.chipOn : ""}`}
                  onClick={() => choosePreset(key)}
                  disabled={busy}
                >
                  {copy.periods[key]}
                </button>
              ))}
            </div>
            {preset === "custom" ? (
              <div className={styles.dates}>
                <label className={styles.dateField}>
                  <span>{copy.from}</span>
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(event) => setCustomFrom(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className={styles.dateField}>
                  <span>{copy.to}</span>
                  <input
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(event) => setCustomTo(event.target.value)}
                    disabled={busy}
                  />
                </label>
              </div>
            ) : null}
            {periodInvalid ? <p className={styles.warning}>{copy.invalidPeriod}</p> : null}
            {activePeriod && unscheduledCount > 0 ? (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={includeUnscheduled}
                  onChange={(event) => setIncludeUnscheduled(event.target.checked)}
                  disabled={busy}
                />
                {interpolate(copy.includeUnscheduled, { count: String(unscheduledCount) })}
              </label>
            ) : null}
          </section>

          <section className={styles.section} aria-labelledby="sales-export-tasks">
            <h3 id="sales-export-tasks" className={styles.sectionTitle}>
              {copy.tasks}
            </h3>
            <div className={styles.filterRow}>
              <span className={styles.filterLabel}>{copy.statusLabel}</span>
              <div className={styles.chips} role="radiogroup" aria-label={copy.statusLabel}>
                {["all", "done", "todo"].map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={status === key}
                    className={`${styles.chip} ${status === key ? styles.chipOn : ""}`}
                    onClick={() => setStatus(key)}
                    disabled={busy}
                  >
                    {copy.status[key]}
                  </button>
                ))}
              </div>
            </div>
            {assigneeOptions.length > 1 ? (
              <div className={styles.filterRow}>
                <span className={styles.filterLabel} title={copy.assigneesHint}>
                  {copy.assignees}
                </span>
                <div className={styles.chips} role="group" aria-label={copy.assignees}>
                  {assigneeOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={assigneeIds.includes(option.id)}
                      className={`${styles.chip} ${assigneeIds.includes(option.id) ? styles.chipOn : ""}`}
                      onClick={() => toggleAssignee(option.id)}
                      disabled={busy}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className={styles.pickHead}>
              <span>
                {interpolate(copy.selection, {
                  selected: String(selection.length),
                  total: String(candidates.length),
                })}
              </span>
              {candidates.length > 0 ? (
                <span className={styles.pickActions}>
                  <button type="button" onClick={() => setAllChecked(true)} disabled={busy}>
                    {copy.selectAll}
                  </button>
                  <button type="button" onClick={() => setAllChecked(false)} disabled={busy}>
                    {copy.selectNone}
                  </button>
                </span>
              ) : null}
            </div>
            {candidates.length === 0 ? (
              <p className={styles.empty}>{copy.noMatch}</p>
            ) : (
              <ul className={styles.pickList}>
                {candidates.map(({ task, index }) => {
                  const key = salesTaskKey(task, index);
                  const when = task?.startAt || task?.endAt;
                  return (
                    <li key={key}>
                      <label className={styles.pickRow}>
                        <input
                          type="checkbox"
                          checked={!excluded.has(key)}
                          onChange={() => toggleTask(key)}
                          disabled={busy}
                        />
                        <span className={styles.pickIndex}>{index + 1}</span>
                        <span className={styles.pickLabel} title={task?.label || undefined}>
                          {task?.label || "—"}
                        </span>
                        <span className={styles.pickWhen}>
                          {when ? formatDate(when) : copy.unscheduled}
                        </span>
                        <span
                          className={`${styles.pickStatus} ${task?.done ? styles.pickStatusDone : ""}`}
                        >
                          {task?.done ? copy.taskDone : copy.taskTodo}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {format === "pdf" ? (
            <section className={styles.section} aria-labelledby="sales-export-content">
              <h3 id="sales-export-content" className={styles.sectionTitle}>
                {copy.content}
              </h3>
              {[
                ["stats", copy.contentStats],
                ["details", copy.contentDetails],
                ["internal", copy.contentInternal],
              ].map(([key, label]) => (
                <label
                  key={key}
                  className={`${styles.check} ${key === "internal" && !pdfOptions.details ? styles.checkMuted : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(pdfOptions[key])}
                    onChange={() => togglePdfOption(key)}
                    disabled={busy}
                  />
                  {label}
                </label>
              ))}
              {pdfContentMissing ? <p className={styles.warning}>{copy.contentRequired}</p> : null}
            </section>
          ) : null}
        </div>

        <footer className={frame.footer}>
          <button type="button" className={frame.secondaryBtn} onClick={onClose} disabled={busy}>
            {copy.cancel}
          </button>
          <button type="button" className={frame.primaryBtn} onClick={submit} disabled={!canExport}>
            <Icon
              icon={busy ? "mdi:loading" : FORMAT_ICONS[format]}
              className={busy ? frame.spinning : undefined}
            />
            {submitLabel}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
