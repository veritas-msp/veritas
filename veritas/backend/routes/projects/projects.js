import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { requirePro } from "../../middleware/edition.js";
import { dispatchNotificationEvent } from "../../services/notifications/notificationDispatcher.js";
import { sendMail } from "../../utils/mail/sendMail.js";
import { generateProjectReportPDF } from "../../utils/reporting/projectReportPdf.js";
import {
  publishPdfToClientFiles,
  safeReportFileStem,
} from "../../utils/clients/publishPdfToClientFiles.js";
import { resolveFileUploadedBy } from "../../utils/fileUploadedBy.js";
import {
  PROJECT_DEFAULT_STATUS,
  getDefaultProjectSteps,
  isUuid,
  normalizeEmailList,
  normalizeProjectStatus,
  parseProjectId,
  parseProjectPayload,
  parseStepOrders,
  parseLoggedCommunicationPayload,
  parseProjectNotePayload,
  parseStepPayload,
  plainTextToHtml,
} from "../../utils/projects/projectHelpers.js";
import {
  ProjectError,
  addProjectNoteToTicket,
  assertClientExists,
  enrichStepRows,
  ensureProjectVaultFolder,
  getProjectForTicket,
  getProjectOr404,
  getStepOr404,
  getTicketForProject,
  linkTicketToProject,
  listProjectMessages,
  listProjectTickets,
  listProjects,
  listSteps,
  recomputeProjectProgress,
  requireProjectsSchema,
  summarizeProject,
} from "../../services/projects/projectsService.js";

const router = express.Router();
router.use(verifyJWT, requirePro);

const canView = requirePermission("projects.view");
const canEdit = requirePermission("projects.edit");

