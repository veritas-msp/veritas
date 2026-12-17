import { pool } from "../../database/db.js";
import { ensureProjectsSchema } from "../schema/ensureProjectsSchema.js";
import { hasClientFileFoldersTable } from "../schema/ensureClientFileFoldersSchema.js";
import {
  computeStepsProgress,
  isStepOverdue,
  normalizeAssignedUserIds,
  normalizeProjectManagement,
  projectFolderName,
  sumPlannedHours,
  sumTimeEntriesHours,
} from "../../utils/projects/projectHelpers.js";

export const PROJECTS_PARENT_FOLDER_NAME = "Projets";

export class ProjectError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PROJECT_SELECT = `
  SELECT p.*,
         cl.name AS client_name,
         ru.username AS referent_username,
         ru.email AS referent_email,
         COALESCE(st.total, 0) AS steps_total,
         COALESCE(st.done, 0) AS steps_done,
         COALESCE(st.overdue, 0) AS steps_overdue,
         COALESCE(st.planned_hours, 0) AS planned_hours,
         COALESCE(tk.count, 0) AS tickets_count,
         src.ticket_id AS source_ticket_id,
         srct.ticket_number AS source_ticket_number,
         srct.title AS source_ticket_title,
         srct.status AS source_ticket_status
    FROM v_b_clients_c_project p
    LEFT JOIN v_b_clients cl ON cl.id = p.client_id
    LEFT JOIN v_b_users ru ON ru.id::text = p.referent_id::text
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE s.completed)::int AS done,
             COUNT(*) FILTER (WHERE NOT s.completed AND s.end_at < NOW())::int AS overdue,
             COALESCE(SUM(s.duration_hours), 0)::float AS planned_hours
        FROM v_b_clients_c_project_steps s
       WHERE s.project_id = p.id
    ) st ON TRUE
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS count
        FROM v_b_clients_c_project_tickets pt
       WHERE pt.project_id = p.id
    ) tk ON TRUE
    LEFT JOIN LATERAL (
      SELECT pt.ticket_id
        FROM v_b_clients_c_project_tickets pt
       WHERE pt.project_id = p.id AND pt.role = 'source'
       LIMIT 1
    ) src ON TRUE
    LEFT JOIN v_b_tickets srct ON srct.id = src.ticket_id
`;

export function mapProjectRow(row) {
  if (!row) return null;
  const management = normalizeProjectManagement(row.management);
  const referentLabel = row.referent_username || row.referent_email || null;
  return {
    ...row,
    client_id: row.client_id != null ? String(row.client_id) : null,
    budget_hours: row.budget_hours != null ? Number(row.budget_hours) : null,
    budget_amount: row.budget_amount != null ? Number(row.budget_amount) : null,
    planned_hours: Number(row.planned_hours) || 0,
    spent_hours: sumTimeEntriesHours(management),
    management,
    referent_name: referentLabel,
    source_ticket_number:
      row.source_ticket_number != null ? String(row.source_ticket_number) : null,
  };
}

export async function requireProjectsSchema() {
  const ready = await ensureProjectsSchema();
  if (!ready)
    throw new ProjectError(503, "Projects are not available yet.", "PROJECTS_UNAVAILABLE");
}

