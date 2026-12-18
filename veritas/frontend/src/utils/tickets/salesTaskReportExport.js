import { getTaskCreditBalance } from "../../components/TicketPage/sales/SalesCreditDebitFields";
import { getEquipmentPickerLabel } from "../../components/TicketPage/ticketEquipmentUtils";
import { computeSalesTaskStats } from "./salesTicketUtils";
import { normalizeTaskBreaks, taskBreakMs, taskGrossDurationMs } from "./salesTaskBreaks";
import { computeTaskWorkload, roundWorkDays } from "./salesWorkTime";

function isoOrEmpty(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString();
}

function hasValidRange(task) {
  if (!task?.startAt || !task?.endAt) return false;
  const start = new Date(task.startAt).getTime();
  const end = new Date(task.endAt).getTime();
  return Number.isFinite(start) && Number.isFinite(end) && end >= start;
}

function toMinutes(ms) {
  return ms == null ? "" : Math.round(ms / 60000);
}

function toCsvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[;"\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

const CSV_COLUMNS = [
  "ticket_id",
  "ticket_number",
  "ticket_title",
  "client_id",
  "client_name",
  "task_index",
  "task_id",
  "label",
  "description",
  "done",
  "event_type",
  "assignee_ids",
  "assignee_labels",
  "start_at",
  "end_at",
  "breaks",
  "break_minutes",
  "worked_minutes",
  "worked_days",
  "equipment_id",
  "equipment_label",
  "planning_event_id",
  "documents",
  "credits_total",
  "credits_packs",
  "created_by_id",
  "created_by_label",
  "created_at",
  "updated_by_id",
  "updated_by_label",
  "updated_at",
];

function localDayStamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function salesTaskReportFileBase(ticketNumber, period = null) {
  const num = String(ticketNumber || "ticket")
    .replace(/^#/, "")
    .replace(/[^\w\-]+/g, "");
  // Export d'une période : son début et sa fin dans le nom, plutôt que la date du jour.
  const stamp =
    period?.from && period?.to
      ? `${localDayStamp(period.from)}_${localDayStamp(period.to)}`
      : new Date().toISOString().slice(0, 10);
  return `taches-${num || "ticket"}-${stamp}`;
}

/** Périodes proposées à l'export : toute la demande, un mois, ou deux dates choisies. */
export const SALES_EXPORT_PERIODS = ["all", "thisMonth", "lastMonth", "custom"];

function parseDayInput(value, endOfDay = false) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  return endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
}

/**
 * Bornes locales d'une période d'export : `{ from, to }` (dates, `to` en fin de journée),
 * ou `null` pour toute la demande. Une période personnalisée incomplète ou inversée
 * donne `{ invalid: true }`.
 */
export function resolveSalesExportPeriod(preset, { from = "", to = "" } = {}, nowMs = Date.now()) {
  const now = new Date(nowMs);
  if (preset === "thisMonth" || preset === "lastMonth") {
    const offset = preset === "lastMonth" ? -1 : 0;
    return {
      from: new Date(now.getFullYear(), now.getMonth() + offset, 1, 0, 0, 0, 0),
      to: new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999),
    };
  }
  if (preset === "custom") {
    const start = parseDayInput(from);
    const end = parseDayInput(to, true);
    if (!start || !end || end < start) return { invalid: true };
    return { from: start, to: end };
  }
  return null;
}

/** Identifiants des assignés d'une tâche (liste `assignees` ou ancien `assigneeId`). */
export function salesTaskAssigneeIds(task) {
  const list = Array.isArray(task?.assignees) ? task.assignees : [];
  const ids = list
    .map((entry) => String(entry?.id || entry?.userId || entry?.user_id || "").trim())
    .filter(Boolean);
  if (ids.length) return ids;
  return task?.assigneeId ? [String(task.assigneeId)] : [];
}

/** Clé d'une tâche dans la sélection d'export (son id, à défaut son rang). */
export function salesTaskKey(task, index) {
  return task?.id != null && String(task.id) !== "" ? String(task.id) : `#${index}`;
}

function taskRangeMs(task) {
  const start = task?.startAt ? new Date(task.startAt).getTime() : NaN;
  const end = task?.endAt ? new Date(task.endAt).getTime() : NaN;
  const from = Number.isFinite(start) ? start : end;
  const to = Number.isFinite(end) ? end : start;
  return Number.isFinite(from) && Number.isFinite(to) ? { from, to } : null;
}

/**
 * Tâches retenues pour un export, avec leur numéro d'origine dans la demande :
 * - `period` : `{ from, to }` — une tâche y entre si sa plage la recoupe ; une tâche sans
 *   plage seulement avec `includeUnscheduled` ;
 * - `status` : "all" | "done" | "todo" ;
 * - `assigneeIds` : au moins l'un de ces assignés (« __none__ » = non assignée) ; vide = tous ;
 * - `excludedIds` : tâches décochées une à une.
 */