/** Wrap a handler: schema check + uniform error responses. */
function handle(fn) {
  return async (req, res) => {
    try {
      await requireProjectsSchema();
      await fn(req, res);
    } catch (err) {
      if (err instanceof ProjectError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error(`[projects] ${req.method} ${req.originalUrl}:`, err.message);
      return res.status(500).json({ error: "Project request failed." });
    }
  };
}

function requireProjectId(req) {
  const id = parseProjectId(req.params.id);
  if (!id) throw new ProjectError(404, "Project not found.", "PROJECT_NOT_FOUND");
  return id;
}

function validationError(fields) {
  return new ProjectError(400, `Invalid fields: ${fields.join(", ")}`, "VALIDATION_ERROR");
}

function notifyProjectUpdated(req, project) {
  if (!project) return;
  void dispatchNotificationEvent({
    source: "entreprise",
    element: "project_updated",
    enterpriseId: String(project.client_id || ""),
    user: req.user,
    context: {
      project,
      entreprise: { id: String(project.client_id || ""), name: project.client_name || "" },
    },
  }).catch(() => {});
}

async function resolveUserLabel(userId) {
  if (!userId) return "";
  try {
    const { rows } = await pool.query(`SELECT username, email FROM v_b_users WHERE id::text = $1`, [
      String(userId),
    ]);
    return rows[0]?.username || rows[0]?.email || "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

/** Categories already in use, most used first: suggestions for the project form and filters. */
router.get(
  "/categories",
  canView,
  handle(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT MIN(category) AS category, COUNT(*)::int AS count
         FROM v_b_clients_c_project
        WHERE category IS NOT NULL AND btrim(category) <> ''
        GROUP BY lower(category)
        ORDER BY COUNT(*) DESC, lower(MIN(category))
        LIMIT 200`,
    );
    res.json(rows.map((row) => ({ name: row.category, count: row.count })));
  }),
);

router.get(
  "/by-ticket/:ticketId",
  canView,
  handle(async (req, res) => {
    if (!isUuid(req.params.ticketId)) return res.json({ project: null });
    res.json({ project: await getProjectForTicket(req.params.ticketId) });
  }),
);

router.get(
  "/",
  canView,
  handle(async (req, res) => {
    const status = req.query.status ? normalizeProjectStatus(req.query.status) : null;
    const clientId = req.query.client_id ? Number(req.query.client_id) : null;
    const referentId = isUuid(req.query.referent_id) ? req.query.referent_id : null;
    if (req.query.client_id && (!Number.isSafeInteger(clientId) || clientId <= 0)) {
      return res.json([]);
    }
    res.json(await listProjects({ status, clientId, referentId }));
  }),
);

router.post(
  "/",
  canEdit,
  handle(async (req, res) => {
    const body = req.body || {};
    const sourceTicketId = body.source_ticket_id ? String(body.source_ticket_id) : null;
    if (sourceTicketId && !isUuid(sourceTicketId)) throw validationError(["source_ticket_id"]);
    let sourceTicket = null;
    if (sourceTicketId) {
      sourceTicket = await getTicketForProject(sourceTicketId, null);
      if (!sourceTicket.client_id) {
        throw new ProjectError(
          400,
          "The ticket is not linked to a company.",
          "TICKET_WITHOUT_CLIENT",
        );
      }
      if (body.client_id === undefined || body.client_id === null || body.client_id === "") {
        body.client_id = sourceTicket.client_id;
      }
      if (String(body.client_id) !== String(sourceTicket.client_id)) {
        throw new ProjectError(
          400,
          "The ticket belongs to another company.",
          "TICKET_CLIENT_MISMATCH",
        );
      }
      if (await getProjectForTicket(sourceTicketId)) {
        throw new ProjectError(
          409,
          "This ticket is already linked to another project.",
          "TICKET_ALREADY_LINKED",
        );
      }
    }
    const { values, errors } = parseProjectPayload(body);
    if (errors.length) throw validationError(errors);
    await assertClientExists(values.client_id);
    const userId = isUuid(req.user?.id) ? req.user.id : null;

    const db = await pool.connect();
    let projectId;
    try {
      await db.query("BEGIN");
      const columns = ["client_id", "name", "status", "created_by", "updated_by"];
      const params = [values.client_id, values.name, values.status || PROJECT_DEFAULT_STATUS];
      params.push(userId, userId);
      for (const key of [
        "description",
        "start_date",
        "end_date",
        "referent_id",
        "budget_hours",
        "budget_amount",
        "visible_to_client",
        "icon",
        "color",
        "category",
      ]) {
        if (values[key] !== undefined) {
          columns.push(key);
          params.push(values[key]);
        }
      }
      if (values.management !== undefined) {
        columns.push("management");
        params.push(JSON.stringify(values.management));
      }
      const placeholders = columns.map((col, index) =>
        col === "management" ? `$${index + 1}::jsonb` : `$${index + 1}`,
      );
      const inserted = await db.query(
        `INSERT INTO v_b_clients_c_project (${columns.join(", ")})
         VALUES (${placeholders.join(", ")})
         RETURNING id`,
        params,
      );
      projectId = inserted.rows[0].id;
      if (body.default_steps !== false) {
        for (const step of getDefaultProjectSteps(body.locale)) {
          await db.query(
            `INSERT INTO v_b_clients_c_project_steps (project_id, name, order_index)
             VALUES ($1, $2, $3)`,
            [projectId, step.name, step.order_index],
          );
        }
      }
      if (sourceTicket) {
        await db.query(
          `INSERT INTO v_b_clients_c_project_tickets (project_id, ticket_id, role, created_by)
           VALUES ($1, $2, 'source', $3)`,
          [projectId, sourceTicket.id, userId],
        );
      }
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      if (err?.code === "23505") {
        throw new ProjectError(
          409,
          "This ticket is already linked to another project.",
          "TICKET_ALREADY_LINKED",
        );
      }
      throw err;
    } finally {
      db.release();
    }

    let project = await getProjectOr404(projectId);
    try {
      await ensureProjectVaultFolder(project);
    } catch (err) {
      console.warn("[projects] Vault folder not created:", err.message);
    }
    if (sourceTicket) {
      await addProjectNoteToTicket(
        sourceTicket.id,
        userId,
        `Projet « ${project.name} » créé depuis ce ticket. Le suivi de la demande se fait désormais dans le projet.`,
      );
    }
    project = await getProjectOr404(projectId);
    notifyProjectUpdated(req, project);
    res.status(201).json(project);
  }),
);

router.get(
  "/:id",
  canView,
  handle(async (req, res) => {
    res.json(await getProjectOr404(requireProjectId(req)));
  }),
);

router.put(
  "/:id",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    const current = await getProjectOr404(projectId);
    const { values, errors } = parseProjectPayload(req.body, { partial: true });
    delete values.client_id;
    const startDate = values.start_date !== undefined ? values.start_date : current.start_date;
    const endDate = values.end_date !== undefined ? values.end_date : current.end_date;
    if (
      startDate &&
      endDate &&
      String(endDate).slice(0, 10) < String(startDate).slice(0, 10) &&
      !errors.includes("end_date")
    ) {
      errors.push("end_date");
    }
    if (errors.length) throw validationError(errors);
    const keys = Object.keys(values);
    if (!keys.length) throw new ProjectError(400, "No data to update.", "VALIDATION_ERROR");
    const sets = [];
    const params = [];
    for (const key of keys) {
      params.push(key === "management" ? JSON.stringify(values[key]) : values[key]);
      sets.push(
        key === "management" ? `${key} = $${params.length}::jsonb` : `${key} = $${params.length}`,
      );
    }
    params.push(isUuid(req.user?.id) ? req.user.id : null);
    sets.push(`updated_by = $${params.length}`, "updated_at = NOW()");
    params.push(projectId);
    await pool.query(
      `UPDATE v_b_clients_c_project SET ${sets.join(", ")} WHERE id = $${params.length}`,
      params,
    );
    const project = await getProjectOr404(projectId);
    if (values.visible_to_client !== undefined || !project.vault_folder_id) {
      try {
        await ensureProjectVaultFolder(project);
      } catch (err) {
        console.warn("[projects] Vault folder sync failed:", err.message);
      }
    }
    if (keys.some((key) => key !== "management")) notifyProjectUpdated(req, project);
    res.json(await getProjectOr404(projectId));
  }),
);

router.delete(
  "/:id",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    // Steps, ticket links and messages cascade; vault documents are kept.
    await pool.query(`DELETE FROM v_b_clients_c_project WHERE id = $1`, [projectId]);
    res.json({ success: true });
  }),
);

// ---------------------------------------------------------------------------
// Action plan (steps)
// ---------------------------------------------------------------------------

router.get(
  "/:id/steps",
  canView,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    res.json(await listSteps(projectId));
  }),
);

router.post(
  "/:id/steps",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const { values, errors } = parseStepPayload(req.body);
    if (errors.length) throw validationError(errors);
    if (values.order_index === undefined) {
      const { rows } = await pool.query(
        `SELECT COALESCE(MAX(order_index), 0) + 1 AS next
           FROM v_b_clients_c_project_steps WHERE project_id = $1`,
        [projectId],
      );
      values.order_index = Number(rows[0]?.next) || 1;
    }
    const columns = ["project_id"];
    const params = [projectId];
    for (const [key, value] of Object.entries(values)) {
      columns.push(key);
      params.push(key === "assigned_user_ids" ? JSON.stringify(value) : value);
    }
    if (values.completed) {
      columns.push("completed_at");
      params.push(new Date().toISOString());
    }
    const placeholders = columns.map((col, index) =>
      col === "assigned_user_ids" ? `$${index + 1}::jsonb` : `$${index + 1}`,
    );
    const { rows } = await pool.query(
      `INSERT INTO v_b_clients_c_project_steps (${columns.join(", ")})
       VALUES (${placeholders.join(", ")})
       RETURNING *`,
      params,
    );
    const progress = await recomputeProjectProgress(projectId);
    const [step] = await enrichStepRows(rows);
    res.status(201).json({ ...step, project_progress: progress });
  }),
);

router.put(
  "/:id/steps/reorder",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const orders = parseStepOrders(req.body?.stepOrders);
    if (!orders) throw validationError(["stepOrders"]);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      for (const { id, order_index } of orders) {
        await db.query(
          `UPDATE v_b_clients_c_project_steps
              SET order_index = $1, updated_at = NOW()
            WHERE id = $2 AND project_id = $3`,
          [order_index, id, projectId],
        );
      }
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      db.release();
    }
    res.json(await listSteps(projectId));
  }),
);

router.put(
  "/:id/steps/:stepId",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    if (!isUuid(req.params.stepId))
      throw new ProjectError(404, "Step not found.", "STEP_NOT_FOUND");
    const current = await getStepOr404(projectId, req.params.stepId);
    const { values, errors } = parseStepPayload(req.body, { partial: true });
    const startAt = values.start_at !== undefined ? values.start_at : current.start_at;
    const endAt = values.end_at !== undefined ? values.end_at : current.end_at;
    if (startAt && endAt && new Date(endAt) < new Date(startAt) && !errors.includes("end_at")) {
      errors.push("end_at");
    }
    if (errors.length) throw validationError(errors);
    const keys = Object.keys(values);
    if (!keys.length) throw new ProjectError(400, "No data to update.", "VALIDATION_ERROR");
    const sets = [];
    const params = [];
    for (const key of keys) {
      params.push(key === "assigned_user_ids" ? JSON.stringify(values[key]) : values[key]);
      sets.push(
        key === "assigned_user_ids"
          ? `${key} = $${params.length}::jsonb`
          : `${key} = $${params.length}`,
      );
    }
    if (values.completed !== undefined && values.completed !== current.completed) {
      params.push(values.completed ? new Date().toISOString() : null);
      sets.push(`completed_at = $${params.length}`);
    }
    sets.push("updated_at = NOW()");
    params.push(current.id, projectId);
    const { rows } = await pool.query(
      `UPDATE v_b_clients_c_project_steps SET ${sets.join(", ")}
        WHERE id = $${params.length - 1} AND project_id = $${params.length}
        RETURNING *`,
      params,
    );
    const progress = await recomputeProjectProgress(projectId);
    const [step] = await enrichStepRows(rows);
    res.json({ ...step, project_progress: progress });
  }),
);

router.delete(
  "/:id/steps/:stepId",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    if (!isUuid(req.params.stepId))
      throw new ProjectError(404, "Step not found.", "STEP_NOT_FOUND");
    const step = await getStepOr404(projectId, req.params.stepId);
    await pool.query(`DELETE FROM v_b_clients_c_project_steps WHERE id = $1 AND project_id = $2`, [
      step.id,
      projectId,
    ]);
    const progress = await recomputeProjectProgress(projectId);
    res.json({ success: true, project_progress: progress });
  }),
);

// ---------------------------------------------------------------------------
// Linked tickets
// ---------------------------------------------------------------------------

router.get(
  "/:id/tickets",
  canView,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    res.json(await listProjectTickets(projectId));
  }),
);

router.post(
  "/:id/tickets",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    const project = await getProjectOr404(projectId);
    const ticketId = String(req.body?.ticket_id || "");
    if (!isUuid(ticketId)) throw validationError(["ticket_id"]);
    const ticket = await getTicketForProject(ticketId, project.client_id);
    const userId = isUuid(req.user?.id) ? req.user.id : null;
    try {
      await linkTicketToProject({ projectId, ticketId: ticket.id, role: "linked", userId });
    } catch (err) {
      if (err?.code === "23505") {
        throw new ProjectError(
          409,
          "This ticket is already linked to another project.",
          "TICKET_ALREADY_LINKED",
        );
      }
      throw err;
    }
    await addProjectNoteToTicket(
      ticket.id,
      userId,
      `Ticket rattaché au projet « ${project.name} ».`,
    );
    res.status(201).json(await listProjectTickets(projectId));
  }),
);

router.delete(
  "/:id/tickets/:ticketId",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    const project = await getProjectOr404(projectId);
    if (!isUuid(req.params.ticketId)) {
      throw new ProjectError(404, "Ticket not found.", "TICKET_NOT_FOUND");
    }
    const { rowCount } = await pool.query(
      `DELETE FROM v_b_clients_c_project_tickets WHERE project_id = $1 AND ticket_id = $2`,
      [projectId, req.params.ticketId],
    );
    if (!rowCount) throw new ProjectError(404, "Ticket not linked.", "TICKET_NOT_LINKED");
    await addProjectNoteToTicket(
      req.params.ticketId,
      isUuid(req.user?.id) ? req.user.id : null,
      `Ticket détaché du projet « ${project.name} ».`,
    );
    res.json(await listProjectTickets(projectId));
  }),
);

// ---------------------------------------------------------------------------
// Client communication
// ---------------------------------------------------------------------------

router.get(
  "/:id/communications",
  canView,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    res.json(await listProjectMessages(projectId));
  }),
);

router.post(
  "/:id/communications",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const to = normalizeEmailList(req.body?.to);
    const cc = normalizeEmailList(req.body?.cc).filter((email) => !to.includes(email));
    const subject = String(req.body?.subject || "")
      .trim()
      .slice(0, 300);
    const message = String(req.body?.message || "").slice(0, 50000);
    const missing = [];
    if (!to.length) missing.push("to");
    if (!subject) missing.push("subject");
    if (!message.trim()) missing.push("message");
    if (missing.length) throw validationError(missing);
    if (to.length + cc.length > 50) throw validationError(["to"]);
    const stepId = isUuid(req.body?.step_id) ? req.body.step_id : null;
    if (stepId) await getStepOr404(projectId, stepId);
    const userId = isUuid(req.user?.id) ? req.user.id : null;
    const html = plainTextToHtml(message);
    let status = "sent";
    let error = null;
    try {
      await sendMail({
        to: to.join(", "),
        cc: cc.length ? cc.join(", ") : undefined,
        subject,
        title: subject,
        htmlContent: html,
      });
    } catch (err) {
      status = "failed";
      error = String(err?.message || "Send failed").slice(0, 1000);
    }
    const { rows } = await pool.query(
      `INSERT INTO v_b_clients_c_project_messages
         (project_id, step_id, to_emails, cc_emails, subject, body_html, status, error, sent_by, sent_by_name)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        projectId,
        stepId,
        JSON.stringify(to),
        JSON.stringify(cc),
        subject,
        html,
        status,
        error,
        userId,
        await resolveUserLabel(userId),
      ],
    );
    if (status === "failed") {
      return res.status(502).json({
        error: error || "Send failed",
        code: "EMAIL_SEND_FAILED",
        message: rows[0],
      });
    }
    res.status(201).json(rows[0]);
  }),
);

