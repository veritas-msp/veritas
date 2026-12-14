import { pool } from "../../database/db.js";
import { ensureTicketCommentRevisionsSchema } from "../schema/ensureTicketCommentRevisionsSchema.js";
import { loadAuthorProfilesByUserIds } from "../../utils/auth/userAvatar.js";

/**
 * Conserve la version actuelle d'un message avant qu'elle ne soit remplacée.
 * `existing` est la ligne v_b_ticket_comments lue avant l'UPDATE.
 * Ne bloque jamais l'édition : en cas d'échec, l'erreur est seulement journalisée.
 */
export async function recordTicketCommentRevision(existing, { editedByUserId = null } = {}) {
  if (!existing?.id || !existing?.ticket_id) return;
  try {
    if (!(await ensureTicketCommentRevisionsSchema())) return;
    await pool.query(
      `INSERT INTO v_b_ticket_comment_revisions
         (comment_id, ticket_id, content, is_internal, version_at, replaced_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        existing.id,
        existing.ticket_id,
        String(existing.content || ""),
        Boolean(existing.is_internal),
        existing.updated_at || existing.created_at || null,
        editedByUserId || null,
      ],
    );
  } catch (err) {
    console.error("[ticket-comment-revisions] Unable to record revision:", err?.message || err);
  }
}

/**
 * Historique complet d'un message : versions remplacées (plus anciennes d'abord)
 * puis version actuelle. Retourne null si le message n'existe pas sur ce ticket.
 */
export async function listTicketCommentRevisions(ticketId, commentId, { publicOnly = false } = {}) {
  const currentResult = await pool.query(
    `SELECT id, ticket_id, author_user_id, content, is_internal, created_at, updated_at
     FROM v_b_ticket_comments
     WHERE id = $1 AND ticket_id = $2${publicOnly ? " AND is_internal = false" : ""}`,
    [commentId, ticketId],
  );
  const current = currentResult.rows[0];
  if (!current) return null;

  let rows = [];
  if (await ensureTicketCommentRevisionsSchema()) {
    const revisionsResult = await pool.query(
      `SELECT id, content, is_internal, version_at, replaced_at, replaced_by_user_id
       FROM v_b_ticket_comment_revisions
       WHERE comment_id = $1 AND ticket_id = $2
       ORDER BY replaced_at ASC, id ASC`,
      [commentId, ticketId],
    );
    rows = revisionsResult.rows;
  }

  let authorName = null;
  try {
    const profiles = await loadAuthorProfilesByUserIds([current.author_user_id]);
    authorName = profiles.get(String(current.author_user_id))?.display_name || null;
  } catch {
    authorName = null;
  }

  // Seul l'auteur peut modifier son message : chaque version lui est attribuée.
  const versions = rows.map((row, index) => ({
    id: row.id,
    version: index + 1,
    content: row.content,
    is_internal: Boolean(row.is_internal),
    published_at:
      row.version_at || (index === 0 ? current.created_at : rows[index - 1].replaced_at),
    replaced_at: row.replaced_at,
    author_name: authorName,
    is_current: false,
  }));
  versions.push({
    id: `current-${current.id}`,
    version: rows.length + 1,
    content: current.content,
    is_internal: Boolean(current.is_internal),
    published_at:
      rows.length === 0
        ? current.updated_at || current.created_at
        : current.updated_at || rows[rows.length - 1].replaced_at,
    replaced_at: null,
    author_name: authorName,
    is_current: true,
  });

  return {
    comment_id: current.id,
    ticket_id: current.ticket_id,
    created_at: current.created_at,
    updated_at: current.updated_at,
    // Messages modifiés avant la mise en place de l'historique : pas de version antérieure connue.
    history_incomplete:
      rows.length === 0 &&
      Boolean(current.updated_at) &&
      new Date(current.updated_at).getTime() > new Date(current.created_at).getTime() + 500,
    versions,
  };
}
