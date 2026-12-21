import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import {
  addTicketAssignee,
  addTicketTag,
  addTicketWatcher,
  deleteTicket,
  fetchTicket,
  fetchSalesForm,
  fetchSalesTicketCategories,
  removeTicketAssignee,
  removeTicketTag,
  removeTicketWatcher,
  updateTicket,
  consumeTicketSupportCredits,
  refundTicketSupportCredits,
  uploadTicketTaskAttachments,
  deleteTicketAttachment,
} from "../../../api/tickets/tickets";
import { fetchClientsList, fetchContactsList } from "../../../api/clients/clients";
import { fetchActiveUsers } from "../../../api/platform/users";
import { fetchTeamsForPlanning } from "../../../api/platform/teams";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { usePermissions } from "../../../contexts/PermissionsContext";
import { useAuthContext } from "../../../contexts/AuthContext";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import ProFeatureBadge from "../../Misc/ProFeature/ProFeatureBadge";
import {
  resolveSalesKind,
  buildSalesFormFieldEntries,
  buildSalesFormFieldLabelMap,
  buildSalesFormFieldTypeMap,
  enrichSalesFormLinkedEntries,
  computeSalesTaskStats,
} from "../../../utils/tickets/salesTicketUtils";
import { fetchSalesWorkTime } from "../../../api/tickets/salesWorkTime";
import { normalizeSalesWorkTime } from "../../../utils/tickets/salesWorkTime";
import {
  reconcileSalesTaskPlanningEvent,
  deleteSalesTaskPlanningEvents,
} from "../../../utils/tickets/salesTaskPlanningEvent";
import { interpolate } from "../../../i18n/translate";
import SmartTooltip from "../../SmartTooltip";
import { getTicketDetailCopy } from "../detail/ticketDetailPageI18n";
import { getTicketSalesDetailCopy } from "./ticketSalesDetailI18n";
import { formatTicketCategoryDisplay, isFormCategorySlug } from "../ticketCategoryDisplay";
import {
  getEquipmentPickerLabel,
  getEquipmentSearchText,
  loadClientEquipments,
  serializeEquipmentInfo,
} from "../ticketEquipmentUtils";
import TicketChatPanel from "../detail/TicketChatPanel";
import SalesTasksPanel from "./SalesTasksPanel";
import SalesPaneResizer, { readStoredTasksPaneWidth, tasksPaneTrack } from "./SalesPaneResizer";
import { getSalesTasksListCopy } from "./salesTasksListI18n";
import TicketTagSuggestField from "../detail/TicketTagSuggestField";
import SalesCreditDebitModal from "./SalesCreditDebitModal";
import { getTaskCreditBalance, getTaskCreditSourceKey } from "./SalesCreditDebitFields";
import TicketConfirmModal from "../TicketConfirmModal";
import SalesFormFieldValue from "./SalesFormFieldValue";
import SalesFormFieldsRenderer, {
  buildDynamicFieldLines,
  filterVisibleFields,
  validateDynamicFields,
} from "./SalesFormFieldsRenderer";
import { isFileField, isLayoutField } from "../../../utils/tickets/salesFormFieldTypes";
import td from "../detail/TicketDetailPage.module.css";
import fs from "../create/TicketCreatePage.module.css";
import heroStyles from "../../EnterprisesPage/EnterpriseDetailPage.module.css";
import DetailActionBar from "../../shared/DetailActionBar/DetailActionBar";
import styles from "./TicketSalesDetailPage.module.css";
import TicketDetailPageSkeleton from "../detail/TicketDetailPageSkeleton";
import SalesTaskReportCapture from "./SalesTaskReportCapture";
import SalesTaskExportModal from "./SalesTaskExportModal";
import { getSalesTaskExportCopy } from "./salesTaskExportI18n";
import { normalizeTaskBreaks } from "../../../utils/tickets/salesTaskBreaks";
import { fetchReportBranding } from "../../../api/reporting/reportBranding";
import { exportTaskReportPdfFromElement } from "../../ReportsPage/exportBrandedReportPdfFromElement";
import {
  buildSalesTaskReportModel,
  downloadSalesTasksCsv,
} from "../../../utils/tickets/salesTaskReportExport";
import { usePlanningEventTypes } from "../../PlanningPage/usePlanningEventTypes";
import { getPlanningEventFormCopy } from "../../PlanningPage/planningEventFormI18n";
import { AddIcon, CloseIcon } from "../../Misc/Icons/AppIcons";

function normalizeStatus(status) {
  return status === "open" ? "new" : status;
}

