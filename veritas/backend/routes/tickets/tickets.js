import express from "express";
import { body, param, query, validationResult } from "express-validator";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission, requireAnyPermission } from "../../middleware/permissions.js";
import { userHasAnyPermission } from "../../services/auth/permissionService.ts";
import { hasPlanningToursSchema } from "../../services/schema/ensurePlanningToursSchema.js";
import fs from "fs";
import path from "path";
import multer from "multer";
import { dispatchNotificationEvent } from "../../services/notifications/notificationDispatcher.js";
import {
  notifyTicketAssignedUsers,
  notifyTicketChangeEmails,
  notifyTicketCommented,
  notifyTicketCreatedAck,
  notifyTicketCreatedAgents,
} from "../../services/notifications/systemNotificationService.js";
import {
  notifyInAppTicketAssigned,
  notifyInAppTicketCommented,
  notifyInAppTicketCreated,
  notifyInAppTicketMentioned,
  notifyInAppTicketStatusChanged,
  normalizeInAppSettings,
} from "../../services/notifications/userNotificationService.js";
import { extractTicketMentionsFromHtml } from "../../utils/tickets/ticketMentions.js";
import { sanitizeSalesTaskBreaks } from "../../utils/tickets/salesTaskBreaks.js";
import {
  getTicketSatisfaction,
  listTicketSatisfactions,
  countTicketSatisfactions,
  enrichTicketRowsWithSatisfaction,
} from "../../services/tickets/ticketSatisfactionService.js";
import {
  applyImportedTicketResolution,
  ensureTicketStatusMatchesValidation,
  getTicketResolutionValidation,
  markResolutionValidationReopened,
  resolveTicketWithClientValidation,
} from "../../services/tickets/ticketResolutionValidationService.js";
import {
  createTicketValidationRequest,
  listTicketValidationRequests,
  respondTicketValidationRequest,
  updateTicketValidationRequest,
} from "../../services/tickets/ticketValidationRequestService.js";
import {
  listSolutionCatalog,
  createSolutionCatalogEntry,
  updateSolutionCatalogEntry,
  deleteSolutionCatalogEntry,
} from "../../services/tickets/ticketSolutionCatalogService.js";
import {
  loadExclusionRulesRaw,
  loadMailCollectorsRaw,
  loadNotificationSettingsRaw,
  loadTicketAutomationRawConfig,
  saveNotificationLogsRaw,
  saveTicketAutomationRawConfig,
  updateMailCollectorsLocked,
} from "../../services/tickets/ticketAutomationConfigStore.js";
import {
  resolveClientIdForTicket,
  getTicketCreditStatus,
  handleTicketStatusCreditChange,
  resolveSalesTicketType,
  consumeCreditsOnTicket,
  refundCreditsOnTicket,
} from "../../services/tickets/supportCredits.js";
import ticketViewsRoutes from "./ticketViewsRoutes.js";
import ticketSideConversationsRoutes from "./ticketSideConversationsRoutes.js";
import { upsertUserSetting } from "../../utils/auth/userSettingsStore.js";
import {
  loadPublicTicketTableColumns,
  savePublicTicketTableColumns,
  loadPrivateTicketTableColumns,
  resolveEffectiveTicketTableColumns,
  normalizeTicketTableColumns,
  normalizeTicketTableColumnsPageScope,
  getPrivateTicketTableColumnsSettingKey,
  DEFAULT_TICKET_TABLE_COLUMNS_BY_SCOPE,
} from "../../utils/tickets/ticketTableColumns.js";
import salesFormsRoutes from "./salesFormsRoutes.js";
import supportFormsRoutes from "./supportFormsRoutes.js";
import salesTicketCategoriesRoutes from "./salesTicketCategoriesRoutes.js";
import {
  applyFormTicketTargets,
  buildTicketDescription,
  buildTicketTitle,
  loadFormFieldMetaByKey,
  loadFormTicketTargetsConfig,
  mergeCreateOptionsFromTargets,
  normalizeTicketTargets,
  resolveAssigneeUserIds,
  resolveMatchingRules,
} from "../../services/tickets/salesFormTicketTargets.js";
import {
  resolveClientIdFromRequesterContact,
  shouldSyncTicketPlanningEvents,
  syncTicketPlanningEventClient,
} from "../planning/ticketPlanningSync.js";
import {
  buildSlaInfoForTicket,
  enrichTicketWithSla,
  ensureTicketSlaInfoStored,
  loadClientContrat,
  maybeRecordTakeoverSla,
  persistTicketSlaInfoIfMissing,
  resolveTicketSlaInfo,
} from "../../utils/tickets/ticketSla.js";
import { loadSlaSettings } from "../../utils/tickets/slaSettingsStore.js";
import { maybeSendWhatsAppReplyForComment } from "../../services/mail/whatsappService.js";
import {
  resolveTicketSenderEmail,
  sendTicketReplyEmail,
} from "../../services/tickets/ticketEmailReply.js";
import {
  addSenderRule,
  emailDomain,
  PUBLIC_EMAIL_DOMAINS,
  SENDER_ACTIONS,
  SENDER_MATCH_TYPES,
} from "../../services/mail/mailScreening.js";
import {
  collectorConfigProblem,
  generateInboundToken,
  listApiCollectorFolders,
  peekApiCollectorMessages,
  PUSH_COLLECTOR_TYPES,
  testApiCollectorConnection,
} from "../../services/mail/mailCollectorSources.js";
import { loadAuthorProfilesByUserIds } from "../../utils/auth/userAvatar.js";
import { requirePro } from "../../middleware/edition.js";
import {
  appendCommunityTicketFilters,
  appendSupportTicketFilters,
  COMMUNITY_SALES_TICKET_SQL,
  isSalesTicketRow,
  rejectCommunitySalesTicketCreate,
  rejectCommunitySalesTicketUpdate,
  sendProSalesTicketError,
} from "../../utils/tickets/ticketEditionGuard.js";
import { isCommunity } from "../../utils/platform/edition.js";
import {
  assertCommunityTicketAutomationLimits,
  sendCommunityLimitError,
} from "../../utils/platform/communityLimits.js";
import {
  appendCollectorLogInConfig,
  filterExclusionRulesForCollector,
  normalizeMailCollector,
  peekCollectorMailboxMessages,
  processMailCollector,
  withImapClient,
} from "../../services/mail/mailCollectorIngest.js";
import { normalizeMailCollectSettings } from "../../services/mail/mailCollectSettings.js";
import {
  getAllMatchingExclusionRules,
  normalizeExclusionRule,
} from "../../services/mail/mailIngestionRules.js";
import {
  searchTicketsPaged,
  TICKET_SEARCH_MAX_LIMIT,
  resolveTicketListSchema,
} from "../../services/tickets/ticketPagedListService.js";
import {
  logTicketActivity,
  logTicketFieldChanges,
  logSalesFormFieldChanges,
  listTicketActivity,
} from "../../services/tickets/ticketActivityService.js";
import { TICKET_REQUESTER_EMAIL_SQL } from "../../services/tickets/ticketEmailThread.js";
import { isAdminLevelProfile } from "../../config/permissionPresets.js";
import {
  listTicketCommentRevisions,
  recordTicketCommentRevision,
} from "../../services/tickets/ticketCommentRevisions.js";
const router = express.Router();
router.use(verifyJWT);
const TICKET_UPLOAD_DIR = path.resolve(process.cwd(), "uploads", "tickets");
fs.mkdirSync(TICKET_UPLOAD_DIR, {
  recursive: true,
});
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".bmp",
  ".doc",
  ".docx",
  ".odt",
  ".rtf",
  ".txt",
  ".xls",
  ".xlsx",
  ".ods",
  ".csv",
  ".ppt",
  ".pptx",
  ".eml",
  ".msg",
  ".ics",
  ".zip",
  ".mp4",
  ".3gp",
  ".mp3",
  ".mpeg",
  ".ogg",
  ".aac",
  ".amr",
  ".m4a",
]);
const attachmentStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TICKET_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safeName = String(file.originalname || "attachment")
      .replace(/[^\w.-]+/g, "_")
      .slice(0, 120);
    cb(null, `${Date.now()}-${safeName}`);
  },
});
const attachmentUpload = multer({
  storage: attachmentStorage,
  limits: {
    fileSize: 15 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
      return cb(
        new Error(
          "Type de fichier non autorisé. Formats acceptés : PDF, JPG, PNG, GIF, WEBP, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, EML, MSG, ZIP, CSV, ICS, MP4, MP3.",
        ),
      );
    }
    cb(null, true);
  },
});
const STATUS_VALUES = ["open", "new", "pending", "in_progress", "resolved", "closed"];
const PRIORITY_VALUES = ["low", "normal", "high", "urgent"];
const TICKET_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Accepte un UUID ou un numéro de ticket (#1042 / 1042). */
async function resolveTicketUuid(ref) {
  const raw = String(ref || "")
    .trim()
    .replace(/^#/, "");
  if (!raw) return null;
  if (TICKET_UUID_RE.test(raw)) return raw;
  if (!/^\d{1,18}$/.test(raw)) return null;
  const result = await pool.query(`SELECT id FROM v_b_tickets WHERE ticket_number = $1 LIMIT 1`, [
    raw,
  ]);
  return result.rows[0]?.id || null;
}

/**
 * Normalise :id (UUID ou numéro) vers l’UUID ticket pour toutes les routes.
 * Community : un ticket de prestation ou d'installation (Veritas Pro) est refusé ici, pour toutes
 * les routes d'un ticket — lecture, écriture, corbeille, commentaires, crédits, conversations annexes.
 */
router.param("id", async (req, res, next, id) => {
  try {
    const resolved = await resolveTicketUuid(id);
    if (!resolved) {
      const raw = String(id || "")
        .trim()
        .replace(/^#/, "");
      if (TICKET_UUID_RE.test(raw) || /^\d{1,18}$/.test(raw)) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      return res.status(400).json({ error: "Invalid ticket id or number" });
    }
    if (isCommunity()) {
      const { rows } = await pool.query(`SELECT type, category FROM v_b_tickets WHERE id = $1`, [
        resolved,
      ]);
      if (rows[0] && isSalesTicketRow(rows[0])) return sendProSalesTicketError(res);
    }
    req.params.id = resolved;
    next();
  } catch (err) {
    next(err);
  }
});

function normalizeTicketStatusValue(status) {
  return String(status || "").toLowerCase();
}
function isTicketClosedStatus(status) {
  return normalizeTicketStatusValue(status) === "closed";
}
function isTicketLockedForEdits(ticketRow) {
  if (!ticketRow) return true;
  if (ticketRow.is_deleted) return true;
  return isTicketClosedStatus(ticketRow.status);
}
const FIRST_TAKEOVER_AT_SQL = `(SELECT h.created_at
           FROM v_b_ticket_status_history h
           WHERE h.ticket_id = t.id
             AND LOWER(COALESCE(h.old_status, '')) IN ('new', 'open', '')
             AND LOWER(COALESCE(h.new_status, '')) NOT IN ('new', 'open', '')
           ORDER BY h.created_at ASC
           LIMIT 1) AS first_takeover_at`;
let requesterContactColumnExistsCache = null;
let ticketAssigneesTableExistsCache = null;
let ticketAssigneeTeamsTableExistsCache = null;
const ticketColumnExistsCache = new Map();
const ticketCommentColumnExistsCache = new Map();
const DEFAULT_TICKET_AUTOMATION_CONFIG = {
  commentTemplates: [],
  macros: [],
  emailInboxes: [],
  exclusionRules: [],
  autoReplyRules: [],
  autoReplyTemplate: "",
  notificationSettings: {
    onTicketCreated: false,
    onTicketResolved: false,
    onTicketCommented: false,
    eventToggles: {
      ticketCreated: false,
      ticketResolved: false,
      ticketCommented: false,
      ticketAutoReply: false,
    },
    webhooks: [],
    notificationEvents: [],
    templates: [],
    systemNotifications: {},
    logs: [],
  },
  mailCollectors: [],
  mailCollectSettings: normalizeMailCollectSettings(),
};
function normalizeIncomingStatus(status) {
  if (!status) return status;
  return status === "new" ? "open" : status;
}
function isAdminUser(req) {
  return (
    String(req.user?.role || "").toLowerCase() === "admin" || isAdminLevelProfile(req.user?.profile)
  );
}
function parseBodyBoolean(value) {
  return value === true || value === "true" || value === "1" || value === 1;
}
function parseOptionalDateInput(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const raw = String(value).trim();
  if (!raw) return null;
  const iso = new Date(raw);
  if (!Number.isNaN(iso.getTime())) return iso;
  const match = raw.match(
    /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const hours = Number(match[4] || 0);
  const minutes = Number(match[5] || 0);
  const seconds = Number(match[6] || 0);
  if (!day || !month || !year) return null;
  const parsed = new Date(year, month - 1, day, hours, minutes, seconds);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
async function requireTicketCommentPermission(req, res, next) {
  try {
    const ticketResult = await pool.query(
      "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
      [req.params.id],
    );
    if (!ticketResult.rows[0]) {
      return res.status(404).json({
        error: "Ticket not found",
      });
    }
    const isSales = isSalesTicketRow(ticketResult.rows[0]);
    const isInternal = parseBodyBoolean(req.body?.isInternal);
    if (!isInternal) {
      return requirePermission(
        isSales ? "sales_detail.public_reply" : "tickets_detail.public_reply",
      )(req, res, next);
    }
    return requirePermission(isSales ? "sales.view" : "tickets.view")(req, res, next);
  } catch (err) {
    console.error("[permissions] Ticket comment check failed:", err.message);
    return res.status(500).json({
      error: "Permission check failed.",
    });
  }
}
async function requireTicketCommentEditPermission(req, res, next) {
  try {
    const ticketResult = await pool.query(
      "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
      [req.params.id],
    );
    if (!ticketResult.rows[0]) {
      return res.status(404).json({
        error: "Ticket not found",
      });
    }
    const isSales = isSalesTicketRow(ticketResult.rows[0]);
    const removingAttachments =
      (Array.isArray(req.body?.removeAttachmentIds) && req.body.removeAttachmentIds.length > 0) ||
      (Array.isArray(req.body?.removeAttachmentPaths) && req.body.removeAttachmentPaths.length > 0);
    if (removingAttachments) {
      const ok = await userHasAnyPermission(req.user, [
        isSales ? "sales_detail.delete_attachments" : "tickets_detail.delete_attachments",
        isSales ? "sales_detail.edit_messages" : "tickets_detail.edit_messages",
      ]);
      if (!ok) {
        return res.status(403).json({
          error: "You do not have permission to perform this action.",
          code: "PERMISSION_DENIED",
        });
      }
      return next();
    }
    return requirePermission(
      isSales ? "sales_detail.edit_messages" : "tickets_detail.edit_messages",
    )(req, res, next);
  } catch (err) {
    console.error("[permissions] Ticket comment edit check failed:", err.message);
    return res.status(500).json({
      error: "Permission check failed.",
    });
  }
}
/**
 * Planned in a published technician round (Planning › Tour), as a planning event would be.
 * Drafts do not count: a round only takes tickets its planner may see.
 */
async function isTicketInTour(ticketId) {
  if (!(await hasPlanningToursSchema())) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM v_b_planning_tour_stops s
       JOIN v_b_planning_tours t ON t.id = s.tour_id
      WHERE s.ticket_id = $1 AND t.status = 'published'
      LIMIT 1`,
    [ticketId],
  );
  return rows.length > 0;
}
/**
 * Reading a ticket (with its internal notes): the list right of its kind (support or
 * services), or a ticket of one's own (requester, assignee, creator), or — with « open the
 * ticket from the event » — a ticket linked to a planning event or planned in a round.
 * Creating tickets alone does not open every ticket.
 */
async function requireTicketReadAccess(req, res, next) {
  // Malformed id: the handler answers 400.
  if (!validationResult(req).isEmpty()) return next();
  try {
    const { rows } = await pool.query(
      `SELECT t.type, t.category, t.requester_user_id, t.assigned_user_id, t.created_by,
              EXISTS (SELECT 1 FROM v_b_events e WHERE e.ticket_id = t.id) AS has_event
         FROM v_b_tickets t
        WHERE t.id = $1`,
      [req.params.id],
    );
    const ticket = rows[0];
    if (!ticket) return next();
    const isSales = isSalesTicketRow(ticket);
    if (await userHasAnyPermission(req.user, [isSales ? "sales.view" : "tickets.view"])) {
      return next();
    }
    const userId = String(req.user?.id ?? "");
    const ownTicket = [ticket.requester_user_id, ticket.assigned_user_id, ticket.created_by].some(
      (id) => id != null && String(id) === userId,
    );
    if (ownTicket) return next();
    if (
      (ticket.has_event || (await isTicketInTour(req.params.id))) &&
      (await userHasAnyPermission(req.user, ["planning.open_ticket"]))
    ) {
      return next();
    }
    return res.status(403).json({
      error: "You do not have permission to perform this action.",
      code: "PERMISSION_DENIED",
    });
  } catch (err) {
    console.error("[permissions] Ticket read check failed:", err.message);
    return res.status(500).json({
      error: "Permission check failed.",
    });
  }
}
async function requireTicketStatusPermission(req, res, next) {
  try {
    const ticketResult = await pool.query(
      "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
      [req.params.id],
    );
    if (!ticketResult.rows[0]) {
      return res.status(404).json({
        error: "Ticket not found",
      });
    }
    const isSales = isSalesTicketRow(ticketResult.rows[0]);
    const status = normalizeIncomingStatus(req.body?.status);
    if (isTicketClosedStatus(status) || status === "resolved") {
      if (isSales) {
        return requireAnyPermission("sales_detail.public_reply", "sales_detail.report")(
          req,
          res,
          next,
        );
      }
      return requireAnyPermission(
        "tickets_detail.resolve",
        "tickets_detail.split",
        "tickets_detail.public_reply",
      )(req, res, next);
    }
    return requirePermission(isSales ? "sales.view" : "tickets.view")(req, res, next);
  } catch (err) {
    console.error("[permissions] Ticket status check failed:", err.message);
    return res.status(500).json({
      error: "Permission check failed.",
    });
  }
}
function validationErrorOrNull(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return null;
  return res.status(400).json({
    error: "Validation error",
    errors: errors.array(),
  });
}
const normalizeTicketAutomationTemplate = (row, idx) => ({
  id: row?.id || `tpl-${Date.now()}-${idx}`,
  name: String(row?.name || "").trim() || `Template ${idx + 1}`,
  content: String(row?.content || ""),
});
const normalizeTicketAutomationMacro = (row, idx) => ({
  id: row?.id || `macro-${Date.now()}-${idx}`,
  name: String(row?.name || "").trim() || `Macro ${idx + 1}`,
  actions: Array.isArray(row?.actions)
    ? row.actions
        .map((action, actionIdx) => ({
          id: action?.id || `macro-action-${Date.now()}-${idx}-${actionIdx}`,
          type: String(action?.type || "set_field").trim() || "set_field",
          field: String(action?.field || "").trim(),
          fieldMode: String(action?.fieldMode || "").trim(),
          value: String(action?.value || ""),
          comment: String(action?.comment || ""),
          commentTemplateId: String(action?.commentTemplateId || ""),
          isInternal: Boolean(action?.isInternal),
          emailTo: String(action?.emailTo || ""),
          emailCc: String(action?.emailCc || ""),
          emailSubject: String(action?.emailSubject || ""),
          emailBody: String(action?.emailBody || ""),
          teamsWebhookId: String(action?.teamsWebhookId || action?.webhookId || ""),
          teamsTitle: String(action?.teamsTitle || ""),
          teamsMessage: String(action?.teamsMessage || ""),
          teamsThemeColor: String(action?.teamsThemeColor || "#13BA8E"),
          reminderTitle: String(action?.reminderTitle || ""),
          reminderOffsetMinutes: String(action?.reminderOffsetMinutes ?? "60"),
          reminderNote: String(action?.reminderNote || ""),
          tagsMode: String(action?.tagsMode || "add").trim() || "add",
          phoneNumber: String(action?.phoneNumber || ""),
          ticketId: String(action?.ticketId || ""),
          equipmentId: String(action?.equipmentId || ""),
          tagsText: String(action?.tagsText || ""),
        }))
        .filter((action) => action.type)
    : [
        ...(row?.status
          ? [
              {
                id: "legacy-status",
                type: "set_field",
                field: "status",
                value: String(row.status),
              },
            ]
          : []),
        ...(row?.assignToSelf
          ? [
              {
                id: "legacy-assignee",
                type: "set_field",
                field: "assigned_to_me",
                value: "true",
              },
            ]
          : []),
        ...(row?.emailSubject || row?.emailBody
          ? [
              {
                id: "legacy-email",
                type: "open_email",
                emailSubject: String(row?.emailSubject || ""),
                emailBody: String(row?.emailBody || ""),
              },
            ]
          : []),
      ],
});
const normalizeTicketAutomationInbox = (row, idx) => ({
  id: row?.id || `inbox-${Date.now()}-${idx}`,
  address: String(row?.address || "").trim(),
  enabled: row?.enabled !== false,
  provider: String(row?.provider || "").trim(),
});
const normalizeTicketAutomationExclusion = normalizeExclusionRule;
const normalizeTicketAutomationAutoReplyRule = (row, idx) => ({
  id: row?.id || `autoreply-${Date.now()}-${idx}`,
  matchOn: String(row?.matchOn || "requester_email").trim() || "requester_email",
  operator: String(row?.operator || "contains").trim() || "contains",
  value: String(row?.value || "").trim(),
  enabled: row?.enabled !== false,
});
const normalizeNotificationSettings = (row) => ({
  onTicketCreated: Boolean(row?.onTicketCreated),
  onTicketResolved: Boolean(row?.onTicketResolved),
  onTicketCommented: Boolean(row?.onTicketCommented),
  eventToggles: {
    ticketCreated: Boolean(row?.eventToggles?.ticketCreated ?? row?.onTicketCreated),
    ticketResolved: Boolean(row?.eventToggles?.ticketResolved ?? row?.onTicketResolved),
    ticketCommented: Boolean(row?.eventToggles?.ticketCommented ?? row?.onTicketCommented),
    ticketAutoReply: Boolean(row?.eventToggles?.ticketAutoReply),
  },
  webhooks: Array.isArray(row?.webhooks)
    ? row.webhooks.map((webhook, idx) => ({
        id: String(webhook?.id || `notif-webhook-${Date.now()}-${idx}`),
        name: String(webhook?.name || "").trim() || `Webhook ${idx + 1}`,
        channel: String(webhook?.channel || "teams").trim() || "teams",
        channelName: String(webhook?.channelName || "").trim(),
        url: String(webhook?.url || "").trim(),
        enabled: webhook?.enabled !== false,
      }))
    : [],
  systemNotifications:
    row?.systemNotifications &&
    typeof row.systemNotifications === "object" &&
    !Array.isArray(row.systemNotifications)
      ? row.systemNotifications
      : {},
  templates: Array.isArray(row?.templates)
    ? row.templates.map((tpl, idx) => ({
        id: String(tpl?.id || `notif-tpl-${Date.now()}-${idx}`),
        name: String(tpl?.name || "").trim() || `Template ${idx + 1}`,
        subject: String(tpl?.subject || "").trim(),
        content: String(tpl?.content || tpl?.body || ""),
        source: String(tpl?.source || "")
          .trim()
          .toLowerCase(),
        element: String(tpl?.element || "")
          .trim()
          .toLowerCase(),
      }))
    : [],
  notificationEvents: (Array.isArray(row?.notificationEvents) ? row.notificationEvents : []).map(
    (eventItem, idx) => {
      const channelsFromArray = Array.isArray(eventItem?.channels)
        ? eventItem.channels
            .map((item) =>
              String(item || "")
                .trim()
                .toLowerCase(),
            )
            .filter(Boolean)
        : [];
      const legacyChannel = String(eventItem?.channel || "")
        .trim()
        .toLowerCase();
      const channels = Array.from(
        new Set(
          channelsFromArray.length
            ? channelsFromArray
            : legacyChannel
              ? [legacyChannel]
              : ["webhook"],
        ),
      );
      return {
        id: String(eventItem?.id || `notif-event-${Date.now()}-${idx}`),
        source:
          String(eventItem?.source || "tickets")
            .trim()
            .toLowerCase() || "tickets",
        element:
          String(eventItem?.element || "updated")
            .trim()
            .toLowerCase() || "updated",
        scopeType:
          String(eventItem?.scopeType || "all")
            .trim()
            .toLowerCase() === "enterprise"
            ? "enterprise"
            : "all",
        enterpriseId: String(eventItem?.enterpriseId || "").trim(),
        daysBefore: Number.isFinite(Number(eventItem?.daysBefore))
          ? Number(eventItem.daysBefore)
          : 30,
        channels,
        channel: channels[0] || "webhook",
        webhookId: String(eventItem?.webhookId || "").trim(),
        emailTo: String(eventItem?.emailTo || "").trim(),
        emailCc: String(eventItem?.emailCc || "").trim(),
        emailSubject: String(eventItem?.emailSubject || "").trim(),
        useTemplate: eventItem?.useTemplate === true,
        templateId: String(eventItem?.templateId || "").trim(),
        customMessage: String(eventItem?.customMessage || ""),
        teamsThemeColor: String(eventItem?.teamsThemeColor || "#13BA8E"),
        enabled: eventItem?.enabled !== false,
      };
    },
  ),
  logs: Array.isArray(row?.logs)
    ? row.logs.map((log, idx) => ({
        id: String(log?.id || `notif-log-${Date.now()}-${idx}`),
        createdAt: String(log?.createdAt || new Date().toISOString()),
        source: String(log?.source || "").trim(),
        element: String(log?.element || "").trim(),
        channel: String(log?.channel || "").trim(),
        status: String(log?.status || "").trim() || "info",
        message: String(log?.message || "").trim(),
        enterpriseId: String(log?.enterpriseId || "").trim(),
      }))
    : [],
  channelsByEvent: {
    ticketCreated: Array.isArray(row?.channelsByEvent?.ticketCreated)
      ? row.channelsByEvent.ticketCreated.map((item) => String(item || "").trim()).filter(Boolean)
      : ["mail"],
    ticketResolved: Array.isArray(row?.channelsByEvent?.ticketResolved)
      ? row.channelsByEvent.ticketResolved.map((item) => String(item || "").trim()).filter(Boolean)
      : ["mail"],
    ticketCommented: Array.isArray(row?.channelsByEvent?.ticketCommented)
      ? row.channelsByEvent.ticketCommented.map((item) => String(item || "").trim()).filter(Boolean)
      : ["mail"],
  },
  inAppSettings: normalizeInAppSettings(row?.inAppSettings),
});
const normalizeTicketAutomationMailCollector = normalizeMailCollector;
/** Collector secrets are write-only: the browser gets "" and a flag saying one is stored. */
const COLLECTOR_SECRET_FIELDS = ["password", "clientSecret", "serviceAccountJson", "refreshToken"];
function maskCollectorSecrets(collectors = [], { showInboundToken = false } = {}) {
  return (Array.isArray(collectors) ? collectors : []).map((collector) => ({
    ...collector,
    ...Object.fromEntries(COLLECTOR_SECRET_FIELDS.map((field) => [field, ""])),
    secretsSet: Object.fromEntries(
      COLLECTOR_SECRET_FIELDS.map((field) => [
        field,
        Boolean(String(collector?.[field] || "").trim()),
      ]),
    ),
    inboundToken: showInboundToken ? collector.inboundToken : "",
  }));
}
async function maskConfigForUser(config, user) {
  const canSeeCollectors = await userHasAnyPermission(user, [
    "admin_panel.mail_collect",
    "tickets.manage",
  ]);
  return {
    ...config,
    mailCollectors: maskCollectorSecrets(config.mailCollectors, {
      showInboundToken: canSeeCollectors,
    }),
  };
}
const sameText = (a, b) =>
  String(a || "")
    .trim()
    .toLowerCase() ===
  String(b || "")
    .trim()
    .toLowerCase();
/**
 * API secrets left blank keep the stored ones, but only for the same identity: a new app,
 * tenant or mailbox never inherits the previous secret.
 */
function keepStoredApiSecrets(next, prev) {
  if (!prev || next.type !== prev.type) return {};
  const sameApp = sameText(next.clientId, prev.clientId) && sameText(next.tenantId, prev.tenantId);
  const sameMailbox = sameText(next.mailbox, prev.mailbox);
  return {
    clientSecret: next.clientSecret || (sameApp && sameMailbox ? prev.clientSecret : ""),
    serviceAccountJson: next.serviceAccountJson || (sameMailbox ? prev.serviceAccountJson : ""),
    refreshToken: next.refreshToken || (sameApp && sameMailbox ? prev.refreshToken : ""),
  };
}
/** Why this collector cannot be read now, or "" when its credentials are complete. */
function collectorCredentialError(collector) {
  if (PUSH_COLLECTOR_TYPES.has(collector.type)) {
    return "Ce collecteur reçoit ses messages par son URL : il n'y a rien à relever.";
  }
  if (collector.type === "imap" && !collector.password) {
    return "Mot de passe requis pour cet identifiant IMAP (à ressaisir après un changement d'adresse).";
  }
  return collectorConfigProblem(collector);
}
function sameImapLogin(a = "", b = "") {
  return (
    String(a || "")
      .trim()
      .toLowerCase() ===
    String(b || "")
      .trim()
      .toLowerCase()
  );
}
/** Merge draft/request collector with DB row without pairing a new login to an old password. */
function resolveCollectorImapCredentials(
  incomingInput = {},
  storedInput = null,
  { preferStoredIdentity = false } = {},
) {
  const incoming = normalizeMailCollector(incomingInput || {}, 0);
  const stored = storedInput ? normalizeMailCollector(storedInput, 0) : null;
  if (!stored) return incoming;
  if (preferStoredIdentity) {
    return {
      ...incoming,
      ...stored,
      enabled: incoming.enabled !== false && stored.enabled !== false,
      ingestEnabled: incoming.ingestEnabled !== false && stored.ingestEnabled !== false,
    };
  }
  const username = String(incoming.username || "").trim() || String(stored.username || "").trim();
  const incomingPassword = String(incoming.password || "").trim();
  const canReusePassword = Boolean(incomingPassword) || sameImapLogin(username, stored.username);
  return {
    ...stored,
    ...incoming,
    username,
    server: String(incoming.server || "").trim() || stored.server,
    inboxFolder: String(incoming.inboxFolder || "").trim() || stored.inboxFolder || "INBOX",
    password: incomingPassword || (canReusePassword ? String(stored.password || "") : ""),
    ...keepStoredApiSecrets(incoming, stored),
    inboundToken: incoming.inboundToken || stored.inboundToken || "",
  };
}
function mergeMailCollectorsPreservingRuntime(incomingCollectors = [], currentCollectors = []) {
  const currentById = new Map(
    (Array.isArray(currentCollectors) ? currentCollectors : []).map((row, idx) => {
      const normalized = normalizeMailCollector(row, idx);
      return [String(normalized.id), normalized];
    }),
  );
  return (Array.isArray(incomingCollectors) ? incomingCollectors : []).map((row, idx) => {
    const next = normalizeMailCollector(row, idx);
    const prev = currentById.get(String(next.id));
    if (PUSH_COLLECTOR_TYPES.has(next.type) && !next.inboundToken && !prev?.inboundToken) {
      next.inboundToken = generateInboundToken();
    }
    if (!prev) return next;
    const nextPassword = String(next.password || "").trim();
    const keepPassword =
      nextPassword || (sameImapLogin(next.username, prev.username) ? prev.password : "");
    return {
      ...next,
      // Push collectors keep their URL secret across saves.
      inboundToken: next.inboundToken || prev.inboundToken || "",
      // Runtime state (last check, logs, counters) is owned by the poller: the stored values
      // win over the copy the browser sends back, which may be stale.
      lastCheckedAt: prev.lastCheckedAt || "",
      logs: Array.isArray(prev.logs) ? prev.logs : [],
      stats: prev.stats,
      // Keep stored password only when the IMAP login did not change.
      password: keepPassword || "",
      ...keepStoredApiSecrets(next, prev),
    };
  });
}
const normalizeTicketAutomationConfig = (payload) => ({
  ...DEFAULT_TICKET_AUTOMATION_CONFIG,
  commentTemplates: Array.isArray(payload?.commentTemplates)
    ? payload.commentTemplates.map(normalizeTicketAutomationTemplate)
    : [],
  macros: Array.isArray(payload?.macros) ? payload.macros.map(normalizeTicketAutomationMacro) : [],
  emailInboxes: Array.isArray(payload?.emailInboxes)
    ? payload.emailInboxes.map(normalizeTicketAutomationInbox)
    : [],
  exclusionRules: Array.isArray(payload?.exclusionRules)
    ? payload.exclusionRules.map(normalizeTicketAutomationExclusion)
    : [],
  autoReplyRules: Array.isArray(payload?.autoReplyRules)
    ? payload.autoReplyRules.map(normalizeTicketAutomationAutoReplyRule)
    : Array.isArray(payload?.autoReplyRules?.legacyRules)
      ? payload.autoReplyRules.legacyRules.map(normalizeTicketAutomationAutoReplyRule)
      : [],
  autoReplyTemplate: String(payload?.autoReplyTemplate || ""),
  notificationSettings: normalizeNotificationSettings(
    payload?.notificationSettings || payload?.autoReplyRules?.notificationSettings,
  ),
  mailCollectors: Array.isArray(payload?.mailCollectors)
    ? payload.mailCollectors.map(normalizeTicketAutomationMailCollector)
    : [],
  mailCollectSettings: normalizeMailCollectSettings(payload?.mailCollectSettings),
});
/** Community: SLAs are Veritas Pro, a ticket never carries one (even stored before a downgrade). */
function withoutSlaInfo(ticket) {
  if (!ticket || typeof ticket !== "object" || !("sla_info" in ticket)) return ticket;
  const { sla_info: _slaInfo, ...rest } = ticket;
  return rest;
}
async function enrichTicketRowsWithSla(rows, { hasSlaInfo = true } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  if (isCommunity()) return rows.map(withoutSlaInfo);
  const slaSettings = await loadSlaSettings();
  return rows.map((row) =>
    enrichTicketWithSla(row, {
      clientContrat: row.client_contrat ?? null,
      slaSettings,
    }),
  );
}
async function enrichSingleTicketWithSla(ticket, { persistIfResolved = false } = {}) {
  if (!ticket) return ticket;
  if (isCommunity()) return withoutSlaInfo(ticket);
  const hasSlaInfo = await hasTicketColumn("sla_info");
  let clientContrat = ticket.client_contrat ?? null;
  if (!clientContrat && ticket.client_id) {
    clientContrat = await loadClientContrat(ticket.client_id);
  }
  const slaSettings = await loadSlaSettings();
  if (!hasSlaInfo) {
    return enrichTicketWithSla(ticket, {
      clientContrat,
      slaSettings,
    });
  }
  let firstPublicCommentAt = ticket.first_public_comment_at ?? null;
  if (!firstPublicCommentAt && ticket.id) {
    const commentResult = await pool.query(
      `SELECT MIN(created_at) AS first_at
       FROM v_b_ticket_comments
       WHERE ticket_id = $1 AND COALESCE(is_internal, FALSE) = FALSE`,
      [ticket.id],
    );
    firstPublicCommentAt = commentResult.rows[0]?.first_at || null;
  }
  if (persistIfResolved && hasSlaInfo) {
    const resolved = resolveTicketSlaInfo(ticket, {
      clientContrat,
      slaSettings,
    });
    await persistTicketSlaInfoIfMissing(ticket.id, resolved);
    if (resolved.enabled) {
      await pool.query(`UPDATE v_b_tickets SET sla_info = $1::jsonb WHERE id = $2`, [
        JSON.stringify(resolved),
        ticket.id,
      ]);
      ticket = {
        ...ticket,
        sla_info: resolved,
      };
    }
  }
  return enrichTicketWithSla(ticket, {
    clientContrat,
    slaSettings,
  });
}
async function getTicketById(ticketId) {
  const resolvedId = (await resolveTicketUuid(ticketId)) || ticketId;
  await ensureTicketStatusMatchesValidation(resolvedId).catch((err) => {
    console.error(`[tickets] ensureTicketStatusMatchesValidation ${resolvedId}:`, err.message);
  });
  const ticketResult = await pool.query(
    `SELECT
      t.*,
      c.name AS client_name,
      c.name AS client_nom,
      c.contrat AS client_contrat,
      ${TICKET_REQUESTER_EMAIL_SQL} AS requester_email,
      ass_u.email AS assigned_email,
      cre_u.email AS created_by_email,
      ${FIRST_TAKEOVER_AT_SQL},
      (
        SELECT MIN(cm.created_at)
        FROM v_b_ticket_comments cm
        WHERE cm.ticket_id = t.id AND COALESCE(cm.is_internal, FALSE) = FALSE
      ) AS first_public_comment_at
     FROM v_b_tickets t
     LEFT JOIN v_b_clients c ON c.id = t.client_id
     LEFT JOIN v_b_users req_u ON req_u.id = t.requester_user_id
     LEFT JOIN v_b_users ass_u ON ass_u.id = t.assigned_user_id
     LEFT JOIN v_b_users cre_u ON cre_u.id = t.created_by
     WHERE t.id = $1`,
    [resolvedId],
  );
  if (ticketResult.rows.length === 0) return null;
  const hasTicketAssignees = await hasTicketAssigneesTable();
  const hasCommentUpdatedAt = await hasCommentColumn("updated_at");
  const assigneesPromise = hasTicketAssignees
    ? pool.query(
        `SELECT ticket_id, user_id, created_at
         FROM v_b_ticket_assignees
         WHERE ticket_id = $1
         ORDER BY created_at ASC`,
        [resolvedId],
      )
    : Promise.resolve({
        rows: [],
      });
  const assigneeTeamsPromise = loadTicketAssigneeTeams(resolvedId);
  const [
    commentsResult,
    historyResult,
    tagsResult,
    watchersResult,
    attachmentsResult,
    assigneesResult,
    assigneeTeams,
    activityHistory,
  ] = await Promise.all([
    pool.query(
      `SELECT id, ticket_id, author_user_id, content, is_internal, created_at, ${commentUpdatedAtSelectSql(hasCommentUpdatedAt)}
       FROM v_b_ticket_comments
       WHERE ticket_id = $1
       ORDER BY created_at ASC`,
      [resolvedId],
    ),
    pool.query(
      `SELECT id, ticket_id, old_status, new_status, changed_by, note, created_at
       FROM v_b_ticket_status_history
       WHERE ticket_id = $1
       ORDER BY created_at DESC`,
      [resolvedId],
    ),
    pool.query(
      `SELECT l.ticket_id, t.id, t.label, t.color
       FROM v_b_ticket_tag_links l
       JOIN v_b_ticket_tags t ON t.id = l.tag_id
       WHERE l.ticket_id = $1
       ORDER BY t.label ASC`,
      [resolvedId],
    ),
    pool.query(
      `SELECT ticket_id, user_id, created_at
       FROM v_b_ticket_watchers
       WHERE ticket_id = $1
       ORDER BY created_at ASC`,
      [resolvedId],
    ),
    pool.query(
      `SELECT id, ticket_id, comment_id, task_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at
       FROM v_b_ticket_attachments
       WHERE ticket_id = $1
       ORDER BY created_at DESC`,
      [resolvedId],
    ),
    assigneesPromise,
    assigneeTeamsPromise,
    listTicketActivity(resolvedId),
  ]);
  const satisfaction = await getTicketSatisfaction(resolvedId).catch(() => null);
  const resolutionValidation = await getTicketResolutionValidation(resolvedId).catch(() => null);
  const [watchers, assignees] = await Promise.all([
    enrichTicketPeopleRows(watchersResult.rows),
    enrichTicketPeopleRows(assigneesResult.rows),
  ]);
  return enrichSingleTicketWithSla(
    {
      ...ticketResult.rows[0],
      comments: await enrichCommentsWithAuthors(commentsResult.rows),
      statusHistory: historyResult.rows,
      activityHistory,
      tags: tagsResult.rows,
      watchers,
      attachments: attachmentsResult.rows,
      assignees,
      assigneeTeams,
      supportCredit: await getTicketCreditStatus(ticketResult.rows[0]).catch(() => null),
      satisfaction,
      resolutionValidation,
    },
    {
      persistIfResolved: true,
    },
  );
}
/**
 * Author of a message the client sent on WhatsApp, read from its first line
 * ("[WhatsApp] Camille — 33612345678"): such comments have no Veritas user, and must not
 * show up as written by an agent.
 */
function whatsappCommentAuthor(content) {
  const firstLine = String(content || "")
    .trim()
    .split("\n")[0];
  if (!firstLine.startsWith("[WhatsApp]")) return null;
  const label = firstLine.slice("[WhatsApp]".length).trim();
  const name = label.split(" — ")[0].trim();
  return name || "WhatsApp";
}
async function enrichCommentsWithAuthors(comments = []) {
  if (!Array.isArray(comments) || comments.length === 0) return [];
  const authorIds = comments.map((row) => row.author_user_id).filter(Boolean);
  const profiles = await loadAuthorProfilesByUserIds(authorIds);
  return comments.map((row) => {
    if (!row.author_user_id) {
      const whatsappAuthor = whatsappCommentAuthor(row.content);
      if (whatsappAuthor) return { ...row, author_name: whatsappAuthor, author_role: "contact" };
    }
    const profile = profiles.get(String(row.author_user_id));
    if (!profile) return row;
    return {
      ...row,
      author_name: profile.display_name,
      author_avatar: profile.avatar,
      author_role: profile.role,
    };
  });
}
async function enrichTicketPeopleRows(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const userIds = rows.map((row) => row?.user_id || row?.id).filter(Boolean);
  const profiles = await loadAuthorProfilesByUserIds(userIds);
  return rows.map((row) => {
    const userId = row?.user_id || row?.id;
    const profile = profiles.get(String(userId || ""));
    if (!profile) {
      return {
        ...row,
        id: userId,
        user_id: userId,
      };
    }
    return {
      ...row,
      id: userId,
      user_id: userId,
      username: profile.username,
      email: profile.email,
      name: profile.display_name,
      ticket_helpdesk_display_name: profile.display_name,
      avatar: profile.avatar,
    };
  });
}
async function enrichCommentWithAuthor(comment) {
  if (!comment) return comment;
  const [enriched] = await enrichCommentsWithAuthors([comment]);
  return enriched || comment;
}
async function findOrCreateTicketTag(label, color = null) {
  const normalizedLabel = String(label || "")
    .trim()
    .toLowerCase();
  if (!normalizedLabel) {
    throw new Error("Tag label is required");
  }
  const existing = await pool.query(`SELECT * FROM v_b_ticket_tags WHERE label = $1 LIMIT 1`, [
    normalizedLabel,
  ]);
  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    if (color) {
      const updated = await pool.query(
        `UPDATE v_b_ticket_tags
         SET color = COALESCE($1, color)
         WHERE id = $2
         RETURNING *`,
        [color, row.id],
      );
      return updated.rows[0];
    }
    return row;
  }
  const inserted = await pool.query(
    `INSERT INTO v_b_ticket_tags (label, color, created_at)
     VALUES ($1, $2, NOW())
     RETURNING *`,
    [normalizedLabel, color],
  );
  return inserted.rows[0];
}
async function hasRequesterContactColumn() {
  if (requesterContactColumnExistsCache !== null) {
    return requesterContactColumnExistsCache;
  }
  const result = await pool.query(`SELECT EXISTS (
       SELECT 1
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.oid = to_regclass('v_b_tickets')
         AND a.attname = 'requester_contact_id'
         AND a.attnum > 0
         AND NOT a.attisdropped
     ) AS has_column`);
  requesterContactColumnExistsCache = Boolean(result.rows?.[0]?.has_column);
  return requesterContactColumnExistsCache;
}
async function hasTicketAssigneesTable() {
  if (ticketAssigneesTableExistsCache !== null) {
    return ticketAssigneesTableExistsCache;
  }
  const result = await pool.query(
    `SELECT to_regclass('v_b_ticket_assignees') IS NOT NULL AS has_table`,
  );
  ticketAssigneesTableExistsCache = Boolean(result.rows?.[0]?.has_table);
  return ticketAssigneesTableExistsCache;
}
async function hasTicketAssigneeTeamsTable() {
  if (ticketAssigneeTeamsTableExistsCache !== null) {
    return ticketAssigneeTeamsTableExistsCache;
  }
  const result = await pool.query(
    `SELECT to_regclass('v_b_ticket_assignee_teams') IS NOT NULL AS has_table`,
  );
  ticketAssigneeTeamsTableExistsCache = Boolean(result.rows?.[0]?.has_table);
  return ticketAssigneeTeamsTableExistsCache;
}
async function loadTicketAssigneeTeams(ticketId) {
  const hasTable = await hasTicketAssigneeTeamsTable();
  if (!hasTable) return [];
  const result = await pool.query(
    `SELECT at.ticket_id, at.team_id, at.created_at,
            tm.name AS team_name, tm.color AS team_color, tm.icon AS team_icon
       FROM v_b_ticket_assignee_teams at
       JOIN v_b_teams tm ON tm.id = at.team_id
      WHERE at.ticket_id = $1
      ORDER BY at.created_at ASC`,
    [ticketId],
  );
  return (result.rows || []).map((row) => ({
    team_id: row.team_id,
    created_at: row.created_at,
    name: row.team_name,
    color: row.team_color,
    icon: row.team_icon || "mdi:account-group-outline",
  }));
}
async function listTeamMemberUserIds(teamIds = []) {
  const ids = [
    ...new Set(
      (Array.isArray(teamIds) ? teamIds : []).map((id) => String(id || "").trim()).filter(Boolean),
    ),
  ];
  if (ids.length === 0) return [];
  const result = await pool.query(
    `SELECT DISTINCT user_id
       FROM v_b_team_members
      WHERE team_id = ANY($1::uuid[])`,
    [ids],
  );
  return (result.rows || []).map((row) => String(row.user_id)).filter(Boolean);
}
async function hasTicketColumn(columnName) {
  if (ticketColumnExistsCache.has(columnName)) {
    return ticketColumnExistsCache.get(columnName);
  }
  const result = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.oid = to_regclass('v_b_tickets')
         AND a.attname = $1
         AND a.attnum > 0
         AND NOT a.attisdropped
     ) AS has_column`,
    [columnName],
  );
  const exists = Boolean(result.rows?.[0]?.has_column);
  ticketColumnExistsCache.set(columnName, exists);
  return exists;
}
async function hasCommentColumn(columnName) {
  if (ticketCommentColumnExistsCache.get(columnName) === true) {
    return true;
  }
  const result = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       WHERE c.oid = to_regclass('v_b_ticket_comments')
         AND a.attname = $1
         AND a.attnum > 0
         AND NOT a.attisdropped
     ) AS has_column`,
    [columnName],
  );
  const exists = Boolean(result.rows?.[0]?.has_column);
  ticketCommentColumnExistsCache.set(columnName, exists);
  return exists;
}
function commentUpdatedAtSelectSql(hasCommentUpdatedAt) {
  return hasCommentUpdatedAt ? "updated_at" : "NULL::timestamptz AS updated_at";
}
function appendActiveTicketFilters(where, { hasDeletedAt, hasIsDeleted }) {
  if (hasDeletedAt) {
    where.push("t.deleted_at IS NULL");
  } else if (hasIsDeleted) {
    where.push("COALESCE(t.is_deleted, FALSE) = FALSE");
  }
  return where;
}
async function softDeleteTicketById(ticketId) {
  const hasDeletedAt = await hasTicketColumn("deleted_at");
  const hasIsDeleted = await hasTicketColumn("is_deleted");
  if (!hasDeletedAt && !hasIsDeleted) {
    const error = new Error(
      "Ticket trash is not enabled. Restart the server or run `npm run schema:incremental` to apply missing patches.",
    );
    error.status = 503;
    throw error;
  }
  const assignments = [];
  if (hasDeletedAt) assignments.push("deleted_at = NOW()");
  if (hasIsDeleted) assignments.push("is_deleted = TRUE");
  assignments.push("updated_at = NOW()");
  await pool.query(`UPDATE v_b_tickets SET ${assignments.join(", ")} WHERE id = $1`, [ticketId]);
}
function normalizeContactSlots(rawSlots) {
  if (!Array.isArray(rawSlots)) return [];
  return rawSlots
    .map((slot) => ({
      date: String(slot?.date || "").trim(),
      startTime: String(slot?.startTime || slot?.start_time || "").trim(),
      endTime: String(slot?.endTime || slot?.end_time || "").trim(),
      note: String(slot?.note || "").trim(),
    }))
    .filter((slot) => slot.date || slot.startTime || slot.endTime || slot.note);
}
function normalizeEquipmentInfo(rawInfo) {
  const info = rawInfo && typeof rawInfo === "object" ? rawInfo : {};
  const site = String(info.site || info.location || "").trim();
  const withSite = site ? { site } : {};
  if (!info.concerned)
    return {
      concerned: false,
      ...withSite,
    };
  const source = String(info.source || "").trim() === "external" ? "external" : "veritas";
  if (source === "external") {
    return {
      concerned: true,
      source: "external",
      brand: String(info.brand || "").trim(),
      model: String(info.model || "").trim(),
      serial: String(info.serial || "").trim(),
      ...withSite,
    };
  }
  return {
    concerned: true,
    source: "veritas",
    equipmentId: String(info.equipmentId || info.equipment_id || "").trim(),
    name: String(info.name || "").trim(),
    type: String(info.type || "").trim(),
    clientId: String(info.clientId || info.client_id || "").trim(),
    ...withSite,
  };
}
router.get(
  "/automation-config",
  verifyJWT,
  requireAnyPermission(
    "tickets.view",
    "sales.view",
    "tickets.manage",
    "admin_panel.tickets",
    "admin_panel.mail_collect",
    "admin_panel.notifications",
  ),
  async (req, res) => {
    try {
      const row = await loadTicketAutomationRawConfig();
      const normalized = normalizeTicketAutomationConfig({
        commentTemplates: row.commentTemplates,
        macros: row.macros,
        emailInboxes: row.emailInboxes,
        exclusionRules: row.exclusionRules,
        autoReplyRules: row.autoReplyRules,
        autoReplyTemplate: row.autoReplyTemplate,
        mailCollectors: row.mailCollectors,
        mailCollectSettings: row.mailCollectSettings,
        notificationSettings: row.notificationSettings,
      });
      return res.json(await maskConfigForUser(normalized, req.user));
    } catch (err) {
      console.error("GET /tickets/automation-config:", err);
      return res.status(500).json({
        error: "Error during loading tickand configuration.",
      });
    }
  },
);
router.put(
  "/automation-config",
  verifyJWT,
  [
    body("commentTemplates").optional().isArray(),
    body("macros").optional().isArray(),
    body("emailInboxes").optional().isArray(),
    body("exclusionRules").optional().isArray(),
    body("autoReplyRules")
      .optional()
      .custom((value) => Array.isArray(value) || (value && typeof value === "object")),
    body("autoReplyTemplate").optional().isString(),
    body("notificationSettings").optional().isObject(),
    body("mailCollectors").optional().isArray(),
    body("mailCollectSettings").optional().isObject(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const canManage = await userHasAnyPermission(req.user, ["tickets.manage"]);
      const canExclude = await userHasAnyPermission(req.user, ["tickets_detail.exclude"]);
      if (!canManage && !canExclude) {
        return res.status(403).json({
          error: "You do not have permission to perform this action.",
          code: "PERMISSION_DENIED",
        });
      }
      const current = await loadTicketAutomationRawConfig();
      const incoming = req.body || {};
      let payload = incoming;
      if (!canManage && canExclude) {
        // Exclude-only agents may only append/change exclusion rules.
        payload = {
          commentTemplates: current.commentTemplates,
          macros: current.macros,
          emailInboxes: current.emailInboxes,
          exclusionRules: incoming.exclusionRules,
          autoReplyRules: current.autoReplyRules,
          autoReplyTemplate: current.autoReplyTemplate,
          mailCollectors: current.mailCollectors,
          mailCollectSettings: current.mailCollectSettings,
          notificationSettings: current.notificationSettings,
        };
      }
      const normalized = normalizeTicketAutomationConfig(payload);
      // Only agents who manage tickets edit collectors; an absent list leaves them as they are.
      const updateCollectors = canManage && Array.isArray(payload?.mailCollectors);
      const incomingCollectors = normalized.mailCollectors;
      normalized.mailCollectors = mergeMailCollectorsPreservingRuntime(
        incomingCollectors,
        current.mailCollectors,
      );
      try {
        assertCommunityTicketAutomationLimits(normalized);
      } catch (limitErr) {
        if (limitErr?.code?.startsWith("COMMUNITY_")) {
          return sendCommunityLimitError(res, limitErr);
        }
        throw limitErr;
      }
      await saveTicketAutomationRawConfig({
        commentTemplates: normalized.commentTemplates,
        macros: normalized.macros,
        emailInboxes: normalized.emailInboxes,
        exclusionRules: normalized.exclusionRules,
        autoReplyRules: normalized.autoReplyRules,
        autoReplyTemplate: normalized.autoReplyTemplate,
        // Collectors are written below under a row lock, merged with the latest stored state.
        mailCollectSettings: normalized.mailCollectSettings,
        notificationSettings: {
          ...normalizeNotificationSettings(normalized.notificationSettings),
          // La cloche a son propre enregistrement (PUT /notifications/admin-settings) : une page
          // restée ouverte avec d'anciens réglages ne doit pas les écraser.
          inAppSettings: current.notificationSettings?.inAppSettings,
        },
      });
      if (updateCollectors) {
        normalized.mailCollectors = await updateMailCollectorsLocked((stored) =>
          mergeMailCollectorsPreservingRuntime(incomingCollectors, stored),
        );
      } else {
        normalized.mailCollectors = (
          Array.isArray(current.mailCollectors) ? current.mailCollectors : []
        ).map(normalizeMailCollector);
      }
      return res.json(await maskConfigForUser(normalized, req.user));
    } catch (err) {
      console.error("PUT /tickets/automation-config:", err);
      return res.status(500).json({
        error: "Error saving ticket configuration",
      });
    }
  },
);
router.post(
  "/collectors/test-connection",
  verifyJWT,
  requireAnyPermission("admin_panel.mail_collect", "tickets.manage"),
  [body("collector").isObject()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const incoming = normalizeTicketAutomationMailCollector(req.body?.collector || {}, 0);
      const storedRows = await loadMailCollectorsRaw().catch(() => []);
      const stored = (Array.isArray(storedRows) ? storedRows : [])
        .map((row, idx) => normalizeMailCollector(row, idx))
        .find((row) => String(row.id) === String(incoming.id));
      const collector = resolveCollectorImapCredentials(incoming, stored, {
        preferStoredIdentity: false,
      });
      const configProblem = collectorCredentialError(collector);
      if (configProblem) {
        return res.status(400).json({
          success: false,
          error: configProblem,
        });
      }
      if (collector.type !== "imap") {
        const result = await testApiCollectorConnection(collector);
        return res.json({ success: true, ...result });
      }
      const identity = await withImapClient(collector, async (client) => ({
        user: String(collector.username || "").trim(),
        host: String(collector.server || "").trim(),
        folder: String(collector.inboxFolder || "INBOX").trim() || "INBOX",
        authenticated: Boolean(client?.authenticated),
      }));
      return res.json({
        success: true,
        message: `IMAP OK for ${identity.user} @ ${identity.host}`,
        identity,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "IMAP connection failed.",
      });
    }
  },
);
router.post(
  "/collectors/folders",
  verifyJWT,
  requireAnyPermission("admin_panel.mail_collect", "tickets.manage"),
  [body("collector").isObject()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const incoming = normalizeTicketAutomationMailCollector(req.body?.collector || {}, 0);
      const storedRows = await loadMailCollectorsRaw().catch(() => []);
      const stored = (Array.isArray(storedRows) ? storedRows : [])
        .map((row, idx) => normalizeMailCollector(row, idx))
        .find((row) => String(row.id) === String(incoming.id));
      const collector = resolveCollectorImapCredentials(incoming, stored, {
        preferStoredIdentity: false,
      });
      const configProblem = collectorCredentialError(collector);
      if (configProblem) {
        return res.status(400).json({
          success: false,
          error: configProblem,
        });
      }
      const folders =
        collector.type === "imap"
          ? await withImapClient(collector, async (client) => {
              const list = await client.list();
              return (Array.isArray(list) ? list : [])
                .map((item) => String(item?.path || "").trim())
                .filter(Boolean)
                .sort((a, b) => a.localeCompare(b, "fr"));
            })
          : await listApiCollectorFolders(collector);
      return res.json({
        success: true,
        folders,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to retrieve IMAP folders.",
      });
    }
  },
);
router.post(
  "/collectors/peek-messages",
  verifyJWT,
  requireAnyPermission("admin_panel.mail_collect", "tickets.manage"),
  [
    body("collector").isObject(),
    body("folder").optional().isString(),
    body("limit").optional().isInt({
      min: 1,
      max: 100,
    }),
    body("unreadOnly").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const incoming = normalizeTicketAutomationMailCollector(req.body?.collector || {}, 0);
      const storedRows = await loadMailCollectorsRaw().catch(() => []);
      const stored = (Array.isArray(storedRows) ? storedRows : [])
        .map((row, idx) => normalizeMailCollector(row, idx))
        .find((row) => String(row.id) === String(incoming.id));
      const collector = resolveCollectorImapCredentials(incoming, stored, {
        preferStoredIdentity: false,
      });
      const configProblem = collectorCredentialError(collector);
      if (configProblem) {
        return res.status(400).json({
          success: false,
          error: configProblem,
        });
      }
      const peekOptions = {
        folder: String(req.body?.folder || collector.inboxFolder || "INBOX"),
        limit: Number(req.body?.limit || 30),
        unreadOnly: req.body?.unreadOnly === true,
      };
      const peek =
        collector.type === "imap"
          ? await peekCollectorMailboxMessages(collector, peekOptions)
          : await peekApiCollectorMessages(collector, peekOptions);
      return res.json({
        success: true,
        ...peek,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to list mailbox messages.",
      });
    }
  },
);
router.post(
  "/collectors/test-rules",
  verifyJWT,
  requireAnyPermission("admin_panel.mail_collect", "tickets.manage"),
  [
    body("sample").isObject(),
    body("rules").optional().isArray(),
    body("collectorId").optional().isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const sample = req.body?.sample || {};
      const sampleContext = {
        subject: String(sample.subject || ""),
        body: String(sample.body || ""),
        fromAddress: String(sample.fromAddress || ""),
        fromName: String(sample.fromName || ""),
        toAddresses: String(sample.toAddresses || ""),
        ccAddresses: String(sample.ccAddresses || ""),
        replyToAddress: String(sample.replyToAddress || ""),
        fromDomain: String(sample.fromDomain || ""),
        isReply: /^(re|fw|fwd)\s*:/i.test(String(sample.subject || "")) ? "yes" : "no",
      };
      const providedRules = Array.isArray(req.body?.rules) ? req.body.rules : null;
      let normalizedExclusions = [];
      if (providedRules) {
        normalizedExclusions = providedRules.map(normalizeTicketAutomationExclusion);
      } else {
        const exclusionRules = await loadExclusionRulesRaw();
        normalizedExclusions = Array.isArray(exclusionRules)
          ? exclusionRules.map(normalizeTicketAutomationExclusion)
          : [];
      }
      const collectorId = String(req.body?.collectorId ?? "").trim();
      if (collectorId) {
        normalizedExclusions = filterExclusionRulesForCollector(normalizedExclusions, collectorId);
      } else {
        normalizedExclusions = normalizedExclusions.filter(
          (rule) => !String(rule?.collectorId || "").trim(),
        );
      }
      const matches = getAllMatchingExclusionRules(normalizedExclusions, sampleContext);
      const firstMatch = matches[0] || null;
      return res.json({
        success: true,
        firstMatchId: firstMatch?.id || null,
        firstMatchName: firstMatch?.name || null,
        matches: matches.map((rule) => ({
          id: rule.id,
          name: rule.name,
          action: rule.action,
          criteriaCount: Array.isArray(rule.criteria) ? rule.criteria.length : 0,
        })),
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to test exclusion rules.",
      });
    }
  },
);
router.post(
  "/notifications/webhooks/test",
  verifyJWT,
  // Sends a request to any URL: reserved to those who configure notifications (SSRF).
  requireAnyPermission("admin_panel.notifications"),
  [body("channel").isString(), body("url").isString()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const channel = String(req.body?.channel || "")
        .trim()
        .toLowerCase();
      const urlRaw = String(req.body?.url || "").trim();
      if (!urlRaw) {
        return res.status(400).json({
          success: false,
          error: "Webhook URL required.",
        });
      }
      let parsedUrl;
      try {
        parsedUrl = new URL(urlRaw);
      } catch (_error) {
        return res.status(400).json({
          success: false,
          error: "Invalid URL webhook.",
        });
      }
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return res.status(400).json({
          success: false,
          error: "Allowed protocols: http/https.",
        });
      }
      const testMessage = "Veritas - Message de test webhook";
      let payload = {
        type: "veritas_webhook_test",
        channel,
        message: testMessage,
        timestamp: new Date().toISOString(),
      };
      if (channel === "teams") {
        payload = {
          "@type": "MessageCard",
          "@context": "https://schema.org/extensions",
          summary: "Veritas - Test webhook",
          themeColor: "13BA8E",
          title: "Veritas - Test webhook",
          text: `${testMessage}\n\nDate: ${new Date().toLocaleString("fr-FR")}`,
        };
      } else if (channel === "slack") {
        payload = {
          text: `${testMessage} (${new Date().toISOString()})`,
        };
      } else if (channel === "webhook") {
        payload = {
          text: testMessage,
          type: "veritas_webhook_test",
          timestamp: new Date().toISOString(),
        };
      }
      const response = await fetch(parsedUrl.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return res.status(400).json({
          success: false,
          error: `Webhook responded ${response.status}. Check the URL/channel.`,
        });
      }
      let detectedChannelName = "";
      try {
        const responseText = await response.text();
        const match =
          responseText.match(/"channel"\s*:\s*"([^"]+)"/i) ||
          responseText.match(/"channelName"\s*:\s*"([^"]+)"/i);
        if (match?.[1]) detectedChannelName = String(match[1]).trim();
      } catch (_error) {}
      return res.json({
        success: true,
        message: "Webhook tested successfully.",
        detectedChannelName,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to test webhook.",
      });
    }
  },
);
router.post(
  "/notifications/webhooks/custom-send",
  verifyJWT,
  requireAnyPermission("admin_panel.notifications"),
  [
    body("webhookId").isString().notEmpty(),
    body("message").isString().notEmpty(),
    body("title").optional().isString(),
    body("teamsThemeColor").optional().isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const appendCustomAnnouncementLog = async ({
        status = "success",
        channel = "webhook",
        message = "",
      }) => {
        const notificationSettings = await loadNotificationSettingsRaw();
        const currentLogs = Array.isArray(notificationSettings?.logs)
          ? notificationSettings.logs
          : [];
        const logEntry = {
          id: `notif-log-custom-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
          source: "tickets",
          element: "custom_announcement",
          channel: String(channel || "webhook"),
          status: String(status || "info"),
          message: String(message || ""),
          createdAt: new Date().toISOString(),
          enterpriseId: "",
        };
        await saveNotificationLogsRaw([logEntry, ...currentLogs].slice(0, 500));
      };
      const webhookId = String(req.body?.webhookId || "").trim();
      const title = String(req.body?.title || "").trim() || "Annonce Veritas";
      const message = String(req.body?.message || "").trim();
      const teamsThemeColor = String(req.body?.teamsThemeColor || "#13BA8E").trim() || "#13BA8E";
      const notificationSettings = await loadNotificationSettingsRaw();
      const webhooks = Array.isArray(notificationSettings?.webhooks)
        ? notificationSettings.webhooks
        : [];
      const webhook = webhooks.find((item) => String(item?.id || "").trim() === webhookId);
      if (!webhook) {
        return res.status(404).json({
          success: false,
          error: "Webhook not found.",
        });
      }
      if (webhook?.enabled === false) {
        return res.status(400).json({
          success: false,
          error: "This webhook is disabled.",
        });
      }
      const urlRaw = String(webhook?.url || "").trim();
      if (!urlRaw) {
        return res.status(400).json({
          success: false,
          error: "URL webhook manquante.",
        });
      }
      let parsedUrl;
      try {
        parsedUrl = new URL(urlRaw);
      } catch (_error) {
        return res.status(400).json({
          success: false,
          error: "Invalid URL webhook.",
        });
      }
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return res.status(400).json({
          success: false,
          error: "Allowed protocols: http/https.",
        });
      }
      const channel = String(webhook?.channel || "webhook")
        .trim()
        .toLowerCase();
      let payload = {
        type: "veritas_custom_announcement",
        title,
        message,
        timestamp: new Date().toISOString(),
      };
      if (channel === "teams") {
        payload = {
          "@type": "MessageCard",
          "@context": "https://schema.org/extensions",
          summary: title,
          themeColor: teamsThemeColor.replace("#", ""),
          title,
          text: message,
        };
      } else if (channel === "slack") {
        payload = {
          text: `*${title}*\n${message}`,
        };
      }
      const response = await fetch(parsedUrl.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        await appendCustomAnnouncementLog({
          status: "error",
          channel,
          message: `Custom announcement failed (${response.status}) vers "${webhook?.name || webhookId}".`,
        }).catch(() => {});
        return res.status(400).json({
          success: false,
          error: `Webhook responded ${response.status}. Check the destination.`,
        });
      }
      await appendCustomAnnouncementLog({
        status: "success",
        channel,
        message: `Custom announcement sent to "${webhook?.name || webhookId}".`,
      }).catch(() => {});
      return res.json({
        success: true,
        message: "Announcement sent successfully.",
      });
    } catch (err) {
      const failedChannel = String(req.body?.channel || "webhook");
      const failedWebhookId = String(req.body?.webhookId || "").trim();
      const failMessage = err?.message || "Unable to send custom announcement.";
      const notificationSettings = await loadNotificationSettingsRaw().catch(() => ({}));
      const currentLogs = Array.isArray(notificationSettings?.logs)
        ? notificationSettings.logs
        : [];
      await saveNotificationLogsRaw(
        [
          {
            id: `notif-log-custom-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            source: "tickets",
            element: "custom_announcement",
            channel: failedChannel,
            status: "error",
            message: `Custom announcement error (${failedWebhookId || "unknown webhook"}): ${failMessage}`,
            createdAt: new Date().toISOString(),
            enterpriseId: "",
          },
          ...currentLogs,
        ].slice(0, 500),
      ).catch(() => {});
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to send custom announcement.",
      });
    }
  },
);
router.post(
  "/notifications/logs/:logId/retry",
  verifyJWT,
  requireAnyPermission("admin_panel.notifications"),
  [param("logId").isString().notEmpty()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const logId = String(req.params?.logId || "").trim();
      const notificationSettings = await loadNotificationSettingsRaw();
      const logs = Array.isArray(notificationSettings?.logs) ? notificationSettings.logs : [];
      const logItem = logs.find((item) => String(item?.id || "") === logId);
      if (!logItem) {
        return res.status(404).json({
          success: false,
          error: "Notification log not found.",
        });
      }
      const result = await dispatchNotificationEvent({
        source: String(logItem.source || "")
          .trim()
          .toLowerCase(),
        element: String(logItem.element || "")
          .trim()
          .toLowerCase(),
        enterpriseId: String(logItem.enterpriseId || "").trim(),
        user: req.user,
        context: {
          manualRetry: true,
          originalLogId: logId,
          requestedBy: req.user?.id || null,
        },
      });
      if (!result?.matched) {
        return res.status(400).json({
          success: false,
          error: "No active rumatches this log.",
        });
      }
      if (!result?.sent) {
        return res.status(400).json({
          success: false,
          error: "Retry attempted, but no successful send. Check the webhook.",
        });
      }
      return res.json({
        success: true,
        message: "Notification retried successfully.",
        details: result,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to retry notification.",
      });
    }
  },
);
router.post(
  "/collectors/force-fetch",
  verifyJWT,
  requireAnyPermission("admin_panel.mail_collect", "tickets.manage"),
  [body("collector").isObject()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const incoming = normalizeTicketAutomationMailCollector(req.body?.collector || {}, 0);
      const storedRows = await loadMailCollectorsRaw().catch(() => []);
      const stored = (Array.isArray(storedRows) ? storedRows : [])
        .map((row, idx) => normalizeMailCollector(row, idx))
        .find((row) => String(row.id) === String(incoming.id));
      // Force-fetch from the collectors table must scan the saved mailbox, not a stale UI draft.
      const collector = resolveCollectorImapCredentials(incoming, stored, {
        preferStoredIdentity: Boolean(stored),
      });
      const configProblem = collectorCredentialError(collector);
      if (configProblem) {
        return res.status(400).json({
          success: false,
          error: configProblem,
        });
      }
      const stats = await processMailCollector(collector, {
        force: true,
      });
      if (stats.skipped && (stats.reason === "disabled" || stats.reason === "incomplete_config")) {
        return res.status(400).json({
          success: false,
          error: "Collector is disabled or incomplete.",
        });
      }
      return res.json({
        success: true,
        stats,
      });
    } catch (err) {
      await appendCollectorLogInConfig(
        req.body?.collector?.id,
        "error",
        `Manual force error: ${err?.message || "unknown"}`,
      ).catch(() => {});
      return res.status(400).json({
        success: false,
        error: err?.message || "Unable to force retrieval.",
      });
    }
  },
);
router.post(
  "/search",
  verifyJWT,
  requirePermission("tickets.view"),
  [
    body("viewRules")
      .optional({
        nullable: true,
      })
      .custom((value) => value == null || typeof value === "object"),
    body("viewMode").optional().isIn(["active", "trash"]),
    body("status").optional().isString(),
    body("ticketType").optional().isString(),
    body("ticketFamily").optional().isIn(["support", "sales", "all"]),
    body("search").optional().isString(),
    body("sortBy").optional().isString(),
    body("sortDirection").optional().isIn(["asc", "desc"]),
    body("limit").optional().isInt({
      min: 1,
      max: TICKET_SEARCH_MAX_LIMIT,
    }),
    body("offset").optional().isInt({
      min: 0,
    }),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const schema = await resolveTicketListSchema(pool, {
        isCommunityEdition: isCommunity,
      });
      const {
        viewRules = null,
        viewMode = "active",
        status = "",
        ticketType = "",
        ticketFamily = "support",
        search = "",
        sortBy = "updated_at",
        sortDirection = "desc",
        limit = 25,
        offset = 0,
      } = req.body || {};
      const result = await searchTicketsPaged(
        pool,
        {
          viewRules,
          viewMode,
          status,
          ticketType,
          ticketFamily,
          search,
          sortBy,
          sortDirection,
          limit,
          offset,
          currentUserId: req.user?.id || null,
        },
        schema,
      );
      return res.json({
        items: await enrichTicketRowsWithSla(result.items, {
          hasSlaInfo: schema.hasSlaInfo,
        }),
        total: result.total,
        limit: result.limit,
        offset: result.offset,
      });
    } catch (err) {
      console.error("Error searching paginated tickets:", err);
      return res.status(500).json({
        error: "Error searching tickets",
      });
    }
  },
);
router.get("/satisfactions/counts", verifyJWT, async (req, res) => {
  try {
    const userId = req.user?.id || null;
    const communityFilter = isCommunity();
    const mine = await countTicketSatisfactions({
      userId,
      scope: "mine",
      communityFilter,
    });
    const payload = {
      mine,
    };
    if (isAdminUser(req)) {
      payload.all = await countTicketSatisfactions({
        userId,
        scope: "all",
        communityFilter,
      });
    }
    res.json(payload);
  } catch (err) {
    console.error("Failed to count satisfactions:", err);
    res.status(500).json({
      error: "Error during comptage client feedback.",
    });
  }
});
router.get(
  "/satisfactions",
  verifyJWT,
  [
    query("scope").optional().isIn(["mine", "all"]),
    query("sentiment").optional().isIn(["positive", "negative", "neutral", ""]),
    query("search").optional().isString(),
    query("sortBy").optional().isIn(["created_at", "rating", "ticket_number", "updated_at"]),
    query("sortDirection").optional().isIn(["asc", "desc"]),
    query("limit").optional().isInt({
      min: 1,
      max: 200,
    }),
    query("offset").optional().isInt({
      min: 0,
    }),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    const scope = req.query.scope === "all" ? "all" : "mine";
    if (scope === "all" && !isAdminUser(req)) {
      return res.status(403).json({
        error: "Access restricted to administrators.",
      });
    }
    try {
      const result = await listTicketSatisfactions({
        userId: req.user?.id || null,
        scope,
        search: req.query.search || "",
        sentiment: req.query.sentiment || "",
        sortBy: req.query.sortBy || "created_at",
        sortDirection: req.query.sortDirection || "desc",
        limit: req.query.limit,
        offset: req.query.offset,
        communityFilter: isCommunity(),
      });
      res.json(result);
    } catch (err) {
      console.error("Error liste satisfactions:", err);
      res.status(500).json({
        error: "Error retrieving client feedback",
      });
    }
  },
);
router.get(
  "/",
  verifyJWT,
  requirePermission("tickets.view"),
  [
    query("status").optional().isIn(STATUS_VALUES),
    query("priority").optional().isIn(PRIORITY_VALUES),
    query("clientId").optional().isInt(),
    query("assignedUserId").optional().isUUID(),
    query("requesterUserId").optional().isUUID(),
    query("requesterContactId").optional().isInt(),
    query("forLinking").optional().isIn(["true", "false", "1", "0"]),
    query("includeClosed").optional().isIn(["true", "false", "1", "0"]),
    query("category").optional().isString(),
    query("search").optional().isString(),
    query("limit").optional().isInt({
      min: 1,
      max: 200,
    }),
    query("offset").optional().isInt({
      min: 0,
    }),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasRequesterContact = await hasRequesterContactColumn();
      const hasTicketAssignees = await hasTicketAssigneesTable();
      const hasSlaInfo = await hasTicketColumn("sla_info");
      const hasMajorIncident = await hasTicketColumn("is_major_incident");
      const hasDeletedAt = await hasTicketColumn("deleted_at");
      const hasIsDeleted = await hasTicketColumn("is_deleted");
      const hasEquipmentInfo = await hasTicketColumn("equipment_info");
      const {
        status,
        priority,
        clientId,
        assignedUserId,
        requesterUserId,
        requesterContactId,
        forLinking: forLinkingRaw,
        includeClosed: includeClosedRaw,
        category,
        search,
        limit = 50,
        offset = 0,
      } = req.query;
      const forLinking = ["true", "1"].includes(String(forLinkingRaw || "").toLowerCase());
      const includeClosed = !["false", "0"].includes(
        String(includeClosedRaw ?? "true").toLowerCase(),
      );
      const where = [];
      const values = [];
      let i = 1;
      if (status) {
        where.push(`t.status = $${i++}`);
        values.push(normalizeIncomingStatus(status));
      }
      if (priority) {
        where.push(`t.priority = $${i++}`);
        values.push(priority);
      }
      if (forLinking && requesterContactId && hasRequesterContact) {
        where.push(`(t.requester_contact_id = $${i} OR t.client_id IN (
        SELECT l.client_id FROM v_b_contact_client_links l WHERE l.contact_id = $${i}
        UNION
        SELECT c2.client_id FROM v_b_contacts c2 WHERE c2.id = $${i} AND c2.client_id IS NOT NULL
      ))`);
        values.push(Number(requesterContactId));
        i += 1;
      } else {
        if (clientId) {
          where.push(`t.client_id = $${i++}`);
          values.push(Number(clientId));
        }
        if (requesterContactId && hasRequesterContact) {
          where.push(`t.requester_contact_id = $${i++}`);
          values.push(Number(requesterContactId));
        }
      }
      if (assignedUserId) {
        where.push(`t.assigned_user_id = $${i++}`);
        values.push(assignedUserId);
      }
      if (requesterUserId) {
        where.push(`t.requester_user_id = $${i++}`);
        values.push(requesterUserId);
      }
      if (category && String(category).trim()) {
        where.push(`t.category = $${i++}`);
        values.push(String(category).trim());
      }
      if (search && String(search).trim()) {
        where.push(`(LOWER(t.title) LIKE $${i} OR LOWER(COALESCE(t.description, '')) LIKE $${i})`);
        values.push(`%${String(search).toLowerCase().trim()}%`);
        i += 1;
      }
      if (!status && !includeClosed) {
        where.push(`t.status NOT IN ('resolved', 'closed')`);
      }
      appendActiveTicketFilters(where, {
        hasDeletedAt,
        hasIsDeleted,
      });
      appendCommunityTicketFilters(where);
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const limitValue = Number(limit) || 50;
      const offsetValue = Number(offset) || 0;
      const result = await pool.query(
        `SELECT
          t.id,
          t.ticket_number,
          t.title,
          t.description,
          t.status,
          t.priority,
          t.type,
          t.category,
          t.channel,
          t.client_id,
          ${hasRequesterContact ? "t.requester_contact_id," : ""}
          t.requester_user_id,
          t.assigned_user_id,
          t.created_at,
          t.updated_at,
          t.resolved_at,
          ${hasEquipmentInfo ? "t.equipment_info," : ""}
          ${hasSlaInfo ? "t.sla_info," : ""}
          c.contrat AS client_contrat,
          ${FIRST_TAKEOVER_AT_SQL},
          ${hasSlaInfo ? `(SELECT MIN(cm.created_at) FROM v_b_ticket_comments cm WHERE cm.ticket_id = t.id AND COALESCE(cm.is_internal, FALSE) = FALSE) AS first_public_comment_at,` : ""}
          ${hasMajorIncident ? "t.is_major_incident," : ""}
          c.name AS client_name,
          c.name AS client_nom,
          ${TICKET_REQUESTER_EMAIL_SQL} AS requester_email,
          ass_u.email AS assigned_email,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'user_id', w.user_id,
                  'created_at', w.created_at
                )
                ORDER BY w.created_at ASC
              )
              FROM v_b_ticket_watchers w
              WHERE w.ticket_id = t.id
            ),
            '[]'::json
          ) AS watchers,
          ${
            hasTicketAssignees
              ? `COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'user_id', a.user_id,
                  'created_at', a.created_at
                )
                ORDER BY a.created_at ASC
              )
              FROM v_b_ticket_assignees a
              WHERE a.ticket_id = t.id
            ),
            '[]'::json
          ) AS assignees,`
              : "'[]'::json AS assignees,"
          }
          COALESCE((SELECT COUNT(*) FROM v_b_ticket_watchers w2 WHERE w2.ticket_id = t.id), 0) AS followers_count,
          ${hasTicketAssignees ? "COALESCE((SELECT COUNT(*) FROM v_b_ticket_assignees a2 WHERE a2.ticket_id = t.id), 0) AS assignees_count," : "0 AS assignees_count,"}
          (SELECT COUNT(*) FROM v_b_ticket_comments cm WHERE cm.ticket_id = t.id) AS comments_count
         FROM v_b_tickets t
         LEFT JOIN v_b_clients c ON c.id = t.client_id
         LEFT JOIN v_b_users req_u ON req_u.id = t.requester_user_id
         LEFT JOIN v_b_users ass_u ON ass_u.id = t.assigned_user_id
         ${whereSql}
         ORDER BY t.updated_at DESC
         LIMIT $${i++} OFFSET $${i}`,
        [...values, limitValue, offsetValue],
      );
      const rows = await enrichTicketRowsWithSla(result.rows, {
        hasSlaInfo,
      });
      res.json(await enrichTicketRowsWithSatisfaction(rows));
    } catch (err) {
      console.error("Error fetching des tickets:", err);
      res.status(500).json({
        error: "Error retrieving tickets",
      });
    }
  },
);
router.post(
  "/",
  verifyJWT,
  requirePermission("tickets.create"),
  [
    body("title").notEmpty().withMessage("Title is required"),
    body("description").optional().isString(),
    body("status").optional().isIn(STATUS_VALUES),
    body("priority").optional().isIn(PRIORITY_VALUES),
    body("type").optional().isString(),
    body("category")
      .optional({
        nullable: true,
      })
      .isString(),
    body("channel").optional().isString(),
    body("clientId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isInt(),
    body("requesterContactId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isInt(),
    body("requesterUserId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isUUID(),
    body("assignedUserId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isUUID(),
    body("isMajorIncident").optional().isBoolean(),
    body("contactSlots").optional().isArray(),
    body("equipmentInfo").optional().isObject(),
    body("salesFormData").optional().isObject(),
    body("supportFormData").optional().isObject(),
    body("siteId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isString(),
    body("assigneeUserIds").optional().isArray(),
    body("assigneeUserIds.*").optional().isUUID(),
    body("watcherUserIds").optional().isArray(),
    body("watcherUserIds.*").optional().isUUID(),
    body("createdAt")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isString(),
    body("resolvedAt")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isString(),
    body("closedAt")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isString(),
    body("resolutionReason")
      .optional({
        nullable: true,
      })
      .isString(),
    body("interventionType")
      .optional({
        nullable: true,
      })
      .isString(),
    body("actionType")
      .optional({
        nullable: true,
      })
      .isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    if (rejectCommunitySalesTicketCreate(req, res)) return;
    try {
      const hasRequesterContact = await hasRequesterContactColumn();
      const hasMajorIncident = await hasTicketColumn("is_major_incident");
      const hasContactSlots = await hasTicketColumn("contact_slots");
      const hasEquipmentInfo = await hasTicketColumn("equipment_info");
      const hasSlaInfo = await hasTicketColumn("sla_info");
      const hasSalesFormData = await hasTicketColumn("sales_form_data");
      const hasSupportFormData = await hasTicketColumn("support_form_data");
      const hasSiteId = await hasTicketColumn("site_id");
      const {
        title,
        description = null,
        status = "open",
        priority = "normal",
        type = "incident",
        category = "",
        channel = "web",
        clientId = null,
        requesterContactId = null,
        requesterUserId = null,
        assignedUserId = null,
        isMajorIncident = false,
        contactSlots = [],
        equipmentInfo = {
          concerned: false,
        },
        salesFormData = null,
        supportFormData = null,
        siteId = null,
        assigneeUserIds = [],
        assigneeTeamIds = [],
        watcherUserIds = [],
        createdAt = null,
        resolvedAt = null,
        closedAt = null,
        resolutionReason = null,
        interventionType = null,
        actionType = null,
      } = req.body;
      const createdAtDate = parseOptionalDateInput(createdAt);
      const resolvedAtDate = parseOptionalDateInput(resolvedAt);
      const closedAtDate = parseOptionalDateInput(closedAt);
      if (createdAt && !createdAtDate) {
        return res.status(400).json({ error: "Invalid createdAt date" });
      }
      if (resolvedAt && !resolvedAtDate) {
        return res.status(400).json({ error: "Invalid resolvedAt date" });
      }
      if (closedAt && !closedAtDate) {
        return res.status(400).json({ error: "Invalid closedAt date" });
      }
      const resolutionReasonText = String(resolutionReason || "").trim();
      const interventionTypeText = String(interventionType || "").trim();
      const actionTypeText = String(actionType || "").trim();
      const hasAnyResolutionField = Boolean(
        resolutionReasonText || interventionTypeText || actionTypeText,
      );
      const hasFullResolution = Boolean(
        resolutionReasonText && interventionTypeText && actionTypeText,
      );
      if (hasAnyResolutionField && !hasFullResolution) {
        return res.status(400).json({
          error:
            "resolutionReason, interventionType and actionType are all required to import a resolution",
        });
      }
      const resolvedSiteId = siteId != null && String(siteId).trim() ? String(siteId).trim() : null;
      const explicitAssigneeUserIds = Array.isArray(assigneeUserIds)
        ? assigneeUserIds.map((id) => String(id || "").trim()).filter(Boolean)
        : [];
      const explicitAssigneeTeamIds = Array.isArray(assigneeTeamIds)
        ? assigneeTeamIds.map((id) => String(id || "").trim()).filter(Boolean)
        : [];
      const explicitWatcherUserIds = Array.isArray(watcherUserIds)
        ? watcherUserIds.map((id) => String(id || "").trim()).filter(Boolean)
        : [];
      const activeFormData =
        salesFormData && typeof salesFormData === "object" && salesFormData.formId
          ? salesFormData
          : supportFormData && typeof supportFormData === "object" && supportFormData.formId
            ? supportFormData
            : null;
      const isSupportForm = Boolean(
        supportFormData && typeof supportFormData === "object" && supportFormData.formId,
      );
      const formId = activeFormData?.formId ? String(activeFormData.formId) : null;
      const formFieldValues =
        activeFormData?.values && typeof activeFormData.values === "object"
          ? activeFormData.values
          : {};
      const formFamily = isSupportForm ? "support" : "sales";
      const formFieldsByKey = formId
        ? await loadFormFieldMetaByKey(formId, { family: formFamily }).catch(() => ({}))
        : {};
      const formTargetContext = {
        values: formFieldValues,
        fieldsByKey: formFieldsByKey,
      };
      const formTargetsConfig = formId
        ? await loadFormTicketTargetsConfig(formId, { family: formFamily })
        : {
            version: 2,
            rules: [],
          };
      const matchingRules = formId ? resolveMatchingRules(formTargetsConfig, formFieldValues) : [];
      const ticketRules =
        matchingRules.length > 0
          ? matchingRules
          : formId
            ? [
                {
                  id: "fallback",
                  label: "Ticket principal",
                  enabled: true,
                  always: true,
                  conditions: [],
                  targets: normalizeTicketTargets({}),
                },
              ]
            : [
                {
                  id: "default",
                  label: "Ticket principal",
                  enabled: true,
                  always: true,
                  conditions: [],
                  targets: normalizeTicketTargets({}),
                },
              ];
      const createdBy = req.user?.id || null;
      const resolvedClientId = await resolveClientIdForTicket({
        clientId,
        requesterContactId,
      });
      const normalizedContactSlots = normalizeContactSlots(contactSlots);
      const normalizedEquipmentInfo = normalizeEquipmentInfo(equipmentInfo);
      const majorIncidentValue = type === "incident" && Boolean(isMajorIncident);
      const resolvedSalesType = salesFormData
        ? resolveSalesTicketType(type, category, salesFormData?.kind)
        : null;
      const resolvedTicketType =
        resolvedSalesType ||
        (isSupportForm ? String(supportFormData?.kind || type || "incident").trim() : null) ||
        String(type || "incident").trim() ||
        "incident";
      const clientContrat = resolvedClientId ? await loadClientContrat(resolvedClientId) : null;
      /** Type and category a ticket gets from a form rule (or from the request without one). */
      const resolveRuleTicketKind = (ruleTargets) => {
        const ticketCategory = ruleTargets.categorySlug || String(category || "").trim();
        const ticketType =
          resolvedSalesType ||
          (isSupportForm
            ? String(ruleTargets.type || supportFormData?.kind || resolvedTicketType).trim()
            : null) ||
          resolveSalesTicketType(resolvedTicketType, ticketCategory, salesFormData?.kind) ||
          resolvedTicketType;
        return { ticketType, ticketCategory };
      };
      // Community: no Services & installations ticket, whatever builds it (type, category,
      // support form kind or form rule targets).
      if (isCommunity()) {
        for (const rule of ticketRules) {
          const kind = resolveRuleTicketKind(rule?.targets || normalizeTicketTargets({}));
          if (isSalesTicketRow({ type: kind.ticketType, category: kind.ticketCategory })) {
            return sendProSalesTicketError(res);
          }
        }
      }
      const insertTicket = async (dbClient, rule = null) => {
        const executor = dbClient || pool;
        const ruleTargets = rule?.targets || normalizeTicketTargets({});
        const mergedCreate = mergeCreateOptionsFromTargets(ruleTargets, {
          priority,
          status,
        });
        const normalizedStatus = normalizeIncomingStatus(mergedCreate.status);
        const resolvedPriority = majorIncidentValue ? "urgent" : mergedCreate.priority;
        const ticketCreatedAt = createdAtDate || new Date();
        const slaInfo =
          hasSlaInfo && !isCommunity()
            ? await buildSlaInfoForTicket({
                clientContrat,
                priority: resolvedPriority,
                createdAt: ticketCreatedAt,
              })
            : {
                enabled: false,
              };
        let resolvedAssignedUserId = assignedUserId || null;
        if (!resolvedAssignedUserId && formId) {
          const targetAssigneeIds = await resolveAssigneeUserIds(ruleTargets, formTargetContext);
          if (targetAssigneeIds.length > 0) resolvedAssignedUserId = targetAssigneeIds[0];
        }
        const templateContext = {
          formLabel: activeFormData?.formLabel || activeFormData?.label || "",
          formKind: activeFormData?.kind || "",
          formKey: activeFormData?.formKey || "",
          categorySlug: activeFormData?.categorySlug || String(category || "").trim(),
          clientName: activeFormData?.clientName || "",
          clientNumber: activeFormData?.clientNumber || activeFormData?.clientCode || "",
          contactName: activeFormData?.contactName || "",
          contactEmail: activeFormData?.contactEmail || "",
          purchaseOrder: activeFormData?.purchaseOrder || "",
          commercial: activeFormData?.commercialLabel || "",
          projectManager: activeFormData?.projectManagerLabel || "",
          ruleLabel: rule?.label || "",
          values: formFieldValues,
          displayValues:
            activeFormData?.displayValues && typeof activeFormData.displayValues === "object"
              ? activeFormData.displayValues
              : {},
          fieldLabels:
            activeFormData?.fieldLabels && typeof activeFormData.fieldLabels === "object"
              ? activeFormData.fieldLabels
              : {},
          fieldsByKey: formFieldsByKey,
        };
        const ticketTitle = rule
          ? buildTicketTitle(String(title).trim(), rule, templateContext)
          : String(title).trim();
        const ticketDescription = rule
          ? buildTicketDescription(String(description || ""), rule, templateContext)
          : String(description || "");
        const { ticketType, ticketCategory } = resolveRuleTicketKind(ruleTargets);
        const ticketSalesFormData =
          salesFormData && typeof salesFormData === "object"
            ? {
                ...salesFormData,
                kind: salesFormData.kind || ticketType,
                targetRuleId: rule?.id || null,
                targetRuleLabel: rule?.label || null,
              }
            : null;
        const ticketSupportFormData =
          supportFormData && typeof supportFormData === "object"
            ? {
                ...supportFormData,
                kind: supportFormData.kind || ticketType,
                targetRuleId: rule?.id || null,
                targetRuleLabel: rule?.label || null,
              }
            : null;
        const columns = [
          "title",
          "description",
          "status",
          "priority",
          "type",
          "category",
          "channel",
          "client_id",
        ];
        const values = [
          ticketTitle,
          ticketDescription,
          normalizedStatus,
          resolvedPriority,
          ticketType,
          ticketCategory,
          channel,
          resolvedClientId,
        ];
        if (hasRequesterContact) {
          columns.push("requester_contact_id");
          values.push(requesterContactId || null);
        }
        columns.push("requester_user_id", "assigned_user_id", "created_by");
        values.push(requesterUserId || null, resolvedAssignedUserId || null, createdBy);
        if (hasMajorIncident) {
          columns.push("is_major_incident");
          values.push(majorIncidentValue);
        }
        if (hasContactSlots) {
          columns.push("contact_slots");
          values.push(JSON.stringify(normalizedContactSlots));
        }
        if (hasEquipmentInfo) {
          columns.push("equipment_info");
          values.push(JSON.stringify(normalizedEquipmentInfo));
        }
        if (hasSlaInfo) {
          columns.push("sla_info");
          values.push(JSON.stringify(slaInfo));
        }
        if (hasSalesFormData && ticketSalesFormData) {
          columns.push("sales_form_data");
          values.push(JSON.stringify(ticketSalesFormData));
        }
        if (hasSupportFormData && ticketSupportFormData) {
          columns.push("support_form_data");
          values.push(JSON.stringify(ticketSupportFormData));
        }
        if (hasSiteId) {
          columns.push("site_id");
          values.push(resolvedSiteId);
        }
        const createStatus = String(normalizedStatus || "").toLowerCase();
        if (createStatus === "resolved" || createStatus === "closed") {
          columns.push("resolved_at");
          values.push(resolvedAtDate || ticketCreatedAt);
        }
        if (createStatus === "closed") {
          columns.push("closed_at");
          values.push(closedAtDate || resolvedAtDate || ticketCreatedAt);
        }
        columns.push("created_at", "updated_at");
        values.push(ticketCreatedAt, ticketCreatedAt);
        const placeholders = values.map((_, idx) => `$${idx + 1}`);
        const result = await executor.query(
          `INSERT INTO v_b_tickets (${columns.join(", ")})
           VALUES (${placeholders.join(", ")})
           RETURNING *`,
          values,
        );
        const createdTicket = result.rows[0];
        const historyNote =
          ticketRules.length > 1 && rule?.label ? String(rule.label).trim() || null : null;
        await executor.query(
          `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
           VALUES ($1, NULL, $2, $3, $4, $5)`,
          [createdTicket.id, normalizedStatus, createdBy, historyNote, ticketCreatedAt],
        );
        if (formId) {
          const appliedTargets = await applyFormTicketTargets(
            createdTicket.id,
            ruleTargets,
            formTargetContext,
          );
          if (
            Array.isArray(appliedTargets?.assigneeTeamIds) &&
            appliedTargets.assigneeTeamIds.length > 0
          ) {
            const teamMemberIds = await listTeamMemberUserIds(appliedTargets.assigneeTeamIds);
            if (teamMemberIds.length > 0) {
              await notifyTicketAssignedUsers({
                ticketId: createdTicket.id,
                userIds: teamMemberIds,
                assignedByUserId: createdBy,
                extraContext: {
                  agent: req.user,
                },
              }).catch(() => {});
            }
          }
          const refreshed = await executor.query(`SELECT * FROM v_b_tickets WHERE id = $1`, [
            createdTicket.id,
          ]);
          return refreshed.rows[0] || createdTicket;
        }
        return createdTicket;
      };
      const createdTickets = [];
      for (const rule of ticketRules) {
        const created = await insertTicket(null, rule);
        createdTickets.push(created);
        if (explicitAssigneeUserIds.length > 0) {
          const hasAssignees = await hasTicketAssigneesTable();
          if (hasAssignees) {
            for (const userId of explicitAssigneeUserIds) {
              await pool.query(
                `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at)
               VALUES ($1, $2, NOW())
               ON CONFLICT (ticket_id, user_id) DO NOTHING`,
                [created.id, userId],
              );
            }
          }
          if (!created.assigned_user_id) {
            await pool.query(
              `UPDATE v_b_tickets SET assigned_user_id = $1, updated_at = NOW() WHERE id = $2`,
              [explicitAssigneeUserIds[0], created.id],
            );
            created.assigned_user_id = explicitAssigneeUserIds[0];
          }
        }
        if (explicitAssigneeTeamIds.length > 0) {
          const hasAssigneeTeams = await hasTicketAssigneeTeamsTable();
          if (hasAssigneeTeams) {
            for (const teamId of explicitAssigneeTeamIds) {
              await pool.query(
                `INSERT INTO v_b_ticket_assignee_teams (ticket_id, team_id, created_at)
               VALUES ($1, $2, NOW())
               ON CONFLICT (ticket_id, team_id) DO NOTHING`,
                [created.id, teamId],
              );
            }
            const teamMemberIds = await listTeamMemberUserIds(explicitAssigneeTeamIds);
            if (teamMemberIds.length > 0) {
              await notifyTicketAssignedUsers({
                ticketId: created.id,
                userIds: teamMemberIds,
                assignedByUserId: req.user?.id || null,
                extraContext: {
                  agent: req.user,
                },
              }).catch(() => {});
            }
          }
        }
        if (explicitWatcherUserIds.length > 0) {
          for (const userId of explicitWatcherUserIds) {
            await pool.query(
              `INSERT INTO v_b_ticket_watchers (ticket_id, user_id, created_at)
             VALUES ($1, $2, NOW())
             ON CONFLICT (ticket_id, user_id) DO NOTHING`,
              [created.id, userId],
            );
          }
        }
        await dispatchNotificationEvent({
          source: "tickets",
          element: "created",
          enterpriseId: String(created?.client_id || ""),
          user: req.user,
          context: {
            ticket: created,
            entreprise: {
              id: String(created?.client_id || ""),
            },
          },
        }).catch(() => {});
        await notifyInAppTicketCreated({
          ticketId: created.id,
          createdByUserId: req.user?.id || null,
        }).catch(() => {});
        await notifyTicketCreatedAck(created.id, {
          user: req.user,
        }).catch(() => {});
        await notifyTicketCreatedAgents(created.id, {
          user: req.user,
        }).catch(() => {});
        if (explicitAssigneeUserIds.length > 0) {
          await notifyTicketAssignedUsers({
            ticketId: created.id,
            userIds: explicitAssigneeUserIds,
            assignedByUserId: req.user?.id || null,
            extraContext: {
              agent: req.user,
            },
          }).catch(() => {});
        }
        if (hasFullResolution) {
          const imported = await applyImportedTicketResolution({
            ticketId: created.id,
            userId: createdBy,
            reason: resolutionReasonText,
            interventionType: interventionTypeText,
            actionType: actionTypeText,
            resolvedAt: resolvedAtDate || createdAtDate || null,
            closedAt: closedAtDate || resolvedAtDate || createdAtDate || null,
            finalStatus: String(status || "").toLowerCase() === "resolved" ? "resolved" : "closed",
          });
          if (imported) {
            createdTickets[createdTickets.length - 1] = imported;
          }
        }
      }
      const primaryTicket = createdTickets[0];
      if (createdTickets.length === 1) {
        return res.status(201).json(enrichTicketWithSla(primaryTicket));
      }
      const enrichedTickets = createdTickets.map((ticket) => enrichTicketWithSla(ticket));
      return res.status(201).json({
        multiple: true,
        count: enrichedTickets.length,
        tickets: enrichedTickets,
        ...enrichedTickets[0],
      });
    } catch (err) {
      console.error("Error creating du ticket:", err);
      res.status(500).json({
        error: "Error creating ticket",
      });
    }
  },
);
/**
 * Community: a bulk action never reaches a Services & installations ticket (Veritas Pro) and never
 * turns a support ticket into one. Returns the result row to report, or null to go on.
 */
async function communityBulkSalesBlock(ticketId, updates) {
  if (!isCommunity()) return null;
  const { rows } = await pool.query("SELECT type, category FROM v_b_tickets WHERE id = $1", [
    ticketId,
  ]);
  const row = rows[0];
  if (!row) return null;
  const nextType = Object.prototype.hasOwnProperty.call(updates || {}, "type")
    ? updates.type
    : row.type;
  if (isSalesTicketRow(row) || isSalesTicketRow({ type: nextType, category: row.category })) {
    return {
      ticketId,
      success: false,
      code: "PRO_FEATURE_REQUIRED",
      error: "Service and installation ticketing is reserved for Veritas Pro",
    };
  }
  return null;
}
async function applyBulkTicketFieldUpdates(ticketId, updates, req, helpers) {
  const { hasRequesterContact } = helpers;
  const existing = await pool.query("SELECT * FROM v_b_tickets WHERE id = $1", [ticketId]);
  if (!existing.rows.length) {
    return {
      ticketId,
      success: false,
      error: "Ticket not found",
    };
  }
  const oldTicket = existing.rows[0];
  const map = [
    ["status", "status", (v) => normalizeIncomingStatus(v)],
    ["priority", "priority", (v) => v],
    ["type", "type", (v) => v],
    ["requesterUserId", "requester_user_id", (v) => v || null],
    ["assignedUserId", "assigned_user_id", (v) => v || null],
  ];
  if (hasRequesterContact) {
    map.splice(3, 0, ["requesterContactId", "requester_contact_id", (v) => v || null]);
  }
  const updatesList = [];
  const values = [];
  let p = 1;
  for (const [bodyKey, dbKey, transform] of map) {
    if (Object.prototype.hasOwnProperty.call(updates, bodyKey)) {
      updatesList.push(`${dbKey} = $${p++}`);
      values.push(transform(updates[bodyKey]));
    }
  }
  if (updatesList.length === 0) {
    return {
      ticketId,
      success: true,
      skipped: true,
    };
  }
  const newStatus = Object.prototype.hasOwnProperty.call(updates, "status")
    ? normalizeIncomingStatus(updates.status)
    : oldTicket.status;
  if (newStatus === "resolved") updatesList.push("resolved_at = COALESCE(resolved_at, NOW())");
  if (newStatus === "closed") updatesList.push("closed_at = COALESCE(closed_at, NOW())");
  updatesList.push("updated_at = NOW()");
  values.push(ticketId);
  const result = await pool.query(
    `UPDATE v_b_tickets SET ${updatesList.join(", ")} WHERE id = $${p} RETURNING *`,
    values,
  );
  if (oldTicket.status !== result.rows[0].status) {
    await pool.query(
      `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [ticketId, oldTicket.status, result.rows[0].status, req.user?.id || null, null],
    );
    if (await hasTicketColumn("sla_info")) {
      await maybeRecordTakeoverSla(ticketId, oldTicket.status, result.rows[0].status);
    }
  }
  await logTicketFieldChanges({
    ticketId,
    oldTicket,
    newTicket: result.rows[0],
    actorUserId: req.user?.id || null,
  }).catch(() => {});
  await dispatchNotificationEvent({
    source: "tickets",
    element: result.rows[0]?.status === "resolved" ? "resolved" : "updated",
    enterpriseId: String(result.rows[0]?.client_id || ""),
    user: req.user,
    context: {
      ticket: result.rows[0],
      oldTicket,
      entreprise: {
        id: String(result.rows[0]?.client_id || ""),
      },
    },
  }).catch(() => {});
  await notifyInAppTicketStatusChanged({
    ticketId,
    newStatus: result.rows[0]?.status,
    changedByUserId: req.user?.id || null,
  }).catch(() => {});
  await notifyTicketChangeEmails({
    ticketId,
    newStatus: result.rows[0]?.status,
    changedByUserId: req.user?.id || null,
    extraContext: {
      changedFields: Object.keys(updates || {}).join(", "),
      agent: req.user,
    },
  }).catch(() => {});
  return {
    ticketId,
    success: true,
  };
}
async function applyBulkAssignees(ticketId, assigneesPayload, helpers, assignedByUserId = null) {
  const { hasAssignees } = helpers;
  if (!assigneesPayload || !hasAssignees)
    return {
      ticketId,
      success: true,
      skipped: true,
    };
  const mode = String(assigneesPayload.mode || "replace").toLowerCase();
  const userIds = Array.isArray(assigneesPayload.userIds)
    ? assigneesPayload.userIds.map((id) => String(id)).filter(Boolean)
    : [];
  const usersToNotify = mode === "remove" ? [] : userIds;
  if (mode === "remove") {
    if (userIds.length === 0)
      return {
        ticketId,
        success: true,
        skipped: true,
      };
    await pool.query(
      `DELETE FROM v_b_ticket_assignees
       WHERE ticket_id = $1 AND user_id = ANY($2::uuid[])`,
      [ticketId, userIds],
    );
    for (const userId of userIds) {
      await logTicketActivity({
        ticketId,
        action: "assignee_removed",
        field: "assignee",
        oldValue: userId,
        actorUserId: assignedByUserId,
      }).catch(() => {});
    }
  } else if (mode === "replace") {
    await pool.query("DELETE FROM v_b_ticket_assignees WHERE ticket_id = $1", [ticketId]);
    for (const userId of userIds) {
      await pool.query(
        `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING`,
        [ticketId, userId],
      );
      await logTicketActivity({
        ticketId,
        action: "assignee_added",
        field: "assignee",
        newValue: userId,
        actorUserId: assignedByUserId,
      }).catch(() => {});
    }
  } else {
    for (const userId of userIds) {
      const inserted = await pool.query(
        `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING
         RETURNING user_id`,
        [ticketId, userId],
      );
      if (inserted.rows.length > 0) {
        await logTicketActivity({
          ticketId,
          action: "assignee_added",
          field: "assignee",
          newValue: userId,
          actorUserId: assignedByUserId,
        }).catch(() => {});
      }
    }
  }
  const nextAssigneeResult = await pool.query(
    `SELECT user_id
     FROM v_b_ticket_assignees
     WHERE ticket_id = $1
     ORDER BY created_at ASC
     LIMIT 1`,
    [ticketId],
  );
  const nextAssignedUserId =
    nextAssigneeResult.rows.length > 0 ? nextAssigneeResult.rows[0].user_id : null;
  await pool.query(
    `UPDATE v_b_tickets SET assigned_user_id = $1, updated_at = NOW() WHERE id = $2`,
    [nextAssignedUserId, ticketId],
  );
  for (const userId of usersToNotify) {
    await notifyInAppTicketAssigned({
      ticketId,
      assignedUserId: userId,
      assignedByUserId,
    }).catch(() => {});
  }
  if (usersToNotify.length > 0) {
    await notifyTicketAssignedUsers({
      ticketId,
      userIds: usersToNotify,
      assignedByUserId,
      extraContext: {},
    }).catch(() => {});
  }
  return {
    ticketId,
    success: true,
  };
}
async function applyBulkWatchers(ticketId, watchersPayload, actorUserId = null) {
  if (!watchersPayload)
    return {
      ticketId,
      success: true,
      skipped: true,
    };
  const mode = String(watchersPayload.mode || "add").toLowerCase();
  const userIds = Array.isArray(watchersPayload.userIds)
    ? watchersPayload.userIds.map((id) => String(id)).filter(Boolean)
    : [];
  if (mode === "remove") {
    if (userIds.length === 0)
      return {
        ticketId,
        success: true,
        skipped: true,
      };
    await pool.query(
      `DELETE FROM v_b_ticket_watchers
       WHERE ticket_id = $1 AND user_id = ANY($2::uuid[])`,
      [ticketId, userIds],
    );
    for (const userId of userIds) {
      await logTicketActivity({
        ticketId,
        action: "watcher_removed",
        field: "watcher",
        oldValue: userId,
        actorUserId,
      }).catch(() => {});
    }
  } else if (mode === "replace") {
    await pool.query("DELETE FROM v_b_ticket_watchers WHERE ticket_id = $1", [ticketId]);
    for (const userId of userIds) {
      await pool.query(
        `INSERT INTO v_b_ticket_watchers (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING`,
        [ticketId, userId],
      );
      await logTicketActivity({
        ticketId,
        action: "watcher_added",
        field: "watcher",
        newValue: userId,
        actorUserId,
      }).catch(() => {});
    }
  } else {
    for (const userId of userIds) {
      const inserted = await pool.query(
        `INSERT INTO v_b_ticket_watchers (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING
         RETURNING user_id`,
        [ticketId, userId],
      );
      if (inserted.rows.length > 0) {
        await logTicketActivity({
          ticketId,
          action: "watcher_added",
          field: "watcher",
          newValue: userId,
          actorUserId,
        }).catch(() => {});
      }
    }
  }
  await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [ticketId]);
  return {
    ticketId,
    success: true,
  };
}
async function applyBulkTicketDelete(ticketId, actorUserId = null) {
  try {
    await softDeleteTicketById(ticketId);
    await logTicketActivity({
      ticketId,
      action: "deleted",
      actorUserId,
    }).catch(() => {});
    return {
      ticketId,
      success: true,
    };
  } catch (err) {
    return {
      ticketId,
      success: false,
      error: err?.message || "Error moving to trash",
    };
  }
}
async function applyBulkTicketRestore(ticketId, actorUserId = null) {
  const hasDeletedAt = await hasTicketColumn("deleted_at");
  const hasIsDeleted = await hasTicketColumn("is_deleted");
  if (!hasDeletedAt && !hasIsDeleted) {
    return {
      ticketId,
      success: false,
      error: "Tickand trash is not enabled",
    };
  }
  const assignments = [];
  if (hasDeletedAt) assignments.push("deleted_at = NULL");
  if (hasIsDeleted) assignments.push("is_deleted = FALSE");
  assignments.push("updated_at = NOW()");
  const result = await pool.query(
    `UPDATE v_b_tickets SET ${assignments.join(", ")} WHERE id = $1 RETURNING id`,
    [ticketId],
  );
  if (!result.rows.length) {
    return {
      ticketId,
      success: false,
      error: "Ticket not found",
    };
  }
  await logTicketActivity({
    ticketId,
    action: "restored",
    actorUserId,
  }).catch(() => {});
  return {
    ticketId,
    success: true,
  };
}
async function applyBulkTicketPurge(ticketId) {
  const result = await pool.query("DELETE FROM v_b_tickets WHERE id = $1 RETURNING id", [ticketId]);
  if (!result.rows.length) {
    return {
      ticketId,
      success: false,
      error: "Ticket not found",
    };
  }
  return {
    ticketId,
    success: true,
  };
}
router.post(
  "/bulk",
  verifyJWT,
  requireAnyPermission("tickets.edit", "tickets.delete", "tickets.manage"),
  [
    body("ticketIds").isArray({
      min: 1,
      max: 100,
    }),
    body("ticketIds.*").isUUID(),
    body("action").isIn(["update", "delete", "restore", "purge"]),
    body("updates").optional().isObject(),
    body("updates.status").optional().isIn(STATUS_VALUES),
    body("updates.priority").optional().isIn(PRIORITY_VALUES),
    body("updates.type").optional().isString(),
    body("updates.requesterContactId").optional({
      nullable: true,
    }),
    body("updates.requesterUserId").optional({
      nullable: true,
    }),
    body("assignees").optional().isObject(),
    body("assignees.mode").optional().isIn(["add", "replace", "remove"]),
    body("assignees.userIds").optional().isArray(),
    body("assignees.userIds.*").optional().isUUID(),
    body("watchers").optional().isObject(),
    body("watchers.mode").optional().isIn(["add", "replace", "remove"]),
    body("watchers.userIds").optional().isArray(),
    body("watchers.userIds.*").optional().isUUID(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { ticketIds, action, updates = {}, assignees, watchers } = req.body;
      if (action === "delete" && !isAdminUser(req)) {
        return res.status(403).json({
          error: "Only administrators can bulk-delete tickets",
        });
      }
      if (action === "purge" && !isAdminUser(req)) {
        return res.status(403).json({
          error: "Only administrators can permanently delete tickets",
        });
      }
      if (action === "update") {
        const hasAnyUpdate =
          Object.keys(updates).length > 0 ||
          (assignees && Array.isArray(assignees.userIds) && assignees.userIds.length > 0) ||
          (watchers && Array.isArray(watchers.userIds) && watchers.userIds.length > 0) ||
          assignees?.mode === "replace" ||
          watchers?.mode === "replace";
        if (!hasAnyUpdate) {
          return res.status(400).json({
            error: "No changes to apply",
          });
        }
      }
      const hasRequesterContact = await hasRequesterContactColumn();
      const hasAssignees = await hasTicketAssigneesTable();
      const helpers = {
        hasRequesterContact,
        hasAssignees,
      };
      const results = [];
      for (const ticketId of ticketIds) {
        try {
          const salesBlock = await communityBulkSalesBlock(
            ticketId,
            action === "update" ? updates : null,
          );
          if (salesBlock) {
            results.push(salesBlock);
            continue;
          }
          if (action === "delete") {
            results.push(await applyBulkTicketDelete(ticketId, req.user?.id || null));
            continue;
          }
          if (action === "restore") {
            results.push(await applyBulkTicketRestore(ticketId, req.user?.id || null));
            continue;
          }
          if (action === "purge") {
            results.push(await applyBulkTicketPurge(ticketId));
            continue;
          }
          if (Object.keys(updates).length > 0) {
            const fieldResult = await applyBulkTicketFieldUpdates(ticketId, updates, req, helpers);
            if (!fieldResult.success) {
              results.push(fieldResult);
              continue;
            }
          }
          if (assignees) {
            const assigneeResult = await applyBulkAssignees(
              ticketId,
              assignees,
              helpers,
              req.user?.id || null,
            );
            if (!assigneeResult.success) {
              results.push(assigneeResult);
              continue;
            }
          }
          if (watchers) {
            const watcherResult = await applyBulkWatchers(ticketId, watchers, req.user?.id || null);
            if (!watcherResult.success) {
              results.push(watcherResult);
              continue;
            }
          }
          results.push({
            ticketId,
            success: true,
          });
        } catch (ticketErr) {
          results.push({
            ticketId,
            success: false,
            error: ticketErr?.message || "Error during processing ticket",
          });
        }
      }
      const successCount = results.filter((row) => row.success).length;
      const failureCount = results.length - successCount;
      return res.json({
        success: failureCount === 0,
        successCount,
        failureCount,
        results,
      });
    } catch (err) {
      console.error("Error bulk tickand action:", err);
      return res.status(500).json({
        error: "Error during bulk ticket action",
      });
    }
  },
);
router.get("/categories", verifyJWT, async (_req, res) => {
  try {
    const result =
      await pool.query(`SELECT id, section, name, description, enabled, created_at, updated_at
       FROM v_b_ticket_categories
       ORDER BY section ASC, name ASC`);
    return res.json(result.rows || []);
  } catch (err) {
    console.error("Error loading ITIL categories:", err);
    return res.status(500).json({
      error: "Error during loading ITIL categories",
    });
  }
});
router.get(
  "/tags",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [
    query("search").optional().isString(),
    query("limit").optional().isInt({
      min: 1,
      max: 200,
    }),
  ],
  async (req, res) => {
    try {
      const search = String(req.query?.search || "")
        .trim()
        .toLowerCase();
      const limitRaw = Number.parseInt(String(req.query?.limit || "80"), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, limitRaw)) : 80;
      const params = [];
      let whereSql = "";
      if (search) {
        params.push(`%${search}%`);
        whereSql = `WHERE lower(label) LIKE $${params.length}`;
      }
      params.push(limit);
      const result = await pool.query(
        `SELECT id, label, color, created_at
       FROM v_b_ticket_tags
       ${whereSql}
       ORDER BY label ASC
       LIMIT $${params.length}`,
        params,
      );
      return res.json(Array.isArray(result.rows) ? result.rows : []);
    } catch (err) {
      if (err?.code === "42P01") {
        return res.json([]);
      }
      console.error("Error loading ticket tags catalog:", err);
      return res.status(500).json({
        error: "Error loading ticket tags",
      });
    }
  },
);
router.post(
  "/categories",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [
    body("name").isString().notEmpty(),
    body("section").optional().isString(),
    body("description").optional().isString(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const name = String(req.body?.name || "").trim();
      const section = String(req.body?.section || "Uncategorized").trim() || "Uncategorized";
      const description = String(req.body?.description || "").trim();
      const enabled = req.body?.enabled !== false;
      const id = `itil-cat-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const result = await pool.query(
        `INSERT INTO v_b_ticket_categories (id, section, name, description, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         RETURNING id, section, name, description, enabled, created_at, updated_at`,
        [id, section, name, description, enabled],
      );
      return res.status(201).json(result.rows?.[0] || null);
    } catch (err) {
      console.error("Failed to create ITIL category:", err);
      return res.status(500).json({
        error: "Error creating ITIL category",
      });
    }
  },
);
router.put(
  "/categories/:categoryId",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [
    param("categoryId").isString().notEmpty(),
    body("name").optional().isString(),
    body("section").optional().isString(),
    body("description").optional().isString(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const categoryId = String(req.params?.categoryId || "").trim();
      const updates = [];
      const values = [];
      let idx = 1;
      if (Object.prototype.hasOwnProperty.call(req.body, "name")) {
        updates.push(`name = $${idx++}`);
        values.push(String(req.body?.name || "").trim());
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "section")) {
        updates.push(`section = $${idx++}`);
        values.push(String(req.body?.section || "Uncategorized").trim() || "Uncategorized");
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "description")) {
        updates.push(`description = $${idx++}`);
        values.push(String(req.body?.description || "").trim());
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "enabled")) {
        updates.push(`enabled = $${idx++}`);
        values.push(req.body?.enabled !== false);
      }
      if (updates.length === 0) {
        return res.status(400).json({
          error: "No fields to update",
        });
      }
      updates.push("updated_at = NOW()");
      values.push(categoryId);
      const result = await pool.query(
        `UPDATE v_b_ticket_categories
         SET ${updates.join(", ")}
         WHERE id = $${idx}
         RETURNING id, section, name, description, enabled, created_at, updated_at`,
        values,
      );
      if (!result.rows.length) {
        return res.status(404).json({
          error: "ITIL category not found",
        });
      }
      return res.json(result.rows[0]);
    } catch (err) {
      console.error("Failed to update ITIL category:", err);
      return res.status(500).json({
        error: "Error updating ITIL category",
      });
    }
  },
);
router.delete(
  "/categories/:categoryId",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [param("categoryId").isString().notEmpty()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const categoryId = String(req.params?.categoryId || "").trim();
      const result = await pool.query(`DELETE FROM v_b_ticket_categories WHERE id = $1`, [
        categoryId,
      ]);
      if (result.rowCount === 0) {
        return res.status(404).json({
          error: "ITIL category not found",
        });
      }
      return res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete ITIL category:", err);
      return res.status(500).json({
        error: "Error deleting ITIL category",
      });
    }
  },
);
router.get("/category-sections", verifyJWT, async (_req, res) => {
  try {
    const result = await pool.query(`SELECT id, name, description, enabled, created_at, updated_at
       FROM v_b_ticket_category_sections
       ORDER BY name ASC`);
    return res.json(result.rows || []);
  } catch (err) {
    console.error("Error loading des sections ITIL:", err);
    return res.status(500).json({
      error: "Error during loading sections ITIL",
    });
  }
});
router.post(
  "/category-sections",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [
    body("name").isString().notEmpty(),
    body("description").optional().isString(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const id = `itil-sec-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const name = String(req.body?.name || "").trim();
      const description = String(req.body?.description || "").trim();
      const enabled = req.body?.enabled !== false;
      const result = await pool.query(
        `INSERT INTO v_b_ticket_category_sections (id, name, description, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         RETURNING id, name, description, enabled, created_at, updated_at`,
        [id, name, description, enabled],
      );
      return res.status(201).json(result.rows?.[0] || null);
    } catch (err) {
      console.error("Failed to create section ITIL:", err);
      return res.status(500).json({
        error: "Error creating ITIL section",
      });
    }
  },
);
router.put(
  "/category-sections/:sectionId",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [
    param("sectionId").isString().notEmpty(),
    body("name").optional().isString(),
    body("description").optional().isString(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const sectionId = String(req.params?.sectionId || "").trim();
      const existing = await pool.query(
        `SELECT id, name FROM v_b_ticket_category_sections WHERE id = $1`,
        [sectionId],
      );
      if (!existing.rows.length) {
        return res.status(404).json({
          error: "ITIL section not found",
        });
      }
      const oldName = String(existing.rows[0]?.name || "").trim();
      const updates = [];
      const values = [];
      let idx = 1;
      if (Object.prototype.hasOwnProperty.call(req.body, "name")) {
        updates.push(`name = $${idx++}`);
        values.push(String(req.body?.name || "").trim());
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "description")) {
        updates.push(`description = $${idx++}`);
        values.push(String(req.body?.description || "").trim());
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "enabled")) {
        updates.push(`enabled = $${idx++}`);
        values.push(req.body?.enabled !== false);
      }
      if (updates.length === 0) {
        return res.status(400).json({
          error: "No fields to update",
        });
      }
      updates.push("updated_at = NOW()");
      values.push(sectionId);
      const result = await pool.query(
        `UPDATE v_b_ticket_category_sections
         SET ${updates.join(", ")}
         WHERE id = $${idx}
         RETURNING id, name, description, enabled, created_at, updated_at`,
        values,
      );
      const newName = String(result.rows?.[0]?.name || "").trim();
      if (oldName && newName && oldName !== newName) {
        await pool.query(
          `UPDATE v_b_ticket_categories
           SET section = $1
           WHERE section = $2`,
          [newName, oldName],
        );
      }
      return res.json(result.rows[0]);
    } catch (err) {
      console.error("Failed to update section ITIL:", err);
      return res.status(500).json({
        error: "Error updating ITIL section",
      });
    }
  },
);
router.delete(
  "/category-sections/:sectionId",
  verifyJWT,
  requireAnyPermission("admin_panel.tickets"),
  [param("sectionId").isString().notEmpty()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const sectionId = String(req.params?.sectionId || "").trim();
      const existing = await pool.query(
        `SELECT id, name FROM v_b_ticket_category_sections WHERE id = $1`,
        [sectionId],
      );
      if (!existing.rows.length) {
        return res.status(404).json({
          error: "ITIL section not found",
        });
      }
      const sectionName = String(existing.rows[0]?.name || "").trim();
      const linkedCategories = await pool.query(
        `SELECT COUNT(*)::int AS count FROM v_b_ticket_categories WHERE section = $1`,
        [sectionName],
      );
      const linkedCount = Number(linkedCategories.rows?.[0]?.count || 0);
      if (linkedCount > 0) {
        return res.status(409).json({
          error:
            linkedCount === 1
              ? "Unabto delete this section : 1 ITIL category is still linked."
              : `Unabto delete this section : ${linkedCount} ITIL categories are still linked.`,
        });
      }
      await pool.query(`DELETE FROM v_b_ticket_category_sections WHERE id = $1`, [sectionId]);
      return res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete section ITIL:", err);
      return res.status(500).json({
        error: "Error deleting ITIL section",
      });
    }
  },
);
router.get(
  "/solution-catalog",
  verifyJWT,
  [
    query("category").optional().isIn(["intervention", "action"]),
    query("includeInactive").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const items = await listSolutionCatalog({
        category: req.query?.category || "",
        includeInactive:
          req.query?.includeInactive === true || req.query?.includeInactive === "true",
      });
      return res.json(items);
    } catch (err) {
      console.error("GET /tickets/solution-catalog:", err);
      return res.status(500).json({
        error: "Error during loading catalog de solutions",
      });
    }
  },
);
router.post(
  "/solution-catalog",
  verifyJWT,
  [
    body("category").isIn(["intervention", "action"]),
    body("label").isString().notEmpty(),
    body("intervention")
      .optional({
        nullable: true,
      })
      .isString(),
    body("displayOrder").optional().isInt({
      min: 0,
    }),
    body("isActive").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    if (!isAdminUser(req)) {
      return res.status(403).json({
        error: "Only administrators can manage the solution catalog.",
      });
    }
    try {
      const entry = await createSolutionCatalogEntry({
        category: req.body.category,
        label: req.body.label,
        intervention: req.body.intervention,
        displayOrder: req.body.displayOrder,
        isActive: req.body.isActive,
      });
      return res.status(201).json(entry);
    } catch (err) {
      if (err?.message === "INVALID_CATEGORY") {
        return res.status(400).json({
          error: "Invalid category (intervention or action).",
        });
      }
      if (err?.message === "LABEL_REQUIRED") {
        return res.status(400).json({
          error: "Label is required.",
        });
      }
      if (err?.message === "INTERVENTION_REQUIRED") {
        return res.status(400).json({
          error: "An intervention type is required for action types.",
        });
      }
      if (err?.message === "INTERVENTION_NOT_FOUND") {
        return res.status(400).json({
          error: "The selected intervention type does not exist.",
        });
      }
      if (String(err?.code || "") === "23505") {
        return res.status(409).json({
          error: "This label already exists for this category.",
        });
      }
      console.error("POST /tickets/solution-catalog:", err);
      return res.status(500).json({
        error: "Error creating catalog entry",
      });
    }
  },
);
router.put(
  "/solution-catalog/:entryId",
  verifyJWT,
  [
    param("entryId").isUUID(),
    body("label").optional().isString(),
    body("intervention")
      .optional({
        nullable: true,
      })
      .isString(),
    body("displayOrder").optional().isInt({
      min: 0,
    }),
    body("isActive").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    if (!isAdminUser(req)) {
      return res.status(403).json({
        error: "Only administrators can manage the solution catalog.",
      });
    }
    try {
      const patch = {};
      if (Object.prototype.hasOwnProperty.call(req.body, "label")) patch.label = req.body.label;
      if (Object.prototype.hasOwnProperty.call(req.body, "intervention"))
        patch.intervention = req.body.intervention;
      if (Object.prototype.hasOwnProperty.call(req.body, "displayOrder"))
        patch.displayOrder = req.body.displayOrder;
      if (Object.prototype.hasOwnProperty.call(req.body, "isActive"))
        patch.isActive = req.body.isActive;
      const entry = await updateSolutionCatalogEntry(req.params.entryId, patch);
      if (!entry)
        return res.status(404).json({
          error: "Catalog entry not found",
        });
      return res.json(entry);
    } catch (err) {
      if (err?.message === "LABEL_REQUIRED") {
        return res.status(400).json({
          error: "Label is required.",
        });
      }
      if (err?.message === "INTERVENTION_REQUIRED") {
        return res.status(400).json({
          error: "An intervention type is required for action types.",
        });
      }
      if (err?.message === "INTERVENTION_NOT_FOUND") {
        return res.status(400).json({
          error: "The selected intervention type does not exist.",
        });
      }
      if (err?.message === "NO_CHANGES") {
        return res.status(400).json({
          error: "No fields to update",
        });
      }
      if (String(err?.code || "") === "23505") {
        return res.status(409).json({
          error: "This label already exists for this category.",
        });
      }
      console.error("PUT /tickets/solution-catalog/:entryId:", err);
      return res.status(500).json({
        error: "Error updating catalog entry",
      });
    }
  },
);
router.delete(
  "/solution-catalog/:entryId",
  verifyJWT,
  [param("entryId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    if (!isAdminUser(req)) {
      return res.status(403).json({
        error: "Only administrators can manage the solution catalog.",
      });
    }
    try {
      const deleted = await deleteSolutionCatalogEntry(req.params.entryId);
      if (!deleted)
        return res.status(404).json({
          error: "Catalog entry not found",
        });
      return res.json({
        success: true,
      });
    } catch (err) {
      if (err?.message === "INTERVENTION_HAS_ACTIONS") {
        const linkedCount = Number(err.linkedCount || 0);
        return res.status(409).json({
          error:
            linkedCount === 1
              ? "Unable to delete this intervention type: 1 action type is still linked."
              : `Unable to delete this intervention type: ${linkedCount} action types are still linked.`,
          linkedCount,
        });
      }
      console.error("DELETE /tickets/solution-catalog/:entryId:", err);
      return res.status(500).json({
        error: "Error deleting catalog entry",
      });
    }
  },
);
router.get(
  "/trash",
  verifyJWT,
  requirePermission("tickets.view"),
  [
    query("limit").optional().isInt({
      min: 1,
      max: 200,
    }),
    query("offset").optional().isInt({
      min: 0,
    }),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasRequesterContact = await hasRequesterContactColumn();
      const hasDeletedAt = await hasTicketColumn("deleted_at");
      const hasIsDeleted = await hasTicketColumn("is_deleted");
      const hasMajorIncident = await hasTicketColumn("is_major_incident");
      const hasSlaInfo = await hasTicketColumn("sla_info");
      const limitValue = Number(req.query?.limit) || 50;
      const offsetValue = Number(req.query?.offset) || 0;
      const trashWhere = hasDeletedAt
        ? "t.deleted_at IS NOT NULL"
        : hasIsDeleted
          ? "COALESCE(t.is_deleted, FALSE) = TRUE"
          : "1 = 0";
      const communityTrashFilter = isCommunity() ? ` AND ${COMMUNITY_SALES_TICKET_SQL}` : "";
      const result = await pool.query(
        `SELECT
          t.id,
          t.ticket_number,
          t.title,
          t.description,
          t.status,
          t.priority,
          t.type,
          t.category,
          t.channel,
          t.client_id,
          ${hasRequesterContact ? "t.requester_contact_id," : ""}
          t.requester_user_id,
          t.assigned_user_id,
          t.created_at,
          t.updated_at,
          t.resolved_at,
          ${hasSlaInfo ? "t.sla_info," : ""}
          c.contrat AS client_contrat,
          ${FIRST_TAKEOVER_AT_SQL},
          ${hasSlaInfo ? `(SELECT MIN(cm.created_at) FROM v_b_ticket_comments cm WHERE cm.ticket_id = t.id AND COALESCE(cm.is_internal, FALSE) = FALSE) AS first_public_comment_at,` : ""}
          ${hasMajorIncident ? "t.is_major_incident," : ""}
          c.name AS client_name,
          c.name AS client_nom,
          ${TICKET_REQUESTER_EMAIL_SQL} AS requester_email,
          ass_u.email AS assigned_email,
          (SELECT COUNT(*) FROM v_b_ticket_comments cm WHERE cm.ticket_id = t.id) AS comments_count
         FROM v_b_tickets t
         LEFT JOIN v_b_clients c ON c.id = t.client_id
         LEFT JOIN v_b_users req_u ON req_u.id = t.requester_user_id
         LEFT JOIN v_b_users ass_u ON ass_u.id = t.assigned_user_id
         WHERE ${trashWhere}${communityTrashFilter}
         ORDER BY t.updated_at DESC
         LIMIT $1 OFFSET $2`,
        [limitValue, offsetValue],
      );
      return res.json(
        await enrichTicketRowsWithSla(result.rows, {
          hasSlaInfo,
        }),
      );
    } catch (err) {
      console.error("Error fetching corbeille tickets:", err);
      return res.status(500).json({
        error: "Error retrieving ticket trash",
      });
    }
  },
);
router.get("/table-columns", verifyJWT, async (req, res) => {
  try {
    const community = isCommunity();
    const pageScope = normalizeTicketTableColumnsPageScope(req.query?.pageScope);
    const publicColumns = await loadPublicTicketTableColumns(pageScope);
    const privateColumns = await loadPrivateTicketTableColumns(req.user?.id, pageScope);
    const resolved = resolveEffectiveTicketTableColumns({
      publicColumns,
      privateColumns,
      isCommunityEdition: community,
      pageScope,
    });
    res.json(resolved);
  } catch (err) {
    console.error("GET /tickets/table-columns", err);
    res.status(500).json({
      error: "Unable to load table columns",
    });
  }
});
router.put("/table-columns/public", verifyJWT, async (req, res) => {
  try {
    const pageScope = normalizeTicketTableColumnsPageScope(
      req.body?.pageScope ?? req.query?.pageScope,
    );
    const publicViewsKeyByScope = {
      ticket: "tickets.public_views",
      ticket_sales: "sales.public_views",
      enterprises: "clients.public_views",
      contacts: "contacts.public_views",
      prestataires: "prestataires.public_views",
    };
    const publicViewsKey = publicViewsKeyByScope[pageScope] || "tickets.public_views";
    if (!(await userHasAnyPermission(req.user, [publicViewsKey]))) {
      return res.status(403).json({
        error: "You do not have permission to edit the public column view.",
        code: "PERMISSION_DENIED",
      });
    }
    const community = isCommunity();
    const defaults = [...DEFAULT_TICKET_TABLE_COLUMNS_BY_SCOPE[pageScope]];
    const columns = normalizeTicketTableColumns(req.body?.columns, {
      fallback: defaults,
      pageScope,
    }) || [...defaults];
    const saved = await savePublicTicketTableColumns(columns, pageScope);
    const privateColumns = await loadPrivateTicketTableColumns(req.user?.id, pageScope);
    const resolved = resolveEffectiveTicketTableColumns({
      publicColumns: saved,
      privateColumns,
      isCommunityEdition: community,
      pageScope,
    });
    res.json({
      success: true,
      ...resolved,
    });
  } catch (err) {
    console.error("PUT /tickets/table-columns/public", err);
    res.status(500).json({
      error: "Unable to save public columns",
    });
  }
});
router.put("/table-columns/private", verifyJWT, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        error: "Unauthorized",
      });
    }
    const community = isCommunity();
    const pageScope = normalizeTicketTableColumnsPageScope(
      req.body?.pageScope ?? req.query?.pageScope,
    );
    const defaults = [...DEFAULT_TICKET_TABLE_COLUMNS_BY_SCOPE[pageScope]];
    const columns = normalizeTicketTableColumns(req.body?.columns, {
      fallback: defaults,
      pageScope,
    }) || [...defaults];
    await upsertUserSetting(userId, getPrivateTicketTableColumnsSettingKey(pageScope), columns);
    const publicColumns = await loadPublicTicketTableColumns(pageScope);
    const resolved = resolveEffectiveTicketTableColumns({
      publicColumns,
      privateColumns: columns,
      isCommunityEdition: community,
      pageScope,
    });
    res.json({
      success: true,
      ...resolved,
    });
  } catch (err) {
    console.error("PUT /tickets/table-columns/private", err);
    res.status(500).json({
      error: "Unable to save private columns",
    });
  }
});
router.delete("/table-columns/private", verifyJWT, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({
        error: "Unauthorized",
      });
    }
    const community = isCommunity();
    const pageScope = normalizeTicketTableColumnsPageScope(
      req.body?.pageScope ?? req.query?.pageScope,
    );
    await pool.query(
      `DELETE FROM v_b_users_settings
       WHERE user_id = $1 AND setting_key = $2`,
      [userId, getPrivateTicketTableColumnsSettingKey(pageScope)],
    );
    const publicColumns = await loadPublicTicketTableColumns(pageScope);
    const resolved = resolveEffectiveTicketTableColumns({
      publicColumns,
      privateColumns: null,
      isCommunityEdition: community,
      pageScope,
    });
    res.json({
      success: true,
      ...resolved,
    });
  } catch (err) {
    console.error("DELETE /tickets/table-columns/private", err);
    res.status(500).json({
      error: "Unable to reset private columns",
    });
  }
});
router.use("/views", ticketViewsRoutes);
router.use("/sales-forms", requirePro, salesFormsRoutes);
router.use("/support-forms", supportFormsRoutes);
router.use("/sales-categories", requirePro, salesTicketCategoriesRoutes);
router.use("/:id/side-conversations", ticketSideConversationsRoutes);
router.get(
  "/random",
  verifyJWT,
  requirePermission("tickets.random_mode"),
  [query("excludeId").optional().isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasDeletedAt = await hasTicketColumn("deleted_at");
      const hasIsDeleted = await hasTicketColumn("is_deleted");
      const where = ["t.status NOT IN ('resolved', 'closed')"];
      const values = [];
      let i = 1;
      if (hasDeletedAt) {
        where.push("t.deleted_at IS NULL");
      } else if (hasIsDeleted) {
        where.push("COALESCE(t.is_deleted, FALSE) = FALSE");
      }
      const excludeId = String(req.query?.excludeId || "").trim();
      if (excludeId) {
        where.push(`t.id <> $${i++}`);
        values.push(excludeId);
      }
      appendSupportTicketFilters(where);
      appendCommunityTicketFilters(where);
      const result = await pool.query(
        `SELECT
          t.id,
          t.ticket_number,
          t.title,
          t.status,
          t.priority,
          t.type,
          t.updated_at
         FROM v_b_tickets t
         WHERE ${where.join(" AND ")}
         ORDER BY RANDOM()
         LIMIT 1`,
        values,
      );
      if (!result.rows.length) {
        return res.status(404).json({
          error: "No tickand to process",
        });
      }
      res.json(result.rows[0]);
    } catch (err) {
      console.error("Error random ticket:", err);
      res.status(500).json({
        error: "Error selecting a random ticket",
      });
    }
  },
);
router.get(
  "/:id",
  verifyJWT,
  [param("id").isUUID().withMessage("Invalid ID ticket")],
  requireTicketReadAccess,
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticket = await getTicketById(req.params.id);
      if (!ticket)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isCommunity() && isSalesTicketRow(ticket)) {
        return sendProSalesTicketError(res);
      }
      let planningEvent = null;
      // Scheduling is Veritas Pro: no linked event in Community.
      if (!isCommunity()) {
        try {
          const eventResult = await pool.query(
            `SELECT id, title, type, start, "end", assigned_user_id, client_id, description
           FROM v_b_events
           WHERE ticket_id = $1
           ORDER BY start ASC NULLS LAST
           LIMIT 1`,
            [ticket.id],
          );
          planningEvent = eventResult.rows?.[0] || null;
        } catch {
          planningEvent = null;
        }
      }
      const validationRequests = await listTicketValidationRequests(ticket.id).catch(() => []);
      res.json({
        ...ticket,
        planningEvent,
        validationRequests,
      });
    } catch (err) {
      console.error("Error fetching du ticket:", err);
      res.status(500).json({
        error: "Error retrieving ticket",
      });
    }
  },
);
router.post(
  "/:id/validation-requests",
  verifyJWT,
  requireAnyPermission("tickets_detail.request_validation", "sales_detail.request_validation"),
  [
    param("id").isUUID(),
    body("validatorUserId").isUUID(),
    body("message")
      .optional({
        nullable: true,
      })
      .isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticket = await getTicketById(req.params.id);
      if (!ticket)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isCommunity() && isSalesTicketRow(ticket)) {
        return sendProSalesTicketError(res);
      }
      if (isTicketLockedForEdits(ticket)) {
        return res.status(409).json({
          error: "This ticket is closed and can no longer be modified. Reopen it to make changes.",
        });
      }
      const created = await createTicketValidationRequest({
        ticketId: ticket.id,
        ticket,
        requestedByUserId: req.user?.id || null,
        validatorUserId: req.body.validatorUserId,
        message: req.body.message,
      });
      return res.status(201).json(created);
    } catch (err) {
      if (err?.status) {
        return res.status(err.status).json({
          error: err.message,
        });
      }
      console.error("POST /tickets/:id/validation-requests:", err);
      return res.status(500).json({
        error: "Unable to create validation request",
      });
    }
  },
);
router.patch(
  "/:id/validation-requests/:requestId",
  verifyJWT,
  requireAnyPermission("tickets_detail.request_validation", "sales_detail.request_validation"),
  [
    param("id").isUUID(),
    param("requestId").isUUID(),
    body("validatorUserId").isUUID(),
    body("message")
      .optional({
        nullable: true,
      })
      .isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticket = await getTicketById(req.params.id);
      if (!ticket)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isCommunity() && isSalesTicketRow(ticket)) {
        return sendProSalesTicketError(res);
      }
      if (isTicketLockedForEdits(ticket)) {
        return res.status(409).json({
          error: "This ticket is closed and can no longer be modified. Reopen it to make changes.",
        });
      }
      const updated = await updateTicketValidationRequest({
        ticketId: ticket.id,
        validationRequestId: req.params.requestId,
        actorUserId: req.user?.id || null,
        validatorUserId: req.body.validatorUserId,
        message: req.body.message,
        ticket,
      });
      return res.json(updated);
    } catch (err) {
      if (err?.status) {
        return res.status(err.status).json({
          error: err.message,
        });
      }
      console.error("PATCH /tickets/:id/validation-requests/:requestId:", err);
      return res.status(500).json({
        error: "Unable to update validation request",
      });
    }
  },
);
router.post(
  "/:id/validation-requests/:requestId/respond",
  verifyJWT,
  requireAnyPermission("tickets.edit", "tickets.manage", "tickets.view"),
  [
    param("id").isUUID(),
    param("requestId").isUUID(),
    body("decision").isIn(["approved", "rejected"]),
    body("responseMessage")
      .optional({
        nullable: true,
      })
      .isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticket = await getTicketById(req.params.id);
      if (!ticket)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isCommunity() && isSalesTicketRow(ticket)) {
        return sendProSalesTicketError(res);
      }
      const updated = await respondTicketValidationRequest({
        ticketId: ticket.id,
        validationRequestId: req.params.requestId,
        actorUserId: req.user?.id || null,
        decision: req.body.decision,
        responseMessage: req.body.responseMessage,
        ticket,
      });
      return res.json(updated);
    } catch (err) {
      if (err?.status) {
        return res.status(err.status).json({
          error: err.message,
        });
      }
      console.error("POST /tickets/:id/validation-requests/:requestId/respond:", err);
      return res.status(500).json({
        error: "Unable to respond to validation request",
      });
    }
  },
);
function normalizeAiRunbookPayload(raw, { resetChecked = false } = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const checklist = Array.isArray(source.checklist)
    ? source.checklist.map((step) => String(step || "").trim()).filter(Boolean)
    : [];
  const checkedIn = source.checked && typeof source.checked === "object" ? source.checked : {};
  const checked = {};
  checklist.forEach((_, idx) => {
    const key = `step-${idx}`;
    checked[key] = resetChecked ? false : Boolean(checkedIn[key]);
  });
  return {
    title: String(source.title || "").trim() || "Runbook",
    checklist,
    checked,
    generatedAt: source.generatedAt || new Date().toISOString(),
    generatedBy: source.generatedBy || null,
    updatedAt: new Date().toISOString(),
  };
}
router.patch(
  "/:id/ai-runbook",
  verifyJWT,
  requirePermission("tickets_detail.ai_runbook"),
  [param("id").isUUID().withMessage("Invalid ID ticket")],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      if (!(await hasTicketColumn("ai_runbook"))) {
        return res.status(503).json({
          error: "ai_runbook column unavailable — migration required",
        });
      }
      const { id } = req.params;
      const existing = await pool.query(
        `SELECT id, ai_runbook, status, is_deleted FROM v_b_tickets WHERE id = $1`,
        [id],
      );
      if (!existing.rows.length)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isTicketLockedForEdits(existing.rows[0])) {
        return res.status(409).json({
          error: "This ticket is closed. Reopen it to edit the runbook.",
        });
      }
      const body = req.body || {};
      const current = existing.rows[0].ai_runbook || {};
      const nextSource = {
        title: body.title !== undefined ? body.title : current.title,
        checklist: body.checklist !== undefined ? body.checklist : current.checklist,
        checked: body.checked !== undefined ? body.checked : current.checked,
        generatedAt: body.generatedAt || current.generatedAt,
        generatedBy: body.generatedBy !== undefined ? body.generatedBy : current.generatedBy,
      };
      const normalized = normalizeAiRunbookPayload(nextSource, {
        resetChecked: Array.isArray(body.checklist) && body.replaceChecklist === true,
      });
      const updated = await pool.query(
        `UPDATE v_b_tickets
         SET ai_runbook = $1::jsonb, updated_at = NOW()
         WHERE id = $2
         RETURNING ai_runbook`,
        [JSON.stringify(normalized), id],
      );
      return res.json({
        ai_runbook: updated.rows[0].ai_runbook,
      });
    } catch (err) {
      console.error("Error updating ticket ai_runbook:", err);
      return res.status(500).json({
        error: "Error saving runbook",
      });
    }
  },
);
router.put(
  "/:id",
  verifyJWT,
  requirePermission("tickets.edit"),
  [
    param("id").isUUID(),
    body("title").optional().notEmpty(),
    body("description").optional().isString(),
    body("status").optional().isIn(STATUS_VALUES),
    body("priority").optional().isIn(PRIORITY_VALUES),
    body("type").optional().isString(),
    body("category")
      .optional({
        nullable: true,
      })
      .isString(),
    body("channel").optional().isString(),
    body("clientId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isInt(),
    body("requesterContactId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isInt(),
    body("requesterUserId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isUUID(),
    body("assignedUserId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isUUID(),
    body("isMajorIncident").optional().isBoolean(),
    body("contactSlots").optional().isArray(),
    body("equipmentInfo").optional().isObject(),
    body("progressPercent")
      .optional({
        nullable: true,
      })
      .isInt({
        min: 0,
        max: 100,
      }),
    body("salesFormData").optional().isObject(),
    body("siteId")
      .optional({
        nullable: true,
        checkFalsy: true,
      })
      .isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasRequesterContact = await hasRequesterContactColumn();
      const hasMajorIncident = await hasTicketColumn("is_major_incident");
      const hasContactSlots = await hasTicketColumn("contact_slots");
      const hasEquipmentInfo = await hasTicketColumn("equipment_info");
      const hasProgressPercent = await hasTicketColumn("progress_percent");
      const hasSalesFormData = await hasTicketColumn("sales_form_data");
      const hasSiteId = await hasTicketColumn("site_id");
      const { id } = req.params;
      const existing = await pool.query("SELECT * FROM v_b_tickets WHERE id = $1", [id]);
      if (existing.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      const oldTicket = existing.rows[0];
      if (isTicketLockedForEdits(oldTicket)) {
        const requestedStatus = Object.prototype.hasOwnProperty.call(req.body, "status")
          ? normalizeIncomingStatus(req.body.status)
          : null;
        const reopening = requestedStatus && !isTicketClosedStatus(requestedStatus);
        const hasOtherUpdates = Object.keys(req.body).some((key) => {
          if (key === "status") return false;
          return req.body[key] !== undefined;
        });
        if (!reopening || hasOtherUpdates) {
          return res.status(409).json({
            error:
              "This ticket is closed and can no longer be modified. Reopen it to make changes.",
          });
        }
      }
      if (rejectCommunitySalesTicketUpdate(req, res, oldTicket)) return;
      const map = [
        ["title", "title", (v) => String(v).trim()],
        ["description", "description", (v) => v],
        ["status", "status", (v) => normalizeIncomingStatus(v)],
        ["priority", "priority", (v) => v],
        ["type", "type", (v) => v],
        ["category", "category", (v) => (v ? String(v).trim() : "")],
        ["channel", "channel", (v) => v],
        ["clientId", "client_id", (v) => v || null],
        ["requesterUserId", "requester_user_id", (v) => v || null],
        ["assignedUserId", "assigned_user_id", (v) => v || null],
      ];
      if (hasRequesterContact) {
        map.splice(7, 0, ["requesterContactId", "requester_contact_id", (v) => v || null]);
      }
      if (hasMajorIncident) {
        map.push([
          "isMajorIncident",
          "is_major_incident",
          (v) => {
            const nextType = Object.prototype.hasOwnProperty.call(req.body, "type")
              ? req.body.type
              : oldTicket.type;
            return String(nextType || "").toLowerCase() === "incident" && Boolean(v);
          },
        ]);
      }
      if (hasContactSlots) {
        map.push([
          "contactSlots",
          "contact_slots",
          (v) => JSON.stringify(normalizeContactSlots(v)),
        ]);
      }
      if (hasEquipmentInfo) {
        map.push([
          "equipmentInfo",
          "equipment_info",
          (v) => JSON.stringify(normalizeEquipmentInfo(v)),
        ]);
      }
      if (hasProgressPercent) {
        map.push([
          "progressPercent",
          "progress_percent",
          (v) =>
            v === null || v === "" || v === undefined
              ? null
              : Math.max(0, Math.min(100, Number(v))),
        ]);
      }
      if (hasSiteId) {
        map.push([
          "siteId",
          "site_id",
          (v) => (v != null && String(v).trim() ? String(v).trim() : null),
        ]);
      }
      const updates = [];
      const values = [];
      let p = 1;
      for (const [bodyKey, dbKey, transform] of map) {
        if (Object.prototype.hasOwnProperty.call(req.body, bodyKey)) {
          updates.push(`${dbKey} = $${p++}`);
          values.push(transform(req.body[bodyKey]));
        }
      }
      let salesFormActivityBefore = null;
      let salesFormActivityAfter = null;
      // Services & installations data (tasks, scheduling links) is Veritas Pro: ignored in Community.
      if (
        hasSalesFormData &&
        !isCommunity() &&
        Object.prototype.hasOwnProperty.call(req.body, "salesFormData")
      ) {
        let current = oldTicket.sales_form_data;
        if (typeof current === "string") {
          try {
            current = JSON.parse(current);
          } catch {
            current = {};
          }
        }
        if (!current || typeof current !== "object" || Array.isArray(current)) current = {};
        const incoming =
          req.body.salesFormData &&
          typeof req.body.salesFormData === "object" &&
          !Array.isArray(req.body.salesFormData)
            ? req.body.salesFormData
            : {};
        const next = {
          ...current,
        };
        if (Object.prototype.hasOwnProperty.call(incoming, "pmTasks")) {
          const tasks = Array.isArray(incoming.pmTasks) ? incoming.pmTasks : [];
          next.pmTasks = tasks
            .map((task, index) => {
              const label = String(task?.label || "").trim();
              if (!label) return null;
              const startAt = task?.startAt || task?.start_at || null;
              const endAt = task?.endAt || task?.end_at || null;
              const planningEventId = task?.planningEventId || task?.planning_event_id || null;
              const eventType =
                String(task?.eventType || task?.event_type || task?.type || "").trim() || null;
              const equipmentId = task?.equipmentId || task?.equipment_id || null;
              const equipmentLabel =
                String(task?.equipmentLabel || task?.equipment_label || "").trim() || null;
              const assigneesRaw = Array.isArray(task?.assignees) ? task.assignees : [];
              let assignees = assigneesRaw
                .map((entry) => ({
                  id: String(entry?.id || entry?.userId || entry?.user_id || "").trim(),
                  label:
                    String(entry?.label || entry?.name || entry?.username || "").trim() || null,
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
              const description = String(task?.description || "").trim();
              const createdById = task?.createdById || task?.created_by_id || null;
              const createdByLabel =
                String(task?.createdByLabel || task?.created_by_label || "").trim() || null;
              const updatedById = task?.updatedById || task?.updated_by_id || null;
              const updatedByLabel =
                String(task?.updatedByLabel || task?.updated_by_label || "").trim() || null;
              return {
                id: String(task?.id || `task-${index + 1}`).trim() || `task-${index + 1}`,
                label,
                description: description || null,
                done: Boolean(task?.done),
                assignees,
                assigneeId: primary?.id || null,
                assigneeLabel: primary?.label || null,
                startAt: startAt ? String(startAt) : null,
                endAt: endAt ? String(endAt) : null,
                breaks: sanitizeSalesTaskBreaks(task?.breaks),
                eventType,
                planningEventId: planningEventId ? String(planningEventId) : null,
                equipmentId: equipmentId ? String(equipmentId) : null,
                equipmentLabel,
                createdById: createdById ? String(createdById) : null,
                createdByLabel,
                updatedById: updatedById ? String(updatedById) : null,
                updatedByLabel,
                createdAt: task?.createdAt || task?.created_at || new Date().toISOString(),
                updatedAt:
                  task?.updatedAt ||
                  task?.updated_at ||
                  task?.createdAt ||
                  task?.created_at ||
                  new Date().toISOString(),
              };
            })
            .filter(Boolean);
        }
        if (Object.prototype.hasOwnProperty.call(incoming, "interventionNotes")) {
          next.interventionNotes = String(incoming.interventionNotes || "").trim();
        }
        if (
          Object.prototype.hasOwnProperty.call(incoming, "values") &&
          incoming.values &&
          typeof incoming.values === "object" &&
          !Array.isArray(incoming.values)
        ) {
          next.values = incoming.values;
        }
        if (
          Object.prototype.hasOwnProperty.call(incoming, "displayValues") &&
          incoming.displayValues &&
          typeof incoming.displayValues === "object" &&
          !Array.isArray(incoming.displayValues)
        ) {
          next.displayValues = incoming.displayValues;
        }
        if (
          Object.prototype.hasOwnProperty.call(incoming, "fieldLabels") &&
          incoming.fieldLabels &&
          typeof incoming.fieldLabels === "object" &&
          !Array.isArray(incoming.fieldLabels)
        ) {
          next.fieldLabels = {
            ...(current.fieldLabels && typeof current.fieldLabels === "object"
              ? current.fieldLabels
              : {}),
            ...incoming.fieldLabels,
          };
        }
        const formFieldsTouched =
          Object.prototype.hasOwnProperty.call(incoming, "values") ||
          Object.prototype.hasOwnProperty.call(incoming, "displayValues");
        if (formFieldsTouched) {
          salesFormActivityBefore = current;
          salesFormActivityAfter = next;
        }
        updates.push(`sales_form_data = $${p++}`);
        values.push(JSON.stringify(next));
        if (hasProgressPercent && Object.prototype.hasOwnProperty.call(incoming, "pmTasks")) {
          const tasks = Array.isArray(next.pmTasks) ? next.pmTasks : [];
          const derivedProgress =
            tasks.length === 0
              ? 0
              : Math.max(
                  0,
                  Math.min(
                    100,
                    Math.round((tasks.filter((task) => task.done).length / tasks.length) * 100),
                  ),
                );
          const progressIdx = updates.findIndex((u) => u.startsWith("progress_percent ="));
          if (progressIdx >= 0) {
            values[progressIdx] = derivedProgress;
          } else {
            updates.push(`progress_percent = $${p++}`);
            values.push(derivedProgress);
          }
        }
      }
      const nextType = Object.prototype.hasOwnProperty.call(req.body, "type")
        ? req.body.type
        : oldTicket.type;
      const nextMajor =
        String(nextType || "").toLowerCase() === "incident" &&
        (Object.prototype.hasOwnProperty.call(req.body, "isMajorIncident")
          ? Boolean(req.body.isMajorIncident)
          : Boolean(oldTicket.is_major_incident));
      if (nextMajor) {
        const priorityIdx = updates.findIndex((u) => u.startsWith("priority ="));
        if (priorityIdx >= 0) {
          values[priorityIdx] = "urgent";
        } else {
          updates.push(`priority = $${p++}`);
          values.push("urgent");
        }
      }
      if (
        hasRequesterContact &&
        Object.prototype.hasOwnProperty.call(req.body, "requesterContactId") &&
        req.body.requesterContactId &&
        !Object.prototype.hasOwnProperty.call(req.body, "clientId")
      ) {
        const contactClientId = await resolveClientIdFromRequesterContact(
          req.body.requesterContactId,
          oldTicket?.client_id,
        );
        if (contactClientId != null) {
          const clientIdx = updates.findIndex((u) => u.startsWith("client_id ="));
          if (clientIdx >= 0) {
            values[clientIdx] = contactClientId;
          } else {
            updates.push(`client_id = $${p++}`);
            values.push(contactClientId);
          }
        }
      }
      // Changement d'entreprise sans site explicite → invalider le lieu précédent
      if (hasSiteId && !Object.prototype.hasOwnProperty.call(req.body, "siteId")) {
        const clientIdx = updates.findIndex((u) => u.startsWith("client_id ="));
        if (
          clientIdx >= 0 &&
          String(values[clientIdx] ?? "") !== String(oldTicket.client_id ?? "")
        ) {
          updates.push(`site_id = $${p++}`);
          values.push(null);
        }
      }
      if (updates.length === 0) {
        return res.status(400).json({
          error: "No fields to update",
        });
      }
      const newStatus =
        Object.prototype.hasOwnProperty.call(req.body, "status") && req.body.status
          ? req.body.status
          : oldTicket.status;
      if (newStatus === "resolved") updates.push(`resolved_at = COALESCE(resolved_at, NOW())`);
      if (newStatus === "closed") updates.push(`closed_at = COALESCE(closed_at, NOW())`);
      updates.push("updated_at = NOW()");
      values.push(id);
      const result = await pool.query(
        `UPDATE v_b_tickets SET ${updates.join(", ")} WHERE id = $${p} RETURNING *`,
        values,
      );
      if (shouldSyncTicketPlanningEvents(req.body, oldTicket, result.rows[0])) {
        await syncTicketPlanningEventClient(result.rows[0].id, result.rows[0].client_id);
      }
      if (oldTicket.status !== result.rows[0].status) {
        await pool.query(
          `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [id, oldTicket.status, result.rows[0].status, req.user?.id || null, null],
        );
        if (await hasTicketColumn("sla_info")) {
          await maybeRecordTakeoverSla(id, oldTicket.status, result.rows[0].status);
        }
      }
      await logTicketFieldChanges({
        ticketId: id,
        oldTicket,
        newTicket: result.rows[0],
        actorUserId: req.user?.id || null,
      }).catch(() => {});
      if (salesFormActivityBefore && salesFormActivityAfter) {
        await logSalesFormFieldChanges({
          ticketId: id,
          oldForm: salesFormActivityBefore,
          newForm: salesFormActivityAfter,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      await dispatchNotificationEvent({
        source: "tickets",
        element: result.rows[0]?.status === "resolved" ? "resolved" : "updated",
        enterpriseId: String(result.rows[0]?.client_id || ""),
        user: req.user,
        context: {
          ticket: result.rows[0],
          oldTicket,
          entreprise: {
            id: String(result.rows[0]?.client_id || ""),
          },
        },
      }).catch(() => {});
      await notifyInAppTicketStatusChanged({
        ticketId: id,
        newStatus: result.rows[0]?.status,
        changedByUserId: req.user?.id || null,
      }).catch(() => {});
      await notifyTicketChangeEmails({
        ticketId: id,
        newStatus: result.rows[0]?.status,
        changedByUserId: req.user?.id || null,
        extraContext: {
          agent: req.user,
        },
      }).catch(() => {});
      res.json(result.rows[0]);
    } catch (err) {
      console.error("Error updating ticket:", err);
      res.status(500).json({
        error: "Error updating ticket",
      });
    }
  },
);
/** Who sent this ticket in, for the "Block the sender" dialog. */
router.get(
  "/:id/sender",
  verifyJWT,
  requireAnyPermission("tickets_detail.exclude"),
  [param("id").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const email = await resolveTicketSenderEmail(req.params.id);
      const domain = emailDomain(email);
      return res.json({ email, domain, publicDomain: PUBLIC_EMAIL_DOMAINS.has(domain) });
    } catch (err) {
      console.error("GET /tickets/:id/sender:", err);
      return res.status(500).json({ error: "Unable to read the sender." });
    }
  },
);
/**
 * Blocks the ticket's sender (address or domain): their next emails go to quarantine or are
 * rejected. With markSpam, the ticket goes to the trash too (needs the delete permission).
 */
router.post(
  "/:id/block-sender",
  verifyJWT,
  requireAnyPermission("tickets_detail.exclude"),
  [
    param("id").isUUID(),
    body("matchType").isIn(SENDER_MATCH_TYPES),
    body("action").optional().isIn(SENDER_ACTIONS),
    body("markSpam").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const markSpam = req.body?.markSpam === true;
      if (markSpam && !(await userHasAnyPermission(req.user, ["tickets_detail.delete"]))) {
        return res.status(403).json({
          error: "You do not have permission to delete this ticket.",
          code: "PERMISSION_DENIED",
        });
      }
      const email = await resolveTicketSenderEmail(id);
      if (!email) {
        return res.status(400).json({ error: "Ce ticket n'a pas d'adresse d'expéditeur." });
      }
      const rule = await addSenderRule({
        list: "block",
        matchType: req.body.matchType,
        value: email,
        action: req.body.action || "quarantine",
        note: `Bloqué depuis un ticket${markSpam ? " (spam)" : ""}`,
        user: req.user,
      });
      if (markSpam) {
        await softDeleteTicketById(id);
        await logTicketActivity({
          ticketId: id,
          action: "deleted",
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      return res.json({ rule, deleted: markSpam });
    } catch (err) {
      const status = Number(err?.status) || 500;
      if (status >= 500) console.error("POST /tickets/:id/block-sender:", err);
      return res
        .status(status)
        .json({ error: status >= 500 ? "Unable to block the sender." : err.message });
    }
  },
);
router.delete(
  "/:id",
  verifyJWT,
  requireAnyPermission("tickets_detail.delete", "sales_detail.delete"),
  [param("id").isUUID().withMessage("Invalid ID ticket")],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const exists = await pool.query("SELECT id FROM v_b_tickets WHERE id = $1", [id]);
      if (exists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      await softDeleteTicketById(id);
      await logTicketActivity({
        ticketId: id,
        action: "deleted",
        actorUserId: req.user?.id || null,
      }).catch(() => {});
      res.json({
        success: true,
      });
    } catch (err) {
      if (err?.status === 503) {
        return res.status(503).json({
          error: err.message,
        });
      }
      console.error("Failed to delete ticket:", err);
      res.status(500).json({
        error: "Error deleting ticket",
      });
    }
  },
);
router.post(
  "/:id/restore",
  verifyJWT,
  requirePermission("tickets.edit"),
  [param("id").isUUID().withMessage("Invalid ID ticket")],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const exists = await pool.query("SELECT id FROM v_b_tickets WHERE id = $1", [id]);
      if (exists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      const hasDeletedAt = await hasTicketColumn("deleted_at");
      const hasIsDeleted = await hasTicketColumn("is_deleted");
      const assignments = [];
      if (hasDeletedAt) assignments.push("deleted_at = NULL");
      if (hasIsDeleted) assignments.push("is_deleted = FALSE");
      assignments.push("updated_at = NOW()");
      await pool.query(`UPDATE v_b_tickets SET ${assignments.join(", ")} WHERE id = $1`, [id]);
      await logTicketActivity({
        ticketId: id,
        action: "restored",
        actorUserId: req.user?.id || null,
      }).catch(() => {});
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("Error restore ticket:", err);
      res.status(500).json({
        error: "Error restoring ticket",
      });
    }
  },
);
router.delete(
  "/:id/purge",
  verifyJWT,
  requirePermission("tickets.manage"),
  [param("id").isUUID().withMessage("Invalid ID ticket")],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const exists = await pool.query("SELECT id FROM v_b_tickets WHERE id = $1", [id]);
      if (exists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (!isAdminUser(req)) {
        return res.status(403).json({
          error: "Only administrators can permanently delete a ticket",
        });
      }
      await pool.query("DELETE FROM v_b_tickets WHERE id = $1", [id]);
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("Error purge ticket:", err);
      res.status(500).json({
        error: "Error purging ticket",
      });
    }
  },
);
router.post(
  "/:id/support-credits/consume",
  verifyJWT,
  // Support credits are Veritas Pro.
  requirePro,
  [
    param("id").isUUID(),
    body("debits").isArray({
      min: 1,
    }),
    body("debits.*.packId")
      .optional({
        nullable: true,
      })
      .isUUID(),
    body("debits.*.amount").isInt({
      min: 1,
    }),
    body("note")
      .optional({
        nullable: true,
      })
      .isString()
      .isLength({
        max: 500,
      }),
    body("sourceKey")
      .optional({
        nullable: true,
      })
      .isString()
      .isLength({
        max: 120,
      }),
  ],
  async (req, res, next) => {
    try {
      const ticketResult = await pool.query(
        "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
        [req.params.id],
      );
      if (!ticketResult.rows[0]) {
        return res.status(404).json({
          error: "Ticket not found",
        });
      }
      const isSales = isSalesTicketRow(ticketResult.rows[0]);
      return requireAnyPermission(
        isSales ? "sales.edit" : "tickets.edit",
        isSales ? "sales_detail.tasks" : "tickets_detail.resolve",
      )(req, res, next);
    } catch (err) {
      console.error("[permissions] Ticket credit consume check failed:", err.message);
      return res.status(500).json({
        error: "Permission check failed.",
      });
    }
  },
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticketId = req.params.id;
      const result = await consumeCreditsOnTicket(ticketId, req.user?.id || null, {
        debits: Array.isArray(req.body?.debits) ? req.body.debits : [],
        note: req.body?.note || null,
        sourceKey: req.body?.sourceKey || null,
      });
      const ticket = await getTicketById(ticketId);
      res.json({
        ...result,
        supportCredit: ticket?.supportCredit || null,
        ticket,
      });
    } catch (err) {
      if (err?.code === "INSUFFICIENT_SUPPORT_CREDITS") {
        return res.status(402).json({
          error: err.message || "Insufficient support credits",
          code: err.code,
          balance: err.balance,
        });
      }
      console.error("POST /tickets/:id/support-credits/consume:", err);
      res.status(err.status || 500).json({
        error: err.message || "Unable to consume support credits",
      });
    }
  },
);
router.post(
  "/:id/support-credits/refund",
  verifyJWT,
  requirePro,
  [
    param("id").isUUID(),
    body("sourceKey").isString().isLength({
      min: 1,
      max: 120,
    }),
    body("refunds")
      .optional({
        nullable: true,
      })
      .isArray(),
    body("refunds.*.packId")
      .optional({
        nullable: true,
      })
      .isUUID(),
    body("refunds.*.amount").optional().isInt({
      min: 1,
    }),
    body("refundAll")
      .optional({
        nullable: true,
      })
      .isBoolean(),
    body("note")
      .optional({
        nullable: true,
      })
      .isString()
      .isLength({
        max: 500,
      }),
  ],
  async (req, res, next) => {
    try {
      const ticketResult = await pool.query(
        "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
        [req.params.id],
      );
      if (!ticketResult.rows[0]) {
        return res.status(404).json({
          error: "Ticket not found",
        });
      }
      const isSales = isSalesTicketRow(ticketResult.rows[0]);
      return requireAnyPermission(
        isSales ? "sales.edit" : "tickets.edit",
        isSales ? "sales_detail.tasks" : "tickets_detail.resolve",
      )(req, res, next);
    } catch (err) {
      console.error("[permissions] Ticket credit refund check failed:", err.message);
      return res.status(500).json({
        error: "Permission check failed.",
      });
    }
  },
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const ticketId = req.params.id;
      const refundAll = Boolean(req.body?.refundAll);
      const refunds = Array.isArray(req.body?.refunds) ? req.body.refunds : [];
      if (!refundAll && refunds.length === 0) {
        return res.status(400).json({
          error: "refunds or refundAll is required",
        });
      }
      const result = await refundCreditsOnTicket(ticketId, req.user?.id || null, {
        refunds,
        refundAll,
        note: req.body?.note || null,
        sourceKey: req.body?.sourceKey || null,
      });
      const ticket = await getTicketById(ticketId);
      res.json({
        ...result,
        supportCredit: ticket?.supportCredit || null,
        ticket,
      });
    } catch (err) {
      console.error("POST /tickets/:id/support-credits/refund:", err);
      res.status(err.status || 500).json({
        error: err.message || "Unable to refund support credits",
      });
    }
  },
);
router.patch(
  "/:id/status",
  verifyJWT,
  requireTicketStatusPermission,
  [
    param("id").isUUID(),
    body("status").isIn(STATUS_VALUES),
    body("note").optional().isString(),
    body("consumeSupportCredit").optional().isBoolean(),
    body("supportCreditDebits").optional().isArray(),
    body("supportCreditDebits.*.packId").optional().isUUID(),
    body("supportCreditDebits.*.amount").optional().isInt({
      min: 1,
    }),
    body("refundSupportCredit").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const {
        status,
        note = null,
        consumeSupportCredit = false,
        supportCreditDebits = null,
        refundSupportCredit = false,
      } = req.body;
      const normalizedStatus = normalizeIncomingStatus(status);
      const existing = await pool.query(
        "SELECT id, status, client_id, type, category, ticket_number FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (existing.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      const oldStatus = existing.rows[0].status;
      const isReopen = isTicketClosedStatus(oldStatus) && !isTicketClosedStatus(normalizedStatus);
      let creditChanges = {};
      try {
        creditChanges = await handleTicketStatusCreditChange({
          ticketId: id,
          oldStatus,
          newStatus: normalizedStatus,
          userId: req.user?.id || null,
          consumeSupportCredit: Boolean(consumeSupportCredit),
          supportCreditDebits: Array.isArray(supportCreditDebits) ? supportCreditDebits : null,
          refundSupportCredit: Boolean(refundSupportCredit),
        });
      } catch (creditErr) {
        if (creditErr?.code === "INSUFFICIENT_SUPPORT_CREDITS") {
          return res.status(creditErr.status || 402).json({
            error: creditErr.message,
            code: creditErr.code,
            balance: creditErr.balance ?? 0,
          });
        }
        throw creditErr;
      }
      const result = await pool.query(
        `UPDATE v_b_tickets
         SET status = $1::varchar,
             resolved_at = CASE
               WHEN $1::varchar = 'resolved' THEN COALESCE(resolved_at, NOW())
               WHEN $1::varchar IN ('in_progress', 'open', 'pending', 'new') THEN NULL
               ELSE resolved_at
             END,
             closed_at = CASE
               WHEN $1::varchar = 'closed' THEN COALESCE(closed_at, NOW())
               WHEN $1::varchar IN ('in_progress', 'open', 'pending', 'new') THEN NULL
               ELSE closed_at
             END,
             updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [normalizedStatus, id],
      );
      if (oldStatus !== normalizedStatus) {
        await pool.query(
          `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [id, oldStatus, normalizedStatus, req.user?.id || null, note],
        );
        if (await hasTicketColumn("sla_info")) {
          await maybeRecordTakeoverSla(id, oldStatus, normalizedStatus);
        }
      }
      if (isReopen) {
        await markResolutionValidationReopened(id);
        const reopenNote = String(note || "").trim();
        if (reopenNote) {
          await pool.query(
            `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
             VALUES ($1, $2, $3, true, NOW())`,
            [id, req.user?.id || null, `[Tickand reopen] ${reopenNote}`],
          );
          await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [id]);
        }
      }
      await dispatchNotificationEvent({
        source: "tickets",
        element: normalizedStatus === "resolved" ? "resolved" : "updated",
        enterpriseId: String(result.rows[0]?.client_id || existing.rows[0]?.client_id || ""),
        user: req.user,
        context: {
          ticket: result.rows[0],
          oldStatus,
          newStatus: normalizedStatus,
          entreprise: {
            id: String(result.rows[0]?.client_id || existing.rows[0]?.client_id || ""),
          },
        },
      }).catch(() => {});
      await notifyInAppTicketStatusChanged({
        ticketId: id,
        newStatus: normalizedStatus,
        changedByUserId: req.user?.id || null,
      }).catch(() => {});
      await notifyTicketChangeEmails({
        ticketId: id,
        newStatus: normalizedStatus,
        changedByUserId: req.user?.id || null,
        extraContext: {
          agent: req.user,
          changedFields: "status",
        },
      }).catch(() => {});
      const ticket = await getTicketById(id);
      res.json({
        ...ticket,
        creditChanges,
      });
    } catch (err) {
      console.error("Error changement de statut ticket:", err);
      res.status(500).json({
        error: "Error during changing tickand status",
      });
    }
  },
);
async function requireSalesTaskAttachmentPermission(req, res, next) {
  try {
    const ticketResult = await pool.query(
      "SELECT id, type, category FROM v_b_tickets WHERE id = $1",
      [req.params.id],
    );
    if (!ticketResult.rows[0]) {
      return res.status(404).json({
        error: "Ticket not found",
      });
    }
    if (!isSalesTicketRow(ticketResult.rows[0])) {
      return res.status(400).json({
        error: "Task attachments are only available on sales/installation tickets.",
      });
    }
    return requireAnyPermission("sales.edit", "sales_detail.tasks")(req, res, next);
  } catch (err) {
    console.error("[permissions] Task attachment check failed:", err.message);
    return res.status(500).json({
      error: "Permission check failed.",
    });
  }
}

router.post(
  "/:id/tasks/:taskId/attachments",
  verifyJWT,
  attachmentUpload.array("attachments", 10),
  [param("id").isUUID(), param("taskId").isString().isLength({ min: 1, max: 120 })],
  requireSalesTaskAttachmentPermission,
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id, taskId } = req.params;
      const normalizedTaskId = String(taskId || "").trim();
      if (!normalizedTaskId) {
        return res.status(400).json({ error: "Task id is required." });
      }
      const exists = await pool.query(
        "SELECT id, status, is_deleted FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (exists.rows.length === 0) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      if (isTicketLockedForEdits(exists.rows[0])) {
        return res
          .status(409)
          .json({ error: "This ticket is closed. Reopen it to attach documents." });
      }
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        return res.status(400).json({ error: "At least one file is required." });
      }
      const created = [];
      for (const file of files) {
        const relativePath = `/uploads/tickets/${path.basename(file.path)}`;
        const inserted = await pool.query(
          `INSERT INTO v_b_ticket_attachments
              (ticket_id, comment_id, task_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at)
             VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, NOW())
             RETURNING id, ticket_id, comment_id, task_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at`,
          [
            id,
            normalizedTaskId,
            req.user?.id || null,
            file.originalname || path.basename(file.path),
            relativePath,
            file.mimetype || "application/octet-stream",
            Number(file.size || 0),
          ],
        );
        if (inserted.rows[0]) created.push(inserted.rows[0]);
      }
      await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [id]);
      res.status(201).json({ attachments: created });
    } catch (err) {
      console.error("Error uploading task attachments:", err);
      if (
        err instanceof multer.MulterError ||
        /Type de fi|not allowed|File upload/i.test(String(err?.message || ""))
      ) {
        return res.status(400).json({ error: err.message || "File upload error" });
      }
      res.status(500).json({ error: "Error uploading task attachments" });
    }
  },
);

router.delete(
  "/:id/attachments/:attachmentId",
  verifyJWT,
  [param("id").isUUID(), param("attachmentId").isUUID()],
  requireSalesTaskAttachmentPermission,
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id, attachmentId } = req.params;
      const exists = await pool.query(
        "SELECT id, status, is_deleted FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (exists.rows.length === 0) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      if (isTicketLockedForEdits(exists.rows[0])) {
        return res
          .status(409)
          .json({ error: "This ticket is closed. Reopen it to delete documents." });
      }
      const attachmentResult = await pool.query(
        `SELECT id, ticket_id, task_id, file_path
           FROM v_b_ticket_attachments
          WHERE id = $1 AND ticket_id = $2`,
        [attachmentId, id],
      );
      if (attachmentResult.rows.length === 0) {
        return res.status(404).json({ error: "Attachment not found" });
      }
      const attachment = attachmentResult.rows[0];
      if (!attachment.task_id) {
        return res
          .status(400)
          .json({ error: "Only task attachments can be deleted via this endpoint." });
      }
      const canDelete = await userHasAnyPermission(req.user, [
        "sales_detail.delete_attachments",
        "sales_detail.tasks",
        "sales.edit",
      ]);
      if (!canDelete) {
        return res.status(403).json({
          error: "You do not have permission to perform this action.",
          code: "PERMISSION_DENIED",
        });
      }
      await pool.query(`DELETE FROM v_b_ticket_attachments WHERE id = $1 AND ticket_id = $2`, [
        attachmentId,
        id,
      ]);
      await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [id]);
      res.json({ success: true, id: attachmentId });
    } catch (err) {
      console.error("Error deleting task attachment:", err);
      res.status(500).json({ error: "Error deleting attachment" });
    }
  },
);

/** Rewrite data-inline-upload placeholders to uploaded attachment URLs (keeps paste positions). */
function rewriteInlineUploadPlaceholders(html, attachments = []) {
  const source = String(html || "");
  if (!source || !/data-inline-upload=/i.test(source)) return source;
  const byName = new Map();
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    const name = String(attachment?.file_name || "")
      .trim()
      .toLowerCase();
    const filePath = String(attachment?.file_path || "").trim();
    if (name && filePath) byName.set(name, filePath);
  }
  if (byName.size === 0) return source;
  return source.replace(/<img\b[^>]*>/gi, (tag) => {
    const keyMatch =
      tag.match(/\bdata-inline-upload\s*=\s*(["'])(.*?)\1/i) ||
      tag.match(/\bdata-inline-upload\s*=\s*([^\s>]+)/i);
    if (!keyMatch) return tag;
    const key = String(keyMatch[2] || keyMatch[1] || "").trim();
    const filePath = byName.get(key.toLowerCase());
    if (!filePath) return tag;
    const altMatch = tag.match(/\balt\s*=\s*(["'])(.*?)\1/i);
    const alt = String(altMatch?.[2] || key).replace(/"/g, "");
    const safePath = String(filePath).replace(/"/g, "");
    return `<img src="${safePath}" alt="${alt}">`;
  });
}

router.post(
  "/:id/comments",
  verifyJWT,
  attachmentUpload.array("attachments", 10),
  [param("id").isUUID(), body("isInternal").optional().isBoolean()],
  requireTicketCommentPermission,
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const exists = await pool.query(
        "SELECT id, client_id, status, is_deleted FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (exists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isTicketLockedForEdits(exists.rows[0])) {
        return res.status(409).json({
          error: "This ticket is closed. Reopen it to add a message.",
        });
      }
      let content = String(req.body?.content || "").trim();
      const files = Array.isArray(req.files) ? req.files : [];
      if (!content && files.length === 0) {
        return res.status(400).json({
          error: "Comment cannot be empty (text or attachment required).",
        });
      }
      const result = await pool.query(
        `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING *`,
        [id, req.user?.id || null, content, Boolean(req.body.isInternal)],
      );
      const createdComment = result.rows[0];
      if (files.length > 0) {
        for (const file of files) {
          const relativePath = `/uploads/tickets/${path.basename(file.path)}`;
          await pool.query(
            `INSERT INTO v_b_ticket_attachments
              (ticket_id, comment_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [
              id,
              createdComment.id,
              req.user?.id || null,
              file.originalname || path.basename(file.path),
              relativePath,
              file.mimetype || "application/octet-stream",
              Number(file.size || 0),
            ],
          );
        }
      }
      await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [id]);
      if (!req.body.isInternal && (await hasTicketColumn("sla_info"))) {
        await ensureTicketSlaInfoStored(id);
      }
      const attachmentsResult = await pool.query(
        `SELECT id, ticket_id, comment_id, task_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at
         FROM v_b_ticket_attachments
         WHERE comment_id = $1
         ORDER BY created_at ASC`,
        [createdComment.id],
      );
      const rewrittenContent = rewriteInlineUploadPlaceholders(content, attachmentsResult.rows);
      if (rewrittenContent !== content) {
        await pool.query(`UPDATE v_b_ticket_comments SET content = $1 WHERE id = $2`, [
          rewrittenContent,
          createdComment.id,
        ]);
        createdComment.content = rewrittenContent;
        content = rewrittenContent;
      }
      await dispatchNotificationEvent({
        source: "tickets",
        element: "commented",
        enterpriseId: String(exists.rows[0]?.client_id || ""),
        user: req.user,
        context: {
          ticket: {
            id,
          },
          comment: createdComment,
          entreprise: {
            id: String(exists.rows[0]?.client_id || ""),
          },
        },
      }).catch(() => {});
      await notifyInAppTicketCommented({
        ticketId: id,
        commentId: createdComment.id,
        authorUserId: req.user?.id || null,
        isInternal: Boolean(req.body.isInternal),
        contentPreview: content,
      }).catch(() => {});
      try {
        const mentions = extractTicketMentionsFromHtml(content);
        const teamMemberIds =
          mentions.teamIds.length > 0 ? await listTeamMemberUserIds(mentions.teamIds) : [];
        const mentionedUserIds = [
          ...new Set([...(mentions.userIds || []), ...(teamMemberIds || [])]),
        ];
        if (mentionedUserIds.length > 0) {
          await notifyInAppTicketMentioned({
            ticketId: id,
            commentId: createdComment.id,
            authorUserId: req.user?.id || null,
            mentionedUserIds,
            isInternal: Boolean(req.body.isInternal),
            contentPreview: content,
          });
        }
      } catch (mentionErr) {
        console.error("Error notifying ticket mentions:", mentionErr);
      }
      await notifyTicketCommented({
        ticketId: id,
        authorUserId: req.user?.id || null,
        isInternal: Boolean(req.body.isInternal),
        extraContext: {
          user: req.user,
          comment: {
            author: req.user?.username || req.user?.email || "",
            preview: String(content || "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 140),
          },
        },
      }).catch(() => {});
      let whatsappDelivery = null;
      if (!req.body.isInternal) {
        whatsappDelivery = {
          attempted: false,
        };
        try {
          const waResult = await maybeSendWhatsAppReplyForComment({
            ticketId: id,
            content,
            isInternal: false,
            attachments: attachmentsResult.rows,
          });
          if (waResult?.skipped) {
            whatsappDelivery = {
              attempted: false,
              skipped: true,
              reason: waResult.reason,
              skippedFiles: waResult.skippedFiles || [],
            };
          } else {
            whatsappDelivery = {
              attempted: true,
              success: true,
              ...waResult,
            };
          }
        } catch (whatsappErr) {
          console.error("Error sending WhatsApp reply:", whatsappErr);
          whatsappDelivery = {
            attempted: true,
            success: false,
            error: whatsappErr?.message || "WhatsApp send failed.",
          };
        }
      }
      // A public reply on a ticket that came in by email goes to the requester by email.
      let emailDelivery = null;
      if (!req.body.isInternal) {
        try {
          const mailResult = await sendTicketReplyEmail({
            ticketId: id,
            content,
            attachments: attachmentsResult.rows,
            authorUserId: req.user?.id || null,
          });
          emailDelivery = mailResult?.skipped
            ? { attempted: false, skipped: true, reason: mailResult.reason }
            : { attempted: true, success: true, to: mailResult?.to || null };
        } catch (mailErr) {
          console.error("Error sending ticket reply email:", mailErr);
          emailDelivery = {
            attempted: true,
            success: false,
            error: mailErr?.message || "Email send failed.",
          };
        }
      }
      res.status(201).json({
        ...(await enrichCommentWithAuthor(createdComment)),
        attachments: attachmentsResult.rows,
        whatsappDelivery,
        emailDelivery,
      });
    } catch (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({
            error: "Fitoo large. Maximum allowed size: 15 MB.",
          });
        }
        return res.status(400).json({
          error: err.message || "File upload error",
        });
      }
      if (err?.message && err.message.includes("File type not allowed")) {
        return res.status(400).json({
          error: err.message,
        });
      }
      console.error("Error ajout de commentaire ticket:", err);
      res.status(500).json({
        error: "Error adding comment",
      });
    }
  },
);
function isSystemTicketCommentContent(content) {
  const text = String(content || "").trim();
  if (!text) return true;
  const systemPrefixes = [
    "[Linked ticket]",
    "[Linked equipment]",
    "[Split ticket]",
    "[Side conversation]",
    "[WhatsApp]",
    "[Macro ",
    "[Resolution",
  ];
  return systemPrefixes.some((prefix) => text.startsWith(prefix));
}
function isClientResponseComment(comment, authorRole = null) {
  if (!comment || Boolean(comment.is_internal)) return false;
  const content = String(comment.content || "").trim();
  if (content.startsWith("[WhatsApp]")) return true;
  if (content.startsWith("[Email entrant]")) return true;
  if (String(authorRole || "").toLowerCase() === "client") return true;
  return false;
}
function isSideConversationMessageContent(content) {
  const text = String(content || "").trim();
  if (!text.startsWith("[Side conversation]")) return false;
  return /\[event:message\]/.test(text);
}
function normalizeAttachmentStoragePath(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw, "http://local");
    return parsed.pathname;
  } catch {
    return raw.split("?")[0];
  }
}
router.patch(
  "/:id/comments/:commentId",
  verifyJWT,
  requireTicketCommentEditPermission,
  [
    param("id").isUUID(),
    param("commentId").isUUID(),
    body("content").isString(),
    body("isInternal").optional().isBoolean(),
    body("removeAttachmentIds").optional().isArray(),
    body("removeAttachmentIds.*").optional().isUUID(),
    body("removeAttachmentPaths").optional().isArray(),
    body("removeAttachmentPaths.*").optional().isString(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id, commentId } = req.params;
      const content = String(req.body?.content || "").trim();
      const hasIsInternal = Object.prototype.hasOwnProperty.call(req.body || {}, "isInternal");
      const removeAttachmentIds = Array.isArray(req.body?.removeAttachmentIds)
        ? [...new Set(req.body.removeAttachmentIds.map((value) => String(value)).filter(Boolean))]
        : [];
      const removeAttachmentPaths = Array.isArray(req.body?.removeAttachmentPaths)
        ? [
            ...new Set(
              req.body.removeAttachmentPaths
                .map((value) => normalizeAttachmentStoragePath(value))
                .filter(Boolean),
            ),
          ]
        : [];
      if (isSystemTicketCommentContent(content)) {
        return res.status(400).json({
          error: "This message type cannot be edited.",
        });
      }
      const ticketExists = await pool.query(
        "SELECT id, status, is_deleted FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (ticketExists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isTicketLockedForEdits(ticketExists.rows[0])) {
        return res.status(409).json({
          error: "This ticket is closed. Reopen it to edit a message.",
        });
      }
      const hasCommentUpdatedAt = await hasCommentColumn("updated_at");
      if (!hasCommentUpdatedAt) {
        return res.status(503).json({
          error:
            "Comment editing requires the updated_at migration. Run: node scripts/run-ticket-comment-updated-at-migration.js",
        });
      }
      const commentResult = await pool.query(
        `SELECT id, ticket_id, author_user_id, content, is_internal, created_at, ${commentUpdatedAtSelectSql(true)}
         FROM v_b_ticket_comments
         WHERE id = $1 AND ticket_id = $2`,
        [commentId, id],
      );
      if (commentResult.rows.length === 0) {
        return res.status(404).json({
          error: "Comment not found",
        });
      }
      const existing = commentResult.rows[0];
      const userId = req.user?.id || null;
      if (
        !userId ||
        !existing.author_user_id ||
        String(existing.author_user_id) !== String(userId)
      ) {
        return res.status(403).json({
          error: "Vous ne pouvez modifier que vos propres messages.",
        });
      }
      if (isSystemTicketCommentContent(existing.content)) {
        return res.status(400).json({
          error: "This message type cannot be edited.",
        });
      }
      const nextIsInternal = hasIsInternal
        ? Boolean(req.body.isInternal)
        : Boolean(existing.is_internal);
      const attachmentsBeforeResult = await pool.query(
        `SELECT id, file_path
         FROM v_b_ticket_attachments
         WHERE comment_id = $1 AND ticket_id = $2`,
        [commentId, id],
      );
      const removeIdSet = new Set(
        removeAttachmentIds.filter((attachmentId) =>
          attachmentsBeforeResult.rows.some((row) => String(row.id) === String(attachmentId)),
        ),
      );
      const removePathSet = new Set(removeAttachmentPaths);
      const idsToDelete = attachmentsBeforeResult.rows
        .filter((row) => {
          if (removeIdSet.has(String(row.id))) return true;
          const storagePath = normalizeAttachmentStoragePath(row.file_path);
          return storagePath && removePathSet.has(storagePath);
        })
        .map((row) => String(row.id));
      const remainingAttachmentCount = attachmentsBeforeResult.rows.length - idsToDelete.length;
      if (!content && remainingAttachmentCount === 0) {
        return res.status(400).json({
          error: "Comment cannot be empty (text or attachment required).",
        });
      }
      if (idsToDelete.length > 0) {
        await pool.query(
          `DELETE FROM v_b_ticket_attachments
           WHERE comment_id = $1 AND ticket_id = $2 AND id = ANY($3::uuid[])`,
          [commentId, id, idsToDelete],
        );
      }
      if (
        content !== String(existing.content || "").trim() ||
        nextIsInternal !== Boolean(existing.is_internal) ||
        idsToDelete.length > 0
      ) {
        await recordTicketCommentRevision(existing, { editedByUserId: userId });
      }
      const updateResult = await pool.query(
        `UPDATE v_b_ticket_comments
         SET content = $1, is_internal = $2, updated_at = NOW()
         WHERE id = $3 AND ticket_id = $4
         RETURNING id, ticket_id, author_user_id, content, is_internal, created_at, updated_at`,
        [content, nextIsInternal, commentId, id],
      );
      await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [id]);
      if (!nextIsInternal && Boolean(existing.is_internal) && (await hasTicketColumn("sla_info"))) {
        await ensureTicketSlaInfoStored(id);
      }
      const updatedComment = updateResult.rows[0];
      const attachmentsResult = await pool.query(
        `SELECT id, ticket_id, comment_id, task_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at
         FROM v_b_ticket_attachments
         WHERE comment_id = $1
         ORDER BY created_at ASC`,
        [commentId],
      );
      res.json({
        ...(await enrichCommentWithAuthor(updatedComment)),
        attachments: attachmentsResult.rows,
      });
    } catch (err) {
      console.error("Error updating de commentaire ticket:", err);
      res.status(500).json({
        error: "Error updating comment",
      });
    }
  },
);
router.get(
  "/:id/comments/:commentId/revisions",
  verifyJWT,
  [param("id").isUUID(), param("commentId").isUUID()],
  requireTicketReadAccess,
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const history = await listTicketCommentRevisions(req.params.id, req.params.commentId);
      if (!history) {
        return res.status(404).json({
          error: "Comment not found",
        });
      }
      res.json(history);
    } catch (err) {
      console.error("Error fetching ticket comment revisions:", err);
      res.status(500).json({
        error: "Error retrieving message history",
      });
    }
  },
);
router.delete(
  "/:id/comments/:commentId",
  verifyJWT,
  requireAnyPermission("tickets_detail.edit_messages", "sales_detail.edit_messages"),
  [param("id").isUUID(), param("commentId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      if (!isAdminUser(req)) {
        return res.status(403).json({
          error: "Only administrators can delete messages.",
        });
      }
      const { id, commentId } = req.params;
      const ticketExists = await pool.query(
        "SELECT id, status, is_deleted FROM v_b_tickets WHERE id = $1",
        [id],
      );
      if (ticketExists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      if (isTicketLockedForEdits(ticketExists.rows[0])) {
        return res.status(409).json({
          error: "This ticket is closed. Reopen it to delete a message.",
        });
      }
      const commentResult = await pool.query(
        `SELECT id, ticket_id, author_user_id, content, is_internal, created_at
         FROM v_b_ticket_comments
         WHERE id = $1 AND ticket_id = $2`,
        [commentId, id],
      );
      if (commentResult.rows.length === 0) {
        return res.status(404).json({
          error: "Comment not found",
        });
      }
      const existing = commentResult.rows[0];
      let authorRole = null;
      if (existing.author_user_id) {
        const authorResult = await pool.query(`SELECT role FROM v_b_users WHERE id = $1`, [
          existing.author_user_id,
        ]);
        authorRole = authorResult.rows[0]?.role || null;
      }
      if (isClientResponseComment(existing, authorRole)) {
        return res.status(403).json({
          error: "Client replies cannot be deleted.",
        });
      }
      if (
        isSystemTicketCommentContent(existing.content) &&
        !isSideConversationMessageContent(existing.content)
      ) {
        return res.status(400).json({
          error: "This message type cannot be deleted.",
        });
      }
      await pool.query(`DELETE FROM v_b_ticket_attachments WHERE comment_id = $1`, [commentId]);
      await pool.query(`DELETE FROM v_b_ticket_comments WHERE id = $1 AND ticket_id = $2`, [
        commentId,
        id,
      ]);
      await pool.query(`UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1`, [id]);
      res.json({
        success: true,
        id: commentId,
      });
    } catch (err) {
      console.error("Error deleting de commentaire ticket:", err);
      res.status(500).json({
        error: "Error deleting comment",
      });
    }
  },
);
router.post(
  "/:id/resolve-with-validation",
  verifyJWT,
  requirePermission("tickets_detail.resolve"),
  [
    param("id").isUUID(),
    body("reason").isString().notEmpty(),
    body("interventionType").isString().notEmpty(),
    body("actionType").isString().notEmpty(),
    body("consumeSupportCredit").optional().isBoolean(),
    body("skipClientValidation").optional().isBoolean(),
    body("supportCreditDebits").optional().isArray(),
    body("supportCreditDebits.*.packId").optional().isUUID(),
    body("supportCreditDebits.*.amount").optional().isInt({
      min: 1,
    }),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const result = await resolveTicketWithClientValidation({
        ticketId: req.params.id,
        userId: req.user?.id || null,
        reason: req.body.reason,
        interventionType: req.body.interventionType,
        actionType: req.body.actionType,
        consumeSupportCredit: Boolean(req.body.consumeSupportCredit),
        supportCreditDebits: Array.isArray(req.body.supportCreditDebits)
          ? req.body.supportCreditDebits
          : null,
        skipClientValidation: Boolean(req.body.skipClientValidation),
      });
      if (!result)
        return res.status(404).json({
          error: "Ticket not found",
        });
      const ticket = await getTicketById(req.params.id).catch((loadErr) => {
        console.error("POST /tickets/:id/resolve-with-validation reload:", loadErr);
        return null;
      });
      res.status(201).json(ticket || result);
    } catch (err) {
      if (err?.code === "INSUFFICIENT_SUPPORT_CREDITS") {
        return res.status(err.status || 402).json({
          error: err.message,
          code: err.code,
          balance: err.balance ?? 0,
        });
      }
      if (err?.message === "REASON_REQUIRED") {
        return res.status(400).json({
          error: "Resolution reason is required.",
        });
      }
      if (err?.message === "INTERVENTION_TYPE_REQUIRED") {
        return res.status(400).json({
          error: "Intervention type is required.",
        });
      }
      if (err?.message === "ACTION_TYPE_REQUIRED") {
        return res.status(400).json({
          error: "Action type is required.",
        });
      }
      if (err?.message === "TICKET_ALREADY_CLOSED") {
        return res.status(400).json({
          error: "This tickand is already closeded.",
        });
      }
      if (err?.message === "VALIDATION_ALREADY_PENDING") {
        return res.status(409).json({
          error: "A client validation is already pending on this ticket.",
        });
      }
      if (err?.message === "VALIDATION_UNAVAILABLE") {
        return res.status(503).json({
          error:
            "Client validation moduunavailable. Ra : node scripts/run-ticket-resolution-validation-migration.js",
        });
      }
      console.error("POST /tickets/:id/resolve-with-validation:", err);
      res.status(500).json({
        error: "Error resolving ticket",
      });
    }
  },
);
router.post(
  "/:id/tags",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), body("label").notEmpty().isString(), body("color").optional().isString()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const label = String(req.body.label).trim().toLowerCase();
      const color = req.body.color || null;
      const ticketExists = await pool.query("SELECT id FROM v_b_tickets WHERE id = $1", [id]);
      if (ticketExists.rows.length === 0)
        return res.status(404).json({
          error: "Ticket not found",
        });
      const tagResult = await findOrCreateTicketTag(label, color);
      const linkResult = await pool.query(
        `INSERT INTO v_b_ticket_tag_links (ticket_id, tag_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, tag_id) DO NOTHING
         RETURNING tag_id`,
        [id, tagResult.id],
      );
      if (linkResult.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "tag_added",
          field: "tag",
          newValue: tagResult.label || label,
          actorUserId: req.user?.id || null,
          meta: {
            tagId: tagResult.id,
          },
        }).catch(() => {});
      }
      res.status(201).json(tagResult);
    } catch (err) {
      console.error("Error ajout tag ticket:", err);
      res.status(500).json({
        error: "Error adding tag",
      });
    }
  },
);
router.delete(
  "/:id/tags/:tagId",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), param("tagId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id, tagId } = req.params;
      const tagLookup = await pool.query(
        `SELECT t.label
         FROM v_b_ticket_tag_links l
         JOIN v_b_ticket_tags t ON t.id = l.tag_id
         WHERE l.ticket_id = $1 AND l.tag_id = $2
         LIMIT 1`,
        [id, tagId],
      );
      const deleted = await pool.query(
        "DELETE FROM v_b_ticket_tag_links WHERE ticket_id = $1 AND tag_id = $2 RETURNING tag_id",
        [id, tagId],
      );
      if (deleted.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "tag_removed",
          field: "tag",
          oldValue: tagLookup.rows[0]?.label || tagId,
          actorUserId: req.user?.id || null,
          meta: {
            tagId,
          },
        }).catch(() => {});
      }
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete tag ticket:", err);
      res.status(500).json({
        error: "Error deleting tag",
      });
    }
  },
);
router.post(
  "/:id/watchers",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), body("userId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id } = req.params;
      const { userId } = req.body;
      const insertResult = await pool.query(
        `INSERT INTO v_b_ticket_watchers (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING
         RETURNING user_id`,
        [id, userId],
      );
      if (insertResult.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "watcher_added",
          field: "watcher",
          newValue: userId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      res.status(201).json({
        success: true,
      });
    } catch (err) {
      console.error("Error ajout watcher:", err);
      res.status(500).json({
        error: "Error adding follower",
      });
    }
  },
);
router.delete(
  "/:id/watchers/:userId",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), param("userId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const { id, userId } = req.params;
      const deleted = await pool.query(
        "DELETE FROM v_b_ticket_watchers WHERE ticket_id = $1 AND user_id = $2 RETURNING user_id",
        [id, userId],
      );
      if (deleted.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "watcher_removed",
          field: "watcher",
          oldValue: userId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete watcher:", err);
      res.status(500).json({
        error: "Error deleting follower",
      });
    }
  },
);
router.post(
  "/:id/assignees",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), body("userId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasAssignees = await hasTicketAssigneesTable();
      if (!hasAssignees) {
        return res.status(400).json({
          error:
            "Multi-assignee support is not available (ticketing_multi_assignees_core migration not applied).",
        });
      }
      const { id } = req.params;
      const { userId } = req.body;
      const insertResult = await pool.query(
        `INSERT INTO v_b_ticket_assignees (ticket_id, user_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, user_id) DO NOTHING
         RETURNING user_id`,
        [id, userId],
      );
      await pool.query(
        `UPDATE v_b_tickets
         SET assigned_user_id = $1, updated_at = NOW()
         WHERE id = $2`,
        [userId, id],
      );
      if (insertResult.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "assignee_added",
          field: "assignee",
          newValue: userId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      await notifyInAppTicketAssigned({
        ticketId: id,
        assignedUserId: userId,
        assignedByUserId: req.user?.id || null,
      }).catch(() => {});
      await notifyTicketAssignedUsers({
        ticketId: id,
        userIds: [userId],
        assignedByUserId: req.user?.id || null,
        extraContext: {
          agent: req.user,
        },
      }).catch(() => {});
      res.status(201).json({
        success: true,
      });
    } catch (err) {
      console.error("Error adding assignee:", err);
      res.status(500).json({
        error: "Error adding assignee",
      });
    }
  },
);
router.delete(
  "/:id/assignees/:userId",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), param("userId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasAssignees = await hasTicketAssigneesTable();
      if (!hasAssignees) {
        return res.status(400).json({
          error:
            "Multi-assignee support is not available (ticketing_multi_assignees_core migration not applied).",
        });
      }
      const { id, userId } = req.params;
      const deleted = await pool.query(
        "DELETE FROM v_b_ticket_assignees WHERE ticket_id = $1 AND user_id = $2 RETURNING user_id",
        [id, userId],
      );
      const nextAssigneeResult = await pool.query(
        `SELECT user_id
         FROM v_b_ticket_assignees
         WHERE ticket_id = $1
         ORDER BY created_at DESC
         LIMIT 1`,
        [id],
      );
      const fallbackAssignedUserId =
        nextAssigneeResult.rows.length > 0 ? nextAssigneeResult.rows[0].user_id : null;
      await pool.query(
        `UPDATE v_b_tickets
         SET assigned_user_id = $1, updated_at = NOW()
         WHERE id = $2`,
        [fallbackAssignedUserId, id],
      );
      if (deleted.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "assignee_removed",
          field: "assignee",
          oldValue: userId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete assignee:", err);
      res.status(500).json({
        error: "Error deleting assignee",
      });
    }
  },
);
router.post(
  "/:id/assignee-teams",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), body("teamId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasAssigneeTeams = await hasTicketAssigneeTeamsTable();
      if (!hasAssigneeTeams) {
        return res.status(400).json({
          error:
            "Team assignee support is not available (ticket_assignee_teams migration not applied).",
        });
      }
      const { id } = req.params;
      const { teamId } = req.body;
      const teamExists = await pool.query(
        `SELECT id, name FROM v_b_teams WHERE id = $1 AND COALESCE(is_active, TRUE) = TRUE`,
        [teamId],
      );
      if (teamExists.rows.length === 0) {
        return res.status(404).json({ error: "Team not found." });
      }
      const insertResult = await pool.query(
        `INSERT INTO v_b_ticket_assignee_teams (ticket_id, team_id, created_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (ticket_id, team_id) DO NOTHING
         RETURNING team_id`,
        [id, teamId],
      );
      if (insertResult.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "assignee_team_added",
          field: "assignee_team",
          newValue: teamId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
        const memberIds = await listTeamMemberUserIds([teamId]);
        for (const userId of memberIds) {
          await notifyInAppTicketAssigned({
            ticketId: id,
            assignedUserId: userId,
            assignedByUserId: req.user?.id || null,
          }).catch(() => {});
        }
        if (memberIds.length > 0) {
          await notifyTicketAssignedUsers({
            ticketId: id,
            userIds: memberIds,
            assignedByUserId: req.user?.id || null,
            extraContext: { agent: req.user },
          }).catch(() => {});
        }
      }
      res.status(201).json({
        success: true,
        team: {
          team_id: teamId,
          name: teamExists.rows[0].name,
        },
      });
    } catch (err) {
      console.error("Error adding assignee team:", err);
      res.status(500).json({
        error: "Error adding assignee team",
      });
    }
  },
);
router.delete(
  "/:id/assignee-teams/:teamId",
  verifyJWT,
  requireAnyPermission("tickets.view", "sales.view"),
  [param("id").isUUID(), param("teamId").isUUID()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const hasAssigneeTeams = await hasTicketAssigneeTeamsTable();
      if (!hasAssigneeTeams) {
        return res.status(400).json({
          error:
            "Team assignee support is not available (ticket_assignee_teams migration not applied).",
        });
      }
      const { id, teamId } = req.params;
      const deleted = await pool.query(
        `DELETE FROM v_b_ticket_assignee_teams WHERE ticket_id = $1 AND team_id = $2 RETURNING team_id`,
        [id, teamId],
      );
      if (deleted.rows.length > 0) {
        await logTicketActivity({
          ticketId: id,
          action: "assignee_team_removed",
          field: "assignee_team",
          oldValue: teamId,
          actorUserId: req.user?.id || null,
        }).catch(() => {});
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Failed to delete assignee team:", err);
      res.status(500).json({
        error: "Error deleting assignee team",
      });
    }
  },
);
export default router;