/** An exchange that happened outside Veritas, written down so the history stays complete. */
async function readLoggedCommunication(req, projectId) {
  const { values, errors } = parseLoggedCommunicationPayload(req.body);
  if (errors.length) throw validationError(errors);
  if (values.step_id) await getStepOr404(projectId, values.step_id);
  return values;
}

/** Exchanges logged by hand and notes of the feed can be changed; sent e-mails cannot. */
const EDITABLE_MESSAGE_KINDS = new Set(["logged", "note"]);

async function getEditableMessageOr404(projectId, messageId) {
  if (!isUuid(messageId)) throw new ProjectError(404, "Message not found.", "MESSAGE_NOT_FOUND");
  const { rows } = await pool.query(
    `SELECT id, kind FROM v_b_clients_c_project_messages WHERE id = $1 AND project_id = $2`,
    [messageId, projectId],
  );
  if (!rows[0]) throw new ProjectError(404, "Message not found.", "MESSAGE_NOT_FOUND");
  if (!EDITABLE_MESSAGE_KINDS.has(rows[0].kind)) {
    throw new ProjectError(409, "Sent e-mails cannot be changed.", "MESSAGE_NOT_EDITABLE");
  }
  return rows[0];
}

/** A piece of information posted in the project feed, optionally tied to a task. */
async function readProjectNote(req, projectId) {
  const { values, errors } = parseProjectNotePayload(req.body);
  if (errors.length) throw validationError(errors);
  if (values.step_id) await getStepOr404(projectId, values.step_id);
  return values;
}