function clampProgress(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function resolveFormData(ticket) {
  return ticket?.sales_form_data || ticket?.salesFormData || null;
}

function normalizePmTasks(formData) {
  const raw = Array.isArray(formData?.pmTasks) ? formData.pmTasks : [];
  return raw
    .map((task, index) => {
      const assigneesRaw = Array.isArray(task?.assignees) ? task.assignees : [];
      let assignees = assigneesRaw
        .map((entry) => ({
          id: String(entry?.id || entry?.userId || entry?.user_id || "").trim(),
          label: String(entry?.label || entry?.name || entry?.username || "").trim() || null,
        }))
        .filter((entry) => entry.id);
      const legacyId = task?.assigneeId || task?.assignee_id || null;
      if (assignees.length === 0 && legacyId) {
        assignees = [
          {
            id: String(legacyId),
            label: String(task?.assigneeLabel || task?.assignee_label || "").trim() || null,
          },
        ];
      }
      const primary = assignees[0] || null;
      return {
        id: String(task?.id || `task-${index + 1}`),
        label: String(task?.label || "").trim(),
        description: String(task?.description || "").trim() || null,
        done: Boolean(task?.done),
        assignees,
        assigneeId: primary?.id || null,
        assigneeLabel: primary?.label || null,
        startAt: task?.startAt || task?.start_at || null,
        endAt: task?.endAt || task?.end_at || null,
        breaks: normalizeTaskBreaks(task?.breaks),
        eventType: String(task?.eventType || task?.event_type || task?.type || "").trim() || null,
        planningEventId: task?.planningEventId || task?.planning_event_id || null,
        equipmentId: task?.equipmentId || task?.equipment_id || null,
        equipmentLabel: String(task?.equipmentLabel || task?.equipment_label || "").trim() || null,
        createdById: task?.createdById || task?.created_by_id || null,
        createdByLabel: String(task?.createdByLabel || task?.created_by_label || "").trim() || null,
        updatedById: task?.updatedById || task?.updated_by_id || null,
        updatedByLabel: String(task?.updatedByLabel || task?.updated_by_label || "").trim() || null,
        createdAt: task?.createdAt || task?.created_at || null,
        updatedAt:
          task?.updatedAt || task?.updated_at || task?.createdAt || task?.created_at || null,
        documents: [],
      };
    })
    .filter((task) => task.label);
}

function normalizeTaskDocument(attachment) {
  if (!attachment) return null;
  const id = attachment.id || null;
  const fileName =
    attachment.file_name || attachment.fileName || attachment.filename || attachment.name || "file";
  const filePath =
    attachment.file_path || attachment.filePath || attachment.path || attachment.url || "";
  return {
    id,
    fileName,
    filePath,
    mimeType: attachment.mime_type || attachment.mimeType || null,
    fileSize: attachment.file_size ?? attachment.fileSize ?? null,
    createdAt: attachment.created_at || attachment.createdAt || null,
    taskId: attachment.task_id || attachment.taskId || null,
  };
}

function attachDocumentsToTasks(tasks, attachments) {
  const list = Array.isArray(tasks) ? tasks : [];
  const docs = (Array.isArray(attachments) ? attachments : [])
    .map(normalizeTaskDocument)
    .filter((doc) => doc?.taskId && doc.filePath);
  return list.map((task) => ({
    ...task,
    documents: docs.filter((doc) => String(doc.taskId) === String(task.id)),
  }));
}

function buildPmTasksFromTicket(ticket, formDataOverride) {
  const formData = formDataOverride || resolveFormData(ticket) || {};
  return attachDocumentsToTasks(normalizePmTasks(formData), ticket?.attachments);
}

function userLabel(user) {
  if (!user || typeof user !== "object") return "";
  return (
    user.ticket_helpdesk_display_name ||
    user.display_name ||
    user.username ||
    user.name ||
    user.nom ||
    user.email ||
    ""
  );
}

function getContactLabel(contact) {
  if (!contact) return "";
  return (
    `${contact.prenom || contact.first_name || ""} ${contact.nom || contact.last_name || ""}`.trim() ||
    contact.email ||
    String(contact.id || "")
  );
}

function hydrateComments(ticket) {
  const comments = Array.isArray(ticket?.comments) ? ticket.comments : [];
  const ticketAttachments = Array.isArray(ticket?.attachments) ? ticket.attachments : [];
  return comments.map((comment) => {
    const own = Array.isArray(comment.attachments) ? comment.attachments : [];
    const linked = ticketAttachments.filter(
      (att) => String(att.comment_id || att.commentId || "") === String(comment.id || ""),
    );
    const merged = [...own];
    linked.forEach((att) => {
      if (!merged.some((item) => String(item.id || item.path) === String(att.id || att.path)))
        merged.push(att);
    });
    return { ...comment, attachments: merged };
  });
}

function truncateLogText(value, max = 140) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

function htmlToPlainText(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSalesActivityLog(ticket, users, contacts, detailCopy) {
  if (!ticket) return [];
  const entries = [];
  const emptyValue = detailCopy.activity?.emptyValue || "—";
  const resolveActor = (userId, fallback = detailCopy.authorSystem) => {
    if (!userId) return fallback;
    const fromUsers = (Array.isArray(users) ? users : []).find(
      (u) => String(u.id) === String(userId),
    );
    const label = userLabel(fromUsers);
    return label || fallback;
  };
  const resolveUser = (id) => {
    if (id == null || id === "") return emptyValue;
    const fromUsers = (Array.isArray(users) ? users : []).find((u) => String(u.id) === String(id));
    return userLabel(fromUsers) || String(id);
  };
  const resolveContact = (id) => {
    if (id == null || id === "") return emptyValue;
    const fromContacts = (Array.isArray(contacts) ? contacts : []).find(
      (c) => String(c.id) === String(id),
    );
    const label = getContactLabel(fromContacts);
    if (label) return label;
    return interpolate(detailCopy.activity.contactFallback || "Contact #{id}", { id: String(id) });
  };
  const resolveFieldValue = (field, value) => {
    if (value == null || value === "") return emptyValue;
    if (
      field === "assigned_user_id" ||
      field === "assignee" ||
      field === "requester_user_id" ||
      field === "watcher"
    ) {
      return resolveUser(value);
    }
    if (field === "requester_contact_id") {
      return resolveContact(value);
    }
    return String(value);
  };

  if (ticket.created_at) {
    entries.push({
      id: `created-${ticket.id}`,
      at: ticket.created_at,
      kind: "created",
      icon: "mdi:ticket-outline",
      label: detailCopy.activity.created,
      actor: resolveActor(ticket.created_by),
      detail: ticket.title || "",
    });
  }

  (Array.isArray(ticket.statusHistory) ? ticket.statusHistory : []).forEach((row) => {
    const oldLabel = row.old_status
      ? detailCopy.getStatusLabel(row.old_status === "open" ? "new" : row.old_status)
      : null;
    const newLabel = detailCopy.getStatusLabel(row.new_status === "open" ? "new" : row.new_status);
    const rawNote = String(row.note || "").trim();
    const noteKey = rawNote.toLowerCase();
    const isUselessNote =
      !rawNote ||
      noteKey === "tickand update" ||
      noteKey === "ticket update" ||
      noteKey === "bulk update" ||
      noteKey === "tickand creation" ||
      noteKey.startsWith("tickand creation (");
    entries.push({
      id: `status-${row.id}`,
      at: row.created_at,
      kind: "status",
      icon: "mdi:swap-horizontal",
      label: oldLabel
        ? interpolate(detailCopy.activity.statusTransition, { oldLabel, newLabel })
        : interpolate(detailCopy.activity.statusChange, { newLabel }),
      actor: resolveActor(row.changed_by),
      detail: isUselessNote ? "" : rawNote,
    });
  });

  (Array.isArray(ticket.activityHistory) ? ticket.activityHistory : []).forEach((row) => {
    const action = String(row?.action || "");
    const field = String(row?.field || "");
    const fieldLabel =
      detailCopy.activity.fields?.[field] ||
      field ||
      detailCopy.activity.fields?.unknown ||
      "Field";
    let label = action;
    let icon = "mdi:history";
    let kind = "field";
    if (action === "field_changed") {
      icon = "mdi:pencil-outline";
      label = interpolate(detailCopy.activity.fieldChanged, {
        field: fieldLabel,
        oldValue: resolveFieldValue(field, row?.old_value),
        newValue: resolveFieldValue(field, row?.new_value),
      });
    } else if (action === "assignee_added") {
      kind = "assignee";
      icon = "mdi:account-plus-outline";
      label = interpolate(detailCopy.activity.assigneeAdded, { name: resolveUser(row?.new_value) });
    } else if (action === "assignee_removed") {
      kind = "assignee";
      icon = "mdi:account-minus-outline";
      label = interpolate(detailCopy.activity.assigneeRemoved, {
        name: resolveUser(row?.old_value),
      });
    } else if (action === "watcher_added") {
      kind = "watcher";
      icon = "mdi:eye-plus-outline";
      label = interpolate(detailCopy.activity.watcherAdded, { name: resolveUser(row?.new_value) });
    } else if (action === "watcher_removed") {
      kind = "watcher";
      icon = "mdi:eye-minus-outline";
      label = interpolate(detailCopy.activity.watcherRemoved, {
        name: resolveUser(row?.old_value),
      });
    } else if (action === "tag_added") {
      kind = "tag";
      icon = "mdi:tag-plus-outline";
      label = interpolate(detailCopy.activity.tagAdded, { label: String(row?.new_value || "") });
    } else if (action === "tag_removed") {
      kind = "tag";
      icon = "mdi:tag-remove-outline";
      label = interpolate(detailCopy.activity.tagRemoved, { label: String(row?.old_value || "") });
    } else if (action === "deleted") {
      kind = "deleted";
      icon = "mdi:trash-can-outline";
      label = detailCopy.activity.deleted;
    } else if (action === "restored") {
      kind = "restored";
      icon = "mdi:restore";
      label = detailCopy.activity.restored;
    }
    entries.push({
      id: `activity-${row.id}`,
      at: row.created_at,
      kind,
      icon,
      label,
      actor: resolveActor(row.actor_user_id),
      detail: "",
    });
  });

  (Array.isArray(ticket.comments) ? ticket.comments : []).forEach((comment) => {
    const plainContent = htmlToPlainText(comment?.content);
    if (comment.is_internal) {
      entries.push({
        id: `internal-${comment.id}`,
        at: comment.created_at,
        kind: "internal",
        icon: "mdi:lock-outline",
        label: detailCopy.activity.internalNote,
        actor: resolveActor(comment.author_user_id, comment.author_name || detailCopy.authorAgent),
        detail: plainContent,
      });
      return;
    }
    entries.push({
      id: `comment-${comment.id}`,
      at: comment.created_at,
      kind: "comment",
      icon: "mdi:message-reply-text-outline",
      label: detailCopy.activity.publicReply,
      actor: resolveActor(comment.author_user_id, comment.author_name || detailCopy.authorAgent),
      detail: plainContent,
    });
  });

  return entries
    .filter((entry) => entry.at)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

function RightPaneStaticSection({
  title,
  titleId,
  count = 0,
  headerExtra = null,
  sectionClassName = "",
  bodyClassName = "",
  children,
}) {
  const showCount = Number(count) > 0;
  return (
    <section className={`${heroStyles.sidebarSection} ${sectionClassName}`.trim()}>
      <div className={heroStyles.sidebarInfoHeader}>
        <span className={heroStyles.sidebarInfoTitle} id={titleId}>
          {title}
          {showCount ? (
            <span className={heroStyles.sidebarSectionCount}>{Number(count)}</span>
          ) : null}
        </span>
        {headerExtra ? <span className={td.rightPaneCollapseHeaderEnd}>{headerExtra}</span> : null}
      </div>
      <div
        className={`${heroStyles.sidebarBody} ${td.rightPaneSectionBody} ${bodyClassName}`.trim()}
      >
        {children}
      </div>
    </section>
  );
}

const SALES_TYPE_OPTIONS = [
  { key: "prestation", icon: "mdi:briefcase-outline" },
  { key: "installation", icon: "mdi:tools" },
];

export default function TicketSalesDetailPage({ onNavigate, ticketData }) {
  const locale = useAppLocale();
  const { can } = usePermissions();
  const { user } = useAuthContext();
  const { isCommunity, isPro } = useVeritasEdition();
  const [workTime, setWorkTime] = useState(() => normalizeSalesWorkTime(null));
  const copy = useMemo(() => getTicketSalesDetailCopy(locale, { workTime }), [locale, workTime]);
  const exportCopy = useMemo(() => getSalesTaskExportCopy(locale), [locale]);

  useEffect(() => {
    let cancelled = false;
    fetchSalesWorkTime()
      .then((data) => {
        if (!cancelled) setWorkTime(normalizeSalesWorkTime(data));
      })
      .catch(() => {
        // Réglage indisponible : la journée type par défaut (8 h, 7 h le vendredi) reste.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const detailCopy = useMemo(() => getTicketDetailCopy(locale), [locale]);
  const tasksListCopy = useMemo(() => getSalesTasksListCopy(locale), [locale]);
  const currentUserId = useMemo(() => user?.id || user?.uuid || user?.user_id || null, [user]);
  const canDeleteTicket = can("sales_detail.delete");
  const canReport = can("sales_detail.report");
  const canPublicReply = can("sales_detail.public_reply");
  const canEditMessages = can("sales_detail.edit_messages");
  const canDeleteAttachments = can("sales_detail.delete_attachments");
  const canRequestValidation = can("sales_detail.request_validation");
  const canTasks = can("sales_detail.tasks");
  const canEditForm = can("sales.edit") || can("sales_detail.tasks") || can("tickets.edit");
  const ticketId = ticketData?.ticketId || ticketData?.id || null;

  const [ticket, setTicket] = useState(null);
  const [users, setUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [clients, setClients] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingStatus, setSavingStatus] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [pmTasks, setPmTasks] = useState([]);
  const [savingTasks, setSavingTasks] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [tagAddOpen, setTagAddOpen] = useState(false);
  const [tagBusy, setTagBusy] = useState(false);
  const [rightPaneView, setRightPaneView] = useState("context");
  // Largeur du volet des tâches choisie au séparateur (null = répartition par défaut).
  const [tasksPaneWidth, setTasksPaneWidth] = useState(readStoredTasksPaneWidth);
  const layoutRef = useRef(null);
  const centerPaneRef = useRef(null);
  const rightPaneRef = useRef(null);
  // null = automatique : la demande est dépliée tant que la discussion est vide.
  const [requestOpen, setRequestOpen] = useState(null);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [ticketDeleteConfirm, setTicketDeleteConfirm] = useState(null);
  const [deletingTicket, setDeletingTicket] = useState(false);
  const [creditModal, setCreditModal] = useState(null);
  const [savingCredits, setSavingCredits] = useState(false);
  const [formFieldLabelMap, setFormFieldLabelMap] = useState({});
  const [formFieldTypeMap, setFormFieldTypeMap] = useState({});
  const [salesFormDefinition, setSalesFormDefinition] = useState(null);
  const [formEditing, setFormEditing] = useState(false);
  const [formDraftValues, setFormDraftValues] = useState({});
  const [savingForm, setSavingForm] = useState(false);
  const [formFieldErrors, setFormFieldErrors] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [titleEditing, setTitleEditing] = useState(false);
  const [clientEquipments, setClientEquipments] = useState([]);
  const [loadingEquipments, setLoadingEquipments] = useState(false);
  const [exportingReport, setExportingReport] = useState(null);
  /** Fenêtre « Exporter les tâches » (format, période, tâches retenues). */
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [reportCapture, setReportCapture] = useState(null);
  const reportCaptureRef = useRef(null);
  const planningEventTypes = usePlanningEventTypes();

  const [requesterSearch, setRequesterSearch] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [followerSearch, setFollowerSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [equipmentSearch, setEquipmentSearch] = useState("");
  const [showRequesterDropdown, setShowRequesterDropdown] = useState(false);
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [showAssigneeDropdown, setShowAssigneeDropdown] = useState(false);
  const [showFollowerDropdown, setShowFollowerDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [showEquipmentDropdown, setShowEquipmentDropdown] = useState(false);
  const [requesterHighlight, setRequesterHighlight] = useState(0);
  const [clientHighlight, setClientHighlight] = useState(0);
  const [assigneeHighlight, setAssigneeHighlight] = useState(0);
  const [followerHighlight, setFollowerHighlight] = useState(0);
  const [categoryHighlight, setCategoryHighlight] = useState(0);
  const [equipmentHighlight, setEquipmentHighlight] = useState(0);

  const titleInputRef = useRef(null);
  const requesterDropdownRef = useRef(null);
  const clientDropdownRef = useRef(null);
  const assigneeDropdownRef = useRef(null);
  const followerDropdownRef = useRef(null);
  const categoryDropdownRef = useRef(null);
  const equipmentDropdownRef = useRef(null);
  const taskPlanningBackfillRef = useRef(null);

  useEffect(() => {
    setRequestOpen(null);
  }, [ticketId]);

  useEffect(() => {
    if (!titleEditing) return;
    const input = titleInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [titleEditing]);

  const loadTicket = useCallback(async () => {
    if (!ticketId) {
      setTicket(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [row, usersRes, contactsRes, clientsRes, categoriesRes, teamsRes] = await Promise.all([
        fetchTicket(ticketId),
        fetchActiveUsers().catch(() => []),
        fetchContactsList().catch(() => []),
        fetchClientsList().catch(() => []),
        fetchSalesTicketCategories().catch(() => []),
        fetchTeamsForPlanning().catch(() => []),
      ]);
      setTicket(row);
      setTitleDraft(String(row?.title || ""));
      setTitleEditing(false);
      setUsers(Array.isArray(usersRes) ? usersRes : []);
      setContacts(Array.isArray(contactsRes) ? contactsRes : []);
      setClients(Array.isArray(clientsRes) ? clientsRes : []);
      setCategories(Array.isArray(categoriesRes) ? categoriesRes : []);
      setTeams(Array.isArray(teamsRes) ? teamsRes : []);
      setPmTasks(buildPmTasksFromTicket(row));
      setCategorySearch(String(row?.category || ""));
      // Requester / client labels are resolved once lists are loaded.
    } catch (error) {
      toast.error(error.message || copy.loadError);
      setTicket(null);
    } finally {
      setLoading(false);
    }
  }, [ticketId, copy.loadError]);

  const softReloadTicket = useCallback(async () => {
    if (!ticketId) return;
    try {
      const row = await fetchTicket(ticketId);
      setTicket((prev) => {
        if (!prev) return row;
        return {
          ...prev,
          ...row,
          comments: Array.isArray(row?.comments) ? row.comments : prev.comments,
          sales_form_data: row?.sales_form_data || row?.salesFormData || prev.sales_form_data,
          supportCredit: row?.supportCredit ?? prev.supportCredit,
          attachments: Array.isArray(row?.attachments) ? row.attachments : prev.attachments,
        };
      });
      setPmTasks(buildPmTasksFromTicket(row));
      if (!titleEditing) {
        setTitleDraft(String(row?.title || ""));
      }
    } catch (_) {
      // silent background sync
    }
  }, [ticketId, titleEditing]);

  const applyCommentChange = useCallback(
    (createdComment) => {
      if (createdComment?._deleted && createdComment.id) {
        setTicket((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            comments: (Array.isArray(prev.comments) ? prev.comments : []).filter(
              (row) => String(row.id) !== String(createdComment.id),
            ),
            updated_at: new Date().toISOString(),
          };
        });
        return;
      }
      if (createdComment?.id) {
        setTicket((prev) => {
          if (!prev) return prev;
          const list = Array.isArray(prev.comments) ? prev.comments : [];
          const exists = list.some((row) => String(row.id) === String(createdComment.id));
          return {
            ...prev,
            comments: exists
              ? list.map((row) =>
                  String(row.id) === String(createdComment.id)
                    ? { ...row, ...createdComment }
                    : row,
                )
              : [...list, createdComment],
            updated_at: new Date().toISOString(),
          };
        });
        return;
      }
      void softReloadTicket();
    },
    [softReloadTicket],
  );

  useEffect(() => {
    loadTicket();
  }, [loadTicket]);

  const formData = useMemo(() => resolveFormData(ticket), [ticket]);
  const kind = useMemo(
    () => resolveSalesKind(ticket) || formData?.kind || null,
    [ticket, formData],
  );
  const kindLabel =
    kind === "installation"
      ? copy.kind.installation
      : kind === "prestation"
        ? copy.kind.prestation
        : null;
  const status = normalizeStatus(ticket?.status);
  const priority = ticket?.priority || "normal";
  const ticketType = kind || ticket?.type || "prestation";
  const formEntries = useMemo(
    () =>
      enrichSalesFormLinkedEntries(buildSalesFormFieldEntries(formData, formFieldLabelMap), {
        formData,
        typeMap: formFieldTypeMap,
        contacts,
        clients,
        users,
      }),
    [formData, formFieldLabelMap, formFieldTypeMap, contacts, clients, users],
  );
  const comments = useMemo(() => hydrateComments(ticket), [ticket]);
  const clientId = ticket?.client_id || ticket?.clientId || null;
  const supportCredit = ticket?.supportCredit || null;
  const creditDebitedSources = useMemo(
    () => new Set(Array.isArray(supportCredit?.debitedSources) ? supportCredit.debitedSources : []),
    [supportCredit?.debitedSources],
  );
  const canDebitCredits = Boolean(!isCommunity && supportCredit?.eligible && clientId);
  const creditBalance = Number(supportCredit?.balance || 0);
  const creditTotalDebited = Number(supportCredit?.totalDebited || 0);

  const requesterContact = useMemo(() => {
    const targetContactId = ticket?.requester_contact_id || ticket?.requesterContactId;
    if (!targetContactId) return null;
    return contacts.find((c) => String(c.id) === String(targetContactId)) || null;
  }, [ticket?.requester_contact_id, ticket?.requesterContactId, contacts]);

  const requesterDisplayName = useMemo(() => {
    const fromUser = users.find((u) => String(u.id) === String(ticket?.requester_user_id || ""));
    if (fromUser) return userLabel(fromUser);
    if (requesterContact) return getContactLabel(requesterContact);
    return (
      `${ticket?.requester_prenom || ticket?.requester_first_name || ""} ${ticket?.requester_nom || ticket?.requester_last_name || ""}`.trim() ||
      ticket?.requester_name ||
      ticket?.requester_email ||
      ""
    );
  }, [requesterContact, users, ticket]);

  const clientDisplayName = useMemo(() => {
    const targetClientId = ticket?.client_id || ticket?.clientId;
    if (targetClientId) {
      const fromClients = clients.find((c) => String(c.id) === String(targetClientId));
      const label = fromClients?.name || fromClients?.nom || "";
      if (label) return label;
    }
    return ticket?.client_name || ticket?.client_nom || formData?.clientName || "";
  }, [ticket, clients, formData?.clientName]);

  useEffect(() => {
    if (showRequesterDropdown) return;
    setRequesterSearch(requesterDisplayName || "");
  }, [requesterDisplayName, showRequesterDropdown]);

  useEffect(() => {
    if (showClientDropdown) return;
    setClientSearch(clientDisplayName || "");
  }, [clientDisplayName, showClientDropdown]);

  useEffect(() => {
    const formId = formData?.formId;
    if (!formId) {
      setFormFieldLabelMap({});
      setFormFieldTypeMap({});
      setSalesFormDefinition(null);
      return undefined;
    }
    let cancelled = false;
    fetchSalesForm(formId)
      .then((form) => {
        if (cancelled) return;
        setFormFieldLabelMap(buildSalesFormFieldLabelMap(form));
        setFormFieldTypeMap(buildSalesFormFieldTypeMap(form));
        setSalesFormDefinition(form || null);
      })
      .catch(() => {
        if (!cancelled) {
          setFormFieldLabelMap({});
          setFormFieldTypeMap({});
          setSalesFormDefinition(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [formData?.formId]);

  const resolvePerson = useCallback(
    (person) => {
      const id = String(
        person?.id || person?.user_id || (typeof person === "string" ? person : "") || "",
      ).trim();
      const fromUsers = users.find((u) => String(u.id) === id);
      return {
        id,
        label: userLabel(person) || userLabel(fromUsers) || id || copy.meta.none,
      };
    },
    [users, copy.meta.none],
  );

  const assigneePeople = useMemo(
    () =>
      (Array.isArray(ticket?.assignees) ? ticket.assignees : [])
        .map(resolvePerson)
        .filter((p) => p.id),
    [ticket, resolvePerson],
  );
  const watcherPeople = useMemo(
    () =>
      (Array.isArray(ticket?.watchers) ? ticket.watchers : [])
        .map(resolvePerson)
        .filter((p) => p.id),
    [ticket, resolvePerson],
  );
  const assigneeIds = useMemo(() => new Set(assigneePeople.map((a) => a.id)), [assigneePeople]);
  const isCurrentUserAssigned = useMemo(() => {
    if (!currentUserId) return false;
    if (ticket?.assigned_user_id && String(ticket.assigned_user_id) === String(currentUserId))
      return true;
    return assigneeIds.has(String(currentUserId));
  }, [currentUserId, ticket?.assigned_user_id, assigneeIds]);
  const watcherIds = useMemo(() => new Set(watcherPeople.map((w) => w.id)), [watcherPeople]);

  const filteredRequesterOptions = useMemo(() => {
    const q = requesterSearch.trim().toLowerCase();
    const agentOpts = users
      .filter((u) => u?.id)
      .map((u) => ({
        kind: "agent",
        id: String(u.id),
        label: userLabel(u),
        email: u.email || "",
        raw: u,
      }))
      .filter((opt) => opt.label);
    if (!q) return agentOpts.slice(0, 20);
    return agentOpts
      .filter(
        (opt) =>
          opt.label.toLowerCase().includes(q) ||
          String(opt.email || "")
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 20);
  }, [users, requesterSearch]);

  const filteredClientOptions = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    const mapped = clients
      .filter((c) => c?.id)
      .map((c) => ({
        id: String(c.id),
        label: String(c.name || c.nom || "").trim(),
        raw: c,
      }))
      .filter((opt) => opt.label);
    if (!q) return mapped.slice(0, 20);
    return mapped.filter((opt) => opt.label.toLowerCase().includes(q)).slice(0, 20);
  }, [clients, clientSearch]);

  const creatorDisplayName = useMemo(() => {
    const fromUsers = users.find((u) => String(u.id) === String(ticket?.created_by || ""));
    return userLabel(fromUsers) || ticket?.created_by_email || ticket?.created_by_name || "";
  }, [users, ticket?.created_by, ticket?.created_by_email, ticket?.created_by_name]);

  const assigneeOptions = useMemo(
    () =>
      users
        .filter((u) => u?.id && !assigneeIds.has(String(u.id)))
        .map((u) => ({ id: String(u.id), label: userLabel(u) }))
        .filter((opt) => opt.label),
    [users, assigneeIds],
  );
  const followerOptions = useMemo(
    () =>
      users
        .filter((u) => u?.id && !watcherIds.has(String(u.id)))
        .map((u) => ({ id: String(u.id), label: userLabel(u) }))
        .filter((opt) => opt.label),
    [users, watcherIds],
  );

  const filteredAssigneeOptions = useMemo(() => {
    const q = assigneeSearch.trim().toLowerCase();
    if (!q) return assigneeOptions.slice(0, 12);
    return assigneeOptions.filter((opt) => opt.label.toLowerCase().includes(q)).slice(0, 12);
  }, [assigneeOptions, assigneeSearch]);

  const filteredFollowerOptions = useMemo(() => {
    const q = followerSearch.trim().toLowerCase();
    if (!q) return followerOptions.slice(0, 12);
    return followerOptions.filter((opt) => opt.label.toLowerCase().includes(q)).slice(0, 12);
  }, [followerOptions, followerSearch]);

  const filteredCategoryOptions = useMemo(() => {
    const list = categories.filter((item) => item?.name && item.enabled !== false);
    const toCategorize = String(detailCopy.toCategorize || "")
      .trim()
      .toLowerCase();
    const q = categorySearch.trim().toLowerCase();
    if (!q || q === toCategorize || isFormCategorySlug(categorySearch)) return list.slice(0, 40);
    const exactCatalogMatch = list.some((item) => String(item.name || "").toLowerCase() === q);
    // Orphan values (e.g. form slug like "prestation-…") must not hide the catalog.
    if (
      !exactCatalogMatch &&
      q ===
        String(ticket?.category || "")
          .trim()
          .toLowerCase()
    ) {
      return list.slice(0, 40);
    }
    return list
      .filter(
        (item) =>
          String(item.name || "")
            .toLowerCase()
            .includes(q) ||
          String(item.section || "")
            .toLowerCase()
            .includes(q),
      )
      .slice(0, 40);
  }, [categories, categorySearch, ticket?.category, detailCopy.toCategorize]);

  const filteredCategoryGroups = useMemo(() => {
    const uncategorized = detailCopy.uncategorized || "—";
    return Object.entries(
      filteredCategoryOptions.reduce((acc, item) => {
        const section = String(item?.section || uncategorized).trim() || uncategorized;
        if (!acc[section]) acc[section] = [];
        acc[section].push(item);
        return acc;
      }, {}),
    );
  }, [filteredCategoryOptions, detailCopy.uncategorized]);

  const ticketEquipmentInfo = useMemo(() => {
    const info = ticket?.equipment_info || ticket?.equipmentInfo || null;
    if (!info || typeof info !== "object" || !info.concerned) return null;
    return info;
  }, [ticket?.equipment_info, ticket?.equipmentInfo]);

  const ticketEquipmentId = useMemo(() => {
    const id = ticketEquipmentInfo?.equipmentId || ticketEquipmentInfo?.equipment_id || null;
    return id ? String(id) : null;
  }, [ticketEquipmentInfo]);

  const selectedTicketEquipment = useMemo(() => {
    if (!ticketEquipmentId) return null;
    return clientEquipments.find((eq) => String(eq.id) === String(ticketEquipmentId)) || null;
  }, [clientEquipments, ticketEquipmentId]);

  const ticketEquipmentDisplayName = useMemo(() => {
    if (selectedTicketEquipment) {
      return getEquipmentPickerLabel(selectedTicketEquipment, { locale });
    }
    if (!ticketEquipmentInfo?.concerned) return "";
    const name = String(ticketEquipmentInfo.name || "").trim();
    const type = String(ticketEquipmentInfo.type || "").trim();
    return [type, name].filter(Boolean).join(" · ") || copy.meta?.equipment || "";
  }, [selectedTicketEquipment, ticketEquipmentInfo, locale, copy.meta?.equipment]);

  const filteredEquipmentOptions = useMemo(() => {
    const q = equipmentSearch.trim().toLowerCase();
    const list = clientEquipments.filter((eq) => {
      if (
        ticketEquipmentId &&
        String(eq.id) === String(ticketEquipmentId) &&
        !showEquipmentDropdown
      )
        return true;
      return true;
    });
    if (!q || (ticketEquipmentId && q === String(ticketEquipmentDisplayName || "").toLowerCase())) {
      return list.slice(0, 40);
    }
    return list.filter((eq) => getEquipmentSearchText(eq, locale).includes(q)).slice(0, 40);
  }, [
    clientEquipments,
    equipmentSearch,
    locale,
    ticketEquipmentId,
    ticketEquipmentDisplayName,
    showEquipmentDropdown,
  ]);

  useEffect(() => {
    let cancelled = false;
    if (!clientId) {
      setClientEquipments([]);
      setLoadingEquipments(false);
      return undefined;
    }
    setLoadingEquipments(true);
    loadClientEquipments(clientId)
      .then((rows) => {
        if (!cancelled) setClientEquipments(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (!cancelled) setClientEquipments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingEquipments(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  useEffect(() => {
    if (showEquipmentDropdown) return;
    setEquipmentSearch(ticketEquipmentDisplayName || "");
  }, [ticketEquipmentDisplayName, showEquipmentDropdown]);

  const resolveCategorySearchDisplay = useCallback(() => {
    const current = String(ticket?.category || "").trim();
    if (!current) return detailCopy.toCategorize || "À catégoriser";
    const match = categories.find(
      (item) => item?.enabled !== false && String(item.name || "") === current,
    );
    if (match) return String(match.name);
    if (isFormCategorySlug(current)) return detailCopy.toCategorize || "À catégoriser";
    return formatTicketCategoryDisplay(current, {
      emptyLabel: detailCopy.toCategorize || "À catégoriser",
      catalogNames: categories.filter((item) => item?.enabled !== false).map((item) => item.name),
    });
  }, [categories, ticket?.category, detailCopy.toCategorize]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (requesterDropdownRef.current && !requesterDropdownRef.current.contains(event.target)) {
        setShowRequesterDropdown(false);
      }
      if (clientDropdownRef.current && !clientDropdownRef.current.contains(event.target)) {
        setShowClientDropdown(false);
        setClientSearch(clientDisplayName || "");
      }
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(event.target))
        setShowAssigneeDropdown(false);
      if (followerDropdownRef.current && !followerDropdownRef.current.contains(event.target))
        setShowFollowerDropdown(false);
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(event.target)) {
        setShowCategoryDropdown(false);
        setCategorySearch(resolveCategorySearchDisplay());
      }
      if (equipmentDropdownRef.current && !equipmentDropdownRef.current.contains(event.target)) {
        setShowEquipmentDropdown(false);
        setEquipmentSearch(ticketEquipmentDisplayName || "");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [resolveCategorySearchDisplay, clientDisplayName, ticketEquipmentDisplayName]);

  const requestFilledCount =
    formEntries.length +
    [
      formData?.purchaseOrder || formData?.purchase_order,
      formData?.commercialLabel || formData?.commercial,
      formData?.projectManagerLabel || formData?.projectManager,
    ].filter(Boolean).length;
  // Dépliée d'office seulement pour une demande renseignée et une discussion encore vide.
  const requestExpanded =
    formEditing || (requestOpen ?? (comments.length === 0 && requestFilledCount > 0));
  const requestSummary = [
    requestFilledCount > 0
      ? interpolate(copy.request.summary, { count: String(requestFilledCount) })
      : copy.request.summaryEmpty,
    creatorDisplayName,
  ]
    .filter(Boolean)
    .join(" · ");
  const tasksDone = pmTasks.filter((t) => t.done).length;
  const tasksTotal = pmTasks.length;
  const progressValue = tasksTotal === 0 ? 0 : clampProgress((tasksDone / tasksTotal) * 100);
  const taskStats = useMemo(
    () => computeSalesTaskStats(pmTasks, { workTime }),
    [pmTasks, workTime],
  );
  const tags = Array.isArray(ticket?.tags) ? ticket.tags : [];

  const updateTicketLive = async (patch, successMessage) => {
    if (!ticketId) return false;
    setSavingMeta(true);
    try {
      const updated = await updateTicket(ticketId, patch);
      setTicket((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...(updated || {}) };
        if (Object.prototype.hasOwnProperty.call(patch, "requesterContactId")) {
          next.requester_contact_id = patch.requesterContactId;
          next.requesterContactId = patch.requesterContactId;
        }
        if (Object.prototype.hasOwnProperty.call(patch, "requesterUserId")) {
          next.requester_user_id = patch.requesterUserId;
        }
        if (Object.prototype.hasOwnProperty.call(patch, "clientId")) {
          next.client_id = patch.clientId;
          next.clientId = patch.clientId;
        }
        if (Object.prototype.hasOwnProperty.call(patch, "type")) next.type = patch.type;
        if (Object.prototype.hasOwnProperty.call(patch, "category")) next.category = patch.category;
        if (Object.prototype.hasOwnProperty.call(patch, "priority")) next.priority = patch.priority;
        if (Object.prototype.hasOwnProperty.call(patch, "status"))
          next.status = patch.status === "new" ? "open" : patch.status;
        if (Object.prototype.hasOwnProperty.call(patch, "title")) next.title = patch.title;
        if (Object.prototype.hasOwnProperty.call(patch, "equipmentInfo")) {
          next.equipment_info = patch.equipmentInfo;
          next.equipmentInfo = patch.equipmentInfo;
        }
        if (updated?.sales_form_data || updated?.salesFormData || patch?.salesFormData) {
          next.sales_form_data = updated?.sales_form_data ||
            updated?.salesFormData || {
              ...(prev.sales_form_data || {}),
              ...(patch.salesFormData || {}),
            };
        }
        return next;
      });
      if (successMessage) toast.success(successMessage);
      return true;
    } catch (error) {
      toast.error(error.message || copy.meta.updateError);
      return false;
    } finally {
      setSavingMeta(false);
    }
  };

  const editableFormFields = useMemo(() => {
    const fields = Array.isArray(salesFormDefinition?.fields) ? salesFormDefinition.fields : [];
    return fields.filter(
      (field) => field && field.enabled !== false && !isLayoutField(field) && !isFileField(field),
    );
  }, [salesFormDefinition]);

  const hasEditableFormFields = editableFormFields.length > 0;

  const startFormEdit = () => {
    if (!canEditForm || savingForm || savingMeta) return;
    if (!salesFormDefinition?.fields?.length) {
      toast.error(copy.form.loadDefinitionError);
      return;
    }
    setFormDraftValues({
      ...(formData?.values && typeof formData.values === "object" ? formData.values : {}),
    });
    setFormFieldErrors(false);
    setFormEditing(true);
  };

  const cancelFormEdit = () => {
    if (savingForm) return;
    setFormEditing(false);
    setFormDraftValues({});
    setFormFieldErrors(false);
  };

  const saveFormEdit = async () => {
    if (!ticketId || !salesFormDefinition) return;
    const allFields = Array.isArray(salesFormDefinition.fields)
      ? salesFormDefinition.fields.filter((field) => field?.enabled !== false)
      : [];
    if (!validateDynamicFields(allFields, formDraftValues)) {
      setFormFieldErrors(true);
      toast.error(copy.form.validationError);
      return;
    }
    const fieldLookups = { users, clients, contacts, locale };
    const visibleFields = filterVisibleFields(allFields, formDraftValues);
    const nextValues = Object.fromEntries(
      visibleFields.map((field) => {
        if (isFileField(field)) {
          const existing = formData?.values?.[field.fieldKey];
          return [field.fieldKey, Array.isArray(existing) ? existing : []];
        }
        return [field.fieldKey, formDraftValues[field.fieldKey]];
      }),
    );
    const displayValues = Object.fromEntries(
      visibleFields.map((field) => {
        if (isFileField(field)) {
          const existing = formData?.displayValues?.[field.fieldKey];
          if (existing) return [field.fieldKey, existing];
        }
        const line = buildDynamicFieldLines([field], nextValues, fieldLookups)[0] || "";
        const display = line.includes(": ") ? line.split(": ").slice(1).join(": ") : "";
        return [field.fieldKey, display === "-" ? "" : display];
      }),
    );
    const fieldLabels = Object.fromEntries(
      allFields
        .filter((field) => field?.fieldKey)
        .map((field) => [field.fieldKey, String(field.label || "").trim() || field.fieldKey]),
    );
    setSavingForm(true);
    try {
      const updated = await updateTicket(ticketId, {
        salesFormData: {
          values: nextValues,
          displayValues,
          fieldLabels,
        },
      });
      const nextForm = updated?.sales_form_data ||
        updated?.salesFormData || {
          ...(formData || {}),
          values: nextValues,
          displayValues,
          fieldLabels,
        };
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              sales_form_data: nextForm,
              salesFormData: nextForm,
              updated_at: updated?.updated_at || new Date().toISOString(),
            }
          : prev,
      );
      setFormEditing(false);
      setFormDraftValues({});
      setFormFieldErrors(false);
      toast.success(copy.form.saved);
    } catch (error) {
      toast.error(error.message || copy.form.saveError);
    } finally {
      setSavingForm(false);
    }
  };

  const startTitleEdit = () => {
    if (savingMeta) return;
    setTitleDraft(String(ticket?.title || ""));
    setTitleEditing(true);
  };

  const cancelTitleEdit = () => {
    setTitleDraft(String(ticket?.title || ""));
    setTitleEditing(false);
  };

  const commitTitleEdit = async () => {
    const nextTitle = String(titleDraft || "").trim();
    if (!nextTitle) {
      setTitleDraft(String(ticket?.title || ""));
      toast.error(detailCopy.toasts?.titleRequired || "Le titre est requis");
      return;
    }
    if (nextTitle === String(ticket?.title || "").trim()) {
      setTitleEditing(false);
      return;
    }
    const ok = await updateTicketLive({ title: nextTitle }, detailCopy.toasts?.titleUpdated);
    if (ok) {
      setTitleDraft(nextTitle);
      setTitleEditing(false);
    }
  };

  const selectRequester = async (option) => {
    if (!option?.id || option.kind !== "agent") return;

    setTicket((prev) =>
      prev
        ? {
            ...prev,
            requester_user_id: option.id,
            requester_contact_id: null,
            requesterContactId: null,
          }
        : prev,
    );
    setRequesterSearch(option.label || "");
    setShowRequesterDropdown(false);
    const ok = await updateTicketLive(
      {
        requesterUserId: option.id,
        requesterContactId: null,
      },
      copy.meta.requesterSaved,
    );
    if (!ok) await loadTicket();
  };

  const selectClient = async (client) => {
    if (!client?.id) return;
    const clientIdNum = Number(client.id);
    const nextClientId = Number.isFinite(clientIdNum) ? clientIdNum : client.id;
    const label = String(client.name || client.nom || "").trim();
    setTicket((prev) =>
      prev
        ? {
            ...prev,
            client_id: nextClientId,
            clientId: nextClientId,
            client_name: label || prev.client_name,
            client_nom: label || prev.client_nom,
          }
        : prev,
    );
    setClientSearch(label);
    setShowClientDropdown(false);
    // Changing company invalidates the previous fleet link.
    if (ticketEquipmentId) {
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              equipment_info: { concerned: false },
              equipmentInfo: { concerned: false },
            }
          : prev,
      );
      setEquipmentSearch("");
    }
    const ok = await updateTicketLive(
      {
        clientId: nextClientId,
        ...(ticketEquipmentId
          ? { equipmentInfo: serializeEquipmentInfo({ concerned: false }) }
          : {}),
      },
      copy.meta.clientSaved,
    );
    if (!ok) await loadTicket();
  };

  const selectTicketEquipment = async (equipment) => {
    if (!equipment?.id) return;
    const equipmentInfo = serializeEquipmentInfo({
      concerned: true,
      source: "veritas",
      equipmentId: equipment.id,
      name: equipment.name || equipment.model || "",
      type: equipment.type || "",
      clientId: clientId || equipment.clientId || "",
    });
    setShowEquipmentDropdown(false);
    setEquipmentSearch(getEquipmentPickerLabel(equipment, { locale }));
    const ok = await updateTicketLive({ equipmentInfo }, copy.meta.equipmentSaved);
    if (!ok) {
      await loadTicket();
      return;
    }
    const nextTicket = {
      ...(ticket || {}),
      equipment_info: equipmentInfo,
      equipmentInfo,
    };
    const inherited = pmTasks.filter((task) => task.startAt && !task.equipmentId);
    await Promise.all(
      inherited.map((task) =>
        reconcileSalesTaskPlanningEvent({ task, ticket: nextTicket, kind }).catch(() => null),
      ),
    );
  };

  const clearTicketEquipment = async () => {
    const equipmentInfo = serializeEquipmentInfo({ concerned: false });
    setShowEquipmentDropdown(false);
    setEquipmentSearch("");
    const ok = await updateTicketLive({ equipmentInfo }, copy.meta.equipmentCleared);
    if (!ok) {
      await loadTicket();
      return;
    }
    const nextTicket = {
      ...(ticket || {}),
      equipment_info: equipmentInfo,
      equipmentInfo,
    };
    const inherited = pmTasks.filter((task) => task.startAt && !task.equipmentId);
    await Promise.all(
      inherited.map((task) =>
        reconcileSalesTaskPlanningEvent({ task, ticket: nextTicket, kind }).catch(() => null),
      ),
    );
  };

  const selectCategory = async (item) => {
    const name = String(item?.name || "");
    setCategorySearch(name);
    setShowCategoryDropdown(false);
    await updateTicketLive({ category: name }, copy.meta.categorySaved);
  };

  const handleAddTag = async (labelOverride, colorOverride) => {
    const label = String(labelOverride ?? tagDraft).trim();
    if (!ticketId || !label || tagBusy) return;
    setTagBusy(true);
    try {
      const createdTag = await addTicketTag(ticketId, label, colorOverride || undefined);
      setTicket((prev) => {
        if (!prev) return prev;
        const existing = prev.tags || [];
        const alreadyExists = existing.some(
          (tag) =>
            String(tag.id) === String(createdTag?.id) ||
            String(tag.label || "").toLowerCase() ===
              String(createdTag?.label || label).toLowerCase(),
        );
        if (alreadyExists) return prev;
        return { ...prev, tags: [...existing, createdTag] };
      });
      setTagDraft("");
      setTagAddOpen(false);
      toast.success(copy.tags.added);
    } catch (error) {
      toast.error(error.message || copy.tags.addError);
    } finally {
      setTagBusy(false);
    }
  };

  const handleRemoveTag = async (tagId) => {
    if (!ticketId || !tagId || tagBusy) return;
    setTagBusy(true);
    try {
      await removeTicketTag(ticketId, tagId);
      setTicket((prev) =>
        prev
          ? { ...prev, tags: (prev.tags || []).filter((tag) => String(tag.id) !== String(tagId)) }
          : prev,
      );
      toast.success(copy.tags.removed);
    } catch (error) {
      toast.error(error.message || copy.tags.removeError);
    } finally {
      setTagBusy(false);
    }
  };

  const persistTasks = useCallback(
    async (nextTasks) => {
      if (!ticketId) return false;
      setSavingTasks(true);
      const sanitizedTasks = (Array.isArray(nextTasks) ? nextTasks : []).map((task) => {
        const { documents, ...rest } = task || {};
        return rest;
      });
      const nextProgress =
        sanitizedTasks.length === 0
          ? 0
          : clampProgress(
              (sanitizedTasks.filter((t) => t.done).length / sanitizedTasks.length) * 100,
            );
      try {
        const updated = await updateTicket(ticketId, {
          salesFormData: { pmTasks: sanitizedTasks },
          progressPercent: nextProgress,
        });
        const nextForm = updated?.sales_form_data ||
          updated?.salesFormData || { ...(formData || {}), pmTasks: sanitizedTasks };
        const nextTicketBase = {
          ...(ticket || {}),
          ...(updated || {}),
          sales_form_data: nextForm,
          attachments: updated?.attachments || ticket?.attachments || [],
        };
        setTicket((prev) =>
          prev
            ? {
                ...prev,
                sales_form_data: nextForm,
                salesFormData: nextForm,
                progress_percent:
                  updated?.progress_percent ?? updated?.progressPercent ?? nextProgress,
                progressPercent:
                  updated?.progress_percent ?? updated?.progressPercent ?? nextProgress,
                attachments: updated?.attachments || prev.attachments || [],
                updated_at: updated?.updated_at || new Date().toISOString(),
              }
            : prev,
        );
        setPmTasks((prev) => {
          const rebuilt = buildPmTasksFromTicket(nextTicketBase, nextForm);
          const prevById = new Map(
            (Array.isArray(prev) ? prev : []).map((task) => [String(task.id), task]),
          );
          return rebuilt.map((task) => {
            const previous = prevById.get(String(task.id));
            if (!previous) return task;
            const nextDocs =
              Array.isArray(task.documents) && task.documents.length > 0
                ? task.documents
                : previous.documents;
            return nextDocs ? { ...task, documents: nextDocs } : task;
          });
        });
        return true;
      } catch (error) {
        toast.error(error.message || copy.tasks.saveError);
        setPmTasks(buildPmTasksFromTicket(ticket, formData));
        return false;
      } finally {
        setSavingTasks(false);
      }
    },
    [ticketId, formData, ticket, copy.tasks.saveError],
  );

  const syncTaskPlanningEvent = useCallback(
    async (task) => {
      if (!task?.startAt) {
        if (task?.planningEventId || task?.id) {
          await deleteSalesTaskPlanningEvents({ task, ticket }).catch(() => null);
        }
        return null;
      }
      const planningEventId = await reconcileSalesTaskPlanningEvent({
        task,
        ticket,
        kind,
      });
      if (!planningEventId) {
        throw new Error(copy.tasks.planningSyncError);
      }
      return planningEventId;
    },
    [ticket, kind, copy.tasks.planningSyncError],
  );

  useEffect(() => {
    taskPlanningBackfillRef.current = null;
  }, [ticketId]);

  // One-shot: attach/dedupe planning events for dated tasks (also cleans duplicate orphans)
  useEffect(() => {
    if (!ticketId || !ticket || loading || savingTasks) return undefined;
    if (taskPlanningBackfillRef.current === ticketId) return undefined;
    const datedTasks = pmTasks.filter((task) => task.startAt);
    if (datedTasks.length === 0) {
      taskPlanningBackfillRef.current = ticketId;
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const nextTasks = [];
        let changed = false;
        for (const task of pmTasks) {
          if (cancelled) return;
          if (!task.startAt) {
            nextTasks.push(task);
            continue;
          }
          try {
            const planningEventId = await reconcileSalesTaskPlanningEvent({ task, ticket, kind });
            if (!planningEventId) {
              nextTasks.push(task);
              continue;
            }
            if (String(task.planningEventId || "") !== String(planningEventId)) {
              nextTasks.push({ ...task, planningEventId });
              changed = true;
            } else {
              nextTasks.push(task);
            }
          } catch {
            nextTasks.push(task);
          }
        }
        if (cancelled) return;
        taskPlanningBackfillRef.current = ticketId;
        if (!changed) return;
        setPmTasks(nextTasks);
        await persistTasks(nextTasks);
      } catch {
        // Allow a later retry if reconcile failed hard.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ticketId, ticket, kind, loading, savingTasks, pmTasks, persistTasks]);

  const handleStatusChange = async (nextStatus) => {
    if (!ticketId) return;
    setSavingStatus(true);
    try {
      const updated = await updateTicket(ticketId, { status: nextStatus });
      setTicket((prev) => (prev ? { ...prev, ...(updated || {}), status: nextStatus } : prev));
      toast.success(copy.statusSaved);
    } catch (error) {
      toast.error(error.message || copy.statusError);
    } finally {
      setSavingStatus(false);
    }
  };

  const handleAddTask = async (task) => {
    if (!task?.label) return false;
    setSavingTasks(true);
    try {
      const authorLabel = userLabel(user) || null;
      const stamped = {
        ...task,
        createdById: currentUserId || task.createdById || null,
        createdByLabel: authorLabel || task.createdByLabel || null,
        updatedById: currentUserId || task.updatedById || null,
        updatedByLabel: authorLabel || task.updatedByLabel || null,
        updatedAt: task.updatedAt || task.createdAt || new Date().toISOString(),
      };
      const planningEventId = stamped.startAt ? await syncTaskPlanningEvent(stamped) : null;
      const withEvent = { ...stamped, planningEventId };
      const next = [...pmTasks, withEvent];
      setPmTasks(next);
      const ok = await persistTasks(next);
      if (!ok && planningEventId) {
        await deleteSalesTaskPlanningEvents({ task: withEvent, ticket }).catch(() => {});
        setPmTasks(pmTasks);
        return false;
      }
      return ok;
    } catch (error) {
      toast.error(error.message || copy.tasks.planningSyncError);
      setSavingTasks(false);
      return false;
    }
  };

  const handleUpdateTask = async (task) => {
    if (!task?.id || !task?.label) return false;
    setSavingTasks(true);
    try {
      const authorLabel = userLabel(user) || null;
      const stamped = {
        ...task,
        updatedById: currentUserId || task.updatedById || null,
        updatedByLabel: authorLabel || task.updatedByLabel || null,
        updatedAt: new Date().toISOString(),
      };
      const planningEventId = await syncTaskPlanningEvent(stamped);
      const withEvent = { ...stamped, planningEventId: planningEventId || null };
      const next = pmTasks.map((row) =>
        String(row.id) === String(task.id) ? { ...row, ...withEvent } : row,
      );
      setPmTasks(next);
      return await persistTasks(next);
    } catch (error) {
      toast.error(error.message || copy.tasks.planningSyncError);
      setSavingTasks(false);
      return false;
    }
  };

  const handleToggleTask = async (taskId) => {
    const task = pmTasks.find((row) => String(row.id) === String(taskId));
    if (!task) return;
    const markingDone = !task.done;
    if (markingDone && canDebitCredits && creditBalance > 0) {
      const alreadyCredited = Boolean(
        getTaskCreditBalance(supportCredit?.sourceBalances, taskId) ||
        creditDebitedSources.has(`task:${taskId}`),
      );
      if (!alreadyCredited) {
        setCreditModal({
          mode: "task",
          taskId: String(taskId),
          contextLabel: task.label || "",
          sourceKey: `task:${taskId}:${Date.now()}`,
          allowSkip: true,
        });
        return;
      }
    }
    const next = pmTasks.map((row) => (row.id === taskId ? { ...row, done: !row.done } : row));
    setPmTasks(next);
    await persistTasks(next);
  };

  const applyTaskDone = async (taskId) => {
    const next = pmTasks.map((row) =>
      String(row.id) === String(taskId) ? { ...row, done: true } : row,
    );
    setPmTasks(next);
    return persistTasks(next);
  };

  const handleConsumeCredits = async (debits = []) => {
    if (!ticketId || !creditModal) return;
    const total = (Array.isArray(debits) ? debits : []).reduce(
      (sum, row) => sum + (Number(row?.amount) || 0),
      0,
    );
    const isTask = creditModal.mode === "task";
    setSavingCredits(true);
    try {
      if (isTask) {
        await applyTaskDone(creditModal.taskId);
      }
      if (total > 0) {
        const result = await consumeTicketSupportCredits(ticketId, {
          debits,
          note: isTask
            ? `Tâche · ${creditModal.contextLabel || creditModal.taskId}`
            : "Décompte ticket prestation/installation",
          sourceKey: creditModal.sourceKey || (isTask ? `task:${creditModal.taskId}` : "ticket"),
        });
        if (result?.skipped && result?.reason === "already_debited_source") {
          toast.info(copy.credits.toast.already);
        } else if (result?.skipped) {
          toast.info(copy.credits.toast.skipped);
        } else {
          toast.success(interpolate(copy.credits.toast.success, { count: String(total) }));
        }
        if (result?.ticket) {
          setTicket((prev) =>
            prev
              ? {
                  ...prev,
                  ...result.ticket,
                  supportCredit:
                    result.ticket.supportCredit ?? result.supportCredit ?? prev.supportCredit,
                }
              : result.ticket,
          );
        } else if (result?.supportCredit) {
          setTicket((prev) => (prev ? { ...prev, supportCredit: result.supportCredit } : prev));
        } else {
          await softReloadTicket();
        }
      } else if (!isTask) {
        toast.info(copy.credits.toast.skipped);
      }
      setCreditModal(null);
    } catch (error) {
      const insufficient = /insufficient|insuffisant|402/i.test(String(error?.message || ""));
      toast.error(
        insufficient ? copy.credits.toast.insufficient : error.message || copy.credits.toast.error,
      );
      if (isTask) await softReloadTicket();
    } finally {
      setSavingCredits(false);
    }
  };

  const handleConsumeTaskCreditsFromForm = async ({ taskId, taskLabel, debits } = {}) => {
    if (!ticketId || !taskId) return false;
    const list = Array.isArray(debits) ? debits : [];
    const total = list.reduce((sum, row) => sum + (Number(row?.amount) || 0), 0);
    if (total <= 0) return true;
    const groupKey = getTaskCreditSourceKey(taskId);
    const sourceKey = `${groupKey}:${Date.now()}`;
    setSavingCredits(true);
    try {
      const result = await consumeTicketSupportCredits(ticketId, {
        debits: list,
        note: `Tâche · ${taskLabel || taskId}`,
        sourceKey,
      });
      if (result?.skipped && result?.reason === "already_debited_source") {
        toast.info(copy.credits.toast.already);
      } else if (result?.skipped) {
        toast.info(copy.credits.toast.skipped);
      } else {
        toast.success(interpolate(copy.credits.toast.success, { count: String(total) }));
      }
      if (result?.ticket) {
        setTicket((prev) =>
          prev
            ? {
                ...prev,
                ...result.ticket,
                supportCredit:
                  result.ticket.supportCredit ?? result.supportCredit ?? prev.supportCredit,
              }
            : result.ticket,
        );
      } else if (result?.supportCredit) {
        setTicket((prev) => (prev ? { ...prev, supportCredit: result.supportCredit } : prev));
      } else {
        await softReloadTicket();
      }
      return true;
    } catch (error) {
      const insufficient = /insufficient|insuffisant|402/i.test(String(error?.message || ""));
      toast.error(
        insufficient ? copy.credits.toast.insufficient : error.message || copy.credits.toast.error,
      );
      return false;
    } finally {
      setSavingCredits(false);
    }
  };

  const handleRefundTaskCreditsFromForm = async ({ taskId, taskLabel, refunds } = {}) => {
    if (!ticketId || !taskId) return false;
    const list = Array.isArray(refunds) ? refunds : [];
    const total = list.reduce((sum, row) => sum + (Number(row?.amount) || 0), 0);
    if (total <= 0) return true;
    setSavingCredits(true);
    try {
      const result = await refundTicketSupportCredits(ticketId, {
        refunds: list,
        note: `Tâche · ${taskLabel || taskId}`,
        sourceKey: getTaskCreditSourceKey(taskId),
      });
      if (result?.skipped) {
        toast.info(copy.credits.toast.skipped);
      } else {
        toast.success(
          interpolate(copy.credits.toast.refundSuccess || copy.credits.toast.success, {
            count: String(total),
          }),
        );
      }
      if (result?.ticket) {
        setTicket((prev) =>
          prev
            ? {
                ...prev,
                ...result.ticket,
                supportCredit:
                  result.ticket.supportCredit ?? result.supportCredit ?? prev.supportCredit,
              }
            : result.ticket,
        );
      } else if (result?.supportCredit) {
        setTicket((prev) => (prev ? { ...prev, supportCredit: result.supportCredit } : prev));
      } else {
        await softReloadTicket();
      }
      return true;
    } catch (error) {
      toast.error(error.message || copy.credits.toast.refundError || copy.credits.toast.error);
      return false;
    } finally {
      setSavingCredits(false);
    }
  };

  const handleSkipCreditModal = async () => {
    if (!creditModal) return;
    if (creditModal.mode === "task" && creditModal.taskId) {
      setSavingCredits(true);
      try {
        await applyTaskDone(creditModal.taskId);
        setCreditModal(null);
      } finally {
        setSavingCredits(false);
      }
      return;
    }
    setCreditModal(null);
  };

  const handleReorderTasks = async (nextTasks) => {
    if (!Array.isArray(nextTasks)) return false;
    const previous = pmTasks;
    setPmTasks(nextTasks);
    const ok = await persistTasks(nextTasks);
    if (!ok) setPmTasks(previous);
    return ok;
  };

  const handleRemoveTask = async (taskId) => {
    const target = pmTasks.find((task) => String(task.id) === String(taskId));
    const next = pmTasks.filter((task) => String(task.id) !== String(taskId));
    setPmTasks(next);
    const ok = await persistTasks(next);
    if (ok && target) {
      const docs = Array.isArray(target.documents) ? target.documents : [];
      await Promise.all(
        docs
          .filter((doc) => doc?.id)
          .map((doc) => deleteTicketAttachment(ticketId, doc.id).catch(() => null)),
      );
      try {
        await deleteSalesTaskPlanningEvents({ task: target, ticket });
      } catch (error) {
        toast.error(error.message || copy.tasks.planningSyncError);
      }
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              attachments: (prev.attachments || []).filter(
                (att) => String(att.task_id || att.taskId || "") !== String(taskId),
              ),
            }
          : prev,
      );
    } else if (!ok) {
      setPmTasks(pmTasks);
    }
    return ok;
  };

  const applyCreditResult = async (result) => {
    if (result?.ticket) {
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              ...result.ticket,
              supportCredit:
                result.ticket.supportCredit ?? result.supportCredit ?? prev.supportCredit,
            }
          : result.ticket,
      );
    } else if (result?.supportCredit) {
      setTicket((prev) => (prev ? { ...prev, supportCredit: result.supportCredit } : prev));
    } else {
      await softReloadTicket();
    }
  };

  /**
   * Actions de masse sur les tâches cochées : faites / à faire, assignation, décompte ou
   * remboursement de crédits (un mouvement par tâche), suppression.
   */
  const handleBulkTaskAction = async ({
    action,
    taskIds = [],
    assignee = null,
    mode = "replace",
    plan = [],
  } = {}) => {
    const bulk = tasksListCopy.bulk;
    const ids = new Set((Array.isArray(taskIds) ? taskIds : []).map(String));
    const targets = pmTasks.filter((task) => ids.has(String(task.id)));
    if (!ticketId || targets.length === 0) return false;
    const authorLabel = userLabel(user) || null;
    const stampedAt = new Date().toISOString();
    const stamp = (task) => ({
      ...task,
      updatedById: currentUserId || task.updatedById || null,
      updatedByLabel: authorLabel || task.updatedByLabel || null,
      updatedAt: stampedAt,
    });
    const labelOf = (taskId) =>
      pmTasks.find((task) => String(task.id) === String(taskId))?.label || taskId;
    const reportPartial = (okCount, failed, lastError) => {
      toast.warning(
        interpolate(bulk.toastPartial, {
          ok: String(okCount),
          failed: String(failed),
          error: lastError || "—",
        }),
      );
    };

    if (action === "done" || action === "todo") {
      const done = action === "done";
      const changed = targets.filter((task) => Boolean(task.done) !== done);
      if (changed.length === 0) return true;
      const changedIds = new Set(changed.map((task) => String(task.id)));
      const next = pmTasks.map((task) =>
        changedIds.has(String(task.id)) ? stamp({ ...task, done }) : task,
      );
      setPmTasks(next);
      const ok = await persistTasks(next);
      if (ok) {
        toast.success(
          interpolate(done ? bulk.toastDone : bulk.toastTodo, { count: String(changed.length) }),
        );
      }
      return ok;
    }

    if (action === "assign") {
      if (!assignee?.id) return false;
      const entry = { id: String(assignee.id), label: assignee.label || null };
      const updated = new Map();
      let failed = 0;
      let lastError = "";
      setSavingTasks(true);
      for (const task of targets) {
        const current =
          Array.isArray(task.assignees) && task.assignees.length > 0
            ? task.assignees
            : task.assigneeId
              ? [{ id: task.assigneeId, label: task.assigneeLabel }]
              : [];
        const assignees =
          mode === "add"
            ? current.some((row) => String(row?.id) === entry.id)
              ? current
              : [...current, entry]
            : [entry];
        let nextTask = stamp({
          ...task,
          assignees,
          assigneeId: assignees[0]?.id || null,
          assigneeLabel: assignees[0]?.label || null,
        });
        if (nextTask.startAt) {
          try {
            const planningEventId = await syncTaskPlanningEvent(nextTask);
            nextTask = { ...nextTask, planningEventId: planningEventId || null };
          } catch (error) {
            failed += 1;
            lastError = error.message || copy.tasks.planningSyncError;
            continue;
          }
        }
        updated.set(String(task.id), nextTask);
      }
      if (updated.size === 0) {
        setSavingTasks(false);
        reportPartial(0, failed, lastError);
        return false;
      }
      const next = pmTasks.map((task) => updated.get(String(task.id)) || task);
      setPmTasks(next);
      const ok = await persistTasks(next);
      if (ok && failed === 0) {
        toast.success(
          interpolate(bulk.toastAssign, {
            count: String(updated.size),
            name: entry.label || entry.id,
          }),
        );
      } else if (ok) {
        reportPartial(updated.size, failed, lastError);
      }
      return ok;
    }

    if (action === "remove") {
      const next = pmTasks.filter((task) => !ids.has(String(task.id)));
      setPmTasks(next);
      const ok = await persistTasks(next);
      if (!ok) {
        setPmTasks(pmTasks);
        return false;
      }
      for (const target of targets) {
        const docs = Array.isArray(target.documents) ? target.documents : [];
        await Promise.all(
          docs
            .filter((doc) => doc?.id)
            .map((doc) => deleteTicketAttachment(ticketId, doc.id).catch(() => null)),
        );
        await deleteSalesTaskPlanningEvents({ task: target, ticket }).catch(() => null);
      }
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              attachments: (prev.attachments || []).filter(
                (att) => !ids.has(String(att.task_id || att.taskId || "")),
              ),
            }
          : prev,
      );
      toast.success(interpolate(bulk.toastRemove, { count: String(targets.length) }));
      return true;
    }

    if (action === "debit" || action === "refund") {
      const rows = (Array.isArray(plan) ? plan : []).filter((row) => ids.has(String(row?.taskId)));
      if (rows.length === 0) return false;
      let okCount = 0;
      let failed = 0;
      let total = 0;
      let lastError = "";
      let lastResult = null;
      setSavingCredits(true);
      try {
        for (let index = 0; index < rows.length; index += 1) {
          const row = rows[index];
          const note = `Tâche · ${labelOf(row.taskId)}`;
          try {
            if (action === "debit") {
              const amount = row.debits.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
              lastResult = await consumeTicketSupportCredits(ticketId, {
                debits: row.debits,
                note,
                sourceKey: `${getTaskCreditSourceKey(row.taskId)}:${Date.now()}-${index}`,
              });
              if (!lastResult?.skipped) total += amount;
            } else {
              lastResult = await refundTicketSupportCredits(ticketId, {
                refundAll: true,
                note,
                sourceKey: getTaskCreditSourceKey(row.taskId),
              });
              if (!lastResult?.skipped) total += Number(row.total) || 0;
            }
            okCount += 1;
          } catch (error) {
            failed += 1;
            const insufficient = /insufficient|insuffisant|402/i.test(String(error?.message || ""));
            lastError = insufficient
              ? copy.credits.toast.insufficient
              : error.message || copy.credits.toast.error;
            // Solde épuisé : inutile d'essayer les tâches suivantes.
            if (insufficient) {
              failed += rows.length - index - 1;
              break;
            }
          }
        }
        await applyCreditResult(failed > 0 ? null : lastResult);
      } finally {
        setSavingCredits(false);
      }
      if (failed === 0) {
        toast.success(
          interpolate(action === "debit" ? bulk.toastDebit : bulk.toastRefund, {
            total: String(total),
            count: String(okCount),
          }),
        );
      } else {
        reportPartial(okCount, failed, lastError);
      }
      return failed === 0;
    }

    return false;
  };

  const handleUploadTaskDocuments = async (taskId, files = []) => {
    if (!ticketId || !taskId || !files.length) return [];
    const result = await uploadTicketTaskAttachments(ticketId, taskId, files);
    const created = Array.isArray(result?.attachments) ? result.attachments : [];
    if (created.length > 0) {
      setTicket((prev) =>
        prev
          ? {
              ...prev,
              attachments: [
                ...(Array.isArray(prev.attachments) ? prev.attachments : []),
                ...created,
              ],
            }
          : prev,
      );
      setPmTasks((prev) =>
        prev.map((task) =>
          String(task.id) === String(taskId)
            ? {
                ...task,
                documents: [
                  ...(Array.isArray(task.documents) ? task.documents : []),
                  ...created.map(normalizeTaskDocument).filter(Boolean),
                ],
              }
            : task,
        ),
      );
    }
    return created;
  };

  const handleDeleteTaskDocument = async (taskId, attachmentId) => {
    if (!ticketId || !attachmentId) return false;
    await deleteTicketAttachment(ticketId, attachmentId);
    setTicket((prev) =>
      prev
        ? {
            ...prev,
            attachments: (prev.attachments || []).filter(
              (att) => String(att.id) !== String(attachmentId),
            ),
          }
        : prev,
    );
    setPmTasks((prev) =>
      prev.map((task) =>
        String(task.id) === String(taskId)
          ? {
              ...task,
              documents: (task.documents || []).filter(
                (doc) => String(doc.id) !== String(attachmentId),
              ),
            }
          : task,
      ),
    );
    return true;
  };

  const handleAddAssignee = async (userId) => {
    if (!ticketId || !userId) return;
    setTeamBusy(true);
    try {
      await addTicketAssignee(ticketId, userId);
      setAssigneeSearch("");
      setShowAssigneeDropdown(false);
      await loadTicket();
    } catch (error) {
      toast.error(error.message || copy.team.error);
    } finally {
      setTeamBusy(false);
    }
  };

  const handleRemoveAssignee = async (userId) => {
    if (!ticketId || !userId) return;
    setTeamBusy(true);
    try {
      await removeTicketAssignee(ticketId, userId);
      await loadTicket();
    } catch (error) {
      toast.error(error.message || copy.team.error);
    } finally {
      setTeamBusy(false);
    }
  };

  const handleAddWatcher = async (userId) => {
    if (!ticketId || !userId) return;
    setTeamBusy(true);
    try {
      await addTicketWatcher(ticketId, userId);
      setFollowerSearch("");
      setShowFollowerDropdown(false);
      await loadTicket();
    } catch (error) {
      toast.error(error.message || copy.team.error);
    } finally {
      setTeamBusy(false);
    }
  };

  const handleRemoveWatcher = async (userId) => {
    if (!ticketId || !userId) return;
    setTeamBusy(true);
    try {
      await removeTicketWatcher(ticketId, userId);
      await loadTicket();
    } catch (error) {
      toast.error(error.message || copy.team.error);
    } finally {
      setTeamBusy(false);
    }
  };

  /** `scope` : tâches retenues, période et son libellé (fenêtre d'export) ; défaut : tout. */
  const buildTaskReportModel = useCallback(
    (scope = {}) => {
      const planningCopy = getPlanningEventFormCopy(locale, planningEventTypes);
      return buildSalesTaskReportModel({
        ticket,
        clientId,
        clientName: clientDisplayName,
        ticketNumberLabel: copy.formatTicketNumber(ticket?.ticket_number || ticket?.id),
        tasks: pmTasks,
        users,
        userLabel,
        equipments: clientEquipments,
        locale,
        eventTypes: planningCopy.planningTypes,
        workTime,
        selection: scope.selection ?? null,
        period: scope.period ?? null,
        periodText: scope.periodText ?? "",
      });
    },
    [
      workTime,
      ticket,
      clientId,
      clientDisplayName,
      copy,
      pmTasks,
      users,
      clientEquipments,
      locale,
      planningEventTypes,
    ],
  );

  const handleExportTasksCsv = (scope) => {
    if (exportingReport) return;
    setExportingReport("csv");
    try {
      downloadSalesTasksCsv(buildTaskReportModel(scope));
      toast.success(copy.report.csvDone);
      setExportModalOpen(false);
    } catch (error) {
      toast.error(error?.message || copy.report.csvError);
    } finally {
      setExportingReport(null);
    }
  };

  const handleExportTasksPdf = async (scope, pdfOptions) => {
    if (exportingReport) return;
    setExportingReport("pdf");
    try {
      const branding = await fetchReportBranding().catch(() => null);
      const model = buildTaskReportModel(scope);
      flushSync(() => {
        setReportCapture({ branding, model, options: pdfOptions });
      });
      const element = reportCaptureRef.current;
      if (!element) throw new Error(copy.report.pdfError);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
      await exportTaskReportPdfFromElement(element, {
        fileName: `${model.fileBase}.pdf`,
      });
      toast.success(copy.report.pdfDone);
      setExportModalOpen(false);
    } catch (error) {
      toast.error(error?.message || copy.report.pdfError);
    } finally {
      setExportingReport(null);
      setReportCapture(null);
    }
  };

  /** Choix de la fenêtre d'export : format, tâches retenues, période, contenu du PDF. */
  const handleExportTasks = ({ format, selection, period, periodText, pdfOptions }) => {
    const scope = { selection, period, periodText };
    if (format === "csv") handleExportTasksCsv(scope);
    else void handleExportTasksPdf(scope, pdfOptions);
  };

  useEffect(() => {
    setRightPaneView("context");
    setTicketDeleteConfirm(null);
  }, [ticketId]);

  const ticketActivityLog = useMemo(
    () => buildSalesActivityLog(ticket, users, contacts, detailCopy),
    [ticket, users, contacts, detailCopy],
  );

  const refreshTicketHistory = useCallback(
    async ({ showSpinner = false } = {}) => {
      if (!ticketId) return;
      if (showSpinner) setRefreshingHistory(true);
      try {
        const row = await fetchTicket(ticketId);
        setTicket(row);
        setPmTasks(buildPmTasksFromTicket(row));
      } catch (error) {
        toast.error(error.message || copy.loadError);
      } finally {
        if (showSpinner) setRefreshingHistory(false);
      }
    },
    [ticketId, copy.loadError],
  );

  const softDeleteCurrentTicket = () => setTicketDeleteConfirm("soft");

  const closeDeleteConfirm = () => {
    if (deletingTicket) return;
    setTicketDeleteConfirm(null);
  };

  const confirmDeleteTicket = async () => {
    if (!ticketId || ticketDeleteConfirm !== "soft") return;
    setDeletingTicket(true);
    try {
      await deleteTicket(ticketId);
      toast.success(detailCopy.toasts.movedToTrash);
      setTicketDeleteConfirm(null);
      onNavigate?.("TicketSales", { viewMode: "trash" });
    } catch (error) {
      toast.error(error.message || detailCopy.toasts.deleteError);
    } finally {
      setDeletingTicket(false);
    }
  };

  const deleteConfirmConfig = useMemo(() => {
    if (ticketDeleteConfirm === "soft") {
      return {
        title: detailCopy.sidebar.deleteTitle,
        message: detailCopy.confirms.softDelete,
        confirmLabel: detailCopy.sidebar.deleteTitle,
        icon: "mdi:trash-can-outline",
      };
    }
    return null;
  }, [ticketDeleteConfirm, detailCopy]);

  if (loading) {
    return (
      <TicketDetailPageSkeleton
        variant="sales"
        loadingAria={copy.loading}
        onBack={() => onNavigate?.("TicketSales")}
        backAria={copy.back}
      />
    );
  }

  if (!ticket) {
    return (
      <div className={`${layout.page} ${td.ticketDetailPage} ${styles.page} msp-page-grid`}>
        <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${td.shell}`}>
          <header className={`${td.ticketChromeBar} ${td.ticketHeaderBar}`}>
            <button
              type="button"
              className={td.ticketHeaderIconBtn}
              onClick={() => onNavigate?.("TicketSales")}
              aria-label={copy.back}
            >
              <Icon icon="mdi:arrow-left" />
            </button>
          </header>
          <div className={td.emptyState}>{copy.notFound}</div>
        </div>
      </div>
    );
  }

  return (
    <div className={`${layout.page} ${td.ticketDetailPage} ${styles.page} msp-page-grid`}>
      <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${td.shell}`}>
        <header className={`${td.ticketChromeBar} ${td.ticketHeaderBar}`}>
          <button
            type="button"
            className={td.ticketHeaderIconBtn}
            onClick={() => onNavigate?.("TicketSales")}
            aria-label={copy.back}
            title={copy.back}
          >
            <Icon icon="mdi:arrow-left" aria-hidden />
          </button>

          <div
            className={td.ticketHeroTrack}
            aria-label={detailCopy.header?.ticketContextAria || copy.family?.services}
          >
            <span
              className={`${td.ticketFamilyIcon} ${td.ticketFamilyIcon_sales}`}
              title={copy.family?.services || "Services"}
              aria-label={copy.family?.services || "Services"}
            >
              <Icon icon="mdi:briefcase-outline" aria-hidden />
            </span>
            <span
              className={td.ticketNumber}
              title={copy.formatTicketNumber(ticket.ticket_number || ticket.id)}
            >
              {copy.formatTicketNumber(ticket.ticket_number || ticket.id)}
            </span>
            <span className={td.ticketHeroSep} aria-hidden>
              |
            </span>
            <div className={td.ticketHeroLead}>
              {titleEditing ? (
                <input
                  ref={titleInputRef}
                  className={td.ticketHeroSubjectInput}
                  type="text"
                  value={titleDraft}
                  disabled={savingMeta}
                  aria-label={detailCopy.header?.titleAria || copy.tasks.label}
                  placeholder={detailCopy.header?.titlePlaceholder || copy.tasks.placeholder}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => void commitTitleEdit()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commitTitleEdit();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelTitleEdit();
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className={td.ticketHeroSubjectBtn}
                  onClick={startTitleEdit}
                  disabled={savingMeta}
                  title={detailCopy.header?.editTitleTitle || detailCopy.description?.editTitle}
                  aria-label={detailCopy.header?.editTitleAria || detailCopy.header?.titleAria}
                >
                  <span
                    className={`${td.ticketHeroTitle} ${!ticket.title ? td.ticketHeroSubjectPlaceholder : ""}`.trim()}
                    title={ticket.title || undefined}
                  >
                    {ticket.title || detailCopy.header?.titlePlaceholder || "—"}
                  </span>
                </button>
              )}
              <div className={td.ticketHeroAfter}>
                {kindLabel ? (
                  <>
                    <span className={td.ticketHeroSep} aria-hidden>
                      |
                    </span>
                    <span className={`${td.ticketBadge} ${td.ticketBadge_ok}`}>{kindLabel}</span>
                  </>
                ) : null}
                <span className={td.ticketHeroSep} aria-hidden>
                  |
                </span>
                <span
                  className={`${td.ticketBadge} ${progressValue >= 100 ? td.ticketBadge_ok : ""}`}
                  title={copy.progress}
                >
                  {copy.progress}: {progressValue}%
                </span>
              </div>
            </div>
          </div>
        </header>

        <div className={td.workspace}>
          <div
            ref={layoutRef}
            className={`${td.layout} ${styles.layout}`.trim()}
            style={
              tasksPaneWidth ? { "--sales-tasks-track": tasksPaneTrack(tasksPaneWidth) } : undefined
            }
          >
            <aside
              className={`${td.leftPane} ${heroStyles.rightSidebarContent} ${styles.leftPane}`}
            >
              <RightPaneStaticSection
                title={detailCopy.leftPane.properties}
                titleId="ticket-sales-properties-label"
                sectionClassName={td.paneSectionOverflow}
                bodyClassName={`${td.leftPanePropertiesBody} ${fs.settingsPanel}`}
              >
                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{detailCopy.leftPane.requester}</label>
                  <div className={fs.contactPicker} ref={requesterDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showRequesterDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        type="text"
                        className={fs.contactInput}
                        value={requesterSearch}
                        placeholder={copy.searchRequester || detailCopy.searchContact}
                        disabled={savingMeta}
                        aria-expanded={showRequesterDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setRequesterSearch(e.target.value);
                          setShowRequesterDropdown(true);
                          setRequesterHighlight(0);
                        }}
                        onFocus={() => setShowRequesterDropdown(true)}
                        onKeyDown={(e) => {
                          if (!showRequesterDropdown || filteredRequesterOptions.length === 0)
                            return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setRequesterHighlight((h) =>
                              Math.min(h + 1, filteredRequesterOptions.length - 1),
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setRequesterHighlight((h) => Math.max(h - 1, 0));
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const picked = filteredRequesterOptions[requesterHighlight];
                            if (picked) void selectRequester(picked);
                          } else if (e.key === "Escape") {
                            setShowRequesterDropdown(false);
                          }
                        }}
                      />
                    </div>
                    {showRequesterDropdown ? (
                      <div className={fs.contactDropdown} role="listbox">
                        {filteredRequesterOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>
                            {copy.noRequesterFound || detailCopy.noContactFound}
                          </div>
                        ) : (
                          filteredRequesterOptions.map((option, idx) => (
                            <button
                              key={`${option.kind}-${option.id}`}
                              type="button"
                              role="option"
                              className={`${fs.contactOption} ${requesterHighlight === idx ? fs.contactOptionActive : ""}`}
                              onMouseEnter={() => setRequesterHighlight(idx)}
                              onClick={() => void selectRequester(option)}
                            >
                              <span className={fs.contactOptionName}>{option.label}</span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{copy.meta.client}</label>
                  <div className={fs.contactPicker} ref={clientDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showClientDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        type="text"
                        className={fs.contactInput}
                        value={clientSearch}
                        placeholder={copy.searchClient}
                        disabled={savingMeta}
                        aria-expanded={showClientDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setClientSearch(e.target.value);
                          setShowClientDropdown(true);
                          setClientHighlight(0);
                        }}
                        onFocus={() => setShowClientDropdown(true)}
                        onKeyDown={(e) => {
                          if (!showClientDropdown || filteredClientOptions.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setClientHighlight((h) =>
                              Math.min(h + 1, filteredClientOptions.length - 1),
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setClientHighlight((h) => Math.max(h - 1, 0));
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const picked = filteredClientOptions[clientHighlight];
                            if (picked) void selectClient(picked.raw);
                          } else if (e.key === "Escape") {
                            setShowClientDropdown(false);
                            setClientSearch(clientDisplayName || "");
                          }
                        }}
                      />
                    </div>
                    {showClientDropdown ? (
                      <div className={fs.contactDropdown} role="listbox">
                        {filteredClientOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>{copy.noClientFound}</div>
                        ) : (
                          filteredClientOptions.map((option, idx) => (
                            <button
                              key={option.id}
                              type="button"
                              role="option"
                              className={`${fs.contactOption} ${clientHighlight === idx ? fs.contactOptionActive : ""}`}
                              onMouseEnter={() => setClientHighlight(idx)}
                              onClick={() => void selectClient(option.raw)}
                            >
                              <span className={fs.contactOptionName}>{option.label}</span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{copy.meta.equipment}</label>
                  <div className={fs.contactPicker} ref={equipmentDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showEquipmentDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        type="text"
                        className={fs.contactInput}
                        value={equipmentSearch}
                        placeholder={copy.meta.searchEquipment}
                        disabled={savingMeta || !clientId || loadingEquipments}
                        aria-expanded={showEquipmentDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setEquipmentSearch(e.target.value);
                          setShowEquipmentDropdown(true);
                          setEquipmentHighlight(0);
                        }}
                        onFocus={() => {
                          if (clientId) setShowEquipmentDropdown(true);
                        }}
                        onKeyDown={(e) => {
                          if (!showEquipmentDropdown || filteredEquipmentOptions.length === 0)
                            return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setEquipmentHighlight((h) =>
                              Math.min(h + 1, filteredEquipmentOptions.length - 1),
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setEquipmentHighlight((h) => Math.max(h - 1, 0));
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const picked = filteredEquipmentOptions[equipmentHighlight];
                            if (picked) void selectTicketEquipment(picked);
                          } else if (e.key === "Escape") {
                            setShowEquipmentDropdown(false);
                            setEquipmentSearch(ticketEquipmentDisplayName || "");
                          }
                        }}
                      />
                      {ticketEquipmentId ? (
                        <button
                          type="button"
                          className={fs.clearButton || fs.contactClearBtn}
                          onClick={() => void clearTicketEquipment()}
                          disabled={savingMeta}
                          aria-label={copy.meta.clearEquipment}
                          title={copy.meta.clearEquipment}
                          style={{
                            marginRight: "0.35rem",
                            border: "none",
                            background: "transparent",
                            cursor: "pointer",
                            color: "inherit",
                          }}
                        >
                          <CloseIcon />
                        </button>
                      ) : null}
                    </div>
                    {showEquipmentDropdown ? (
                      <div className={fs.contactDropdown} role="listbox">
                        {!clientId ? (
                          <div className={fs.contactEmpty}>{copy.meta.selectClientFirst}</div>
                        ) : loadingEquipments ? (
                          <div className={fs.contactEmpty}>{copy.meta.loadingEquipment}</div>
                        ) : filteredEquipmentOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>{copy.meta.noEquipmentFound}</div>
                        ) : (
                          filteredEquipmentOptions.map((eq, idx) => (
                            <button
                              key={eq.id}
                              type="button"
                              role="option"
                              className={`${fs.contactOption} ${equipmentHighlight === idx ? fs.contactOptionActive : ""}`}
                              onMouseEnter={() => setEquipmentHighlight(idx)}
                              onClick={() => void selectTicketEquipment(eq)}
                            >
                              <span className={fs.contactOptionName}>
                                {getEquipmentPickerLabel(eq, { locale })}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{detailCopy.leftPane.assignee}</label>
                  <div className={fs.contactPicker} ref={assigneeDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showAssigneeDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        className={fs.contactInput}
                        type="text"
                        value={assigneeSearch}
                        autoComplete="off"
                        placeholder={copy.team.searchAgent}
                        disabled={teamBusy}
                        aria-expanded={showAssigneeDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setAssigneeSearch(e.target.value);
                          setShowAssigneeDropdown(true);
                          setAssigneeHighlight(0);
                        }}
                        onFocus={() => setShowAssigneeDropdown(true)}
                        onKeyDown={(e) => {
                          if (!showAssigneeDropdown || filteredAssigneeOptions.length === 0) return;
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
                            if (picked) void handleAddAssignee(picked.id);
                          } else if (e.key === "Escape") {
                            setShowAssigneeDropdown(false);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className={fs.contactInputEndBtn}
                        title={
                          isCurrentUserAssigned
                            ? copy.team.assignMeAlready || detailCopy.leftPane.assignMeAlready
                            : copy.team.assignMe || detailCopy.leftPane.assignMe
                        }
                        aria-label={
                          isCurrentUserAssigned
                            ? copy.team.assignMeAlready || detailCopy.leftPane.assignMeAlready
                            : copy.team.assignMe || detailCopy.leftPane.assignMe
                        }
                        disabled={teamBusy || !currentUserId || isCurrentUserAssigned}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (currentUserId) void handleAddAssignee(String(currentUserId));
                        }}
                      >
                        <Icon icon="mdi:account-plus" aria-hidden />
                      </button>
                    </div>
                    {showAssigneeDropdown ? (
                      <div className={fs.contactDropdown} role="listbox">
                        {filteredAssigneeOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>{copy.team.noAgentFound}</div>
                        ) : (
                          filteredAssigneeOptions.map((opt, idx) => (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              className={`${fs.contactOption} ${assigneeHighlight === idx ? fs.contactOptionActive : ""}`}
                              onMouseEnter={() => setAssigneeHighlight(idx)}
                              onClick={() => void handleAddAssignee(opt.id)}
                            >
                              <span className={fs.contactOptionName}>{opt.label}</span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className={fs.chipsWrap}>
                    {assigneePeople.length === 0 ? (
                      <span className={fs.emptyChipHint}>{copy.team.noAssignee}</span>
                    ) : (
                      assigneePeople.map((person) => (
                        <span key={person.id} className={fs.chip}>
                          {person.label}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleRemoveAssignee(person.id);
                            }}
                            disabled={teamBusy}
                            aria-label={copy.team.removeAssignee}
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{detailCopy.leftPane.follower}</label>
                  <div className={fs.contactPicker} ref={followerDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showFollowerDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        className={fs.contactInput}
                        type="text"
                        value={followerSearch}
                        autoComplete="off"
                        placeholder={copy.team.searchAgent}
                        disabled={teamBusy}
                        aria-expanded={showFollowerDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setFollowerSearch(e.target.value);
                          setShowFollowerDropdown(true);
                          setFollowerHighlight(0);
                        }}
                        onFocus={() => setShowFollowerDropdown(true)}
                        onKeyDown={(e) => {
                          if (!showFollowerDropdown || filteredFollowerOptions.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setFollowerHighlight((h) =>
                              Math.min(h + 1, filteredFollowerOptions.length - 1),
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setFollowerHighlight((h) => Math.max(h - 1, 0));
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const picked = filteredFollowerOptions[followerHighlight];
                            if (picked) void handleAddWatcher(picked.id);
                          } else if (e.key === "Escape") {
                            setShowFollowerDropdown(false);
                          }
                        }}
                      />
                    </div>
                    {showFollowerDropdown ? (
                      <div className={fs.contactDropdown} role="listbox">
                        {filteredFollowerOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>{copy.team.noAgentFound}</div>
                        ) : (
                          filteredFollowerOptions.map((opt, idx) => (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              className={`${fs.contactOption} ${followerHighlight === idx ? fs.contactOptionActive : ""}`}
                              onMouseEnter={() => setFollowerHighlight(idx)}
                              onClick={() => void handleAddWatcher(opt.id)}
                            >
                              <span className={fs.contactOptionName}>{opt.label}</span>
                            </button>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className={fs.chipsWrap}>
                    {watcherPeople.length === 0 ? (
                      <span className={fs.emptyChipHint}>{copy.team.noFollower}</span>
                    ) : (
                      watcherPeople.map((person) => (
                        <span key={person.id} className={fs.chip}>
                          {person.label}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleRemoveWatcher(person.id);
                            }}
                            disabled={teamBusy}
                            aria-label={copy.team.removeFollower}
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                <hr className={td.paneSectionDivider} aria-hidden />

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel} htmlFor="sales-status">
                    {detailCopy.leftPane.status}
                  </label>
                  <select
                    id="sales-status"
                    className={fs.select}
                    value={status || "new"}
                    disabled={savingStatus}
                    onChange={(e) => handleStatusChange(e.target.value)}
                  >
                    {copy.statusOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel} id="sales-type-label">
                    {detailCopy.leftPane.type}
                  </label>
                  <div
                    className={fs.channelIconBar}
                    role="radiogroup"
                    aria-labelledby="sales-type-label"
                  >
                    {SALES_TYPE_OPTIONS.map((item) => (
                      <SmartTooltip
                        key={item.key}
                        content={copy.kind[item.key]}
                        className={fs.channelIconBarItem}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={ticketType === item.key}
                          aria-label={copy.kind[item.key]}
                          className={`${fs.channelIconBtn} ${ticketType === item.key ? fs.channelIconBtnActive : ""}`}
                          disabled={savingMeta}
                          onClick={() =>
                            void updateTicketLive({ type: item.key }, copy.meta.typeSaved)
                          }
                        >
                          <Icon icon={item.icon} aria-hidden />
                        </button>
                      </SmartTooltip>
                    ))}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel} id="sales-category-label">
                    {detailCopy.leftPane.category}
                  </label>
                  <div className={fs.contactPicker} ref={categoryDropdownRef}>
                    <div
                      className={`${fs.contactInputWrap} ${showCategoryDropdown ? fs.contactInputWrapOpen : ""}`}
                    >
                      <Icon icon="mdi:magnify" className={fs.contactInputIcon} aria-hidden />
                      <input
                        type="text"
                        className={fs.contactInput}
                        value={categorySearch}
                        placeholder={detailCopy.searchCategory}
                        disabled={savingMeta}
                        aria-labelledby="sales-category-label"
                        aria-expanded={showCategoryDropdown}
                        aria-haspopup="listbox"
                        onChange={(e) => {
                          setCategorySearch(e.target.value);
                          setShowCategoryDropdown(true);
                          setCategoryHighlight(0);
                        }}
                        onFocus={() => {
                          const list = categories.filter(
                            (item) => item?.name && item.enabled !== false,
                          );
                          const softLabel = String(detailCopy.toCategorize || "")
                            .trim()
                            .toLowerCase();
                          const q = categorySearch.trim().toLowerCase();
                          const exactCatalogMatch = list.some(
                            (item) => String(item.name || "").toLowerCase() === q,
                          );
                          if (
                            q &&
                            (!exactCatalogMatch ||
                              q === softLabel ||
                              isFormCategorySlug(categorySearch))
                          )
                            setCategorySearch("");
                          setShowCategoryDropdown(true);
                          setCategoryHighlight(0);
                        }}
                        onKeyDown={(e) => {
                          if (!showCategoryDropdown || filteredCategoryOptions.length === 0) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setCategoryHighlight((h) =>
                              Math.min(h + 1, filteredCategoryOptions.length - 1),
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setCategoryHighlight((h) => Math.max(h - 1, 0));
                          } else if (e.key === "Enter") {
                            e.preventDefault();
                            const picked = filteredCategoryOptions[categoryHighlight];
                            if (picked) void selectCategory(picked);
                          } else if (e.key === "Escape") {
                            setShowCategoryDropdown(false);
                          }
                        }}
                      />
                    </div>
                    {showCategoryDropdown ? (
                      <div
                        className={fs.contactDropdown}
                        role="listbox"
                        aria-labelledby="sales-category-label"
                      >
                        {filteredCategoryOptions.length === 0 ? (
                          <div className={fs.contactEmpty}>
                            {detailCopy.noCategoryFound || copy.meta.none}
                          </div>
                        ) : (
                          filteredCategoryGroups.map(([section, items]) => (
                            <div key={section}>
                              <div className={fs.categoryDropdownSection}>{section}</div>
                              {items.map((item, idxInSection) => {
                                const flatIndex = filteredCategoryOptions.findIndex(
                                  (opt) => String(opt.id) === String(item.id),
                                );
                                const idx = flatIndex >= 0 ? flatIndex : idxInSection;
                                return (
                                  <button
                                    key={String(item.id)}
                                    type="button"
                                    role="option"
                                    aria-selected={
                                      String(ticket?.category || "") === String(item.name || "")
                                    }
                                    className={`${fs.contactOption} ${categoryHighlight === idx ? fs.contactOptionActive : ""}`}
                                    onMouseEnter={() => setCategoryHighlight(idx)}
                                    onClick={() => void selectCategory(item)}
                                  >
                                    <span className={fs.contactOptionName}>
                                      {String(item.name || "")}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel} htmlFor="sales-priority">
                    {detailCopy.priorityLabel}
                  </label>
                  <select
                    id="sales-priority"
                    className={fs.select}
                    value={priority}
                    disabled={savingMeta}
                    onChange={(e) =>
                      void updateTicketLive({ priority: e.target.value }, copy.meta.prioritySaved)
                    }
                  >
                    {(detailCopy.priorityOptions || []).map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <hr className={td.paneSectionDivider} aria-hidden />

                {supportCredit?.eligible && clientId ? (
                  <div className={fs.equipmentField}>
                    <label className={fs.equipmentFieldLabel}>
                      {copy.credits.title}
                      {isCommunity ? (
                        <ProFeatureBadge variant="inline" className={styles.creditProBadge} />
                      ) : null}
                    </label>
                    <div className={styles.creditSummary}>
                      <div className={styles.creditSummaryRow}>
                        <Icon icon="mdi:wallet-outline" aria-hidden />
                        <span>
                          {interpolate(copy.credits.balance, { count: String(creditBalance) })}
                        </span>
                      </div>
                      <div className={styles.creditSummaryRowMuted}>
                        {creditTotalDebited > 0
                          ? interpolate(copy.credits.debited, { count: String(creditTotalDebited) })
                          : copy.credits.noneDebited}
                      </div>
                      <button
                        type="button"
                        className={styles.creditDebitBtn}
                        disabled={savingCredits || isCommunity || creditBalance <= 0}
                        onClick={() =>
                          setCreditModal({
                            mode: "ticket",
                            sourceKey: `ticket:${Date.now()}`,
                            contextLabel: ticket?.title || "",
                            allowSkip: false,
                          })
                        }
                      >
                        <Icon icon="mdi:ticket-percent-outline" aria-hidden />
                        {copy.credits.debitTicket}
                      </button>
                    </div>
                  </div>
                ) : null}

                {supportCredit?.eligible && clientId ? (
                  <hr className={td.paneSectionDivider} aria-hidden />
                ) : null}

                <div className={fs.equipmentField}>
                  <label className={fs.equipmentFieldLabel}>{detailCopy.leftPane.tags}</label>
                  <div
                    className={`${heroStyles.heroTags} ${td.leftPaneTags}`}
                    aria-label={detailCopy.leftPane.tagsAria}
                  >
                    {tags.map((tag) => {
                      const tagColor = tag.color || "#2b5fab";
                      return (
                        <span
                          key={tag.id}
                          className={heroStyles.heroTagChip}
                          style={{
                            backgroundColor: `${tagColor}18`,
                            borderColor: `${tagColor}55`,
                            color: tagColor,
                            "--tag-color": tagColor,
                          }}
                        >
                          {tag.label}
                          <button
                            type="button"
                            className={heroStyles.heroTagRemove}
                            onClick={() => handleRemoveTag(tag.id)}
                            disabled={tagBusy}
                            aria-label={copy.tags.remove}
                          >
                            <CloseIcon />
                          </button>
                        </span>
                      );
                    })}
                    {!tagAddOpen ? (
                      <div className={heroStyles.heroTagAddWrap}>
                        <button
                          type="button"
                          className={heroStyles.heroTagAddTrigger}
                          onClick={() => setTagAddOpen(true)}
                          disabled={tagBusy}
                          aria-label={copy.tags.add}
                          title={copy.tags.add}
                        >
                          <AddIcon />
                        </button>
                      </div>
                    ) : (
                      <div className={heroStyles.heroTagAddWrap}>
                        <TicketTagSuggestField
                          assignedTags={tags}
                          placeholder={copy.tags.placeholder}
                          addAria={copy.tags.add}
                          confirmAria={copy.tags.add}
                          createLabel={(label) =>
                            interpolate(copy.tags.create || "Create “{label}”", { label })
                          }
                          emptyHint={copy.tags.empty || "No matching tag"}
                          disabled={tagBusy}
                          onSubmit={(label, color) => {
                            void handleAddTag(label, color);
                          }}
                          onCancel={() => {
                            setTagDraft("");
                            setTagAddOpen(false);
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </RightPaneStaticSection>
            </aside>

            <section ref={centerPaneRef} className={`${td.centerPane} ${styles.centerPane}`.trim()}>
              <div className={styles.centerStack}>
                <div
                  className={`${styles.requestCard} ${requestExpanded ? styles.requestCardOpen : ""}`.trim()}
                >
                  <div className={styles.requestHead}>
                    <button
                      type="button"
                      className={styles.requestToggle}
                      onClick={() => setRequestOpen(!requestExpanded)}
                      aria-expanded={requestExpanded}
                      aria-controls="sales-request-body"
                      disabled={formEditing}
                      title={requestExpanded ? copy.request.hide : copy.request.show}
                    >
                      <Icon
                        icon="mdi:clipboard-text-outline"
                        className={styles.requestIcon}
                        aria-hidden
                      />
                      <span className={styles.requestTitle}>{copy.request.title}</span>
                      <span className={styles.requestMeta}>{requestSummary}</span>
                      <Icon
                        icon={requestExpanded ? "mdi:chevron-up" : "mdi:chevron-down"}
                        className={styles.requestChevron}
                        aria-hidden
                      />
                    </button>
                    {canEditForm && hasEditableFormFields && !formEditing ? (
                      <SmartTooltip content={copy.form.edit}>
                        <button
                          type="button"
                          className={td.commentEditBtn}
                          onClick={startFormEdit}
                          disabled={savingForm || savingMeta || loading}
                          aria-label={copy.form.editAria}
                        >
                          <Icon icon="mdi:pencil-outline" aria-hidden />
                        </button>
                      </SmartTooltip>
                    ) : null}
                    {formEditing ? (
                      <div className={styles.formEditActions}>
                        <button
                          type="button"
                          className={td.commentEditCancelBtn}
                          onClick={cancelFormEdit}
                          disabled={savingForm}
                        >
                          {copy.form.cancel}
                        </button>
                        <button
                          type="button"
                          className={td.commentEditSaveBtn}
                          onClick={() => void saveFormEdit()}
                          disabled={savingForm}
                        >
                          {savingForm ? copy.form.saving : copy.form.save}
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {requestExpanded ? (
                    <div id="sales-request-body" className={styles.requestBody}>
                      {formEditing ? (
                        <div className={styles.formEditBody}>
                          {formData?.values &&
                          Object.keys(formData.values).some((key) => {
                            const field = (salesFormDefinition?.fields || []).find(
                              (f) => f.fieldKey === key,
                            );
                            return field && isFileField(field);
                          }) ? (
                            <p className={styles.formFilesHint}>{copy.form.filesReadOnly}</p>
                          ) : null}
                          <SalesFormFieldsRenderer
                            fields={editableFormFields}
                            values={formDraftValues}
                            users={users}
                            contacts={contacts}
                            clients={clients}
                            equipments={clientEquipments}
                            clientId={clientId}
                            audience="agent"
                            onChange={(next) => {
                              setFormDraftValues(next);
                              if (formFieldErrors) setFormFieldErrors(false);
                            }}
                            fieldErrors={formFieldErrors}
                            className={styles.formEditFields}
                          />
                        </div>
                      ) : formEntries.length === 0 &&
                        !(formData?.purchaseOrder || formData?.purchase_order) &&
                        !creatorDisplayName ? (
                        <p className={td.emptyText}>{copy.form.empty}</p>
                      ) : (
                        <dl className={styles.formFacts}>
                          {creatorDisplayName ? (
                            <div>
                              <dt>{copy.form.creator}</dt>
                              <dd>{creatorDisplayName}</dd>
                            </div>
                          ) : null}
                          {(formData?.purchaseOrder || formData?.purchase_order) && (
                            <div>
                              <dt>{copy.form.purchaseOrder}</dt>
                              <dd>{formData.purchaseOrder || formData.purchase_order}</dd>
                            </div>
                          )}
                          {(formData?.commercialLabel || formData?.commercial) && (
                            <div>
                              <dt>{copy.form.commercial}</dt>
                              <dd>{formData.commercialLabel || formData.commercial}</dd>
                            </div>
                          )}
                          {(formData?.projectManagerLabel || formData?.projectManager) && (
                            <div>
                              <dt>{copy.form.projectManager}</dt>
                              <dd>{formData.projectManagerLabel || formData.projectManager}</dd>
                            </div>
                          )}
                          {formEntries.map((row) => (
                            <div key={row.key}>
                              <dt>{row.label}</dt>
                              <dd>
                                <SalesFormFieldValue
                                  row={row}
                                  onNavigate={onNavigate}
                                  linkClassName={td.contextLink}
                                  linkButtonClassName={td.linkLikeBtn}
                                  stackClassName={styles.formLinkedStack}
                                  metaClassName={styles.formLinkedMeta}
                                />
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className={styles.chatCard}>
                  <TicketChatPanel
                    ticketId={ticketId}
                    ticket={ticket}
                    comments={comments}
                    users={users}
                    teams={teams}
                    validationRequests={
                      Array.isArray(ticket?.validationRequests) ? ticket.validationRequests : []
                    }
                    formatDateTime={copy.formatDateTime}
                    emptyLabel={copy.comments.empty}
                    onCommentAdded={applyCommentChange}
                    clientId={clientId}
                    clientName={ticket?.client_name || ticket?.client_nom || ""}
                    permissionPrefix="sales_detail"
                    canEditMessages={canEditMessages}
                    canDeleteAttachments={canDeleteAttachments}
                    canPublicReply={canPublicReply}
                    canRequestValidation={canRequestValidation}
                  />
                </div>
              </div>
            </section>

            <SalesPaneResizer
              layoutRef={layoutRef}
              centerRef={centerPaneRef}
              rightRef={rightPaneRef}
              width={tasksPaneWidth}
              onChange={setTasksPaneWidth}
              copy={copy.tasksPaneResizer}
            />

            <aside
              ref={rightPaneRef}
              className={`${td.rightPane} ${heroStyles.rightSidebarContent} ${styles.rightPane}`.trim()}
            >
              <DetailActionBar
                className={`${heroStyles.sidebarSection} ${td.rightPaneActionBar} ${styles.paneActionBar}`}
                ariaLabel={detailCopy.actionBar?.menuAria || "Actions"}
                actions={[
                  {
                    key: "context",
                    icon: canTasks ? "mdi:checkbox-marked-outline" : "mdi:chart-timeline-variant",
                    label: canTasks
                      ? copy.request.tasksTab
                      : detailCopy.actionBar?.context || "Contexte",
                    title: canTasks
                      ? copy.request.tasksTabTitle
                      : detailCopy.actionBar?.contextTitle || detailCopy.sidebar.classicViewTitle,
                    pressed: rightPaneView === "context",
                    primary: false,
                    onClick: () => setRightPaneView("context"),
                  },
                  {
                    key: "history",
                    icon: "mdi:history",
                    label: detailCopy.actionBar?.history || "Historique",
                    title:
                      detailCopy.actionBar?.historyTitle || detailCopy.rightPane.historyToggleTitle,
                    pressed: rightPaneView === "history",
                    onClick: () => {
                      setRightPaneView("history");
                      void refreshTicketHistory({ showSpinner: true });
                    },
                  },
                ]}
                more={{
                  label: detailCopy.actionBar?.more || "Plus",
                  title: detailCopy.actionBar?.moreTitle || "Plus d'actions",
                  menuAria: detailCopy.actionBar?.menuAria,
                }}
                groups={[
                  {
                    key: "manage",
                    title: detailCopy.actionBar?.groupManage || "Gestion",
                    items: [
                      canDeleteTicket && {
                        key: "delete",
                        icon: "mdi:trash-can-outline",
                        label: detailCopy.actionBar?.delete || detailCopy.sidebar.deleteTitle,
                        hint: detailCopy.actionBar?.deleteHint,
                        tone: "danger",
                        onClick: softDeleteCurrentTicket,
                      },
                    ],
                  },
                ]}
              />

              {rightPaneView === "history" ? (
                <RightPaneStaticSection
                  title={detailCopy.rightPane.historyToggleTitle}
                  titleId="ticket-sales-log-title"
                  count={ticketActivityLog.length}
                  headerExtra={
                    <SmartTooltip content={detailCopy.rightPane.historyRefreshTitle}>
                      <button
                        type="button"
                        className={td.historyRefreshBtn}
                        onClick={() => void refreshTicketHistory({ showSpinner: true })}
                        disabled={refreshingHistory}
                        aria-label={detailCopy.rightPane.historyRefreshAria}
                      >
                        <Icon
                          icon={refreshingHistory ? "mdi:loading" : "mdi:refresh"}
                          className={refreshingHistory ? td.historyRefreshSpin : undefined}
                          aria-hidden
                        />
                      </button>
                    </SmartTooltip>
                  }
                >
                  {ticketActivityLog.length === 0 ? (
                    <p className={td.emptyText}>{detailCopy.empty.noActivity}</p>
                  ) : (
                    <div className={td.ticketLogList}>
                      {ticketActivityLog.map((entry) => (
                        <article
                          key={entry.id}
                          className={`${td.ticketLogItem} ${td[`ticketLogItem_${entry.kind}`] || ""}`.trim()}
                        >
                          <div className={td.ticketLogIcon} aria-hidden>
                            <Icon icon={entry.icon} />
                          </div>
                          <div className={td.ticketLogBody}>
                            <div className={td.ticketLogLabel}>{entry.label}</div>
                            <div className={td.ticketLogMeta}>
                              <span className={td.ticketLogActor}>{entry.actor}</span>
                              <span className={td.ticketLogDot} aria-hidden>
                                ·
                              </span>
                              <time className={td.ticketLogDate} dateTime={entry.at}>
                                {detailCopy.formatDateTime(entry.at)}
                              </time>
                            </div>
                            {entry.detail ? (
                              <p className={td.ticketLogDetail}>{truncateLogText(entry.detail)}</p>
                            ) : null}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </RightPaneStaticSection>
              ) : (
                <>
                  {canTasks ? (
                    <section className={`${heroStyles.sidebarSection} ${styles.sideTasksSection}`}>
                      <SalesTasksPanel
                        tasks={pmTasks}
                        users={users}
                        equipments={clientEquipments}
                        defaultEquipmentId={ticketEquipmentId}
                        copy={copy.tasks}
                        formatDateTime={copy.formatDateTime}
                        formatTime={copy.formatTime}
                        formatDurationMs={copy.formatDurationMs}
                        formatDate={copy.formatDate}
                        formatWeekdayShort={copy.formatWeekdayShort}
                        formatWorkDays={copy.formatWorkDays}
                        workTime={workTime}
                        saving={savingTasks || savingCredits}
                        variant="side"
                        canManageTasks={canTasks}
                        supportCredit={canDebitCredits ? supportCredit : null}
                        creditCopy={copy.credits.modal}
                        creditDebitedSources={creditDebitedSources}
                        creditAlreadyLabel={copy.credits.alreadyTask}
                        clientId={clientId}
                        clientName={
                          ticket?.client_name || ticket?.client_nom || ticket?.clientName || ""
                        }
                        isPro={isPro}
                        onAddTask={handleAddTask}
                        onUpdateTask={handleUpdateTask}
                        onToggleTask={handleToggleTask}
                        onRemoveTask={handleRemoveTask}
                        onReorderTasks={handleReorderTasks}
                        onBulkAction={handleBulkTaskAction}
                        onConsumeTaskCredits={handleConsumeTaskCreditsFromForm}
                        onRefundTaskCredits={handleRefundTaskCreditsFromForm}
                        onUploadDocuments={handleUploadTaskDocuments}
                        onDeleteDocument={handleDeleteTaskDocument}
                      />
                    </section>
                  ) : null}

                  {canTasks ? (
                    <RightPaneStaticSection
                      title={copy.taskStats.title}
                      titleId="ticket-sales-task-stats-title"
                      count={taskStats.total}
                    >
                      {taskStats.total === 0 ? (
                        <p className={td.emptyText}>{copy.taskStats.empty}</p>
                      ) : (
                        <>
                          <div className={styles.taskStatsHero}>
                            <span className={styles.taskStatsHeroLabel}>
                              {copy.taskStats.hoursPlanned}
                            </span>
                            <span className={styles.taskStatsHeroValue}>
                              {copy.formatDurationMs(taskStats.plannedMs)}
                              <span className={styles.taskStatsHeroDays}>
                                {copy.formatWorkDays(taskStats.plannedDays)}
                              </span>
                            </span>
                            <dl className={styles.taskStatsHeroRows}>
                              <div>
                                <dt>{copy.taskStats.hoursDone}</dt>
                                <dd>
                                  <strong>{copy.formatDurationMs(taskStats.doneMs)}</strong>
                                  <span>{copy.formatWorkDays(taskStats.doneDays)}</span>
                                </dd>
                              </div>
                              <div>
                                <dt>{copy.taskStats.hoursRemaining}</dt>
                                <dd>
                                  <strong>{copy.formatDurationMs(taskStats.remainingMs)}</strong>
                                  <span>{copy.formatWorkDays(taskStats.remainingDays)}</span>
                                </dd>
                              </div>
                              {taskStats.breakMs > 0 ? (
                                <div>
                                  <dt>{copy.taskStats.breaksDeducted}</dt>
                                  <dd>
                                    <strong>{copy.formatDurationMs(taskStats.breakMs)}</strong>
                                  </dd>
                                </div>
                              ) : null}
                            </dl>
                          </div>
                          <p className={styles.taskStatsHint}>{copy.taskStats.hoursHint}</p>

                          <div className={styles.taskStatsGrid}>
                            <div className={styles.taskStatsCard}>
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.progress}
                              </span>
                              <span className={styles.taskStatsCardValue}>
                                {taskStats.progress}%
                              </span>
                            </div>
                            <div className={styles.taskStatsCard}>
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.done}
                              </span>
                              <span className={styles.taskStatsCardValue}>
                                {taskStats.done}/{taskStats.total}
                              </span>
                            </div>
                            <div className={styles.taskStatsCard}>
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.todo}
                              </span>
                              <span className={styles.taskStatsCardValue}>{taskStats.todo}</span>
                            </div>
                            <div
                              className={`${styles.taskStatsCard} ${taskStats.overdue > 0 ? styles.taskStatsCardWarn : ""}`.trim()}
                            >
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.overdue}
                              </span>
                              <span className={styles.taskStatsCardValue}>{taskStats.overdue}</span>
                            </div>
                            <div className={styles.taskStatsCard}>
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.unassigned}
                              </span>
                              <span className={styles.taskStatsCardValue}>
                                {taskStats.unassigned}
                              </span>
                            </div>
                            <div className={styles.taskStatsCard}>
                              <span className={styles.taskStatsCardLabel}>
                                {copy.taskStats.unscheduled}
                              </span>
                              <span className={styles.taskStatsCardValue}>
                                {taskStats.unscheduled}
                              </span>
                            </div>
                          </div>

                          {taskStats.byAssignee.length > 0 ? (
                            <>
                              <h3 className={styles.taskStatsSectionTitle}>
                                {copy.taskStats.byAssignee}
                              </h3>
                              <ul className={styles.taskStatsAssigneeList}>
                                {taskStats.byAssignee.map((row) => (
                                  <li key={row.key} className={styles.taskStatsAssigneeItem}>
                                    <div>
                                      <div className={styles.taskStatsAssigneeName}>
                                        {row.key === "__none__"
                                          ? copy.taskStats.noAssignee
                                          : row.label ||
                                            userLabel(
                                              users.find((u) => String(u.id) === String(row.key)),
                                            ) ||
                                            copy.taskStats.noAssignee}
                                      </div>
                                      <div className={styles.taskStatsAssigneeMeta}>
                                        {interpolate(copy.taskStats.tasksCount, {
                                          done: String(row.done),
                                          total: String(row.total),
                                        })}
                                      </div>
                                    </div>
                                    <span className={styles.taskStatsAssigneeHours}>
                                      {copy.formatDurationMs(row.plannedMs)}
                                      <span className={styles.taskStatsAssigneeDays}>
                                        {copy.formatWorkDays(row.plannedDays)}
                                      </span>
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </>
                          ) : null}
                        </>
                      )}
                    </RightPaneStaticSection>
                  ) : null}

                  {canReport ? (
                    <div
                      className={styles.reportActions}
                      role="group"
                      aria-label={copy.report.title}
                    >
                      {/* Un seul bouton : la fenêtre demande format, période et tâches. */}
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => setExportModalOpen(true)}
                        disabled={Boolean(exportingReport)}
                        title={exportCopy.openTitle}
                        aria-haspopup="dialog"
                      >
                        <Icon
                          icon={exportingReport ? "mdi:loading" : "mdi:tray-arrow-down"}
                          className={exportingReport ? td.historyRefreshSpin : undefined}
                        />
                        {exportingReport ? copy.report.exporting : exportCopy.open}
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </aside>
          </div>
        </div>
      </div>

      {reportCapture ? (
        <SalesTaskReportCapture
          captureRef={reportCaptureRef}
          branding={reportCapture.branding}
          model={reportCapture.model}
          copy={copy}
          formatDateTime={copy.formatDateTime}
          formatTime={copy.formatTime}
          formatDurationMs={copy.formatDurationMs}
          options={reportCapture.options}
          partialSummary={exportCopy.summaryPartial}
        />
      ) : null}

      {canReport ? (
        <SalesTaskExportModal
          open={exportModalOpen}
          tasks={pmTasks}
          users={users}
          userLabel={userLabel}
          copy={exportCopy}
          formatDate={copy.formatDate}
          busy={Boolean(exportingReport)}
          userId={currentUserId}
          onClose={() => setExportModalOpen(false)}
          onExport={handleExportTasks}
        />
      ) : null}

      <TicketConfirmModal
        open={Boolean(deleteConfirmConfig)}
        title={deleteConfirmConfig?.title}
        message={deleteConfirmConfig?.message}
        confirmLabel={deleteConfirmConfig?.confirmLabel}
        variant="danger"
        icon={deleteConfirmConfig?.icon}
        loading={deletingTicket}
        onClose={closeDeleteConfirm}
        onConfirm={confirmDeleteTicket}
      />

      <SalesCreditDebitModal
        open={Boolean(creditModal)}
        copy={copy.credits.modal}
        supportCredit={supportCredit}
        contextLabel={creditModal?.contextLabel || ""}
        allowSkip={Boolean(creditModal?.allowSkip)}
        saving={savingCredits || savingTasks}
        onClose={() => !savingCredits && setCreditModal(null)}
        onConfirm={handleConsumeCredits}
        onSkip={handleSkipCreditModal}
      />
    </div>
  );
}
