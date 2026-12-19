import fs from "fs";
import path from "path";
import multer from "multer";
import { pool } from "../../database/db.js";
import { loadAuthorProfilesByUserIds } from "../../utils/auth/userAvatar.js";
import { dispatchNotificationEvent } from "../notifications/notificationDispatcher.js";
import {
  notifyTicketCommented,
  notifyTicketCreatedAck,
  notifyTicketCreatedAgents,
  notifyTicketAssignedUsers,
} from "../notifications/systemNotificationService.js";
import {
  notifyInAppTicketCommented,
  notifyInAppTicketCreated,
} from "../notifications/userNotificationService.js";
import {
  getTicketSatisfaction,
  submitPortalTicketSatisfaction,
  updatePortalTicketSatisfaction,
  hasSatisfactionTable,
} from "../tickets/ticketSatisfactionService.js";
import {
  ensureTicketStatusMatchesValidation,
  getTicketResolutionValidation,
  reconcileStalePendingResolutionValidation,
  submitPortalResolutionValidation,
  hasResolutionValidationTable,
} from "../tickets/ticketResolutionValidationService.js";
import { buildSlaInfoForTicket, loadClientContrat } from "../../utils/tickets/ticketSla.js";
import { isCommunity } from "../../utils/platform/edition.js";
import {
  SUPPORT_TICKET_SQL,
  SUPPORT_TICKET_SQL_PLAIN,
} from "../../utils/tickets/ticketEditionGuard.js";
import {
  isPortalSupervisor,
  normalizePortalTicketRole,
} from "../../utils/portal/portalTicketRole.js";
import { ensurePortalTicketRoleSchema } from "../schema/ensurePortalTicketRoleSchema.js";
import { recordTicketCommentRevision } from "../tickets/ticketCommentRevisions.js";
import { isSalesTicket } from "../tickets/supportCredits.js";
import {
  applyFormTicketTargets,
  loadFormFieldMetaByKey,
  loadFormTicketTargetsConfig,
  mergeCreateOptionsFromTargets,
  normalizeTicketTargets,
  resolveAssigneeUserIds,
  resolveMatchingRules,
} from "../tickets/salesFormTicketTargets.js";
const TICKET_UPLOAD_DIR = path.resolve(process.cwd(), "uploads", "tickets");
fs.mkdirSync(TICKET_UPLOAD_DIR, {
  recursive: true,
});
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".doc",
  ".docx",
  ".csv",
  ".xls",
  ".xlsx",
]);
export const portalAttachmentUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, TICKET_UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const safeName = String(file.originalname || "attachment")
        .replace(/[^\w.-]+/g, "_")
        .slice(0, 120);
      cb(null, `${Date.now()}-${safeName}`);
    },
  }),
  limits: {
    fileSize: 15 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
      return cb(
        new Error(
          "File type not allowed. Accepted formats: PDF, JPG, PNG, DOC, DOCX, CSV, XLS, XLSX.",
        ),
      );
    }
    cb(null, true);
  },
});
const SYSTEM_COMMENT_PREFIXES = [
  "[Linked ticket]",
  "[Split ticket]",
  "[Linked equipment]",
  "[Side conversation]",
  "[Resolution]",
  "[Resolution auto-close]",
  "[Resolution auto-clôture]",
  "[Resolution client]",
  "[Resolution client accepted]",
  "[Resolution client acceptée]",
];
function isSystemComment(content) {
  const text = String(content || "").trim();
  return SYSTEM_COMMENT_PREFIXES.some((prefix) => text.startsWith(prefix));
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
function buildPortalTicketDescription(baseDescription, { attemptedActions, issueNature } = {}) {
  const parts = [String(baseDescription || "").trim()];
  const attempted = String(attemptedActions || "").trim();
  if (attempted) {
    parts.push("", "--- Actions already attempted ---", attempted);
  }
  const natureLabels = {
    hardware: "Hardware",
    software: "Software",
    unsure: "Not specified",
  };
  const natureKey = String(issueNature || "").trim();
  if (natureKey && natureKey !== "unsure") {
    parts.push("", "--- Issue type ---", natureLabels[natureKey] || natureKey);
  }
  return (
    parts
      .filter((line, index) => line !== "" || index === 0)
      .join("\n")
      .trim() || null
  );
}
function buildLinkedEquipmentComment(equipment, clientId) {
  const safeName = String(equipment?.name || equipment?.model || "Equipment").replace(
    /[\\\]]/g,
    "",
  );
  const safeType = String(equipment?.type || "").replace(/[\\\]]/g, "");
  const safeClientId = String(clientId || "").replace(/[\\\]]/g, "");
  return (
    `[Linked equipment] [event:added] [equipment_id:${equipment.id}] [name:${safeName}] [type:${safeType}] ` +
    `[client_id:${safeClientId}] [warranty:] [licenses:]`
  );
}
function buildLinkedTicketComment(ticket) {
  const safeTitle = String(ticket?.title || "Linked ticket").replace(/[\\\]]/g, "");
  const safeNumber = String(ticket?.ticket_number || ticket?.id || "").replace(/[\\\]]/g, "");
  return (
    `[Linked ticket] [event:added] [linked_ticket_id:${ticket.id}] ` +
    `[ticket_number:${safeNumber}] [title:${safeTitle}]`
  );
}
async function insertInternalTicketComment(ticketId, userId, content) {
  const trimmed = String(content || "").trim();
  if (!trimmed) return;
  await pool.query(
    `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
     VALUES ($1, $2, $3, true, NOW())`,
    [ticketId, userId || null, trimmed],
  );
}
async function assertPortalLinkedTicket(clientId, ticketId, scope = {}) {
  if (!ticketId) return null;
  const ticket = await assertPortalTicketAccess(clientId, ticketId, scope);
  if (!ticket) return null;
  return {
    id: ticket.id,
    ticket_number: ticket.ticket_number,
    title: ticket.title,
    status: ticket.status,
    type: ticket.type,
    client_id: ticket.client_id,
  };
}
async function hasTicketColumn(columnName) {
  const key = String(columnName || "").trim();
  if (!key) return false;
  try {
    const { rows } = await pool.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'v_b_tickets'
         AND column_name = $1
       LIMIT 1`,
      [key],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
async function portalEquipmentInfoSelect(alias = "t") {
  if (!(await hasTicketColumn("equipment_info"))) return "";
  return `, ${alias}.equipment_info`;
}
async function hasRequesterContactColumn() {
  return hasTicketColumn("requester_contact_id");
}
async function hasCommentColumn(columnName) {
  const key = String(columnName || "").trim();
  if (!key) return false;
  try {
    const { rows } = await pool.query(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'v_b_ticket_comments'
         AND column_name = $1
       LIMIT 1`,
      [key],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
function commentUpdatedAtSelectSql(hasCommentUpdatedAt) {
  return hasCommentUpdatedAt ? "updated_at" : "NULL::timestamptz AS updated_at";
}
function isPortalTicketLockedForEdits(status) {
  const normalized = String(status || "").toLowerCase();
  return normalized === "closed" || normalized === "resolved";
}
function mapPortalStatus(status) {
  return status === "open" ? "new" : status;
}
function mapPortalValidationMeta(row) {
  if (!row?.validation_outcome && !row?.auto_close_at && !row?.resolution_reason) return null;
  return {
    isPending: String(row.validation_outcome || row.outcome || "") === "pending",
    autoCloseAt: row.auto_close_at || null,
    resolutionReason: row.resolution_reason || "",
    requestedAt: row.requested_at || null,
  };
}
function parsePortalEquipmentInfo(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function mapPortalListRow(row) {
  const resolutionValidation = mapPortalValidationMeta(row);
  return {
    id: row.id,
    ticket_number: row.ticket_number,
    title: row.title,
    status: mapPortalStatus(row.status),
    priority: row.priority,
    type: row.type,
    channel: row.channel,
    created_at: row.created_at,
    updated_at: row.updated_at,
    requester_contact_id: row.requester_contact_id ?? null,
    requester_name: String(row.requester_name || "").trim() || null,
    hasSatisfaction: Boolean(row.has_satisfaction),
    equipment_info: parsePortalEquipmentInfo(row.equipment_info),
    ...(resolutionValidation?.isPending
      ? {
          resolutionValidation,
        }
      : {}),
  };
}
function portalCol(alias, name) {
  return alias ? `${alias}.${name}` : name;
}
async function portalRequesterSql(alias = "t") {
  if (!(await hasRequesterContactColumn())) {
    return {
      select: ", NULL::text AS requester_name",
      join: "",
    };
  }
  return {
    select: `, NULLIF(TRIM(CONCAT(COALESCE(reqc.prenom, ''), ' ', COALESCE(reqc.nom, ''))), '') AS requester_name`,
    join: `LEFT JOIN v_b_contacts reqc ON reqc.id = ${alias}.requester_contact_id`,
  };
}
async function appendPortalTicketScope(where, params, scope = {}, alias = "t") {
  if (isCommunity()) {
    where.push(alias ? SUPPORT_TICKET_SQL : SUPPORT_TICKET_SQL_PLAIN);
  }
  if (isPortalSupervisor(scope.portalRole)) return;
  const parts = [];
  if (scope.contactId && (await hasRequesterContactColumn())) {
    params.push(scope.contactId);
    parts.push(`${portalCol(alias, "requester_contact_id")} = $${params.length}`);
  }
  if (scope.userId) {
    params.push(scope.userId);
    parts.push(`${portalCol(alias, "requester_user_id")} = $${params.length}`);
  }
  if (!parts.length) {
    where.push("FALSE");
    return;
  }
  where.push(`(${parts.join(" OR ")})`);
}
function buildPortalTicketSoftDeleteClauses(alias = "") {
  const prefix = alias ? `${alias}.` : "";
  return {
    async clauses() {
      const parts = [];
      if (await hasTicketColumn("deleted_at")) parts.push(`${prefix}deleted_at IS NULL`);
      if (await hasTicketColumn("is_deleted")) {
        parts.push(`COALESCE(${prefix}is_deleted, false) = false`);
      }
      return parts;
    },
  };
}
function mapPortalComment(row, attachments = [], authorProfile = null) {
  const authorLabel =
    authorProfile && typeof authorProfile === "object" ? authorProfile.display_name : authorProfile;
  return {
    id: row.id,
    content: row.content,
    is_internal: false,
    created_at: row.created_at,
    updated_at: row.updated_at || null,
    author_user_id: row.author_user_id || null,
    author_name: authorLabel || "Support",
    author_avatar:
      authorProfile && typeof authorProfile === "object" ? authorProfile.avatar || null : null,
    attachments: attachments.map((file) => ({
      id: file.id,
      file_name: file.file_name,
      file_path: file.file_path,
      mime_type: file.mime_type,
      file_size: file.file_size,
      created_at: file.created_at,
    })),
  };
}
export async function getPortalUserContext(userId) {
  await ensurePortalTicketRoleSchema();
  const { rows } = await pool.query(
    `SELECT id, email, username, client_id, contact_id, COALESCE(portal_role, 'user') AS portal_role
     FROM v_b_users
     WHERE id = $1
     LIMIT 1`,
    [userId],
  );
  const row = rows[0] || null;
  if (!row) return null;
  return {
    ...row,
    portal_role: normalizePortalTicketRole(row.portal_role),
  };
}
async function countPortalTicketsPendingValidation(clientId, scope = {}) {
  if (!(await hasResolutionValidationTable())) return 0;
  const softDelete = buildPortalTicketSoftDeleteClauses("t");
  const softDeleteClauses = await softDelete.clauses();
  const params = [clientId];
  const where = [
    "t.client_id = $1",
    "LOWER(t.status) = 'resolved'",
    "v.outcome = 'pending'",
    ...softDeleteClauses,
  ];
  await appendPortalTicketScope(where, params, scope, "t");
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM v_b_ticket_resolution_validations v
     INNER JOIN v_b_tickets t ON t.id = v.ticket_id
     WHERE ${where.join(" AND ")}`,
    params,
  );
  return Number(rows[0]?.total) || 0;
}
async function countPortalTicketsPendingClientResponse(clientId, scope = {}) {
  const softDelete = buildPortalTicketSoftDeleteClauses("t");
  const softDeleteClauses = await softDelete.clauses();
  const params = [clientId];
  const where = ["t.client_id = $1", "LOWER(t.status) = 'pending'", ...softDeleteClauses];
  await appendPortalTicketScope(where, params, scope, "t");
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM v_b_tickets t
     WHERE ${where.join(" AND ")}`,
    params,
  );
  return Number(rows[0]?.total) || 0;
}
/** Tickets encore ouverts (ni résolus ni clos), sur tout l'historique visible du contact. */
export async function countPortalTicketsOpen(clientId, scope = {}) {
  const softDelete = buildPortalTicketSoftDeleteClauses("t");
  const softDeleteClauses = await softDelete.clauses();
  const params = [clientId];
  const where = [
    "t.client_id = $1",
    "LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed')",
    ...softDeleteClauses,
  ];
  await appendPortalTicketScope(where, params, scope, "t");
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM v_b_tickets t
     WHERE ${where.join(" AND ")}`,
    params,
  );
  return Number(rows[0]?.total) || 0;
}
export async function countPortalTicketsActionRequired(clientId, scope = {}) {
  const [validationCount, pendingCount] = await Promise.all([
    countPortalTicketsPendingValidation(clientId, scope),
    countPortalTicketsPendingClientResponse(clientId, scope),
  ]);
  return validationCount + pendingCount;
}
async function listPortalTicketsPendingClientResponse(
  clientId,
  { search, limit = 50, offset = 0, contactId, userId, portalRole } = {},
) {
  return listPortalTickets(clientId, {
    status: "pending",
    search,
    limit,
    offset,
    contactId,
    userId,
    portalRole,
  });
}
export async function listPortalTicketsActionRequired(
  clientId,
  { search, limit = 50, offset = 0, contactId, userId, portalRole } = {},
) {
  const scope = {
    contactId,
    userId,
    portalRole,
  };
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const [validationRows, pendingRows] = await Promise.all([
    listPortalTicketsPendingValidation(clientId, {
      search,
      limit: safeLimit,
      ...scope,
    }),
    listPortalTicketsPendingClientResponse(clientId, {
      search,
      limit: safeLimit,
      ...scope,
    }),
  ]);
  const merged = [...validationRows, ...pendingRows];
  merged.sort((a, b) => {
    const ta = new Date(a.updated_at || a.created_at || 0).getTime();
    const tb = new Date(b.updated_at || b.created_at || 0).getTime();
    return tb - ta;
  });
  return merged.slice(0, safeLimit);
}
async function listPortalTicketsPendingValidation(
  clientId,
  { search, limit = 50, offset = 0, contactId, userId, portalRole } = {},
) {
  if (!(await hasResolutionValidationTable())) return [];
  const softDelete = buildPortalTicketSoftDeleteClauses("t");
  const softDeleteClauses = await softDelete.clauses();
  const params = [clientId];
  const where = [
    "t.client_id = $1",
    "LOWER(t.status) = 'resolved'",
    "v.outcome = 'pending'",
    ...softDeleteClauses,
  ];
  await appendPortalTicketScope(
    where,
    params,
    {
      contactId,
      userId,
      portalRole,
    },
    "t",
  );
  if (search) {
    params.push(`%${String(search).trim()}%`);
    where.push(
      `(t.title ILIKE $${params.length} OR CAST(t.ticket_number AS TEXT) ILIKE $${params.length})`,
    );
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  params.push(safeLimit, safeOffset);
  const hasSatTable = await hasSatisfactionTable();
  const satJoin = hasSatTable
    ? "LEFT JOIN v_b_ticket_satisfaction sat ON sat.ticket_id = t.id"
    : "";
  const satSelect = hasSatTable
    ? ", (sat.id IS NOT NULL) AS has_satisfaction"
    : ", false AS has_satisfaction";
  const equipmentSelect = await portalEquipmentInfoSelect("t");
  const requesterSql = await portalRequesterSql("t");
  const { rows } = await pool.query(
    `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.type, t.channel,
            t.created_at, t.updated_at, t.requester_contact_id
            ${requesterSql.select}
            ${equipmentSelect},
            v.outcome AS validation_outcome, v.auto_close_at, v.resolution_reason, v.requested_at
            ${satSelect}
     FROM v_b_ticket_resolution_validations v
     INNER JOIN v_b_tickets t ON t.id = v.ticket_id
     ${requesterSql.join}
     ${satJoin}
     WHERE ${where.join(" AND ")}
     ORDER BY v.requested_at ASC NULLS LAST, t.updated_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return rows.map(mapPortalListRow);
}
export async function listPortalTickets(
  clientId,
  { status, search, limit = 50, offset = 0, contactId, userId, portalRole } = {},
) {
  if (status === "pending_validation") {
    return listPortalTicketsPendingValidation(clientId, {
      search,
      limit,
      offset,
      contactId,
      userId,
      portalRole,
    });
  }
  const hasDeletedAt = await hasTicketColumn("deleted_at");
  const hasIsDeleted = await hasTicketColumn("is_deleted");
  const params = [clientId];
  const where = ["t.client_id = $1"];
  if (hasDeletedAt) where.push("t.deleted_at IS NULL");
  if (hasIsDeleted) where.push("COALESCE(t.is_deleted, false) = false");
  await appendPortalTicketScope(
    where,
    params,
    {
      contactId,
      userId,
      portalRole,
    },
    "t",
  );
  if (status) {
    const normalized = status === "new" ? "open" : status;
    params.push(normalized);
    where.push(`t.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${String(search).trim()}%`);
    where.push(
      `(t.title ILIKE $${params.length} OR CAST(t.ticket_number AS TEXT) ILIKE $${params.length})`,
    );
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  params.push(safeLimit, safeOffset);
  const hasSatTable = await hasSatisfactionTable();
  const satJoin = hasSatTable
    ? "LEFT JOIN v_b_ticket_satisfaction sat ON sat.ticket_id = t.id"
    : "";
  const satSelect = hasSatTable
    ? ", (sat.id IS NOT NULL) AS has_satisfaction"
    : ", false AS has_satisfaction";
  const hasValidationTable = await hasResolutionValidationTable();
  const validationJoin = hasValidationTable
    ? `LEFT JOIN LATERAL (
         SELECT outcome, auto_close_at, resolution_reason, requested_at
         FROM v_b_ticket_resolution_validations
         WHERE ticket_id = t.id
         ORDER BY
           CASE WHEN outcome = 'pending' THEN 0 ELSE 1 END,
           requested_at DESC NULLS LAST
         LIMIT 1
       ) v ON true`
    : "";
  const validationSelect = hasValidationTable
    ? ", v.outcome AS validation_outcome, v.auto_close_at, v.resolution_reason, v.requested_at"
    : "";
  const equipmentSelect = await portalEquipmentInfoSelect("t");
  const requesterSql = await portalRequesterSql("t");
  const { rows } = await pool.query(
    `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.type, t.channel,
            t.created_at, t.updated_at, t.requester_contact_id
            ${requesterSql.select}
            ${equipmentSelect}
            ${validationSelect}
            ${satSelect}
     FROM v_b_tickets t
     ${requesterSql.join}
     ${validationJoin}
     ${satJoin}
     WHERE ${where.join(" AND ")}
     ORDER BY t.updated_at DESC NULLS LAST, t.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return rows.map(mapPortalListRow);
}
async function assertPortalTicketAccess(clientId, ticketId, scope = {}) {
  const hasDeletedAt = await hasTicketColumn("deleted_at");
  const hasIsDeleted = await hasTicketColumn("is_deleted");
  const params = [ticketId, clientId];
  const where = ["id = $1", "client_id = $2"];
  if (hasDeletedAt) where.push("deleted_at IS NULL");
  if (hasIsDeleted) where.push("COALESCE(is_deleted, false) = false");
  await appendPortalTicketScope(where, params, scope, "");
  const { rows } = await pool.query(
    `SELECT id, ticket_number, title, description, status, priority, type, channel,
            client_id, requester_contact_id, created_at, updated_at, closed_at, resolved_at
     FROM v_b_tickets
     WHERE ${where.join(" AND ")}
     LIMIT 1`,
    params,
  );
  return rows[0] || null;
}
export async function assertPortalTicketVisible(clientId, ticketId, scope = {}) {
  return assertPortalTicketAccess(clientId, ticketId, scope);
}
async function resolveAuthorProfiles(userIds = []) {
  return loadAuthorProfilesByUserIds(userIds);
}
async function resolveRequesterName(contactId) {
  if (!contactId) return null;
  try {
    const { rows } = await pool.query(
      `SELECT NULLIF(TRIM(CONCAT(COALESCE(prenom, ''), ' ', COALESCE(nom, ''))), '') AS requester_name
       FROM v_b_contacts WHERE id = $1 LIMIT 1`,
      [contactId],
    );
    return rows[0]?.requester_name || null;
  } catch {
    return null;
  }
}
export async function getPortalTicketDetail(clientId, ticketId, scope = {}) {
  const ticket = await assertPortalTicketAccess(clientId, ticketId, scope);
  if (!ticket) return null;
  await ensureTicketStatusMatchesValidation(ticketId).catch((err) => {
    console.error(`[portal] ensureTicketStatusMatchesValidation ${ticketId}:`, err.message);
  });
  const refreshedTicket = await assertPortalTicketAccess(clientId, ticketId, scope);
  if (!refreshedTicket) return null;
  await reconcileStalePendingResolutionValidation(ticketId, refreshedTicket.status).catch((err) => {
    console.error(`[portal] reconcileStalePendingResolutionValidation ${ticketId}:`, err.message);
  });
  const hasCommentUpdatedAt = await hasCommentColumn("updated_at");
  const commentsResult = await pool.query(
    `SELECT id, ticket_id, author_user_id, content, is_internal, created_at, ${commentUpdatedAtSelectSql(hasCommentUpdatedAt)}
     FROM v_b_ticket_comments
     WHERE ticket_id = $1 AND is_internal = false
     ORDER BY created_at ASC`,
    [ticketId],
  );
  const publicComments = commentsResult.rows.filter((row) => !isSystemComment(row.content));
  const attachmentsResult = await pool.query(
    `SELECT id, ticket_id, comment_id, file_name, file_path, mime_type, file_size, created_at
     FROM v_b_ticket_attachments
     WHERE ticket_id = $1
     ORDER BY created_at ASC`,
    [ticketId],
  );
  const attachmentsByComment = new Map();
  const descriptionAttachments = [];
  attachmentsResult.rows.forEach((file) => {
    if (!file.comment_id) {
      descriptionAttachments.push(file);
      return;
    }
    const key = String(file.comment_id);
    const bucket = attachmentsByComment.get(key) || [];
    bucket.push(file);
    attachmentsByComment.set(key, bucket);
  });
  const authorMap = await resolveAuthorProfiles(publicComments.map((row) => row.author_user_id));
  const satisfaction = await getTicketSatisfaction(ticketId);
  const resolutionValidation = await getTicketResolutionValidation(ticketId);
  return {
    id: refreshedTicket.id,
    ticket_number: refreshedTicket.ticket_number,
    title: refreshedTicket.title,
    description: refreshedTicket.description,
    attachments: descriptionAttachments,
    status: mapPortalStatus(refreshedTicket.status),
    priority: refreshedTicket.priority,
    type: refreshedTicket.type,
    channel: refreshedTicket.channel,
    client_id: refreshedTicket.client_id,
    requester_contact_id: refreshedTicket.requester_contact_id,
    requester_name: await resolveRequesterName(refreshedTicket.requester_contact_id),
    created_at: refreshedTicket.created_at,
    updated_at: refreshedTicket.updated_at,
    closed_at: refreshedTicket.closed_at,
    resolved_at: refreshedTicket.resolved_at,
    comments: publicComments.map((row) =>
      mapPortalComment(
        row,
        attachmentsByComment.get(String(row.id)) || [],
        authorMap.get(String(row.author_user_id)) || null,
      ),
    ),
    satisfaction,
    resolutionValidation,
  };
}
export async function createPortalTicket({
  clientId,
  contactId,
  userId,
  portalRole = "user",
  title,
  description,
  priority = "normal",
  type = "incident",
  contactSlots = [],
  equipmentInfo = {
    concerned: false,
  },
  supportFormData = null,
  linkedTicketId = null,
  attemptedActions = "",
  issueNature = "",
}) {
  const hasRequesterContact = await hasRequesterContactColumn();
  const hasContactSlots = await hasTicketColumn("contact_slots");
  const hasEquipmentInfo = await hasTicketColumn("equipment_info");
  const hasSupportFormData = await hasTicketColumn("support_form_data");
  const hasSlaInfo = await hasTicketColumn("sla_info");
  const normalizedContactSlots = normalizeContactSlots(contactSlots);
  const normalizedEquipmentInfo = normalizeEquipmentInfo(equipmentInfo);
  const fullDescription = buildPortalTicketDescription(description, {
    attemptedActions,
    issueNature,
  });

  const formId = supportFormData?.formId ? String(supportFormData.formId).trim() : "";
  const formFieldValues =
    supportFormData?.values && typeof supportFormData.values === "object"
      ? supportFormData.values
      : {};
  let formCategorySlug = supportFormData?.categorySlug
    ? String(supportFormData.categorySlug).trim()
    : "";
  let formKind = supportFormData?.kind ? String(supportFormData.kind).trim() : "";
  let matchedRule = null;
  let ruleTargets = normalizeTicketTargets({});
  let formTargetContext = {
    values: formFieldValues,
    fieldsByKey: {},
  };

  if (formId) {
    try {
      const formRow = await pool.query(
        `SELECT category_slug, kind
           FROM v_b_support_form_definitions
          WHERE id = $1
          LIMIT 1`,
        [formId],
      );
      const row = formRow.rows?.[0];
      if (row) {
        if (!formCategorySlug) formCategorySlug = String(row.category_slug || "").trim();
        if (!formKind) formKind = String(row.kind || "").trim();
      }
    } catch (err) {
      console.warn("[portal] load support form meta:", err?.message || err);
    }

    try {
      const targetsConfig = await loadFormTicketTargetsConfig(formId, { family: "support" });
      const matchingRules = resolveMatchingRules(targetsConfig, formFieldValues);
      if (matchingRules.length === 0) {
        matchedRule = {
          id: "fallback",
          label: "Ticket principal",
          targets: normalizeTicketTargets({}),
        };
        ruleTargets = normalizeTicketTargets({});
      } else {
        matchedRule = matchingRules[0];
        // Portal creates a single ticket: merge assignees/teams/watchers from all matched rules.
        const merged = normalizeTicketTargets(matchingRules[0].targets || {});
        for (const rule of matchingRules.slice(1)) {
          const next = normalizeTicketTargets(rule.targets || {});
          if (!merged.priority && next.priority) merged.priority = next.priority;
          if (!merged.status && next.status) merged.status = next.status;
          if (!merged.categorySlug && next.categorySlug) merged.categorySlug = next.categorySlug;
          merged.assigneeUserIds = [
            ...new Set([...merged.assigneeUserIds, ...next.assigneeUserIds]),
          ];
          merged.watcherUserIds = [...new Set([...merged.watcherUserIds, ...next.watcherUserIds])];
          merged.teamIds = [...new Set([...merged.teamIds, ...next.teamIds])];
          merged.assigneeFieldKeys = [
            ...new Set([...merged.assigneeFieldKeys, ...next.assigneeFieldKeys]),
          ];
          merged.watcherFieldKeys = [
            ...new Set([...merged.watcherFieldKeys, ...next.watcherFieldKeys]),
          ];
        }
        ruleTargets = merged;
      }
      const fieldsByKey = await loadFormFieldMetaByKey(formId, { family: "support" });
      formTargetContext = {
        values: formFieldValues,
        fieldsByKey,
      };
    } catch (err) {
      console.warn("[portal] load support form targets:", err?.message || err);
    }
  }

  const incomingPriority = ["low", "normal", "high", "urgent"].includes(priority)
    ? priority
    : "normal";
  const mergedCreate = mergeCreateOptionsFromTargets(ruleTargets, {
    priority: incomingPriority,
    status: "open",
  });
  const ticketPriority = ["low", "normal", "high", "urgent"].includes(mergedCreate.priority)
    ? mergedCreate.priority
    : incomingPriority;
  const resolvedTypeCandidate = formKind || type;
  const ticketType = ["incident", "demande", "request", "probleme", "changement"].includes(
    resolvedTypeCandidate,
  )
    ? resolvedTypeCandidate
    : "incident";
  let ticketCategory = String(ruleTargets.categorySlug || formCategorySlug || "").trim();
  // Community: a « prestation-* » / « installation-* » request would be a Services & installations
  // ticket (Veritas Pro). The client's request still arrives, as a support request.
  if (isCommunity() && isSalesTicket(ticketType, ticketCategory)) ticketCategory = "";

  let resolvedAssignedUserId = null;
  if (formId) {
    try {
      const targetAssigneeIds = await resolveAssigneeUserIds(ruleTargets, formTargetContext);
      if (targetAssigneeIds.length > 0) resolvedAssignedUserId = targetAssigneeIds[0];
    } catch (err) {
      console.warn("[portal] resolve form assignees:", err?.message || err);
    }
  }

  const ticketSupportFormData =
    supportFormData && typeof supportFormData === "object"
      ? {
          ...supportFormData,
          kind: formKind || supportFormData.kind || ticketType,
          categorySlug: formCategorySlug || supportFormData.categorySlug || ticketCategory || null,
          targetRuleId: matchedRule?.id || null,
          targetRuleLabel: matchedRule?.label || null,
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
    String(title).trim(),
    fullDescription,
    "open",
    ticketPriority,
    ticketType,
    ticketCategory,
    "web",
    clientId,
  ];
  if (hasRequesterContact) {
    columns.push("requester_contact_id");
    values.push(contactId || null);
  }
  columns.push("requester_user_id", "assigned_user_id", "created_by");
  values.push(userId || null, resolvedAssignedUserId || null, userId || null);
  if (hasContactSlots) {
    columns.push("contact_slots");
    values.push(JSON.stringify(normalizedContactSlots));
  }
  if (hasEquipmentInfo) {
    columns.push("equipment_info");
    values.push(JSON.stringify(normalizedEquipmentInfo));
  }
  if (hasSupportFormData && ticketSupportFormData) {
    columns.push("support_form_data");
    values.push(JSON.stringify(ticketSupportFormData));
  }
  if (hasSlaInfo && !isCommunity()) {
    const clientContrat = await loadClientContrat(clientId);
    const slaInfo = await buildSlaInfoForTicket({
      priority: ticketPriority,
      clientContrat,
      createdAt: new Date(),
    });
    columns.push("sla_info");
    values.push(JSON.stringify(slaInfo));
  }
  columns.push("created_at", "updated_at");
  const placeholders = values.map((_, idx) => `$${idx + 1}`);
  placeholders.push("NOW()", "NOW()");
  const result = await pool.query(
    `INSERT INTO v_b_tickets (${columns.join(", ")})
     VALUES (${placeholders.join(", ")})
     RETURNING *`,
    values,
  );
  let created = result.rows[0];
  await pool.query(
    `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
     VALUES ($1, NULL, $2, $3, $4, NOW())`,
    [created.id, created.status, userId || null, "Created through the client portal"],
  );

  if (formId) {
    try {
      const appliedTargets = await applyFormTicketTargets(
        created.id,
        ruleTargets,
        formTargetContext,
      );
      if (
        Array.isArray(appliedTargets?.assigneeUserIds) &&
        appliedTargets.assigneeUserIds.length > 0
      ) {
        await notifyTicketAssignedUsers({
          ticketId: created.id,
          userIds: appliedTargets.assigneeUserIds,
          assignedByUserId: userId || null,
          extraContext: {
            agent: {
              id: userId || null,
            },
          },
        }).catch(() => {});
      }
      const refreshed = await pool.query(`SELECT * FROM v_b_tickets WHERE id = $1`, [created.id]);
      if (refreshed.rows[0]) created = refreshed.rows[0];
    } catch (err) {
      console.warn("[portal] apply support form targets:", err?.message || err);
    }
  }

  if (
    normalizedEquipmentInfo.concerned &&
    normalizedEquipmentInfo.source === "veritas" &&
    normalizedEquipmentInfo.equipmentId
  ) {
    await insertInternalTicketComment(
      created.id,
      userId,
      buildLinkedEquipmentComment(
        {
          id: normalizedEquipmentInfo.equipmentId,
          name: normalizedEquipmentInfo.name,
          type: normalizedEquipmentInfo.type,
        },
        normalizedEquipmentInfo.clientId || clientId,
      ),
    ).catch(() => {});
  }
  const linkedTicket = linkedTicketId
    ? await assertPortalLinkedTicket(clientId, linkedTicketId, {
        contactId,
        userId,
        portalRole,
      })
    : null;
  if (linkedTicket) {
    await insertInternalTicketComment(
      created.id,
      userId,
      buildLinkedTicketComment(linkedTicket),
    ).catch(() => {});
  }
  await dispatchNotificationEvent({
    source: "tickets",
    element: "created",
    enterpriseId: String(clientId || ""),
    user: {
      id: userId,
    },
    context: {
      ticket: created,
      entreprise: {
        id: String(clientId || ""),
      },
    },
  }).catch(() => {});
  await notifyTicketCreatedAck(created.id).catch(() => {});
  await notifyTicketCreatedAgents(created.id, {
    user: {
      id: userId,
    },
  }).catch(() => {});
  await notifyInAppTicketCreated({
    ticketId: created.id,
    createdByUserId: userId || null,
  }).catch(() => {});
  return mapPortalListRow(created);
}
export async function addPortalTicketComment({
  clientId,
  ticketId,
  userId,
  content,
  files = [],
  contactId,
  portalRole,
}) {
  const ticket = await assertPortalTicketAccess(clientId, ticketId, {
    contactId,
    userId,
    portalRole,
  });
  if (!ticket) return null;
  if (String(ticket.status || "").toLowerCase() === "closed") {
    const err = new Error("TICKET_CLOSED");
    throw err;
  }
  const trimmed = String(content || "").trim();
  if (!trimmed && files.length === 0) {
    const err = new Error("EMPTY_COMMENT");
    throw err;
  }
  const result = await pool.query(
    `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
     VALUES ($1, $2, $3, false, NOW())
     RETURNING *`,
    [ticketId, userId || null, trimmed],
  );
  const createdComment = result.rows[0];
  const savedAttachments = [];
  for (const file of files) {
    const relativePath = `/uploads/tickets/${path.basename(file.path)}`;
    const attachmentResult = await pool.query(
      `INSERT INTO v_b_ticket_attachments
        (ticket_id, comment_id, uploaded_by, file_name, file_path, mime_type, file_size, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING *`,
      [
        ticketId,
        createdComment.id,
        userId || null,
        file.originalname || path.basename(file.path),
        relativePath,
        file.mimetype || "application/octet-stream",
        Number(file.size || 0),
      ],
    );
    savedAttachments.push(attachmentResult.rows[0]);
  }
  await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [ticketId]);
  await dispatchNotificationEvent({
    source: "tickets",
    element: "commented",
    enterpriseId: String(clientId || ""),
    user: {
      id: userId,
    },
    context: {
      ticket: {
        id: ticketId,
      },
      comment: createdComment,
      entreprise: {
        id: String(clientId || ""),
      },
    },
  }).catch(() => {});
  await notifyInAppTicketCommented({
    ticketId,
    commentId: createdComment.id,
    authorUserId: userId || null,
    isInternal: false,
    contentPreview: trimmed,
  }).catch(() => {});
  await notifyTicketCommented({
    ticketId,
    authorUserId: userId || null,
    isInternal: false,
    extraContext: {
      comment: {
        author: "Portail client",
        preview: trimmed.replace(/\s+/g, " ").slice(0, 140),
      },
    },
  }).catch(() => {});
  const authorMap = await resolveAuthorProfiles([userId]);
  return mapPortalComment(
    createdComment,
    savedAttachments,
    authorMap.get(String(userId)) || {
      display_name: "You",
      avatar: null,
    },
  );
}
export async function updatePortalTicketComment({
  clientId,
  ticketId,
  userId,
  commentId,
  content,
  contactId,
  portalRole,
}) {
  const ticket = await assertPortalTicketAccess(clientId, ticketId, {
    contactId,
    userId,
    portalRole,
  });
  if (!ticket) return null;
  if (isPortalTicketLockedForEdits(ticket.status)) {
    const err = new Error("TICKET_LOCKED");
    throw err;
  }
  const hasCommentUpdatedAt = await hasCommentColumn("updated_at");
  if (!hasCommentUpdatedAt) {
    const err = new Error("UPDATED_AT_MIGRATION_REQUIRED");
    throw err;
  }
  const trimmed = String(content || "").trim();
  const commentResult = await pool.query(
    `SELECT id, ticket_id, author_user_id, content, is_internal, created_at, updated_at
     FROM v_b_ticket_comments
     WHERE id = $1 AND ticket_id = $2 AND is_internal = false`,
    [commentId, ticketId],
  );
  if (commentResult.rows.length === 0) {
    const err = new Error("COMMENT_NOT_FOUND");
    throw err;
  }
  const existing = commentResult.rows[0];
  if (isSystemComment(existing.content)) {
    const err = new Error("SYSTEM_COMMENT");
    throw err;
  }
  if (!userId || !existing.author_user_id || String(existing.author_user_id) !== String(userId)) {
    const err = new Error("NOT_AUTHOR");
    throw err;
  }
  const attachmentsResult = await pool.query(
    `SELECT id, ticket_id, comment_id, file_name, file_path, mime_type, file_size, created_at
     FROM v_b_ticket_attachments
     WHERE comment_id = $1 AND ticket_id = $2
     ORDER BY created_at ASC`,
    [commentId, ticketId],
  );
  const savedAttachments = attachmentsResult.rows;
  if (!trimmed && savedAttachments.length === 0) {
    const err = new Error("EMPTY_COMMENT");
    throw err;
  }
  if (trimmed && isSystemComment(trimmed)) {
    const err = new Error("INVALID_CONTENT");
    throw err;
  }
  if (trimmed !== String(existing.content || "").trim()) {
    await recordTicketCommentRevision(existing, { editedByUserId: userId });
  }
  const updateResult = await pool.query(
    `UPDATE v_b_ticket_comments
     SET content = $1, updated_at = NOW()
     WHERE id = $2 AND ticket_id = $3
     RETURNING id, ticket_id, author_user_id, content, is_internal, created_at, updated_at`,
    [trimmed, commentId, ticketId],
  );
  await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [ticketId]);
  const authorMap = await resolveAuthorProfiles([userId]);
  return mapPortalComment(
    updateResult.rows[0],
    savedAttachments,
    authorMap.get(String(userId)) || {
      display_name: "You",
      avatar: null,
    },
  );
}
export {
  submitPortalTicketSatisfaction,
  submitPortalResolutionValidation,
  updatePortalTicketSatisfaction,
};