router.post(
  "/:id/communications/notes",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const values = await readProjectNote(req, projectId);
    const userId = isUuid(req.user?.id) ? req.user.id : null;
    const { rows } = await pool.query(
      `INSERT INTO v_b_clients_c_project_messages
         (project_id, step_id, kind, subject, body_html, status, sent_by, sent_by_name)
       VALUES ($1, $2, 'note', '', $3, 'note', $4, $5)
       RETURNING *`,
      [
        projectId,
        values.step_id,
        plainTextToHtml(values.message),
        userId,
        await resolveUserLabel(userId),
      ],
    );
    res.status(201).json(rows[0]);
  }),
);

router.post(
  "/:id/communications/logged",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const values = await readLoggedCommunication(req, projectId);
    const userId = isUuid(req.user?.id) ? req.user.id : null;
    const { rows } = await pool.query(
      `INSERT INTO v_b_clients_c_project_messages
         (project_id, step_id, kind, channel, direction, participants, subject, body_html,
          status, sent_by, sent_by_name, sent_at)
       VALUES ($1, $2, 'logged', $3, $4, $5, $6, $7, 'logged', $8, $9, $10)
       RETURNING *`,
      [
        projectId,
        values.step_id,
        values.channel,
        values.direction,
        values.participants,
        values.subject,
        plainTextToHtml(values.notes),
        userId,
        await resolveUserLabel(userId),
        values.occurred_at,
      ],
    );
    res.status(201).json(rows[0]);
  }),
);