export function selectSalesTasks(
  tasks = [],
  {
    period = null,
    includeUnscheduled = false,
    status = "all",
    assigneeIds = [],
    excludedIds = [],
  } = {},
) {
  const wanted = new Set((assigneeIds || []).map(String));
  const excluded = new Set((excludedIds || []).map(String));
  const fromMs = period?.from ? period.from.getTime() : null;
  const toMs = period?.to ? period.to.getTime() : null;
  return (Array.isArray(tasks) ? tasks : [])
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => {
      if (status === "done" && !task?.done) return false;
      if (status === "todo" && task?.done) return false;
      if (wanted.size) {
        const ids = salesTaskAssigneeIds(task);
        const keys = ids.length ? ids : ["__none__"];
        if (!keys.some((id) => wanted.has(id))) return false;
      }
      if (fromMs != null && toMs != null) {
        const range = taskRangeMs(task);
        if (!range) return includeUnscheduled;
        if (range.from > toMs || range.to < fromMs) return false;
      }
      return true;
    })
    .filter(({ task, index }) => !excluded.has(salesTaskKey(task, index)));
}

export function buildSalesTaskReportModel({
  ticket,
  clientId = null,
  clientName = "",
  ticketNumberLabel = "",
  tasks = [],
  users = [],
  userLabel,
  equipments = [],
  locale = "fr",
  eventTypes = [],
  workTime = null,
  /** Tâches retenues (selectSalesTasks) : leur numéro d'origine est gardé ; défaut : toutes. */
  selection = null,
  /** Période de l'export (resolveSalesExportPeriod) et son libellé pour l'en-tête. */
  period = null,
  periodText = "",
}) {
  const picked = Array.isArray(selection)
    ? selection
    : (Array.isArray(tasks) ? tasks : []).map((task, index) => ({ task, index }));
  const pickedTasks = picked.map((entry) => entry.task);
  const typeLabels = new Map(
    (Array.isArray(eventTypes) ? eventTypes : [])
      .filter((type) => type?.value)
      .map((type) => [String(type.value), String(type.label || type.value)]),
  );
  const userById = new Map(
    (Array.isArray(users) ? users : []).map((user) => [String(user.id), user]),
  );
  const resolvePerson = (id, fallback) => {
    const fromUsers = id ? userById.get(String(id)) : null;
    const fromDirectory = fromUsers && typeof userLabel === "function" ? userLabel(fromUsers) : "";
    return String(fromDirectory || fallback || "").trim();
  };

  const rows = picked.map(({ task, index }) => {
    const assigneesRaw =
      Array.isArray(task?.assignees) && task.assignees.length > 0
        ? task.assignees
        : task?.assigneeId
          ? [{ id: task.assigneeId, label: task.assigneeLabel }]
          : [];
    const assignees = assigneesRaw
      .map((entry) => {
        const id = String(entry?.id || "").trim();
        const label = resolvePerson(id, entry?.label);
        return { id, label: label || id };
      })
      .filter((entry) => entry.id || entry.label);
    const equipment = (Array.isArray(equipments) ? equipments : []).find(
      (item) => String(item?.id || item?.equipment_id || "") === String(task?.equipmentId || ""),
    );
    const equipmentLabel = equipment
      ? getEquipmentPickerLabel(equipment, { locale })
      : String(task?.equipmentLabel || "").trim();
    const credit = getTaskCreditBalance(ticket?.supportCredit?.sourceBalances, task?.id);
    const documents = (Array.isArray(task?.documents) ? task.documents : []).map((doc) => ({
      id: doc?.id || null,
      fileName: String(doc?.fileName || doc?.file_name || "").trim(),
      filePath: String(doc?.filePath || doc?.file_path || "").trim(),
      mimeType: doc?.mimeType || doc?.mime_type || null,
      fileSize: doc?.fileSize ?? doc?.file_size ?? null,
      createdAt: isoOrEmpty(doc?.createdAt || doc?.created_at),
    }));
    const eventType = String(task?.eventType || "").trim();
    const ranged = hasValidRange(task);
    const workload = ranged ? computeTaskWorkload(task, workTime) : null;
    const breaks = ranged
      ? normalizeTaskBreaks(task?.breaks).map((entry) => ({
          ...entry,
          durationMs: new Date(entry.endAt).getTime() - new Date(entry.startAt).getTime(),
        }))
      : [];
    return {
      index: index + 1,
      id: String(task?.id || ""),
      label: String(task?.label || "").trim(),
      description: String(task?.description || "").trim(),
      done: Boolean(task?.done),
      eventType,
      eventTypeLabel: eventType ? typeLabels.get(eventType) || eventType : "",
      assignees,
      startAt: task?.startAt || null,
      endAt: task?.endAt || null,
      breaks,
      grossDurationMs: ranged ? taskGrossDurationMs(task) : null,
      breakMs: ranged ? taskBreakMs(task) : null,
      durationMs: workload ? workload.workedMs : null,
      workDays: workload ? workload.days : null,
      equipmentId: task?.equipmentId || null,
      equipmentLabel,
      planningEventId: task?.planningEventId || null,
      documents,
      creditsTotal: Number(credit?.total) || 0,
      creditsPacks: Array.isArray(credit?.packs) ? credit.packs : [],
      createdById: task?.createdById || null,
      createdByLabel: resolvePerson(task?.createdById, task?.createdByLabel),
      createdAt: task?.createdAt || null,
      updatedById: task?.updatedById || null,
      updatedByLabel: resolvePerson(task?.updatedById, task?.updatedByLabel),
      updatedAt: task?.updatedAt || null,
    };
  });

  const number = ticket?.ticket_number || ticket?.id || "";
  const title = String(ticket?.title || "").trim();
  const rawStats = computeSalesTaskStats(pickedTasks, { workTime });
  const stats = {
    ...rawStats,
    byAssignee: (rawStats.byAssignee || []).map((row) => ({
      ...row,
      label:
        row.key === "__none__"
          ? ""
          : resolvePerson(row.key, row.label) || String(row.label || "").trim(),
    })),
  };
  const ticketLabel = [ticketNumberLabel, title].filter(Boolean).join(" — ");
  return {
    fileBase: salesTaskReportFileBase(number, period),
    ticketId: ticket?.id || null,
    ticketNumber: number,
    ticketNumberLabel,
    ticketTitle: title,
    clientId: clientId || ticket?.client_id || ticket?.clientId || null,
    clientName: String(clientName || "").trim(),
    periodLabel: [ticketLabel, String(periodText || "").trim()].filter(Boolean).join(" · "),
    periodText: String(periodText || "").trim(),
    /** Tâches de la demande, pour dire « 12 sur 34 » quand l'export n'en garde qu'une partie. */
    totalTasks: Array.isArray(tasks) ? tasks.length : picked.length,
    stats,
    rows,
  };
}