export async function listProjects({ status, clientId, referentId, ticketId } = {}) {
  const conditions = [];
  const values = [];
  if (status) {
    values.push(String(status));
    conditions.push(`p.status = $${values.length}`);
  }
  if (clientId) {
    values.push(Number(clientId));
    conditions.push(`p.client_id = $${values.length}`);
  }
  if (referentId) {
    values.push(String(referentId));
    conditions.push(`p.referent_id::text = $${values.length}`);
  }
  if (ticketId) {
    values.push(String(ticketId));
    conditions.push(
      `EXISTS (SELECT 1 FROM v_b_clients_c_project_tickets x WHERE x.project_id = p.id AND x.ticket_id::text = $${values.length})`,
    );
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { rows } = await pool.query(
    `${PROJECT_SELECT}
     ${where}
     ORDER BY CASE p.status
                WHEN 'en_cours' THEN 0
                WHEN 'en_preparation' THEN 1
                WHEN 'en_pause' THEN 2
                WHEN 'termine' THEN 3
                ELSE 4
              END,
              p.end_date ASC NULLS LAST,
              p.updated_at DESC`,
    values,
  );
  return rows.map(mapProjectRow);
}

export async function getProject(projectId, db = pool) {
  const { rows } = await db.query(`${PROJECT_SELECT} WHERE p.id = $1`, [projectId]);
  return mapProjectRow(rows[0]);
}

export async function getProjectOr404(projectId, db = pool) {
  const project = await getProject(projectId, db);
  if (!project) throw new ProjectError(404, "Project not found.", "PROJECT_NOT_FOUND");
  return project;
}

export async function assertClientExists(clientId, db = pool) {
  const { rows } = await db.query(`SELECT id, name FROM v_b_clients WHERE id = $1`, [clientId]);
  if (!rows.length) throw new ProjectError(400, "Company not found.", "CLIENT_NOT_FOUND");
  return rows[0];
}

/** Load a ticket and check it belongs to the expected company. */
export async function getTicketForProject(ticketId, clientId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, ticket_number, title, description, status, client_id,
            (to_jsonb(t) ->> 'deleted_at') AS deleted_at
       FROM v_b_tickets t
      WHERE t.id::text = $1`,
    [String(ticketId)],
  );
  const ticket = rows[0];
  if (!ticket || ticket.deleted_at) {
    throw new ProjectError(404, "Ticket not found.", "TICKET_NOT_FOUND");
  }
  if (clientId != null && String(ticket.client_id ?? "") !== String(clientId)) {
    throw new ProjectError(400, "The ticket belongs to another company.", "TICKET_CLIENT_MISMATCH");
  }
  return ticket;
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function loadUsersById(ids, db = pool) {
  if (!ids.length) return new Map();
  const { rows } = await db.query(
    `SELECT id, username, email FROM v_b_users WHERE id::text = ANY($1::text[])`,
    [ids],
  );
  return new Map(rows.map((u) => [String(u.id), u]));
}

export async function enrichStepRows(rows, db = pool) {
  const list = Array.isArray(rows) ? rows : [];
  const allIds = [
    ...new Set(list.flatMap((step) => normalizeAssignedUserIds(step.assigned_user_ids))),
  ];
  const users = await loadUsersById(allIds, db);
  const now = new Date();
  return list.map((step) => {
    const ids = normalizeAssignedUserIds(step.assigned_user_ids);
    const assignees = ids.map((id) => {
      const u = users.get(id);
      return {
        id,
        username: u?.username || null,
        email: u?.email || null,
        label: u?.username || u?.email || id,
      };
    });
    return {
      ...step,
      duration_hours: step.duration_hours != null ? Number(step.duration_hours) : null,
      assigned_user_ids: ids,
      assigned_user_id: ids[0] || null,
      assignees,
      overdue: isStepOverdue(step, now),
    };
  });
}

export async function listSteps(projectId, db = pool) {
  const { rows } = await db.query(
    `SELECT * FROM v_b_clients_c_project_steps
      WHERE project_id = $1
      ORDER BY order_index ASC, created_at ASC`,
    [projectId],
  );
  return enrichStepRows(rows, db);
}

export async function getStepOr404(projectId, stepId, db = pool) {
  const { rows } = await db.query(
    `SELECT * FROM v_b_clients_c_project_steps WHERE id::text = $1 AND project_id = $2`,
    [String(stepId), projectId],
  );
  if (!rows.length) throw new ProjectError(404, "Step not found.", "STEP_NOT_FOUND");
  return rows[0];
}

/** Recompute global_progress from the steps (server side, single source of truth). */
export async function recomputeProjectProgress(projectId, db = pool) {
  const { rows } = await db.query(
    `SELECT completed FROM v_b_clients_c_project_steps WHERE project_id = $1`,
    [projectId],
  );
  const progress = computeStepsProgress(rows);
  await db.query(
    `UPDATE v_b_clients_c_project SET global_progress = $2, updated_at = NOW() WHERE id = $1`,
    [projectId, progress],
  );
  return progress;
}

// ---------------------------------------------------------------------------
// Vault folder
// ---------------------------------------------------------------------------

async function findOrCreateFolder(db, clientId, parentId, name, visibleToClient) {
  const existing = await db.query(
    `SELECT id, COALESCE(visible_to_client, FALSE) AS visible_to_client
       FROM v_b_client_file_folders
      WHERE client_id = $1 AND parent_id IS NOT DISTINCT FROM $2
        AND lower(name) = lower($3) AND is_deleted = FALSE
      ORDER BY created_at ASC
      LIMIT 1`,
    [clientId, parentId, name],
  );
  if (existing.rows.length) {
    const folder = existing.rows[0];
    if (visibleToClient && !folder.visible_to_client) {
      await db.query(
        `UPDATE v_b_client_file_folders SET visible_to_client = TRUE, updated_at = NOW() WHERE id = $1`,
        [folder.id],
      );
    }
    return folder.id;
  }
  const { rows: sortRows } = await db.query(
    `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next
       FROM v_b_client_file_folders
      WHERE client_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND is_deleted = FALSE`,
    [clientId, parentId],
  );
  const { rows } = await db.query(
    `INSERT INTO v_b_client_file_folders (client_id, parent_id, name, sort_order, visible_to_client)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [clientId, parentId, name, Number(sortRows[0]?.next) || 0, Boolean(visibleToClient)],
  );
  return rows[0].id;
}