router.put(
  "/:id/communications/:messageId",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    const existing = await getEditableMessageOr404(projectId, req.params.messageId);
    if (existing.kind === "note") {
      const note = await readProjectNote(req, projectId);
      const { rows: updated } = await pool.query(
        `UPDATE v_b_clients_c_project_messages
            SET step_id = $3, body_html = $4, updated_at = NOW()
          WHERE id = $1 AND project_id = $2
          RETURNING *`,
        [req.params.messageId, projectId, note.step_id, plainTextToHtml(note.message)],
      );
      return res.json(updated[0]);
    }
    const values = await readLoggedCommunication(req, projectId);
    const { rows } = await pool.query(
      `UPDATE v_b_clients_c_project_messages
          SET step_id = $3, channel = $4, direction = $5, participants = $6, subject = $7,
              body_html = $8, sent_at = $9, updated_at = NOW()
        WHERE id = $1 AND project_id = $2
        RETURNING *`,
      [
        req.params.messageId,
        projectId,
        values.step_id,
        values.channel,
        values.direction,
        values.participants,
        values.subject,
        plainTextToHtml(values.notes),
        values.occurred_at,
      ],
    );
    res.json(rows[0]);
  }),
);

router.delete(
  "/:id/communications/:messageId",
  canEdit,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    await getProjectOr404(projectId);
    await getEditableMessageOr404(projectId, req.params.messageId);
    await pool.query(
      `DELETE FROM v_b_clients_c_project_messages WHERE id = $1 AND project_id = $2`,
      [req.params.messageId, projectId],
    );
    res.status(204).end();
  }),
);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

