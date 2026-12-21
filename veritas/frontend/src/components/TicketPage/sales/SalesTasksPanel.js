import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";

import { toast } from "react-toastify";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import TicketConfirmModal from "../TicketConfirmModal";
import layout from "../../EnterprisesPage/EnterpriseFormModal.module.css";
import PlanningEventTypePicker from "../../PlanningPage/PlanningEventTypePicker";
import styles from "./TicketSalesDetailPage.module.css";
import {
  SalesCreditDebitFields,
  buildSalesCreditDefaultAmounts,
  getSalesCreditDebitsFromState,
  getSalesCreditRefundsFromState,
  getTaskCreditBalance,
} from "./SalesCreditDebitFields";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { usePlanningEventTypes } from "../../PlanningPage/usePlanningEventTypes";
import { getPlanningEventFormCopy } from "../../PlanningPage/planningEventFormI18n";
import { PLANNING_EVENT_TYPES } from "../../PlanningPage/planningEventTypes";
import { getEquipmentPickerLabel } from "../ticketEquipmentUtils";
import API_BASE_URL from "../../../config";
import { interpolate } from "../../../i18n/translate";
import { archiveTicketFilesToVault } from "../../../utils/tickets/archiveTicketFilesToVault";
import { MAX_DATETIME_LOCAL } from "../../../utils/dateInputValue";
import {
  MAX_TASK_BREAKS,
  findTaskBreakError,
  formatTaskBreakRange,
  normalizeTaskBreaks,
  suggestTaskBreakSlot,
  taskBreakMs,
  taskGrossDurationMs,
} from "../../../utils/tickets/salesTaskBreaks";
import TicketVaultArchiveOptions, {
  collectVaultArchiveEntries,
  createDefaultVaultFileOptions,
  getAttachmentFileKey,
} from "../detail/TicketVaultArchiveOptions";
import { getTicketVaultArchiveCopy } from "../detail/ticketVaultArchiveI18n";
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_FORMATS_LABEL,
  MAX_TICKET_ATTACHMENT_BYTES,
  isAllowedTicketAttachmentExtension,
} from "../detail/ticketAttachmentAccept";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import { getUsableSupportCreditPacks } from "../ticketClientSummaryUtils";
import SalesTaskCard from "./SalesTaskCard";
import { getSalesTasksListCopy } from "./salesTasksListI18n";
import {
  computeTaskWorkload,
  formatDayHoursNumber,
  getSalesReferenceDayHours,
  salesLocaleTag,
} from "../../../utils/tickets/salesWorkTime";
import {
  BULK_CREDIT_PACK_AUTO,
  planBulkCreditDebits,
  planBulkCreditRefunds,
} from "../../../utils/tickets/salesTaskBulkCredits";

const MAX_ATTACHMENT_BYTES = MAX_TICKET_ATTACHMENT_BYTES;

function toAbsoluteUrl(path) {
  const raw = String(path || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = String(API_BASE_URL || "").replace(/\/api\/?$/, "");
  return raw.startsWith("/") ? `${base}${raw}` : `${base}/${raw}`;
}

function sameLocalDay(a, b) {
  const da = new Date(a);
  const db = new Date(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return false;
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function taskDeadlineMs(task) {
  const end = task?.endAt ? new Date(task.endAt).getTime() : NaN;
  if (!Number.isNaN(end)) return end;
  const start = task?.startAt ? new Date(task.startAt).getTime() : NaN;
  return Number.isNaN(start) ? null : start;
}

function formatRelativeLabel(value, copy) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 60_000) return copy.relativeJustNow || "just now";
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60)
    return interpolate(copy.relativeMinutes || "{count} min", { count: String(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return interpolate(copy.relativeHours || "{count} h", { count: String(hours) });
  const days = Math.floor(hours / 24);
  return interpolate(copy.relativeDays || "{count} d", { count: String(days) });
}

function toDatetimeLocalValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function toDatetimeLocalFromMs(ms) {
  return Number.isFinite(ms) ? toDatetimeLocalValue(new Date(ms).toISOString()) : "";
}

function breakRowsToIso(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    startAt: fromDatetimeLocalValue(row.startLocal),
    endAt: fromDatetimeLocalValue(row.endLocal),
  }));
}

function resolveDefaultEventType(types, preferred) {
  const list = Array.isArray(types) ? types : [];
  if (preferred && list.some((type) => type.value === preferred)) return preferred;
  if (list.some((type) => type.value === "intervention")) return "intervention";
  return list[0]?.value || "";
}

const TASK_FORM_SECTIONS_BASE = [
  { id: "general", icon: "mdi:text-box-outline" },
  { id: "schedule", icon: "mdi:calendar-clock" },
  { id: "assignee", icon: "mdi:account-outline" },
  { id: "equipment", icon: "mdi:desktop-classic" },
  { id: "documents", icon: "mdi:paperclip" },
  { id: "credits", icon: "mdi:ticket-percent-outline" },
];

function SortableTaskRow({ id, canDrag, disabled, justAdded, reorderAria, children }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !canDrag || disabled,
  });
  // Translation seule : en grille, la stratégie « rect » mettrait les cartes de
  // hauteurs différentes à l'échelle de leur voisine.
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        styles.taskGlpiRow,
        isDragging ? styles.taskGlpiRowDragging : "",
        justAdded ? styles.taskGlpiRowJustAdded : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {canDrag ? (
        <button
          type="button"
          className={styles.taskDragHandle}
          aria-label={reorderAria}
          title={reorderAria}
          disabled={disabled}
          {...attributes}
          {...listeners}
        >
          <Icon icon="mdi:drag-vertical" aria-hidden />
        </button>
      ) : null}
      {children}
    </li>
  );
}