/**
 * Vault folder « Projets / <name> » for the project. The parent folder is made
 * portal-visible when a visible project needs it (files require every ancestor visible).
 */
export async function ensureProjectVaultFolder(project, db = pool) {
  if (!(await hasClientFileFoldersTable())) return null;
  const clientId = Number(project.client_id);
  const visible = Boolean(project.visible_to_client);
  if (project.vault_folder_id) {
    const { rows } = await db.query(
      `SELECT id, parent_id FROM v_b_client_file_folders WHERE id = $1 AND is_deleted = FALSE`,
      [project.vault_folder_id],
    );
    if (rows.length) {
      await db.query(
        `UPDATE v_b_client_file_folders SET visible_to_client = $2, updated_at = NOW() WHERE id = $1`,
        [rows[0].id, visible],
      );
      if (visible && rows[0].parent_id) {
        await db.query(
          `UPDATE v_b_client_file_folders SET visible_to_client = TRUE, updated_at = NOW()
            WHERE id = $1 AND COALESCE(visible_to_client, FALSE) = FALSE`,
          [rows[0].parent_id],
        );
      }
      return rows[0].id;
    }
  }
  const parentId = await findOrCreateFolder(
    db,
    clientId,
    null,
    PROJECTS_PARENT_FOLDER_NAME,
    visible,
  );
  const folderId = await findOrCreateFolder(
    db,
    clientId,
    parentId,
    projectFolderName(project.name, project.id),
    visible,
  );
  await db.query(`UPDATE v_b_clients_c_project SET vault_folder_id = $2 WHERE id = $1`, [
    project.id,
    folderId,
  ]);
  return folderId;
}

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

export async function listProjectTickets(projectId, db = pool) {
  const { rows } = await db.query(
    `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.type, t.created_at, t.updated_at,
            pt.role, pt.created_at AS linked_at,
            u.username AS assignee_username, u.email AS assignee_email
       FROM v_b_clients_c_project_tickets pt
       JOIN v_b_tickets t ON t.id = pt.ticket_id
       LEFT JOIN v_b_users u ON u.id::text = t.assigned_user_id::text
      WHERE pt.project_id = $1
        AND (to_jsonb(t) ->> 'deleted_at') IS NULL
      ORDER BY (pt.role = 'source') DESC, t.created_at DESC`,
    [projectId],
  );
  return rows.map((row) => ({
    ...row,
    ticket_number: row.ticket_number != null ? String(row.ticket_number) : null,
    assignee_name: row.assignee_username || row.assignee_email || null,
  }));
}

