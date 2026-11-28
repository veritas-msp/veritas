import { pool } from "../database/db.js";
import { handleTicketStatusCreditChange } from "./supportCredits.js";
import { dispatchNotificationEvent } from "./notificationDispatcher.js";
import { notifyTicketChangeEmails } from "./systemNotificationService.js";
import { notifyInAppTicketStatusChanged } from "./userNotificationService.js";
import { ensureTicketSolutionCatalogSchema } from "./ensureTicketSolutionCatalogSchema.js";
export const RESOLUTION_COMMENT_PREFIX = "[Resolution]";
export const RESOLUTION_AUTO_CLOSE_PREFIX = "[Resolution auto-close]";
export const RESOLUTION_CLIENT_REJECTION_PREFIX = "[Resolution client]";
export const RESOLUTION_CLIENT_ACCEPT_PREFIX = "[Resolution client accepted]";
export const LEGACY_RESOLUTION_PREFIXES = [
  "[Resolution auto-clôture]",
  "[Resolution client acceptée]",
];
export const VALIDATION_AUTO_CLOSE_HOURS = 48;
let validationTableExistsCache = null;
let validationSchemaEnsured = false;
export async function hasResolutionValidationTable() {
  if (validationTableExistsCache !== null) return validationTableExistsCache;
  const result = await pool.query(
    `SELECT to_regclass('v_b_ticket_resolution_validations') IS NOT NULL AS has_table`,
  );
  validationTableExistsCache = Boolean(result.rows?.[0]?.has_table);
  return validationTableExistsCache;
}
async function hasTicketIdUniqueConstraint() {
  const result = await pool.query(`SELECT 1
     FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'v_b_ticket_resolution_validations'
      AND c.contype IN ('u', 'p')
      AND pg_get_constraintdef(c.oid) ILIKE '%(ticket_id)%'
    LIMIT 1`);
  if (result.rows.length > 0) return true;
  const indexResult = await pool.query(`SELECT 1
     FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'v_b_ticket_resolution_validations'
      AND (
        indexname = 'v_b_ticket_resolution_validations_ticket_id_key'
        OR indexdef ILIKE '%UNIQUE%(%ticket_id%)%'
      )
    LIMIT 1`);
  return indexResult.rows.length > 0;
}
/** Ensures columns + UNIQUE(ticket_id) required by resolve upserts. */
export async function ensureResolutionValidationSchema() {
  if (validationSchemaEnsured) return true;
  if (!(await hasResolutionValidationTable())) return false;
  await pool.query(`ALTER TABLE v_b_ticket_resolution_validations
     ADD COLUMN IF NOT EXISTS intervention_type TEXT NULL`);
  await pool.query(`ALTER TABLE v_b_ticket_resolution_validations
     ADD COLUMN IF NOT EXISTS action_type TEXT NULL`);
  if (!(await hasTicketIdUniqueConstraint())) {
    await pool.query(`WITH ranked AS (
         SELECT id,
                ROW_NUMBER() OVER (
                  PARTITION BY ticket_id
                  ORDER BY COALESCE(updated_at, created_at, requested_at) DESC NULLS LAST, id DESC
                ) AS rn
         FROM v_b_ticket_resolution_validations
       )
       DELETE FROM v_b_ticket_resolution_validations v
       USING ranked r
       WHERE v.id = r.id
         AND r.rn > 1`);
    await pool.query(`ALTER TABLE v_b_ticket_resolution_validations
       ADD CONSTRAINT v_b_ticket_resolution_validations_ticket_id_key UNIQUE (ticket_id)`);
  }
  validationSchemaEnsured = true;
  return true;
}
async function upsertResolutionValidation({
  ticketId,
  reason,
  interventionType,
  actionType,
  resolutionCommentId,
  autoCloseAt,
  resolvedByUserId,
}) {
  const params = [
    ticketId,
    reason,
    interventionType,
    actionType,
    resolutionCommentId,
    autoCloseAt,
    resolvedByUserId,
  ];
  const returning = `RETURNING id, ticket_id, resolution_reason, intervention_type, action_type,
            resolution_comment_id, requested_at, auto_close_at, responded_at, outcome,
            rejection_message, responded_by_user_id, resolved_by_user_id`;
  const updateSql = `UPDATE v_b_ticket_resolution_validations
     SET resolution_reason = $2,
         intervention_type = $3,
         action_type = $4,
         resolution_comment_id = $5,
         requested_at = NOW(),
         auto_close_at = $6,
         responded_at = NULL,
         outcome = 'pending',
         rejection_message = NULL,
         responded_by_user_id = NULL,
         resolved_by_user_id = $7,
         updated_at = NOW()
     WHERE ticket_id = $1
     ${returning}`;
  const insertSql = `INSERT INTO v_b_ticket_resolution_validations
      (ticket_id, resolution_reason, intervention_type, action_type, resolution_comment_id,
       requested_at, auto_close_at, outcome, resolved_by_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'pending', $7, NOW(), NOW())
     ${returning}`;

  // Prefer classical upsert when UNIQUE(ticket_id) exists; otherwise SELECT then INSERT/UPDATE.
  if (await hasTicketIdUniqueConstraint()) {
    return pool.query(
      `INSERT INTO v_b_ticket_resolution_validations
        (ticket_id, resolution_reason, intervention_type, action_type, resolution_comment_id,
         requested_at, auto_close_at, outcome, resolved_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), $6, 'pending', $7, NOW(), NOW())
       ON CONFLICT (ticket_id) DO UPDATE SET
         resolution_reason = EXCLUDED.resolution_reason,
         intervention_type = EXCLUDED.intervention_type,
         action_type = EXCLUDED.action_type,
         resolution_comment_id = EXCLUDED.resolution_comment_id,
         requested_at = NOW(),
         auto_close_at = EXCLUDED.auto_close_at,
         responded_at = NULL,
         outcome = 'pending',
         rejection_message = NULL,
         responded_by_user_id = NULL,
         resolved_by_user_id = EXCLUDED.resolved_by_user_id,
         updated_at = NOW()
       ${returning}`,
      params,
    );
  }
  const existing = await pool.query(
    `SELECT id FROM v_b_ticket_resolution_validations WHERE ticket_id = $1 LIMIT 1`,
    [ticketId],
  );
  if (existing.rows[0]) {
    return pool.query(updateSql, params);
  }
  return pool.query(insertSql, params);
}
function mapValidationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    ticketId: row.ticket_id,
    resolutionReason: row.resolution_reason || "",
    interventionType: row.intervention_type || "",
    actionType: row.action_type || "",
    resolutionCommentId: row.resolution_comment_id || null,
    requestedAt: row.requested_at,
    autoCloseAt: row.auto_close_at,
    respondedAt: row.responded_at || null,
    outcome: row.outcome || "pending",
    rejectionMessage: row.rejection_message || "",
    respondedByUserId: row.responded_by_user_id || null,
    resolvedByUserId: row.resolved_by_user_id || null,
    isPending: String(row.outcome || "") === "pending",
  };
}
export async function getTicketResolutionValidation(ticketId) {
  if (!(await hasResolutionValidationTable())) return null;
  const result = await pool.query(
    `SELECT id, ticket_id, resolution_reason, intervention_type, action_type,
            resolution_comment_id, requested_at, auto_close_at, responded_at, outcome,
            rejection_message, responded_by_user_id, resolved_by_user_id
     FROM v_b_ticket_resolution_validations
     WHERE ticket_id = $1
     LIMIT 1`,
    [ticketId],
  );
  return mapValidationRow(result.rows[0] || null);
}