export default function SalesTasksPanel({
  tasks = [],
  users = [],
  equipments = [],
  defaultEquipmentId = null,
  copy,
  formatDateTime,
  formatTime,
  formatDurationMs,
  formatDate = null,
  formatWeekdayShort = null,
  formatWorkDays = null,
  workTime = null,
  saving = false,
  variant = "card",
  canManageTasks = true,
  supportCredit = null,
  creditCopy = null,
  creditDebitedSources = null,
  creditAlreadyLabel = "",
  onAddTask,
  onUpdateTask,
  onToggleTask,
  onRemoveTask,
  onReorderTasks,
  onBulkAction,
  onConsumeTaskCredits,
  onRefundTaskCredits,
  onUploadDocuments,
  onDeleteDocument,
  clientId = null,
  clientName = "",
  isPro = false,
}) {
  const locale = useAppLocale();
  const vaultArchiveCopy = useMemo(() => getTicketVaultArchiveCopy(locale), [locale]);
  const catalogTypes = usePlanningEventTypes();
  const planningFormCopy = useMemo(
    () => getPlanningEventFormCopy(locale, catalogTypes),
    [locale, catalogTypes],
  );
  const selectableTypes = useMemo(() => {
    const list =
      Array.isArray(planningFormCopy.planningTypes) && planningFormCopy.planningTypes.length > 0
        ? planningFormCopy.planningTypes
        : PLANNING_EVENT_TYPES;
    return list.filter((type) => type.formSelectable !== false && type.value !== "campagne");
  }, [planningFormCopy.planningTypes]);
  const typeLabels = useMemo(() => {
    const map = {};
    selectableTypes.forEach((type) => {
      map[type.value] = type.label;
    });
    return map;
  }, [selectableTypes]);

  const [open, setOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [taskToDelete, setTaskToDelete] = useState(null);
  const [activeSection, setActiveSection] = useState("general");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [eventType, setEventType] = useState("");
  const [assigneeIds, setAssigneeIds] = useState([]);
  const [equipmentId, setEquipmentId] = useState("");
  const [startLocal, setStartLocal] = useState("");
  const [endLocal, setEndLocal] = useState("");
  const [rangeMode, setRangeMode] = useState(false);
  const [breakRows, setBreakRows] = useState([]);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [showAssigneeDropdown, setShowAssigneeDropdown] = useState(false);
  const [assigneeHighlight, setAssigneeHighlight] = useState(0);
  const [creditEnabled, setCreditEnabled] = useState(false);
  const [creditAmounts, setCreditAmounts] = useState({});
  const [refundEnabled, setRefundEnabled] = useState(false);
  const [refundAmounts, setRefundAmounts] = useState({});
  const [existingDocuments, setExistingDocuments] = useState([]);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [docsToRemove, setDocsToRemove] = useState([]);
  const [docsBusy, setDocsBusy] = useState(false);
  const [docsDragOver, setDocsDragOver] = useState(false);
  const [vaultOptionsByKey, setVaultOptionsByKey] = useState({});
  const assigneePickerRef = useRef(null);
  const documentInputRef = useRef(null);
  const justAddedTimersRef = useRef(new Map());
  const [justAddedTaskIds, setJustAddedTaskIds] = useState([]);
  const [filter, setFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkDialog, setBulkDialog] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkAssigneeId, setBulkAssigneeId] = useState("");
  const [bulkAssignMode, setBulkAssignMode] = useState("replace");
  const [bulkPerTask, setBulkPerTask] = useState("1");
  const [bulkPackId, setBulkPackId] = useState(BULK_CREDIT_PACK_AUTO);
  const [bulkOnlyMissing, setBulkOnlyMissing] = useState(true);

  const markTaskJustAdded = useCallback((taskId) => {
    const key = String(taskId || "");
    if (!key) return;
    setJustAddedTaskIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
    const existingTimer = justAddedTimersRef.current.get(key);
    if (existingTimer) window.clearTimeout(existingTimer);
    const timerId = window.setTimeout(() => {
      setJustAddedTaskIds((prev) => prev.filter((id) => id !== key));
      justAddedTimersRef.current.delete(key);
    }, 420);
    justAddedTimersRef.current.set(key, timerId);
  }, []);

  useEffect(
    () => () => {
      justAddedTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      justAddedTimersRef.current.clear();
    },
    [],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // Dans un volet large, la liste passe en grille (requête de conteneur CSS) :
  // le glisser-déposer change alors de stratégie pour suivre les colonnes.
  const taskListRef = useRef(null);
  const [taskListIsGrid, setTaskListIsGrid] = useState(false);
  useEffect(() => {
    const list = taskListRef.current;
    if (!list || typeof ResizeObserver === "undefined") return undefined;
    const sync = () => setTaskListIsGrid(window.getComputedStyle(list).display === "grid");
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const taskIds = useMemo(
    () => (Array.isArray(tasks) ? tasks.map((task) => String(task.id)).filter(Boolean) : []),
    [tasks],
  );

  const canReorderAll = Boolean(canManageTasks && onReorderTasks && tasks.length > 1);
  // Glisser-déposer seulement sur la liste complète : un filtre masque des tâches.
  const canReorder = canReorderAll && filter === "all";

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!canReorder || !over || active.id === over.id) return;
    const oldIndex = tasks.findIndex((task) => String(task.id) === String(active.id));
    const newIndex = tasks.findIndex((task) => String(task.id) === String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onReorderTasks?.(arrayMove(tasks, oldIndex, newIndex));
  };

  const canManageCredits = Boolean(supportCredit?.eligible && creditCopy);
  const fieldsCopy = creditCopy || {};
  const sourceBalances = useMemo(
    () => supportCredit?.sourceBalances || {},
    [supportCredit?.sourceBalances],
  );

  const userOptions = useMemo(
    () =>
      (Array.isArray(users) ? users : [])
        .filter((u) => u?.id)
        .map((u) => ({
          id: String(u.id),
          label: u.ticket_helpdesk_display_name || u.username || u.name || u.nom || u.email || "",
        }))
        .filter((u) => u.id && u.label),
    [users],
  );

  const equipmentOptions = useMemo(
    () =>
      (Array.isArray(equipments) ? equipments : [])
        .filter((eq) => eq?.id)
        .map((eq) => ({
          id: String(eq.id),
          label: getEquipmentPickerLabel(eq, { locale }) || String(eq.name || eq.id),
        })),
    [equipments, locale],
  );

  const isEditing = Boolean(editingTask?.id);
  const modalCopy = useMemo(() => copy.modal || {}, [copy.modal]);

  const resetCreditForm = (alreadyDebited = false) => {
    setCreditEnabled(false);
    setCreditAmounts(
      alreadyDebited
        ? {}
        : buildSalesCreditDefaultAmounts(supportCredit?.packs || [], supportCredit?.balance ?? 0),
    );
    setRefundEnabled(false);
    setRefundAmounts({});
  };

  const resetForm = () => {
    setEditingTask(null);
    setActiveSection("general");
    setLabel("");
    setDescription("");
    setEventType(resolveDefaultEventType(selectableTypes));
    setAssigneeIds([]);
    setAssigneeSearch("");
    setShowAssigneeDropdown(false);
    setAssigneeHighlight(0);
    setEquipmentId(defaultEquipmentId ? String(defaultEquipmentId) : "");
    setStartLocal("");
    setEndLocal("");
    setRangeMode(false);
    setBreakRows([]);
    setExistingDocuments([]);
    setPendingFiles([]);
    setDocsToRemove([]);
    setVaultOptionsByKey({});
    resetCreditForm(false);
  };

  const closeModal = () => {
    if (saving) return;
    setOpen(false);
    resetForm();
  };

  const openCreateModal = () => {
    resetForm();
    setEventType(resolveDefaultEventType(selectableTypes));
    setEquipmentId(defaultEquipmentId ? String(defaultEquipmentId) : "");
    setOpen(true);
  };

  const openEditModal = (task) => {
    if (!task?.id || saving) return;
    setEditingTask(task);
    setActiveSection("general");
    setLabel(String(task.label || ""));
    setDescription(String(task.description || ""));
    setEventType(resolveDefaultEventType(selectableTypes, task.eventType || task.type));
    const fromAssignees = Array.isArray(task.assignees)
      ? task.assignees.map((entry) => String(entry?.id || "")).filter(Boolean)
      : [];
    const legacyId = task.assigneeId ? String(task.assigneeId) : "";
    setAssigneeIds(fromAssignees.length > 0 ? fromAssignees : legacyId ? [legacyId] : []);
    setAssigneeSearch("");
    setShowAssigneeDropdown(false);
    setAssigneeHighlight(0);
    setEquipmentId(
      task.equipmentId
        ? String(task.equipmentId)
        : defaultEquipmentId
          ? String(defaultEquipmentId)
          : "",
    );
    setStartLocal(toDatetimeLocalValue(task.startAt));
    setEndLocal(toDatetimeLocalValue(task.endAt));
    setRangeMode(Boolean(task.startAt && task.endAt));
    setBreakRows(
      normalizeTaskBreaks(task.breaks).map((entry) => ({
        id: entry.id,
        startLocal: toDatetimeLocalValue(entry.startAt),
        endLocal: toDatetimeLocalValue(entry.endAt),
      })),
    );
    setExistingDocuments(Array.isArray(task.documents) ? task.documents : []);
    setPendingFiles([]);
    setDocsToRemove([]);
    setVaultOptionsByKey({});
    const alreadyDebited = Boolean(
      getTaskCreditBalance(sourceBalances, task.id) ||
      creditDebitedSources?.has?.(`task:${task.id}`),
    );
    resetCreditForm(alreadyDebited);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) {
        setOpen(false);
        resetForm();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resetForm is not memoized; the listener only depends on open/saving
  }, [open, saving]);

  useEffect(() => {
    if (!open || eventType) return;
    setEventType(resolveDefaultEventType(selectableTypes));
  }, [open, eventType, selectableTypes]);

  useEffect(() => {
    if (!showAssigneeDropdown) return undefined;
    const onPointerDown = (event) => {
      if (!assigneePickerRef.current?.contains(event.target)) {
        setShowAssigneeDropdown(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [showAssigneeDropdown]);

  const taskSections = useMemo(() => {
    const list = TASK_FORM_SECTIONS_BASE.filter(
      (section) => section.id !== "credits" || canManageCredits,
    );
    return list;
  }, [canManageCredits]);

  const breaksEnabled = Boolean(rangeMode && startLocal && endLocal);
  const breakDraft = useMemo(() => {
    const startAt = fromDatetimeLocalValue(startLocal);
    const endAt = fromDatetimeLocalValue(endLocal);
    const breaks = breakRowsToIso(breakRows);
    const task = { startAt, endAt, breaks };
    const workload = computeTaskWorkload(task, workTime);
    return {
      startAt,
      endAt,
      breaks,
      error: breaksEnabled ? findTaskBreakError(breaks, startAt, endAt) : null,
      grossMs: taskGrossDurationMs(task),
      breakMs: taskBreakMs(task),
      workedMs: workload.workedMs,
      workDays: workload.days,
    };
  }, [breakRows, breaksEnabled, startLocal, endLocal, workTime]);

  const breakErrorMessage = breakDraft.error
    ? interpolate(copy.breakErrors?.[breakDraft.error.code] || "", {
        index: String(breakDraft.error.index + 1),
      })
    : "";

  const addBreakRow = () => {
    if (!breaksEnabled || breakRows.length >= MAX_TASK_BREAKS) return;
    const slot = suggestTaskBreakSlot(
      new Date(breakDraft.startAt).getTime(),
      new Date(breakDraft.endAt).getTime(),
      breakDraft.breaks,
    );
    setBreakRows((prev) => [
      ...prev,
      {
        id: `break-${Date.now()}-${prev.length + 1}`,
        startLocal: slot ? toDatetimeLocalFromMs(slot.start) : startLocal,
        endLocal: slot ? toDatetimeLocalFromMs(slot.end) : endLocal,
      },
    ]);
  };

  const patchBreakRow = (rowId, patch) => {
    setBreakRows((prev) => prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  };

  const removeBreakRow = (rowId) => {
    setBreakRows((prev) => prev.filter((row) => row.id !== rowId));
  };

  const sectionMeta = useMemo(() => {
    const addOk =
      !creditEnabled ||
      getSalesCreditDebitsFromState(true, creditAmounts, supportCredit?.packs).length > 0 ||
      Number(supportCredit?.balance || 0) <= 0;
    const refundOk =
      !refundEnabled ||
      getSalesCreditRefundsFromState(
        true,
        refundAmounts,
        getTaskCreditBalance(sourceBalances, editingTask?.id)?.packs,
      ).length > 0;
    return {
      general: Boolean(label.trim() && eventType),
      schedule: !breakDraft.error,
      assignee: true,
      equipment: true,
      documents: true,
      credits: !canManageCredits || (addOk && refundOk),
    };
  }, [
    label,
    eventType,
    canManageCredits,
    editingTask?.id,
    creditEnabled,
    creditAmounts,
    refundEnabled,
    refundAmounts,
    sourceBalances,
    supportCredit?.packs,
    supportCredit?.balance,
    breakDraft.error,
  ]);

  const formSections = useMemo(
    () =>
      taskSections.map((section) => ({
        ...section,
        label: modalCopy.sections?.[section.id]?.label || section.id,
        description: modalCopy.sections?.[section.id]?.description || "",
      })),
    [modalCopy, taskSections],
  );

  const selectedAssignees = useMemo(
    () =>
      assigneeIds.map((id) => userOptions.find((user) => user.id === String(id))).filter(Boolean),
    [assigneeIds, userOptions],
  );

  const availableAssigneeOptions = useMemo(
    () => userOptions.filter((user) => !assigneeIds.includes(String(user.id))),
    [userOptions, assigneeIds],
  );

  const filteredAssigneeOptions = useMemo(() => {
    const q = assigneeSearch.trim().toLowerCase();
    if (!q) return [];
    return availableAssigneeOptions
      .filter((user) => user.label.toLowerCase().includes(q))
      .slice(0, 12);
  }, [availableAssigneeOptions, assigneeSearch]);

  const editingTaskCredits = getTaskCreditBalance(sourceBalances, editingTask?.id);

  const footerSummary = useMemo(() => {
    const titlePart = label.trim() || modalCopy.footerUntitled || "—";
    const typePart = typeLabels[eventType] || eventType || copy.eventTypeRequiredShort || "—";
    const assigneePart =
      selectedAssignees.length > 0
        ? selectedAssignees.map((user) => user.label).join(", ")
        : copy.assigneeNone;
    const equipment = equipmentOptions.find((eq) => eq.id === String(equipmentId));
    const equipmentPart = equipment?.label || copy.equipmentNone || "—";
    const schedulePart = startLocal
      ? copy.scheduled || "Planifié"
      : copy.unscheduled || "Sans date";
    return `${titlePart} · ${typePart} · ${assigneePart} · ${equipmentPart} · ${schedulePart}`;
  }, [
    label,
    eventType,
    typeLabels,
    selectedAssignees,
    equipmentId,
    equipmentOptions,
    startLocal,
    copy.assigneeNone,
    copy.equipmentNone,
    copy.eventTypeRequiredShort,
    copy.scheduled,
    copy.unscheduled,
    modalCopy.footerUntitled,
  ]);

  const canSubmit = Boolean(
    label.trim() && eventType && !saving && !docsBusy && !(breaksEnabled && breakDraft.error),
  );

  const addPendingFiles = (fileList) => {
    const next = Array.from(fileList || []);
    if (next.length === 0) return;
    const accepted = [];
    for (const file of next) {
      if (!isAllowedTicketAttachmentExtension(file?.name)) {
        toast.error(
          interpolate(
            copy.documentsTypeError || "Type de fichier non autorisé. Formats : {formats}.",
            {
              formats: ATTACHMENT_FORMATS_LABEL,
            },
          ),
        );
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast.error(copy.documentsFileTooLarge || copy.fileTooLarge || "File too large");
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length > 0) {
      setPendingFiles((prev) => {
        const merged = [...prev, ...accepted];
        setVaultOptionsByKey((opts) => {
          const nextOpts = { ...opts };
          accepted.forEach((file) => {
            const key = getAttachmentFileKey(file);
            if (!nextOpts[key]) nextOpts[key] = createDefaultVaultFileOptions();
          });
          return nextOpts;
        });
        return merged;
      });
    }
  };

  const removePendingFile = (index) => {
    setPendingFiles((prev) => {
      const removed = prev[index];
      const next = prev.filter((_, i) => i !== index);
      if (removed) {
        const key = getAttachmentFileKey(removed);
        setVaultOptionsByKey((opts) => {
          if (!opts?.[key]) return opts;
          const nextOpts = { ...opts };
          delete nextOpts[key];
          return nextOpts;
        });
      }
      return next;
    });
  };

  const removePendingFileByKey = (fileKey) => {
    setPendingFiles((prev) => prev.filter((file) => getAttachmentFileKey(file) !== fileKey));
    setVaultOptionsByKey((prev) => {
      if (!prev?.[fileKey]) return prev;
      const next = { ...prev };
      delete next[fileKey];
      return next;
    });
  };

  const patchVaultFileOptions = (fileKey, patch) => {
    setVaultOptionsByKey((prev) => ({
      ...prev,
      [fileKey]: {
        ...createDefaultVaultFileOptions(),
        ...(prev?.[fileKey] || {}),
        ...patch,
      },
    }));
  };

  const maybeArchiveTaskDocumentsToVault = async (files = []) => {
    if (!isPro) return;
    const entries = collectVaultArchiveEntries(files, vaultOptionsByKey);
    if (!Array.isArray(entries) || entries.length === 0) return;
    if (!clientId) {
      toast.error(vaultArchiveCopy.noClient);
      return;
    }
    try {
      const result = await archiveTicketFilesToVault({
        entries,
        clientId,
        clientName,
      });
      if (result.skipped > 0) toast.info(vaultArchiveCopy.formatSkipped(result.skipped));
      if (result.ok > 0 && result.failed === 0) {
        const anyVisible = entries.some((entry) => entry.visibleToClient);
        const anyInternal = entries.some((entry) => !entry.visibleToClient);
        if (anyVisible && !anyInternal) toast.success(vaultArchiveCopy.toast.archivedVisible);
        else if (!anyVisible && anyInternal) toast.success(vaultArchiveCopy.toast.archivedInternal);
        else toast.success(vaultArchiveCopy.toast.archived);
      } else if (result.ok > 0 && result.failed > 0) {
        toast.warning(vaultArchiveCopy.formatPartial(result.ok, result.failed));
      } else if (result.failed > 0) {
        toast.error(vaultArchiveCopy.toast.error);
      }
    } catch (error) {
      toast.error(error.message || vaultArchiveCopy.toast.error);
    }
  };

  const markExistingDocForRemoval = (docId) => {
    const id = String(docId || "");
    if (!id) return;
    setDocsToRemove((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setExistingDocuments((prev) => prev.filter((doc) => String(doc.id) !== id));
  };

  const syncTaskDocuments = async (taskId) => {
    if (!taskId) return true;
    setDocsBusy(true);
    try {
      for (const attachmentId of docsToRemove) {
        try {
          await onDeleteDocument?.(taskId, attachmentId);
        } catch (error) {
          toast.error(error.message || copy.documentsDeleteError);
          return false;
        }
      }
      if (pendingFiles.length > 0) {
        try {
          await onUploadDocuments?.(taskId, pendingFiles);
          await maybeArchiveTaskDocumentsToVault(pendingFiles);
        } catch (error) {
          toast.error(error.message || copy.documentsUploadError);
          return false;
        }
      }
      return true;
    } finally {
      setDocsBusy(false);
    }
  };

  const addAssignee = (userId) => {
    const id = String(userId || "").trim();
    if (!id || assigneeIds.includes(id)) return;
    setAssigneeIds((prev) => [...prev, id]);
    setAssigneeSearch("");
    setShowAssigneeDropdown(false);
    setAssigneeHighlight(0);
  };

  const removeAssignee = (userId) => {
    const id = String(userId || "").trim();
    setAssigneeIds((prev) => prev.filter((entry) => entry !== id));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmed = label.trim();
    const selectedType = String(eventType || "").trim();
    if (!trimmed || saving || docsBusy) return;
    if (!selectedType) {
      setActiveSection("general");
      return;
    }
    const assignees = selectedAssignees.map((user) => ({
      id: user.id,
      label: user.label,
    }));
    const primary = assignees[0] || null;
    const equipment = equipmentOptions.find((eq) => eq.id === String(equipmentId));
    const startAt = startLocal ? fromDatetimeLocalValue(startLocal) : null;
    if (startLocal && !startAt) {
      setActiveSection("schedule");
      return;
    }
    const endAt = startAt && rangeMode ? fromDatetimeLocalValue(endLocal) : null;
    const scheduleEnd = endAt && startAt && new Date(endAt) < new Date(startAt) ? startAt : endAt;
    if (breaksEnabled && breakDraft.error) {
      setActiveSection("schedule");
      return;
    }
    const breaks =
      breaksEnabled && startAt && scheduleEnd ? normalizeTaskBreaks(breakDraft.breaks) : [];

    const taskId = isEditing ? String(editingTask.id) : `task-${Date.now()}`;
    const payload = {
      label: trimmed,
      description: String(description || "").trim() || null,
      eventType: selectedType,
      assignees,
      assigneeId: primary?.id || null,
      assigneeLabel: primary?.label || null,
      equipmentId: equipment?.id || null,
      equipmentLabel: equipment?.label || null,
      startAt,
      endAt: scheduleEnd,
      breaks,
    };

    if (isEditing) {
      const ok = await onUpdateTask?.({
        ...editingTask,
        ...payload,
        updatedAt: new Date().toISOString(),
      });
      if (ok === false) return;
    } else {
      markTaskJustAdded(taskId);
      const ok = await onAddTask?.({
        id: taskId,
        ...payload,
        done: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      if (ok === false) {
        setJustAddedTaskIds((prev) => prev.filter((id) => id !== String(taskId)));
        return;
      }
    }

    const docsOk = await syncTaskDocuments(taskId);
    if (!docsOk) return;

    if (canManageCredits) {
      const refunds = getSalesCreditRefundsFromState(
        refundEnabled,
        refundAmounts,
        getTaskCreditBalance(sourceBalances, taskId)?.packs || editingTaskCredits?.packs,
      );
      if (refunds.length > 0) {
        const refundOk = await onRefundTaskCredits?.({
          taskId,
          taskLabel: trimmed,
          refunds,
        });
        if (refundOk === false) return;
      }
      const debits = getSalesCreditDebitsFromState(
        creditEnabled,
        creditAmounts,
        supportCredit?.packs,
      );
      if (debits.length > 0) {
        const consumeOk = await onConsumeTaskCredits?.({
          taskId,
          taskLabel: trimmed,
          debits,
        });
        if (consumeOk === false) return;
      }
    }

    resetForm();
    setOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!taskToDelete?.id || saving) return;
    await onRemoveTask?.(taskToDelete.id);
    setTaskToDelete(null);
  };

  const deleteMessage = taskToDelete?.label
    ? String(copy.removeConfirmMessage || "").replace("{label}", taskToDelete.label)
    : copy.removeConfirmMessageFallback || copy.removeConfirmMessage;

  const renderSectionContent = () => {
    switch (activeSection) {
      case "general":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.generalTitle || copy.label}</h3>
              <p className={layout.sectionDesc}>{modalCopy.generalDesc || ""}</p>
            </div>
            <div className={layout.fieldStack}>
              <div className={layout.field}>
                <span className={`${layout.label} ${layout.labelRequired}`}>
                  {copy.eventType || planningFormCopy.fields?.eventType}
                </span>
                <PlanningEventTypePicker
                  types={selectableTypes}
                  value={eventType}
                  onChange={setEventType}
                  ariaLabel={copy.eventType || planningFormCopy.fields?.eventType}
                  disabled={saving}
                />
                {!eventType ? (
                  <p className={styles.taskPlanningHint}>{copy.eventTypeRequired}</p>
                ) : null}
              </div>
              <div className={layout.field}>
                <label
                  className={`${layout.label} ${layout.labelRequired}`}
                  htmlFor="sales-task-title"
                >
                  {copy.label}
                </label>
                <input
                  id="sales-task-title"
                  type="text"
                  className={layout.input}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={copy.placeholder}
                  disabled={saving || docsBusy}
                  autoFocus
                />
              </div>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="sales-task-description">
                  {copy.description || "Description"}
                </label>
                <textarea
                  id="sales-task-description"
                  className={layout.input}
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={copy.descriptionPlaceholder || ""}
                  disabled={saving || docsBusy}
                />
              </div>
            </div>
          </>
        );
      case "schedule":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.scheduleTitle || copy.start}</h3>
              <p className={layout.sectionDesc}>
                {modalCopy.scheduleDesc || copy.planningLinkedHint || ""}
              </p>
            </div>
            <div className={layout.fieldGrid2}>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="sales-task-start">
                  {copy.start}
                </label>
                <input
                  id="sales-task-start"
                  type="datetime-local"
                  className={layout.input}
                  value={startLocal}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStartLocal(next);
                    if (!next) {
                      setEndLocal("");
                      setRangeMode(false);
                    }
                  }}
                  disabled={saving}
                  max={MAX_DATETIME_LOCAL}
                />
              </div>
              <div className={layout.field}>
                <label className={layout.label} htmlFor="sales-task-end">
                  <span className={styles.taskRangeToggle}>
                    <input
                      type="checkbox"
                      checked={rangeMode}
                      onChange={(e) => setRangeMode(e.target.checked)}
                      disabled={saving || !startLocal}
                    />
                    {copy.range}
                  </span>
                </label>
                <input
                  id="sales-task-end"
                  type="datetime-local"
                  className={layout.input}
                  value={endLocal}
                  onChange={(e) => setEndLocal(e.target.value)}
                  disabled={saving || !rangeMode || !startLocal}
                  min={startLocal || undefined}
                  max={MAX_DATETIME_LOCAL}
                />
              </div>
            </div>
            {copy.planningOptionalHint ? (
              <p className={styles.taskPlanningHint}>{copy.planningOptionalHint}</p>
            ) : null}
            <section className={styles.taskBreaks} aria-labelledby="sales-task-breaks-title">
              <div className={styles.taskBreaksHead}>
                <div>
                  <h4 className={styles.taskBreaksTitle} id="sales-task-breaks-title">
                    <Icon icon="mdi:coffee-outline" aria-hidden />
                    {copy.breaksTitle}
                  </h4>
                  <p className={styles.taskBreaksHint}>
                    {breaksEnabled ? copy.breaksHint : copy.breaksNeedRange}
                  </p>
                </div>
                <button
                  type="button"
                  className={styles.tasksAddTrigger}
                  onClick={addBreakRow}
                  disabled={saving || !breaksEnabled || breakRows.length >= MAX_TASK_BREAKS}
                >
                  <Icon icon="mdi:plus" aria-hidden />
                  {copy.breaksAdd}
                </button>
              </div>
              {breaksEnabled ? (
                <>
                  {breakRows.length === 0 ? (
                    <p className={styles.taskPlanningHint}>{copy.breaksEmpty}</p>
                  ) : (
                    <ol className={styles.taskBreakList}>
                      {breakRows.map((row, index) => {
                        const draft = breakDraft.breaks[index];
                        const rowMs =
                          draft?.startAt && draft?.endAt
                            ? new Date(draft.endAt).getTime() - new Date(draft.startAt).getTime()
                            : null;
                        const invalid = breakDraft.error?.index === index;
                        const startId = `sales-task-break-start-${index}`;
                        const endId = `sales-task-break-end-${index}`;
                        return (
                          <li
                            key={row.id}
                            className={`${styles.taskBreakItem} ${invalid ? styles.taskBreakItemInvalid : ""}`.trim()}
                          >
                            <div className={styles.taskBreakItemHead}>
                              <span className={styles.taskBreakItemTitle}>
                                {interpolate(copy.breakSingle || "{range}", {
                                  range: String(index + 1),
                                })}
                                {rowMs != null && rowMs > 0 && formatDurationMs ? (
                                  <span className={styles.taskBreakItemDuration}>
                                    {formatDurationMs(rowMs)}
                                  </span>
                                ) : null}
                              </span>
                              <button
                                type="button"
                                className={styles.taskRemove}
                                onClick={() => removeBreakRow(row.id)}
                                disabled={saving}
                                aria-label={copy.breakRemove}
                                title={copy.breakRemove}
                              >
                                <Icon icon="mdi:delete-outline" aria-hidden />
                              </button>
                            </div>
                            <div className={layout.fieldGrid2}>
                              <div className={layout.field}>
                                <label className={layout.label} htmlFor={startId}>
                                  {copy.breakStart}
                                </label>
                                <input
                                  id={startId}
                                  type="datetime-local"
                                  className={layout.input}
                                  value={row.startLocal}
                                  onChange={(e) =>
                                    patchBreakRow(row.id, { startLocal: e.target.value })
                                  }
                                  min={startLocal || undefined}
                                  max={endLocal || MAX_DATETIME_LOCAL}
                                  aria-invalid={invalid || undefined}
                                  disabled={saving}
                                />
                              </div>
                              <div className={layout.field}>
                                <label className={layout.label} htmlFor={endId}>
                                  {copy.breakEnd}
                                </label>
                                <input
                                  id={endId}
                                  type="datetime-local"
                                  className={layout.input}
                                  value={row.endLocal}
                                  onChange={(e) =>
                                    patchBreakRow(row.id, { endLocal: e.target.value })
                                  }
                                  min={row.startLocal || startLocal || undefined}
                                  max={endLocal || MAX_DATETIME_LOCAL}
                                  aria-invalid={invalid || undefined}
                                  disabled={saving}
                                />
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {breakErrorMessage ? (
                    <p className={styles.taskBreakError} role="alert">
                      {breakErrorMessage}
                    </p>
                  ) : null}
                  {breakDraft.grossMs > 0 && formatDurationMs ? (
                    <p className={styles.taskBreakSummary}>
                      <Icon icon="mdi:timer-outline" aria-hidden />
                      {interpolate(copy.workedSummary || "{worked}", {
                        worked: formatWorkDays
                          ? `${formatDurationMs(breakDraft.workedMs)} · ${formatWorkDays(breakDraft.workDays)}`
                          : formatDurationMs(breakDraft.workedMs),
                        breaks: formatDurationMs(breakDraft.breakMs),
                      })}
                    </p>
                  ) : null}
                </>
              ) : null}
            </section>
          </>
        );
      case "assignee":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.assigneeTitle || copy.assignee}</h3>
              <p className={layout.sectionDesc}>{modalCopy.assigneeDesc || ""}</p>
            </div>
            <div className={layout.fieldStack}>
              <div className={`${layout.field} ${layout.fieldFull}`}>
                <label className={layout.label} htmlFor="sales-task-assignee-search">
                  {copy.assignee}
                </label>
                <div className={styles.taskAssigneePicker} ref={assigneePickerRef}>
                  <div
                    className={`${styles.taskAssigneeInputWrap} ${showAssigneeDropdown ? styles.taskAssigneeInputWrapOpen : ""}`}
                  >
                    <Icon icon="mdi:magnify" className={styles.taskAssigneeInputIcon} aria-hidden />
                    <input
                      id="sales-task-assignee-search"
                      type="text"
                      className={styles.taskAssigneeInput}
                      value={assigneeSearch}
                      autoComplete="off"
                      placeholder={
                        copy.searchAssignee || copy.addAssignee || "Rechercher un agent…"
                      }
                      disabled={saving || availableAssigneeOptions.length === 0}
                      aria-expanded={showAssigneeDropdown}
                      aria-haspopup="listbox"
                      onChange={(e) => {
                        setAssigneeSearch(e.target.value);
                        setShowAssigneeDropdown(true);
                        setAssigneeHighlight(0);
                      }}
                      onFocus={() => setShowAssigneeDropdown(true)}
                      onKeyDown={(e) => {
                        if (!showAssigneeDropdown || filteredAssigneeOptions.length === 0) {
                          if (e.key === "Escape") setShowAssigneeDropdown(false);
                          return;
                        }
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setAssigneeHighlight((h) =>
                            Math.min(h + 1, filteredAssigneeOptions.length - 1),
                          );
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setAssigneeHighlight((h) => Math.max(h - 1, 0));
                        } else if (e.key === "Enter") {
                          e.preventDefault();
                          const picked = filteredAssigneeOptions[assigneeHighlight];
                          if (picked) addAssignee(picked.id);
                        } else if (e.key === "Escape") {
                          setShowAssigneeDropdown(false);
                        }
                      }}
                    />
                  </div>
                  {showAssigneeDropdown ? (
                    <div className={styles.taskAssigneeDropdown} role="listbox">
                      {filteredAssigneeOptions.length === 0 ? (
                        <div className={styles.taskAssigneeEmpty}>
                          {assigneeSearch.trim()
                            ? copy.noAssigneeFound || "Aucun agent trouvé"
                            : copy.searchAssigneeHint || "Tapez pour rechercher un agent…"}
                        </div>
                      ) : (
                        filteredAssigneeOptions.map((user, idx) => (
                          <button
                            key={user.id}
                            type="button"
                            role="option"
                            className={`${styles.taskAssigneeOption} ${assigneeHighlight === idx ? styles.taskAssigneeOptionActive : ""}`}
                            onMouseEnter={() => setAssigneeHighlight(idx)}
                            onClick={() => addAssignee(user.id)}
                          >
                            <span>{user.label}</span>
                          </button>
                        ))
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
              {selectedAssignees.length > 0 ? (
                <div className={styles.chipList}>
                  {selectedAssignees.map((user) => (
                    <span key={user.id} className={styles.chip}>
                      {user.label}
                      <button
                        type="button"
                        className={styles.chipRemove}
                        onClick={() => removeAssignee(user.id)}
                        disabled={saving}
                        aria-label={copy.removeAssignee || copy.remove}
                        title={copy.removeAssignee || copy.remove}
                      >
                        <Icon icon="mdi:close" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className={styles.taskPlanningHint}>{copy.assigneeNone}</p>
              )}
            </div>
          </>
        );
      case "equipment":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.equipmentTitle || copy.equipment}</h3>
              <p className={layout.sectionDesc}>
                {modalCopy.equipmentDesc || copy.equipmentHint || ""}
              </p>
            </div>
            <div className={layout.fieldGrid2}>
              <div className={`${layout.field} ${layout.fieldFull}`}>
                <label className={layout.label} htmlFor="sales-task-equipment">
                  {copy.equipment}
                </label>
                <select
                  id="sales-task-equipment"
                  className={layout.input}
                  value={equipmentId}
                  onChange={(e) => setEquipmentId(e.target.value)}
                  disabled={saving || equipmentOptions.length === 0}
                >
                  <option value="">{copy.equipmentNone}</option>
                  {equipmentOptions.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.label}
                    </option>
                  ))}
                </select>
                {equipmentOptions.length === 0 ? (
                  <p className={styles.taskPlanningHint}>
                    {copy.equipmentEmpty || copy.equipmentHint}
                  </p>
                ) : null}
              </div>
            </div>
          </>
        );
      case "documents":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.documentsTitle || copy.documents}</h3>
              <p className={layout.sectionDesc}>
                {modalCopy.documentsDesc || copy.documentsHint || ""}
              </p>
            </div>
            <div
              className={`${layout.fieldStack} ${styles.taskDocDropZone} ${docsDragOver ? styles.taskDocDropZoneActive : ""}`.trim()}
              onDragOver={(event) => {
                event.preventDefault();
                if (saving || docsBusy) return;
                if (!docsDragOver) setDocsDragOver(true);
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                if (saving || docsBusy) return;
                setDocsDragOver(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                if (!event.currentTarget.contains(event.relatedTarget)) setDocsDragOver(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDocsDragOver(false);
                if (saving || docsBusy) return;
                addPendingFiles(event.dataTransfer?.files);
              }}
            >
              {docsDragOver ? (
                <div className={styles.taskDocDropHint} aria-hidden>
                  {copy.documentsDropHint || "Déposez vos fichiers ici"}
                </div>
              ) : null}
              <div className={styles.taskDocActions}>
                <input
                  ref={documentInputRef}
                  type="file"
                  multiple
                  accept={ATTACHMENT_ACCEPT}
                  className={styles.taskDocInput}
                  onChange={(e) => {
                    addPendingFiles(e.target.files);
                    e.target.value = "";
                  }}
                  disabled={saving || docsBusy}
                />
                <button
                  type="button"
                  className={styles.tasksAddTrigger}
                  onClick={() => documentInputRef.current?.click()}
                  disabled={saving || docsBusy}
                >
                  <Icon icon="mdi:paperclip" aria-hidden />
                  {copy.documentsAdd}
                </button>
              </div>
              {existingDocuments.length === 0 && pendingFiles.length === 0 ? (
                <p className={styles.taskPlanningHint}>{copy.documentsEmpty}</p>
              ) : (
                <>
                  {existingDocuments.length > 0 ? (
                    <ul className={styles.taskDocList}>
                      {existingDocuments.map((doc) => (
                        <li key={doc.id || doc.filePath} className={styles.taskDocItem}>
                          <a
                            href={toAbsoluteUrl(doc.filePath)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.taskDocLink}
                            title={copy.documentsOpen}
                          >
                            <Icon icon="mdi:file-document-outline" aria-hidden />
                            <span>{doc.fileName}</span>
                          </a>
                          <button
                            type="button"
                            className={styles.taskRemove}
                            onClick={() => markExistingDocForRemoval(doc.id)}
                            aria-label={copy.documentsRemove}
                            disabled={saving || docsBusy}
                          >
                            <Icon icon="mdi:delete-outline" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {pendingFiles.length > 0 && isPro ? (
                    <TicketVaultArchiveOptions
                      files={pendingFiles}
                      optionsByKey={vaultOptionsByKey}
                      onOptionsChange={patchVaultFileOptions}
                      onRemoveFile={removePendingFileByKey}
                      getRemoveAria={(name) => copy.documentsRemove || `Remove ${name}`}
                      hasClient={Boolean(clientId)}
                      disabled={saving || docsBusy}
                      copy={vaultArchiveCopy}
                    />
                  ) : pendingFiles.length > 0 ? (
                    <ul className={styles.taskDocList}>
                      {pendingFiles.map((file, index) => (
                        <li key={`pending-${file.name}-${index}`} className={styles.taskDocItem}>
                          <span className={styles.taskDocPending}>
                            <Icon icon="mdi:upload-outline" aria-hidden />
                            <span>{file.name}</span>
                          </span>
                          <button
                            type="button"
                            className={styles.taskRemove}
                            onClick={() => removePendingFile(index)}
                            aria-label={copy.documentsRemove}
                            disabled={saving || docsBusy}
                          >
                            <Icon icon="mdi:close" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
            </div>
          </>
        );
      case "credits":
        return (
          <>
            <div className={layout.sectionHead}>
              <h3 className={layout.sectionTitle}>{modalCopy.creditsTitle || fieldsCopy.title}</h3>
              <p className={layout.sectionDesc}>
                {modalCopy.creditsDesc || fieldsCopy.subtitle || ""}
              </p>
            </div>
            <SalesCreditDebitFields
              copy={{
                ...fieldsCopy,
                alreadyDebited: creditAlreadyLabel || fieldsCopy.alreadyDebited,
                alreadyTask: creditAlreadyLabel || fieldsCopy.alreadyTask,
              }}
              supportCredit={supportCredit}
              enabled={creditEnabled}
              onEnabledChange={setCreditEnabled}
              amounts={creditAmounts}
              onAmountsChange={setCreditAmounts}
              disabled={saving || docsBusy}
              alreadyDebited={false}
              currentSource={isEditing ? editingTaskCredits || { total: 0, packs: [] } : null}
              refundEnabled={refundEnabled}
              onRefundEnabledChange={setRefundEnabled}
              refundAmounts={refundAmounts}
              onRefundAmountsChange={setRefundAmounts}
              compact
            />
          </>
        );
      default:
        return null;
    }
  };

  const modal = open
    ? createPortal(
        <div className={layout.overlay} onClick={closeModal} role="presentation">
          <div
            className={`${layout.shell} ${layout.shellMedium}`}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sales-task-form-title"
          >
            <div className={layout.accentBar} aria-hidden />
            <header className={layout.header}>
              <div className={layout.headerMain}>
                <div className={layout.headerIconWrap} aria-hidden>
                  <Icon
                    icon={
                      isEditing
                        ? "mdi:checkbox-marked-outline"
                        : "mdi:checkbox-marked-circle-plus-outline"
                    }
                  />
                </div>
                <div className={layout.headerText}>
                  <p className={layout.eyebrow}>{modalCopy.eyebrow || copy.title}</p>
                  <h2 className={layout.title} id="sales-task-form-title">
                    {isEditing ? copy.edit : copy.add}
                  </h2>
                  <p className={layout.subtitle}>
                    {isEditing ? modalCopy.editSubtitle : modalCopy.createSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className={layout.closeBtn}
                onClick={closeModal}
                disabled={saving}
                aria-label={copy.cancel}
              >
                <CloseIcon />
              </button>
            </header>

            <form className={styles.taskModalForm} onSubmit={handleSubmit}>
              <div className={layout.body}>
                <nav className={layout.nav} aria-label={modalCopy.sectionsAria || copy.title}>
                  <UiKitSlidingIndicator variant="none" className={layout.navIndicator} />
                  {formSections.map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      className={`${layout.navItem} ${activeSection === section.id ? layout.navItemActive : ""}`}
                      onClick={() => setActiveSection(section.id)}
                      aria-current={activeSection === section.id ? "step" : undefined}
                    >
                      <Icon icon={section.icon} className={layout.navItemIcon} aria-hidden />
                      <span className={layout.navItemText}>
                        <span className={layout.navItemLabel}>{section.label}</span>
                        <span className={layout.navItemHint}>{section.description}</span>
                      </span>
                      {sectionMeta[section.id] ? <span className={layout.navBadge}>✓</span> : null}
                    </button>
                  ))}
                </nav>
                <div className={layout.content}>{renderSectionContent()}</div>
              </div>

              <footer className={layout.footer}>
                <span className={layout.footerHint}>{footerSummary}</span>
                <div className={layout.footerActions}>
                  <button
                    type="button"
                    className={layout.ghostBtn}
                    onClick={closeModal}
                    disabled={saving}
                  >
                    {copy.cancel}
                  </button>
                  <button type="submit" className={layout.primaryBtn} disabled={!canSubmit}>
                    {saving ? (
                      <>
                        <Icon icon="mdi:loading" className={layout.spinning} aria-hidden />
                        {copy.saving}
                      </>
                    ) : isEditing ? (
                      <>
                        <Icon icon="mdi:content-save-outline" aria-hidden />
                        {copy.save}
                      </>
                    ) : (
                      <>
                        <Icon icon="mdi:check" aria-hidden />
                        {copy.add}
                      </>
                    )}
                  </button>
                </div>
              </footer>
            </form>
          </div>
        </div>,
        document.getElementById("modal-root") || document.body,
      )
    : null;

  const listCopy = useMemo(() => getSalesTasksListCopy(locale), [locale]);
  const bulkCopy = listCopy.bulk;
  const localeTag = salesLocaleTag(locale);
  const referenceDayHours = getSalesReferenceDayHours(workTime);
  const usablePacks = useMemo(
    () => getUsableSupportCreditPacks(supportCredit?.packs),
    [supportCredit?.packs],
  );

  const taskHasCredit = useCallback(
    (task) =>
      Boolean(getTaskCreditBalance(sourceBalances, task?.id)) ||
      Boolean(creditDebitedSources?.has?.(`task:${task?.id}`)),
    [sourceBalances, creditDebitedSources],
  );

  const effectiveFilter = filter === "nocredit" && !canManageCredits ? "all" : filter;
  const filterCounts = useMemo(
    () => ({
      all: tasks.length,
      todo: tasks.filter((task) => !task.done).length,
      done: tasks.filter((task) => task.done).length,
      nocredit: tasks.filter((task) => !taskHasCredit(task)).length,
    }),
    [tasks, taskHasCredit],
  );
  const visibleTasks = useMemo(
    () =>
      tasks.filter((task) => {
        if (effectiveFilter === "todo") return !task.done;
        if (effectiveFilter === "done") return Boolean(task.done);
        if (effectiveFilter === "nocredit") return !taskHasCredit(task);
        return true;
      }),
    [tasks, effectiveFilter, taskHasCredit],
  );
  const visibleIds = useMemo(() => visibleTasks.map((task) => String(task.id)), [visibleTasks]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const next = prev.filter((id) => taskIds.includes(id));
      return next.length === prev.length ? prev : next;
    });
  }, [taskIds]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedTasks = useMemo(
    () => tasks.filter((task) => selectedSet.has(String(task.id))),
    [tasks, selectedSet],
  );
  const canSelect = Boolean(canManageTasks && onBulkAction);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  const someVisibleSelected = visibleIds.some((id) => selectedSet.has(id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) return prev.filter((id) => !visibleIds.includes(id));
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return [...next];
    });
  };
  const toggleSelected = (taskId) => {
    const id = String(taskId);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectionLoad = useMemo(
    () =>
      selectedTasks.reduce(
        (acc, task) => {
          const load = computeTaskWorkload(task, workTime);
          return { ms: acc.ms + load.workedMs, days: acc.days + load.days };
        },
        { ms: 0, days: 0 },
      ),
    [selectedTasks, workTime],
  );

  const debitCandidates = useMemo(
    () => (bulkOnlyMissing ? selectedTasks.filter((task) => !taskHasCredit(task)) : selectedTasks),
    [bulkOnlyMissing, selectedTasks, taskHasCredit],
  );
  const debitPlan = useMemo(
    () =>
      planBulkCreditDebits(
        debitCandidates.map((task) => String(task.id)),
        bulkPerTask,
        {
          packs: supportCredit?.packs,
          balance: supportCredit?.balance,
          packId: bulkPackId,
        },
      ),
    [debitCandidates, bulkPerTask, supportCredit?.packs, supportCredit?.balance, bulkPackId],
  );
  const refundPlan = useMemo(
    () => planBulkCreditRefunds(selectedIds, sourceBalances),
    [selectedIds, sourceBalances],
  );
  const selectedWithCredit = selectedTasks.filter((task) => taskHasCredit(task)).length;

  const openBulkDialog = (kind) => {
    if (kind === "assign") {
      setBulkAssigneeId("");
      setBulkAssignMode("replace");
    }
    if (kind === "debit") {
      setBulkPerTask("1");
      setBulkPackId(BULK_CREDIT_PACK_AUTO);
      setBulkOnlyMissing(selectedWithCredit > 0 && selectedWithCredit < selectedTasks.length);
    }
    setBulkDialog(kind);
  };

  const runBulk = async (action, extra = {}) => {
    if (!onBulkAction || selectedTasks.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const ok = await onBulkAction({
        action,
        taskIds: selectedTasks.map((task) => String(task.id)),
        ...extra,
      });
      if (ok !== false) {
        setBulkDialog(null);
        if (action === "remove") setSelectedIds([]);
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const confirmBulkAssign = () => {
    const assignee = userOptions.find((user) => user.id === String(bulkAssigneeId));
    if (!assignee) return;
    runBulk("assign", { assignee, mode: bulkAssignMode });
  };

  const weekdayOf = (value) => (formatWeekdayShort ? formatWeekdayShort(value) : "");
  const dayHoursLabel = (hours) => formatDayHoursNumber(hours, localeTag);

  const scheduleFor = (task) => {
    const joiner = copy.rangeJoiner || "→";
    const startAt = task?.startAt || null;
    const endAt = task?.endAt || null;
    if (!startAt && !endAt) return { text: listCopy.unscheduled, empty: true };
    const prefix = (value, label) => [weekdayOf(value), label].filter(Boolean).join(" ");
    if (startAt && endAt && sameLocalDay(startAt, endAt)) {
      const day = prefix(startAt, formatDate ? formatDate(startAt) : formatDateTime(startAt));
      return {
        text: `${day} · ${formatTime(startAt)} ${joiner} ${formatTime(endAt)}`,
        empty: false,
      };
    }
    if (startAt && endAt) {
      return {
        text: `${prefix(startAt, formatDateTime(startAt))} ${joiner} ${prefix(endAt, formatDateTime(endAt))}`,
        empty: false,
      };
    }
    const only = startAt || endAt;
    return { text: prefix(only, formatDateTime(only)), empty: false };
  };

  const workedFor = (task) => {
    if (!formatDurationMs) return null;
    const load = computeTaskWorkload(task, workTime);
    if (load.mode === "none") return null;
    const detail = load.segments
      .map((segment) =>
        segment.skipped
          ? interpolate(listCopy.daysSkipped, { day: weekdayOf(segment.dayStart) })
          : `${weekdayOf(segment.dayStart)} ${formatDurationMs(segment.workedMs)} / ${dayHoursLabel(
              segment.standardHours > 0 ? segment.standardHours : referenceDayHours,
            )} h`,
      )
      .join(" · ");
    return {
      hours: formatDurationMs(load.workedMs),
      days: formatWorkDays ? formatWorkDays(load.days) : "",
      tooltip: detail ? interpolate(listCopy.daysTooltip, { detail }) : "",
    };
  };

  const metaFor = (task) => {
    const parts = [];
    const created = formatRelativeLabel(task.createdAt, copy);
    if (created) {
      parts.push(
        [
          interpolate(listCopy.metaCreated, { when: created }),
          task.createdByLabel ? interpolate(listCopy.metaBy, { name: task.createdByLabel }) : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
    const updatedAt = task.updatedAt && task.updatedAt !== task.createdAt ? task.updatedAt : null;
    const updated = formatRelativeLabel(updatedAt, copy);
    if (updated) {
      parts.push(
        [
          interpolate(listCopy.metaUpdated, { when: updated }),
          task.updatedByLabel ? interpolate(listCopy.metaBy, { name: task.updatedByLabel }) : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
    return parts.join(" · ");
  };

  const filterDefs = [
    { key: "all", label: listCopy.filterAll },
    { key: "todo", label: listCopy.filterTodo },
    { key: "done", label: listCopy.filterDone },
    ...(canManageCredits ? [{ key: "nocredit", label: listCopy.filterNoCredit }] : []),
  ];
  const busy = saving || docsBusy || bulkBusy;
  const selectedAssignee = userOptions.find((user) => user.id === String(bulkAssigneeId));
  const selectionLabel = interpolate(
    selectedTasks.length === 1 ? bulkCopy.selectedOne : bulkCopy.selectedMany,
    { count: String(selectedTasks.length) },
  );
  const anySelectedTodo = selectedTasks.some((task) => !task.done);
  const anySelectedDone = selectedTasks.some((task) => task.done);
  const debitAmount = Math.max(0, Math.floor(Number(bulkPerTask) || 0));
  const nowMs = Date.now();

  return (
    <div
      className={
        variant === "pane"
          ? styles.tasksInPane
          : variant === "side"
            ? styles.tasksInSide
            : styles.tasksInChat
      }
    >
      <div className={styles.tasksInChatHead}>
        <div className={styles.tasksInChatTitle}>
          <Icon icon="mdi:checkbox-marked-outline" aria-hidden />
          <span>{copy.title}</span>
          <span className={styles.sectionMeta}>
            {tasks.filter((t) => t.done).length}/{tasks.length}
            {saving ? ` · ${copy.saving}` : ""}
          </span>
        </div>
        {canManageTasks ? (
          <button
            type="button"
            className={styles.tasksAddTrigger}
            onClick={openCreateModal}
            disabled={busy}
          >
            <Icon icon="mdi:plus" aria-hidden />
            {copy.add}
          </button>
        ) : null}
      </div>

      {tasks.length > 0 ? (
        <div className={styles.taskToolbar}>
          {canSelect ? (
            <label className={styles.taskSelectAll} title={listCopy.selectAll}>
              <input
                type="checkbox"
                checked={allVisibleSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected;
                }}
                onChange={toggleSelectAll}
                disabled={visibleIds.length === 0}
                aria-label={listCopy.selectAll}
              />
            </label>
          ) : null}
          <div className={styles.taskFilters} role="group" aria-label={listCopy.filtersAria}>
            {filterDefs.map((def) => (
              <button
                key={def.key}
                type="button"
                className={`${styles.taskFilterBtn} ${effectiveFilter === def.key ? styles.taskFilterBtnActive : ""}`.trim()}
                aria-pressed={effectiveFilter === def.key}
                onClick={() => setFilter(def.key)}
                title={def.key !== "all" && canReorderAll ? listCopy.reorderFiltered : undefined}
              >
                {def.label}
                <span className={styles.taskFilterCount}>{filterCounts[def.key]}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {canSelect && selectedTasks.length > 0 ? (
        <div className={styles.taskBulkBar} role="toolbar" aria-label={bulkCopy.aria}>
          <div className={styles.taskBulkInfo}>
            <strong>{selectionLabel}</strong>
            {selectionLoad.ms > 0 && formatDurationMs ? (
              <span>
                {formatDurationMs(selectionLoad.ms)}
                {formatWorkDays ? ` · ${formatWorkDays(selectionLoad.days)}` : ""}
              </span>
            ) : null}
          </div>
          <div className={styles.taskBulkActions}>
            {anySelectedTodo ? (
              <button
                type="button"
                className={styles.taskBulkBtn}
                onClick={() => runBulk("done")}
                disabled={busy}
              >
                <Icon icon="mdi:check-all" aria-hidden />
                {bulkCopy.markDone}
              </button>
            ) : null}
            {anySelectedDone ? (
              <button
                type="button"
                className={styles.taskBulkBtn}
                onClick={() => runBulk("todo")}
                disabled={busy}
              >
                <Icon icon="mdi:restore" aria-hidden />
                {bulkCopy.markTodo}
              </button>
            ) : null}
            <button
              type="button"
              className={styles.taskBulkBtn}
              onClick={() => openBulkDialog("assign")}
              disabled={busy || userOptions.length === 0}
            >
              <Icon icon="mdi:account-arrow-right-outline" aria-hidden />
              {bulkCopy.assign}
            </button>
            {canManageCredits ? (
              <button
                type="button"
                className={styles.taskBulkBtn}
                onClick={() => openBulkDialog("debit")}
                disabled={busy}
              >
                <Icon icon="mdi:ticket-percent-outline" aria-hidden />
                {bulkCopy.debit}
              </button>
            ) : null}
            {canManageCredits && selectedWithCredit > 0 ? (
              <button
                type="button"
                className={styles.taskBulkBtn}
                onClick={() => openBulkDialog("refund")}
                disabled={busy}
              >
                <Icon icon="mdi:cash-refund" aria-hidden />
                {bulkCopy.refund}
              </button>
            ) : null}
            <button
              type="button"
              className={`${styles.taskBulkBtn} ${styles.taskBulkBtnDanger}`}
              onClick={() => openBulkDialog("remove")}
              disabled={busy}
            >
              <Icon icon="mdi:delete-outline" aria-hidden />
              {bulkCopy.remove}
            </button>
          </div>
          <button
            type="button"
            className={styles.taskBulkClear}
            onClick={() => setSelectedIds([])}
            aria-label={bulkCopy.clear}
            title={bulkCopy.clear}
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        </div>
      ) : null}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={visibleIds}
          strategy={taskListIsGrid ? rectSortingStrategy : verticalListSortingStrategy}
        >
          <ul ref={taskListRef} className={styles.taskChatList}>
            {tasks.length === 0 ? <li className={styles.taskChatEmpty}>{copy.empty}</li> : null}
            {tasks.length > 0 && visibleTasks.length === 0 ? (
              <li className={styles.taskChatEmpty}>{listCopy.emptyFiltered}</li>
            ) : null}
            {visibleTasks.map((task) => {
              const taskId = String(task.id);
              const typeLabel = typeLabels[task.eventType] || typeLabels[task.type] || null;
              const creditBalance = getTaskCreditBalance(sourceBalances, task.id);
              const creditActive = taskHasCredit(task);
              const creditedCount = Number(creditBalance?.total) || (creditActive ? 1 : 0);
              const assigneeList =
                Array.isArray(task.assignees) && task.assignees.length > 0
                  ? task.assignees
                  : task.assigneeId
                    ? [{ id: task.assigneeId, label: task.assigneeLabel }]
                    : [];
              const assigneeLabels = assigneeList
                .map(
                  (entry) =>
                    (entry.id && userOptions.find((u) => u.id === String(entry.id))?.label) ||
                    entry.label ||
                    entry.id,
                )
                .filter(Boolean);
              const docs = Array.isArray(task.documents) ? task.documents : [];
              const equipmentLabel =
                (task.equipmentId &&
                  equipmentOptions.find((eq) => eq.id === String(task.equipmentId))?.label) ||
                task.equipmentLabel ||
                null;
              const taskBreaks = task.startAt && task.endAt ? normalizeTaskBreaks(task.breaks) : [];
              const taskBreakTotalMs = taskBreaks.length > 0 ? taskBreakMs(task) : 0;
              const breakRanges = taskBreaks.map((entry) =>
                formatTaskBreakRange(entry, {
                  formatDateTime,
                  formatTime,
                  joiner: copy.rangeJoiner,
                  referenceAt: task.startAt,
                }),
              );
              const breakDuration = formatDurationMs ? formatDurationMs(taskBreakTotalMs) : "";
              const breakLabel =
                taskBreaks.length === 0
                  ? null
                  : taskBreaks.length === 1
                    ? interpolate(listCopy.breakOne, { duration: breakDuration })
                    : interpolate(listCopy.breakMany, {
                        count: String(taskBreaks.length),
                        duration: breakDuration,
                      });
              const deadline = taskDeadlineMs(task);
              const overdue = !task.done && deadline != null && deadline < nowMs;
              return (
                <SortableTaskRow
                  key={taskId}
                  id={taskId}
                  canDrag={canReorder}
                  justAdded={justAddedTaskIds.includes(taskId)}
                  disabled={busy}
                  reorderAria={copy.reorder || copy.reorderAria || "Reorder task"}
                >
                  {canSelect ? (
                    <label className={styles.taskSelect}>
                      <input
                        type="checkbox"
                        checked={selectedSet.has(taskId)}
                        onChange={() => toggleSelected(taskId)}
                        aria-label={interpolate(listCopy.selectTask, { label: task.label })}
                      />
                    </label>
                  ) : null}
                  <SalesTaskCard
                    label={task.label}
                    description={task.description}
                    typeLabel={typeLabel}
                    done={Boolean(task.done)}
                    overdue={overdue}
                    selected={selectedSet.has(taskId)}
                    schedule={scheduleFor(task)}
                    worked={workedFor(task)}
                    breakLabel={breakLabel}
                    breakTitle={[copy.breaksTitle, ...breakRanges].filter(Boolean).join("\n")}
                    assignees={
                      assigneeLabels.length > 0 ? assigneeLabels.join(", ") : copy.assigneeNone
                    }
                    assigneesEmpty={assigneeLabels.length === 0}
                    credits={
                      canManageCredits
                        ? {
                            active: creditActive,
                            label: creditActive
                              ? interpolate(
                                  creditedCount === 1 ? listCopy.creditsOne : listCopy.creditsMany,
                                  { count: String(creditedCount) },
                                )
                              : listCopy.creditsNone,
                            title: (creditBalance?.packs || [])
                              .map((pack) => `${pack.label || "Pack"} : ${pack.amount}`)
                              .join("\n"),
                          }
                        : null
                    }
                    equipmentLabel={equipmentLabel}
                    documents={docs.map((doc) => ({
                      key: String(doc.id || doc.filePath),
                      href: toAbsoluteUrl(doc.filePath),
                      label: doc.fileName || copy.documents,
                    }))}
                    meta={metaFor(task)}
                    statusLabels={{
                      done: listCopy.statusDone,
                      todo: listCopy.statusTodo,
                      overdue: listCopy.statusOverdue,
                    }}
                    copy={copy}
                    canManage={canManageTasks}
                    disabled={busy}
                    onToggleDone={() => canManageTasks && onToggleTask?.(task.id)}
                    onEdit={() => openEditModal(task)}
                    onRemove={() => setTaskToDelete(task)}
                  />
                </SortableTaskRow>
              );
            })}
          </ul>
        </SortableContext>
      </DndContext>

      {modal}

      <TicketConfirmModal
        open={Boolean(taskToDelete)}
        title={copy.removeConfirmTitle}
        message={deleteMessage}
        confirmLabel={copy.removeConfirm}
        cancelLabel={copy.cancel}
        variant="danger"
        icon="mdi:delete-outline"
        loading={saving}
        onClose={() => {
          if (!saving) setTaskToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
      />

      <TicketConfirmModal
        open={bulkDialog === "assign"}
        title={bulkCopy.assignTitle}
        message={interpolate(bulkCopy.assignSubtitle, { count: String(selectedTasks.length) })}
        confirmLabel={bulkCopy.assignConfirm}
        cancelLabel={bulkCopy.cancel}
        icon="mdi:account-arrow-right-outline"
        confirmIcon="mdi:account-check-outline"
        loading={bulkBusy}
        confirmDisabled={!selectedAssignee}
        onClose={() => !bulkBusy && setBulkDialog(null)}
        onConfirm={confirmBulkAssign}
      >
        <div className={styles.bulkForm}>
          <label className={styles.bulkField}>
            <span>{bulkCopy.assignAgent}</span>
            <select
              value={bulkAssigneeId}
              onChange={(e) => setBulkAssigneeId(e.target.value)}
              disabled={bulkBusy}
            >
              <option value="">{bulkCopy.assignChoose}</option>
              {userOptions.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.label}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.bulkChoices} role="radiogroup">
            {["replace", "add"].map((mode) => (
              <label key={mode} className={styles.bulkChoice}>
                <input
                  type="radio"
                  name="sales-bulk-assign-mode"
                  value={mode}
                  checked={bulkAssignMode === mode}
                  onChange={() => setBulkAssignMode(mode)}
                  disabled={bulkBusy}
                />
                {mode === "replace" ? bulkCopy.assignReplace : bulkCopy.assignAdd}
              </label>
            ))}
          </div>
        </div>
      </TicketConfirmModal>

      <TicketConfirmModal
        open={bulkDialog === "debit"}
        title={bulkCopy.debitTitle}
        message={bulkCopy.debitSubtitle}
        confirmLabel={interpolate(bulkCopy.debitConfirm, { total: String(debitPlan.requested) })}
        cancelLabel={bulkCopy.cancel}
        icon="mdi:ticket-percent-outline"
        confirmIcon="mdi:ticket-percent-outline"
        loading={bulkBusy}
        confirmDisabled={debitPlan.plan.length === 0 || debitPlan.missing > 0}
        onClose={() => !bulkBusy && setBulkDialog(null)}
        onConfirm={() => runBulk("debit", { plan: debitPlan.plan })}
      >
        <div className={styles.bulkForm}>
          <div className={styles.bulkFieldRow}>
            <label className={styles.bulkField}>
              <span>{bulkCopy.debitPerTask}</span>
              <input
                type="number"
                min={1}
                max={99}
                step={1}
                value={bulkPerTask}
                onChange={(e) => setBulkPerTask(e.target.value)}
                disabled={bulkBusy}
              />
            </label>
            {usablePacks.length > 0 ? (
              <label className={styles.bulkField}>
                <span>{bulkCopy.debitPack}</span>
                <select
                  value={bulkPackId}
                  onChange={(e) => setBulkPackId(e.target.value)}
                  disabled={bulkBusy}
                >
                  <option value={BULK_CREDIT_PACK_AUTO}>{bulkCopy.debitPackAuto}</option>
                  {usablePacks.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {interpolate(bulkCopy.debitPackOption, {
                        label: pack.label || "Pack",
                        count: String(Number(pack.remaining_amount) || 0),
                      })}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          {selectedWithCredit > 0 ? (
            <label className={styles.bulkChoice}>
              <input
                type="checkbox"
                checked={bulkOnlyMissing}
                onChange={(e) => setBulkOnlyMissing(e.target.checked)}
                disabled={bulkBusy}
              />
              {interpolate(bulkCopy.debitOnlyMissing, {
                count: String(selectedTasks.length - selectedWithCredit),
                total: String(selectedTasks.length),
              })}
            </label>
          ) : null}
          {debitCandidates.length === 0 || debitAmount <= 0 ? (
            <p className={styles.bulkNote}>{bulkCopy.debitNothing}</p>
          ) : (
            <p className={styles.bulkSummary}>
              {interpolate(bulkCopy.debitTotal, {
                total: String(debitPlan.requested),
                count: String(debitCandidates.length),
                balance: String(Number(supportCredit?.balance) || 0),
              })}
            </p>
          )}
          {debitPlan.missing > 0 ? (
            <p className={styles.bulkError} role="alert">
              {interpolate(bulkCopy.debitInsufficient, { missing: String(debitPlan.missing) })}
            </p>
          ) : null}
        </div>
      </TicketConfirmModal>

      <TicketConfirmModal
        open={bulkDialog === "refund"}
        title={bulkCopy.refundTitle}
        message={bulkCopy.refundSubtitle}
        confirmLabel={interpolate(bulkCopy.refundConfirm, { total: String(refundPlan.total) })}
        cancelLabel={bulkCopy.cancel}
        icon="mdi:cash-refund"
        confirmIcon="mdi:cash-refund"
        loading={bulkBusy}
        confirmDisabled={refundPlan.plan.length === 0}
        onClose={() => !bulkBusy && setBulkDialog(null)}
        onConfirm={() => runBulk("refund", { plan: refundPlan.plan })}
      >
        {refundPlan.plan.length === 0 ? (
          <p className={styles.bulkNote}>{bulkCopy.refundNothing}</p>
        ) : (
          <div className={styles.bulkForm}>
            <p className={styles.bulkSummary}>
              {interpolate(bulkCopy.refundSummary, {
                total: String(refundPlan.total),
                count: String(refundPlan.plan.length),
              })}
            </p>
            <ul className={styles.bulkList}>
              {refundPlan.plan.map((row) => {
                const task = tasks.find((entry) => String(entry.id) === row.taskId);
                return (
                  <li key={row.taskId}>
                    <span>{task?.label || row.taskId}</span>
                    <strong>
                      {interpolate(row.total === 1 ? listCopy.creditsOne : listCopy.creditsMany, {
                        count: String(row.total),
                      })}
                    </strong>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </TicketConfirmModal>

      <TicketConfirmModal
        open={bulkDialog === "remove"}
        title={interpolate(bulkCopy.removeTitle, { count: String(selectedTasks.length) })}
        message={bulkCopy.removeMessage}
        confirmLabel={bulkCopy.removeConfirm}
        cancelLabel={bulkCopy.cancel}
        variant="danger"
        icon="mdi:delete-outline"
        loading={bulkBusy}
        onClose={() => !bulkBusy && setBulkDialog(null)}
        onConfirm={() => runBulk("remove")}
      />
    </div>
  );
}