/** Contenu CSV (séparateur « ; ») des tâches d'un rapport. */
export function buildSalesTasksCsv(model) {
  const shared = {
    ticket_id: model?.ticketId || "",
    ticket_number: model?.ticketNumber || "",
    ticket_title: model?.ticketTitle || "",
    client_id: model?.clientId || "",
    client_name: model?.clientName || "",
  };
  const lines = [CSV_COLUMNS.join(";")];
  (model?.rows || []).forEach((row) => {
    const record = {
      ...shared,
      task_index: row.index,
      task_id: row.id,
      label: row.label,
      description: row.description,
      done: row.done ? "true" : "false",
      event_type: row.eventType,
      assignee_ids: row.assignees
        .map((entry) => entry.id)
        .filter(Boolean)
        .join("|"),
      assignee_labels: row.assignees
        .map((entry) => entry.label)
        .filter(Boolean)
        .join("|"),
      start_at: isoOrEmpty(row.startAt),
      end_at: isoOrEmpty(row.endAt),
      breaks: row.breaks?.length
        ? JSON.stringify(
            row.breaks.map((entry) => ({
              start_at: isoOrEmpty(entry.startAt),
              end_at: isoOrEmpty(entry.endAt),
              minutes: toMinutes(entry.durationMs),
            })),
          )
        : "",
      break_minutes: toMinutes(row.breakMs),
      worked_minutes: toMinutes(row.durationMs),
      worked_days: row.workDays == null ? "" : roundWorkDays(row.workDays),
      equipment_id: row.equipmentId || "",
      equipment_label: row.equipmentLabel || "",
      planning_event_id: row.planningEventId || "",
      documents: JSON.stringify(row.documents || []),
      credits_total: row.creditsTotal || 0,
      credits_packs: JSON.stringify(row.creditsPacks || []),
      created_by_id: row.createdById || "",
      created_by_label: row.createdByLabel || "",
      created_at: isoOrEmpty(row.createdAt),
      updated_by_id: row.updatedById || "",
      updated_by_label: row.updatedByLabel || "",
      updated_at: isoOrEmpty(row.updatedAt),
    };
    lines.push(CSV_COLUMNS.map((column) => toCsvCell(record[column])).join(";"));
  });
  return lines.join("\n");
}

export function downloadSalesTasksCsv(model) {
  const blob = new Blob([`\uFEFF${buildSalesTasksCsv(model)}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${model?.fileBase || "taches"}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