/**
 * If the ticket is already closed but a resolution validation stayed "pending"
 * (e.g. agent closed without client response), clear the stale pending state so
 * the portal can collect satisfaction feedback.
 */
export async function reconcileStalePendingResolutionValidation(ticketId, ticketStatus = null) {
  if (!(await hasResolutionValidationTable())) return null;
  let status = String(ticketStatus || "").toLowerCase();
  if (!status) {
    const ticketResult = await pool.query(`SELECT status FROM v_b_tickets WHERE id = $1 LIMIT 1`, [
      ticketId,
    ]);
    status = String(ticketResult.rows[0]?.status || "").toLowerCase();
  }
  if (status !== "closed") {
    return getTicketResolutionValidation(ticketId);
  }
  const validation = await getTicketResolutionValidation(ticketId);
  if (!validation?.isPending) return validation;
  await pool.query(
    `UPDATE v_b_ticket_resolution_validations
        SET outcome = 'auto_closed',
            responded_at = COALESCE(responded_at, NOW()),
            rejection_message = COALESCE(
              NULLIF(TRIM(rejection_message), ''),
              'Ticket already closed before client validation'
            ),
            updated_at = NOW()
      WHERE ticket_id = $1
        AND outcome = 'pending'`,
    [ticketId],
  );
  return getTicketResolutionValidation(ticketId);
}

