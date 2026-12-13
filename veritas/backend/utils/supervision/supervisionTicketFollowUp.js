/**
 * Suivi des tickets liés à une alerte de supervision.
 *
 * Une alerte ne se ferme que d'elle-même (retour OK de la supervision). Le ticket créé
 * depuis l'alerte, lui, reste ouvert : c'est le technicien qui le ferme. Ce module
 * l'informe :
 *  - quand l'alerte se résout : note interne sur le ticket + notification ;
 *  - quand l'alerte revient alors que le ticket est encore ouvert : l'alerte se rattache
 *    à ce ticket (pas de nouveau ticket) et une note le signale.
 */
import { pool } from "../../database/db.js";
import { notifyInAppTicketCommented } from "../../services/notifications/userNotificationService.js";

const CLOSED_TICKET_STATUSES = new Set(["resolved", "closed"]);

function alertLabel(row) {
  const title = String(row?.title || row?.label || "Alerte").trim();
  const host = String(row?.meta?.hostName || row?.meta?.equipmentName || "").trim();
  return host && !title.toLowerCase().includes(host.toLowerCase()) ? `${title} (${host})` : title;
}

function formatParisTime(date = new Date()) {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(date);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Statut courant d'un ticket, ou null s'il n'existe pas / est supprimé. */
export async function getTicketStatus(ticketId, db = pool) {
  const id = String(ticketId || "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await db.query(`SELECT status FROM v_b_tickets WHERE id = $1::uuid`, [id]);
  return rows[0] ? String(rows[0].status || "").toLowerCase() : null;
}

export function isTicketOpenStatus(status) {
  return Boolean(status) && !CLOSED_TICKET_STATUSES.has(status);
}

async function addInternalNote(ticketId, html) {
  const { rows } = await pool.query(
    `INSERT INTO v_b_ticket_comments (ticket_id, author_user_id, content, is_internal, created_at)
     VALUES ($1::uuid, NULL, $2, TRUE, NOW())
     RETURNING id`,
    [ticketId, html],
  );
  await pool
    .query(`UPDATE v_b_tickets SET updated_at = NOW() WHERE id = $1::uuid`, [ticketId])
    .catch(() => {});
  notifyInAppTicketCommented({
    ticketId,
    commentId: rows[0]?.id || null,
    authorUserId: null,
    isInternal: true,
    contentPreview: html.replace(/<[^>]+>/g, " "),
  }).catch((err) => console.warn("[supervision] ticket follow-up notification:", err?.message));
}

/** Alertes fermées automatiquement : prévient chaque ticket encore ouvert qui leur est lié. */
export async function noteTicketsOfResolvedAlerts(rows = []) {
  for (const row of rows) {
    const ticketId = row?.linked_ticket_id ? String(row.linked_ticket_id) : null;
    if (!ticketId) continue;
    try {
      if (!isTicketOpenStatus(await getTicketStatus(ticketId))) continue;
      await addInternalNote(
        ticketId,
        `<p><strong>Alerte revenue à la normale</strong></p>` +
          `<p>${escapeHtml(alertLabel(row))} est repassée OK le ${formatParisTime()} ` +
          `(fermeture automatique par la supervision).</p>` +
          `<p>Vérifiez que le problème est bien réglé avant de fermer ce ticket.</p>`,
      );
    } catch (err) {
      console.warn("[supervision] ticket follow-up (resolved):", err?.message);
    }
  }
}

/** Alerte revenue et rattachée à son ticket encore ouvert. */
export async function noteTicketOfRecurringAlert(row) {
  const ticketId = row?.linked_ticket_id ? String(row.linked_ticket_id) : null;
  if (!ticketId) return;
  try {
    await addInternalNote(
      ticketId,
      `<p><strong>L'alerte est revenue</strong></p>` +
        `<p>${escapeHtml(alertLabel(row))} est de nouveau en erreur depuis le ${formatParisTime()}. ` +
        `Elle reste rattachée à ce ticket.</p>`,
    );
  } catch (err) {
    console.warn("[supervision] ticket follow-up (recurring):", err?.message);
  }
}