async function buildProjectReport(projectId, { includeTime = false } = {}) {
  const project = await getProjectOr404(projectId);
  const steps = await listSteps(projectId);
  const tickets = await listProjectTickets(projectId);
  const summary = summarizeProject(project, steps);
  const tmpPath = path.join(
    os.tmpdir(),
    `veritas_project_${projectId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.pdf`,
  );
  await generateProjectReportPDF(
    {
      project,
      steps,
      tickets,
      includeTime,
      plannedHours: summary.planned_hours,
      spentHours: summary.spent_hours,
    },
    tmpPath,
  );
  const fileName = `Rapport_projet_${safeReportFileStem(project.name, `projet_${projectId}`)}.pdf`;
  return { project, tmpPath, fileName };
}

router.get(
  "/:id/report.pdf",
  canView,
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    const includeTime = String(req.query.includeTime || "") === "1";
    const { tmpPath, fileName } = await buildProjectReport(projectId, { includeTime });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    const stream = fs.createReadStream(tmpPath);
    stream.on("close", () => fs.rm(tmpPath, { force: true }, () => {}));
    stream.pipe(res);
  }),
);

router.post(
  "/:id/publish-report",
  canEdit,
  requirePermission("documents.create"),
  handle(async (req, res) => {
    const projectId = requireProjectId(req);
    const includeTime = req.body?.includeTime === true;
    const { project, tmpPath, fileName } = await buildProjectReport(projectId, { includeTime });
    try {
      let folderId = project.vault_folder_id || null;
      try {
        folderId = (await ensureProjectVaultFolder(project)) || folderId;
      } catch (err) {
        console.warn("[projects] Vault folder unavailable for report:", err.message);
      }
      const visibleToClient = req.body?.visibleToClient === true && project.visible_to_client;
      const description = String(req.body?.description || "").slice(0, 2000);
      const { file, visibleToClient: shared } = await publishPdfToClientFiles({
        sourcePath: tmpPath,
        clientId: Number(project.client_id),
        clientName: project.client_name || null,
        fileName,
        description: description || `Rapport du projet « ${project.name} »`,
        visibleToClient,
        uploadedBy: resolveFileUploadedBy(req.user),
        folderId,
      });
      res.status(201).json({ success: true, file, visibleToClient: shared });
    } finally {
      fs.rm(tmpPath, { force: true }, () => {});
    }
  }),
);

export default router;