export async function ensureTicketStatusMatchesValidation(ticketId) {
  if (!(await hasResolutionValidationTable())) return false;
  const validation = await getTicketResolutionValidation(ticketId);
  if (!validation || validation.isPending) return false;
  if (!["accepted", "auto_closed"].includes(String(validation.outcome || ""))) return false;
  const ticketResult = await pool.query(
    `SELECT id, status FROM v_b_tickets WHERE id = $1 LIMIT 1`,
    [ticketId],
  );
  const ticket = ticketResult.rows[0];
  if (!ticket) return false;
  if (String(ticket.status || "").toLowerCase() === "closed") return false;
  const userId = validation.respondedByUserId || validation.resolvedByUserId || null;
  const note =
    validation.outcome === "auto_closed"
      ? "Synchronization — automatic closure after client validation"
      : "Synchronization — client validation accepted";
  await changeTicketStatus(ticketId, "closed", userId, note);
  return true;
}
export async function markResolutionValidationReopened(ticketId) {
  if (!(await hasResolutionValidationTable())) return false;
  const result = await pool.query(
    `DELETE FROM v_b_ticket_resolution_validations
     WHERE ticket_id = $1
       AND outcome IN ('pending', 'accepted', 'auto_closed')`,
    [ticketId],
  );
  return Number(result.rowCount || 0) > 0;
}
async function insertStatusHistory(ticketId, oldStatus, newStatus, userId, note) {
  await pool.query(
    `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
     VALUES ($1, $2, $3, $4, $5, NOW())`,
    [ticketId, oldStatus || null, newStatus, userId || null, note],
  );
}
async function addPublicComment(ticketId, userId, content, at = null) {
  const createdAt = at instanceof Date && !Number.isNaN(at.getTime()) ? at : new Date();
  const result = await pool.query(
    `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
     VALUES ($1, $2, $3, false, $4)
     RETURNING id, ticket_id, author_user_id, content, is_internal, created_at`,
    [ticketId, userId || null, content, createdAt],
  );
  await pool.query("UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1", [ticketId]);
  return result.rows[0];
}

/**
 * Import / injection: attach a completed resolution (solution) to an existing ticket
 * without going through the live client-validation flow.
 */