export async function getProjectForTicket(ticketId, db = pool) {
  const { rows } = await db.query(
    `SELECT p.id, p.name, p.status, p.global_progress, p.client_id, pt.role
       FROM v_b_clients_c_project_tickets pt
       JOIN v_b_clients_c_project p ON p.id = pt.project_id
      WHERE pt.ticket_id::text = $1
      LIMIT 1`,
    [String(ticketId)],
  );
  if (!rows.length) return null;
  return { ...rows[0], client_id: String(rows[0].client_id) };
}

export async function linkTicketToProject({ projectId, ticketId, role, userId }, db = pool) {
  const existing = await getProjectForTicket(ticketId, db);
  if (existing) {
    if (Number(existing.id) === Number(projectId)) return existing;
    throw new ProjectError(
      409,
      "This ticket is already linked to another project.",
      "TICKET_ALREADY_LINKED",
    );
  }
  await db.query(
    `INSERT INTO v_b_clients_c_project_tickets (project_id, ticket_id, role, created_by)
     VALUES ($1, $2, $3, $4)`,
    [projectId, ticketId, role, userId || null],
  );
  return getProjectForTicket(ticketId, db);
}

/** Internal note on the ticket so the support history shows the move to the project. */
export async function addProjectNoteToTicket(ticketId, userId, content, db = pool) {
  try {
    await db.query(
      `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
       VALUES ($1, $2, $3, TRUE, NOW())`,
      [ticketId, userId || null, content],
    );
    await db.query(`UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1`, [ticketId]);
  } catch (err) {
    console.warn("[projects] Ticket note skipped:", err.message);
  }
}

// ---------------------------------------------------------------------------
// Communications
// ---------------------------------------------------------------------------

export async function listProjectMessages(projectId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, project_id, step_id, kind, channel, direction, participants, to_emails,
            cc_emails, subject, body_html, status, error, sent_by, sent_by_name, sent_at,
            updated_at
       FROM v_b_clients_c_project_messages
      WHERE project_id = $1
      ORDER BY sent_at DESC
      LIMIT 200`,
    [projectId],
  );
  return rows;
}

export function summarizeProject(project, steps) {
  return {
    planned_hours: sumPlannedHours(steps),
    spent_hours: sumTimeEntriesHours(project?.management),
    progress: computeStepsProgress(steps),
  };
}

// ---------------------------------------------------------------------------
// Client portal (read-only, no time/budget/internal notes)
// ---------------------------------------------------------------------------

function mapPortalProject(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || "",
    status: row.status,
    start_date: row.start_date,
    end_date: row.end_date,
    global_progress: Number(row.global_progress) || 0,
    referent_name: row.referent_username || row.referent_email || null,
    steps_total: Number(row.steps_total) || 0,
    steps_done: Number(row.steps_done) || 0,
    updated_at: row.updated_at,
    vault_folder_id: row.vault_folder_id || null,
  };
}

export async function listPortalProjects(clientId) {
  const { rows } = await pool.query(
    `${PROJECT_SELECT}
     WHERE p.client_id = $1 AND p.visible_to_client = TRUE AND p.status <> 'annule'
     ORDER BY CASE p.status WHEN 'en_cours' THEN 0 WHEN 'en_preparation' THEN 1 WHEN 'en_pause' THEN 2 ELSE 3 END,
              p.end_date ASC NULLS LAST, p.updated_at DESC`,
    [Number(clientId)],
  );
  return rows.map(mapPortalProject);
}

export async function getPortalProject(clientId, projectId) {
  const { rows } = await pool.query(
    `${PROJECT_SELECT}
     WHERE p.id = $1 AND p.client_id = $2 AND p.visible_to_client = TRUE AND p.status <> 'annule'`,
    [projectId, Number(clientId)],
  );
  if (!rows.length) return null;
  const { rows: stepRows } = await pool.query(
    `SELECT id, name, description, start_at, end_at, completed, completed_at, order_index
       FROM v_b_clients_c_project_steps
      WHERE project_id = $1
      ORDER BY order_index ASC, created_at ASC`,
    [projectId],
  );
  return { ...mapPortalProject(rows[0]), steps: stepRows };
}