export async function applyImportedTicketResolution({
  ticketId,
  userId = null,
  reason,
  interventionType = "",
  actionType = "",
  resolvedAt = null,
  closedAt = null,
  finalStatus = "closed",
}) {
  const trimmedReason = String(reason || "").trim();
  const trimmedIntervention = String(interventionType || "").trim();
  const trimmedAction = String(actionType || "").trim();
  if (!trimmedReason || !trimmedIntervention || !trimmedAction) {
    const err = new Error("RESOLUTION_FIELDS_REQUIRED");
    throw err;
  }
  if (!(await hasResolutionValidationTable())) {
    const err = new Error("VALIDATION_UNAVAILABLE");
    throw err;
  }
  await ensureResolutionValidationSchema().catch(() => {});

  const ticketResult = await pool.query(
    `SELECT id, status, client_id FROM v_b_tickets WHERE id = $1 LIMIT 1`,
    [ticketId],
  );
  const ticket = ticketResult.rows[0];
  if (!ticket) return null;

  const when =
    resolvedAt instanceof Date && !Number.isNaN(resolvedAt.getTime())
      ? resolvedAt
      : closedAt instanceof Date && !Number.isNaN(closedAt.getTime())
        ? closedAt
        : new Date();
  const closedWhen =
    closedAt instanceof Date && !Number.isNaN(closedAt.getTime()) ? closedAt : when;
  const status =
    String(finalStatus || "closed").toLowerCase() === "resolved" ? "resolved" : "closed";

  const commentContent = `${RESOLUTION_COMMENT_PREFIX} [${trimmedIntervention}] [${trimmedAction}] ${trimmedReason}`;
  const comment = await addPublicComment(ticketId, userId, commentContent, when);

  await upsertResolutionValidation({
    ticketId,
    reason: trimmedReason,
    interventionType: trimmedIntervention,
    actionType: trimmedAction,
    resolutionCommentId: comment?.id || null,
    autoCloseAt: null,
    resolvedByUserId: userId || null,
  });

  await pool.query(
    `UPDATE v_b_ticket_resolution_validations
        SET outcome = 'accepted',
            responded_at = $2,
            auto_close_at = NULL,
            updated_at = NOW()
      WHERE ticket_id = $1`,
    [ticketId, when],
  );

  const oldStatus = String(ticket.status || "").toLowerCase();
  await pool.query(
    `UPDATE v_b_tickets
        SET status = $2::varchar,
            resolved_at = COALESCE($3::timestamptz, resolved_at, NOW()),
            closed_at = CASE
              WHEN $2::varchar = 'closed' THEN COALESCE($4::timestamptz, closed_at, $3::timestamptz, NOW())
              ELSE closed_at
            END,
            updated_at = NOW()
      WHERE id = $1`,
    [ticketId, status, when, status === "closed" ? closedWhen : null],
  );
  if (oldStatus !== status) {
    await insertStatusHistory(ticketId, oldStatus, status, userId, "Imported resolution");
  }

  const refreshed = await pool.query(`SELECT * FROM v_b_tickets WHERE id = $1`, [ticketId]);
  return refreshed.rows[0] || null;
}
async function changeTicketStatus(ticketId, newStatus, userId, note) {
  const existing = await pool.query(
    `SELECT id, status, client_id, ticket_number, title
     FROM v_b_tickets WHERE id = $1 LIMIT 1`,
    [ticketId],
  );
  const ticket = existing.rows[0];
  if (!ticket) return null;
  const oldStatus = String(ticket.status || "").toLowerCase();
  const normalizedNewStatus = String(newStatus || "").toLowerCase();
  if (oldStatus === normalizedNewStatus) return ticket;
  const result = await pool.query(
    `UPDATE v_b_tickets
     SET status = $1::varchar,
         resolved_at = CASE WHEN $1::varchar = 'resolved' THEN COALESCE(resolved_at, NOW()) ELSE resolved_at END,
         closed_at = CASE WHEN $1::varchar = 'closed' THEN COALESCE(closed_at, NOW()) ELSE closed_at END,
         updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [normalizedNewStatus, ticketId],
  );
  await insertStatusHistory(ticketId, oldStatus, normalizedNewStatus, userId, note);
  await dispatchNotificationEvent({
    source: "tickets",
    element: normalizedNewStatus === "resolved" ? "resolved" : "updated",
    enterpriseId: String(ticket.client_id || ""),
    context: {
      ticket: result.rows[0],
      entreprise: {
        id: String(ticket.client_id || ""),
      },
    },
  }).catch(() => {});
  await notifyInAppTicketStatusChanged({
    ticketId,
    newStatus: normalizedNewStatus,
    changedByUserId: userId || null,
  }).catch(() => {});
  await notifyTicketChangeEmails({
    ticketId,
    newStatus: normalizedNewStatus,
    changedByUserId: userId || null,
  }).catch(() => {});
  return result.rows[0];
}
export async function resolveTicketWithClientValidation({
  ticketId,
  userId,
  reason,
  interventionType = "",
  actionType = "",
  consumeSupportCredit = false,
  supportCreditDebits = null,
  skipClientValidation = false,
}) {
  const skipValidation = Boolean(skipClientValidation);
  if (!skipValidation) {
    if (!(await hasResolutionValidationTable())) {
      const err = new Error("VALIDATION_UNAVAILABLE");
      throw err;
    }
    await ensureResolutionValidationSchema().catch((err) => {
      console.error("[resolution-validation] Schema ensure failed:", err.message);
    });
  } else {
    await ensureResolutionValidationSchema().catch(() => {});
  }
  await ensureTicketSolutionCatalogSchema().catch(() => {});
  const trimmedReason = String(reason || "").trim();
  const trimmedIntervention = String(interventionType || "").trim();
  const trimmedAction = String(actionType || "").trim();
  if (!trimmedReason) {
    const err = new Error("REASON_REQUIRED");
    throw err;
  }
  if (!trimmedIntervention) {
    const err = new Error("INTERVENTION_TYPE_REQUIRED");
    throw err;
  }
  if (!trimmedAction) {
    const err = new Error("ACTION_TYPE_REQUIRED");
    throw err;
  }
  const ticketResult = await pool.query(
    `SELECT id, status, client_id, ticket_number, title
     FROM v_b_tickets WHERE id = $1 LIMIT 1`,
    [ticketId],
  );
  const ticket = ticketResult.rows[0];
  if (!ticket) return null;
  const status = String(ticket.status || "").toLowerCase();
  if (status === "closed") {
    const err = new Error("TICKET_ALREADY_CLOSED");
    throw err;
  }
  const existingValidation = await getTicketResolutionValidation(ticketId).catch(() => null);
  if (existingValidation?.isPending) {
    const err = new Error("VALIDATION_ALREADY_PENDING");
    throw err;
  }
  if (status !== "resolved") {
    try {
      await handleTicketStatusCreditChange({
        ticketId,
        oldStatus: ticket.status,
        newStatus: "resolved",
        userId: userId || null,
        consumeSupportCredit: Boolean(consumeSupportCredit),
        supportCreditDebits: Array.isArray(supportCreditDebits) ? supportCreditDebits : null,
        refundSupportCredit: false,
      });
    } catch (creditErr) {
      if (creditErr?.code === "INSUFFICIENT_SUPPORT_CREDITS") {
        creditErr.status = creditErr.status || 402;
        throw creditErr;
      }
      throw creditErr;
    }
  }
  const commentContent = `${RESOLUTION_COMMENT_PREFIX} [${trimmedIntervention}] [${trimmedAction}] ${trimmedReason}`;
  const comment = await addPublicComment(ticketId, userId, commentContent);

  if (skipValidation) {
    const finalStatus = "closed";
    if (status !== finalStatus) {
      await pool.query(
        `UPDATE v_b_tickets
         SET status = 'closed',
             resolved_at = COALESCE(resolved_at, NOW()),
             closed_at = COALESCE(closed_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [ticketId],
      );
      await insertStatusHistory(
        ticketId,
        ticket.status,
        "closed",
        userId,
        "Resolution without client validation",
      );
      await dispatchNotificationEvent({
        source: "tickets",
        element: "updated",
        enterpriseId: String(ticket.client_id || ""),
        context: {
          ticket: {
            id: ticketId,
          },
          entreprise: {
            id: String(ticket.client_id || ""),
          },
        },
      }).catch(() => {});
      await notifyInAppTicketStatusChanged({
        ticketId,
        newStatus: "closed",
        changedByUserId: userId || null,
      }).catch(() => {});
      await notifyTicketChangeEmails({
        ticketId,
        newStatus: "closed",
        changedByUserId: userId || null,
      }).catch(() => {});
    }
    return {
      ticket: {
        ...ticket,
        status: "closed",
      },
      validation: null,
      comment,
      skippedClientValidation: true,
    };
  }

  if (status !== "resolved") {
    await pool.query(
      `UPDATE v_b_tickets
       SET status = 'resolved', resolved_at = COALESCE(resolved_at, NOW()), updated_at = NOW()
       WHERE id = $1`,
      [ticketId],
    );
    await insertStatusHistory(
      ticketId,
      ticket.status,
      "resolved",
      userId,
      "Resolution with client validation",
    );
    await dispatchNotificationEvent({
      source: "tickets",
      element: "resolved",
      enterpriseId: String(ticket.client_id || ""),
      context: {
        ticket: {
          id: ticketId,
        },
        entreprise: {
          id: String(ticket.client_id || ""),
        },
      },
    }).catch(() => {});
    await notifyInAppTicketStatusChanged({
      ticketId,
      newStatus: "resolved",
      changedByUserId: userId || null,
    }).catch(() => {});
    await notifyTicketChangeEmails({
      ticketId,
      newStatus: "resolved",
      changedByUserId: userId || null,
    }).catch(() => {});
  }
  const autoCloseAt = new Date(Date.now() + VALIDATION_AUTO_CLOSE_HOURS * 60 * 60 * 1000);
  const validationResult = await upsertResolutionValidation({
    ticketId,
    reason: trimmedReason,
    interventionType: trimmedIntervention,
    actionType: trimmedAction,
    resolutionCommentId: comment?.id || null,
    autoCloseAt: autoCloseAt.toISOString(),
    resolvedByUserId: userId || null,
  });
  return {
    ticket: {
      ...ticket,
      status: "resolved",
    },
    validation: mapValidationRow(validationResult.rows[0]),
    comment,
    skippedClientValidation: false,
  };
}
export async function submitPortalResolutionValidation({
  clientId,
  ticketId,
  userId,
  accepted,
  message = "",
}) {
  if (!(await hasResolutionValidationTable())) {
    const err = new Error("VALIDATION_UNAVAILABLE");
    throw err;
  }
  const ticketResult = await pool.query(
    `SELECT id, status, client_id, ticket_number, title
     FROM v_b_tickets
     WHERE id = $1 AND client_id = $2
     LIMIT 1`,
    [ticketId, clientId],
  );
  const ticket = ticketResult.rows[0];
  if (!ticket) return null;
  if (String(ticket.status || "").toLowerCase() !== "resolved") {
    const err = new Error("TICKET_NOT_AWAITING_VALIDATION");
    throw err;
  }
  const validation = await getTicketResolutionValidation(ticketId);
  if (!validation?.isPending) {
    const err = new Error("VALIDATION_NOT_PENDING");
    throw err;
  }
  const trimmedMessage = String(message || "")
    .trim()
    .slice(0, 2000);
  const now = new Date();
  if (accepted) {
    const acceptComment = trimmedMessage
      ? `${RESOLUTION_CLIENT_ACCEPT_PREFIX} ${trimmedMessage}`
      : `${RESOLUTION_CLIENT_ACCEPT_PREFIX} The client confirmed that the proposed solution meets their request.`;
    const db = await pool.connect();
    let closedTicket = null;
    try {
      await db.query("BEGIN");
      await db.query(
        `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
         VALUES ($1, $2, $3, false, NOW())`,
        [ticketId, userId || null, acceptComment],
      );
      const lockedTicket = await db.query(
        `SELECT id, status, client_id, ticket_number, title
         FROM v_b_tickets
         WHERE id = $1
         FOR UPDATE`,
        [ticketId],
      );
      const currentTicket = lockedTicket.rows[0];
      if (!currentTicket) {
        const err = new Error("TICKET_NOT_FOUND");
        throw err;
      }
      const oldStatus = String(currentTicket.status || "").toLowerCase();
      const statusUpdate = await db.query(
        `UPDATE v_b_tickets
         SET status = 'closed',
             closed_at = COALESCE(closed_at, NOW()),
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, status, client_id, ticket_number, title`,
        [ticketId],
      );
      closedTicket = statusUpdate.rows[0];
      if (String(closedTicket?.status || "").toLowerCase() !== "closed") {
        const err = new Error("FAILED_TO_CLOSE_TICKET");
        throw err;
      }
      await db.query(
        `UPDATE v_b_ticket_resolution_validations
         SET outcome = 'accepted',
             responded_at = NOW(),
             responded_by_user_id = $2,
             rejection_message = NULL,
             updated_at = NOW()
         WHERE ticket_id = $1`,
        [ticketId, userId || null],
      );
      if (oldStatus !== "closed") {
        await db.query(
          `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [
            ticketId,
            oldStatus || null,
            "closed",
            userId || null,
            "Client validation — solution accepted",
          ],
        );
      }
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK");
      throw err;
    } finally {
      db.release();
    }
    await dispatchNotificationEvent({
      source: "tickets",
      element: "updated",
      enterpriseId: String(closedTicket?.client_id || ticket.client_id || ""),
      context: {
        ticket: closedTicket,
        entreprise: {
          id: String(closedTicket?.client_id || ticket.client_id || ""),
        },
      },
    }).catch(() => {});
    await notifyInAppTicketStatusChanged({
      ticketId,
      newStatus: "closed",
      changedByUserId: userId || null,
    }).catch(() => {});
    await notifyTicketChangeEmails({
      ticketId,
      newStatus: "closed",
      changedByUserId: userId || null,
    }).catch(() => {});
    return {
      outcome: "accepted",
      status: "closed",
      validation: {
        ...validation,
        outcome: "accepted",
        isPending: false,
        respondedAt: now,
      },
    };
  }
  const rejectionText =
    trimmedMessage ||
    "The client reports that the issue is not resolved and requests further assistance.";
  await addPublicComment(
    ticketId,
    userId,
    `${RESOLUTION_CLIENT_REJECTION_PREFIX} ${rejectionText}`,
  );
  await pool.query(
    `UPDATE v_b_ticket_resolution_validations
     SET outcome = 'rejected',
         responded_at = NOW(),
         responded_by_user_id = $2,
         rejection_message = $3,
         updated_at = NOW()
     WHERE ticket_id = $1`,
    [ticketId, userId || null, rejectionText],
  );
  await changeTicketStatus(
    ticketId,
    "in_progress",
    userId,
    "Client validation — solution rejected",
  );
  return {
    outcome: "rejected",
    status: "in_progress",
    validation: {
      ...validation,
      outcome: "rejected",
      isPending: false,
      respondedAt: now,
      rejectionMessage: rejectionText,
    },
  };
}
export async function autoCloseExpiredResolutionValidations() {
  if (!(await hasResolutionValidationTable())) {
    return {
      closed: 0,
    };
  }
  const pendingResult = await pool.query(`SELECT v.ticket_id, v.auto_close_at, t.status, t.client_id
     FROM v_b_ticket_resolution_validations v
     JOIN v_b_tickets t ON t.id = v.ticket_id
     WHERE v.outcome = 'pending'
       AND v.auto_close_at <= NOW()
       AND t.status = 'resolved'`);
  let closed = 0;
  for (const row of pendingResult.rows) {
    try {
      await addPublicComment(
        row.ticket_id,
        null,
        `${RESOLUTION_AUTO_CLOSE_PREFIX} The ticket was closed automatically because the client did not respond within ${VALIDATION_AUTO_CLOSE_HOURS} hours.`,
      );
      await pool.query(
        `UPDATE v_b_ticket_resolution_validations
         SET outcome = 'auto_closed', responded_at = NOW(), updated_at = NOW()
         WHERE ticket_id = $1 AND outcome = 'pending'`,
        [row.ticket_id],
      );
      await changeTicketStatus(
        row.ticket_id,
        "closed",
        null,
        "Automatic closure — client validation expired (48 h)",
      );
      closed += 1;
    } catch (err) {
      console.error(`[resolution-validation] Auto-close ticket ${row.ticket_id}:`, err.message);
    }
  }
  return {
    closed,
  };
}
