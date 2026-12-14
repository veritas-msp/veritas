import path from "path";
import fs from "fs";
import { pool } from "../../database/db.js";
import { sendMail } from "../../utils/mail/sendMail.js";
import { renderSystemEmail } from "../notifications/systemNotificationService.js";
import { REPLY_ABOVE_MARKER } from "../mail/emailReplyTrim.js";
import { normalizeMailCollectSettings } from "../mail/mailCollectSettings.js";
import {
  loadMailCollectSettingsRaw,
  loadMailCollectorsRaw,
} from "./ticketAutomationConfigStore.js";
import {
  collectContactEmails,
  normalizeMessageId,
  recordTicketEmailMessage,
} from "./ticketEmailThread.js";

/**
 * The email side of a ticket that came in by email: an agent's public reply goes to the
 * requester in the same thread, and the client's answer comes back into the ticket.
 */

const MAX_ATTACHMENTS_BYTES = 20 * 1024 * 1024;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cleanEmail(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  const angle = raw.match(/<([^>]+)>/);
  const email = (angle ? angle[1] : raw).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

/** Ticket fields the email reply needs, with every address the requester is known by. */
async function loadTicketForEmail(ticketId) {
  const result = await pool.query(
    `SELECT t.id, t.ticket_number, t.title, t.channel, t.status, t.client_id,
            c.email AS contact_email, c.communications AS contact_communications,
            c.prenom AS contact_prenom, c.nom AS contact_nom, cl.name AS client_name,
            u.email AS user_email,
            (
              SELECT m.from_address FROM v_b_ticket_email_messages m
              WHERE m.ticket_id = t.id AND LOWER(COALESCE(m.direction, 'inbound')) = 'inbound'
                AND NULLIF(BTRIM(m.from_address), '') IS NOT NULL
              ORDER BY m.created_at ASC LIMIT 1
            ) AS first_inbound_from,
            (
              SELECT m.collector_id FROM v_b_ticket_email_messages m
              WHERE m.ticket_id = t.id AND LOWER(COALESCE(m.direction, 'inbound')) = 'inbound'
                AND NULLIF(BTRIM(m.collector_id), '') IS NOT NULL
              ORDER BY m.created_at ASC LIMIT 1
            ) AS collector_id
     FROM v_b_tickets t
     LEFT JOIN v_b_contacts c ON c.id = t.requester_contact_id
     LEFT JOIN v_b_clients cl ON cl.id = t.client_id
     LEFT JOIN v_b_users u ON u.id = t.requester_user_id
     WHERE t.id = $1`,
    [ticketId],
  );
  return result.rows[0] || null;
}

/** Address the ticket's emails came from (or its requester's), "" when there is none. */
export async function resolveTicketSenderEmail(ticketId) {
  const ticket = await loadTicketForEmail(ticketId);
  return ticket ? resolveRequesterEmail(ticket) : "";
}

/** Address the reply goes to: the one the client wrote from, else their contact or account. */
function resolveRequesterEmail(ticket) {
  const contactEmails = collectContactEmails({
    email: ticket?.contact_email,
    communications: ticket?.contact_communications,
  });
  return (
    cleanEmail(ticket?.first_inbound_from) ||
    contactEmails[0] ||
    cleanEmail(ticket?.user_email) ||
    ""
  );
}

/** Mailbox the ticket was collected from: replies must come back there to be collected. */
async function resolveCollectorMailbox(collectorId) {
  if (!collectorId) return "";
  const collectors = await loadMailCollectorsRaw().catch(() => []);
  const collector = (Array.isArray(collectors) ? collectors : []).find(
    (row) => String(row?.id || "") === String(collectorId),
  );
  return (
    cleanEmail(collector?.replyAddress) ||
    cleanEmail(collector?.mailbox) ||
    cleanEmail(collector?.username) ||
    ""
  );
}

/** Message ids of the ticket's main thread (side conversations excluded), oldest first. */
async function loadThreadMessageIds(ticketId) {
  const result = await pool
    .query(
      `SELECT message_id FROM v_b_ticket_email_messages
     WHERE ticket_id = $1 AND side_conversation_id IS NULL
       AND NULLIF(BTRIM(message_id), '') IS NOT NULL
     ORDER BY created_at ASC`,
      [ticketId],
    )
    .catch(async (err) => {
      // Older databases without side conversations.
      if (err?.code !== "42703") throw err;
      return pool.query(
        `SELECT message_id FROM v_b_ticket_email_messages
       WHERE ticket_id = $1 AND NULLIF(BTRIM(message_id), '') IS NOT NULL
       ORDER BY created_at ASC`,
        [ticketId],
      );
    });
  return result.rows.map((row) => normalizeMessageId(row.message_id)).filter(Boolean);
}

/** Subject of every email of the ticket: the number is what brings a reply back to it. */
function buildTicketReplySubject(ticket) {
  const title = String(ticket?.title || "").trim() || "Votre demande";
  return `Re: ${title} [Ticket #${ticket?.ticket_number ?? ""}]`;
}

/** Contenu de la réponse en HTML (texte brut : retours à la ligne conservés). */
function replyContentHtml(content) {
  return String(content || "").includes("<")
    ? String(content || "")
    : escapeHtml(content).replace(/\n/g, "<br>");
}

/**
 * Objet et corps d'après le modèle « Réponse au demandeur » (Administration › E-mails).
 * La ligne « répondez au-dessus » reste toujours en tête : la collecte mail s'en sert pour
 * couper l'historique cité dans la réponse du client.
 */
async function buildReplyEmail({ ticket, authorName, content }) {
  const context = {
    ticket: { ticket_number: ticket.ticket_number ?? "", title: ticket.title || "" },
    entreprise: { nom: ticket.client_name || "" },
    requester: { prenom: ticket.contact_prenom || "", nom: ticket.contact_nom || "" },
    reply: { content: replyContentHtml(content), author: authorName || "Le support" },
  };
  const rendered = await renderSystemEmail("tickets.reply_requester", context).catch(() => null);
  const marker = `<p style="margin:0 0 14px;color:#8a97ab;font-size:12px;">-- ${REPLY_ABOVE_MARKER} --</p>`;
  const tag = `[Ticket #${ticket?.ticket_number ?? ""}]`;
  let subject = String(rendered?.subject || "").trim() || buildTicketReplySubject(ticket);
  if (!subject.includes(tag)) subject = `${subject} ${tag}`;
  const body =
    rendered?.htmlContent ||
    `<div>${context.reply.content}</div><p>${escapeHtml(context.reply.author)}</p>`;
  return { subject, title: rendered?.title || subject, htmlContent: `${marker}${body}` };
}

function resolveAttachmentPath(filePath) {
  const relative = String(filePath || "")
    .trim()
    .replace(/^\/+/, "");
  return relative ? path.resolve(process.cwd(), relative) : null;
}

function buildMailAttachments(attachments = []) {
  const files = [];
  let total = 0;
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    const absolutePath = resolveAttachmentPath(attachment?.file_path);
    if (!absolutePath || !fs.existsSync(absolutePath)) continue;
    const size = fs.statSync(absolutePath).size;
    if (total + size > MAX_ATTACHMENTS_BYTES) {
      throw new Error("Pièces jointes trop lourdes pour un e-mail (20 Mo au total).");
    }
    total += size;
    files.push({
      filename: attachment.file_name || path.basename(absolutePath),
      path: absolutePath,
      contentType: attachment.mime_type || undefined,
    });
  }
  return files;
}

async function loadAuthorName(userId) {
  if (!userId) return "";
  const result = await pool
    .query(`SELECT username, email, profile FROM v_b_users WHERE id = $1`, [userId])
    .catch(() => ({ rows: [] }));
  const row = result.rows[0];
  if (!row) return "";
  const profile = row.profile && typeof row.profile === "object" ? row.profile : {};
  const fullName = [profile.firstName || profile.prenom, profile.lastName || profile.nom]
    .filter(Boolean)
    .join(" ")
    .trim();
  return fullName || row.username || "";
}

/**
 * Sends an agent's public reply to the requester of a ticket that came in by email.
 * Returns { skipped, reason } when the ticket is not an email one, or { sent, to }.
 */
export async function sendTicketReplyEmail({ ticketId, content, attachments = [], authorUserId }) {
  const settings = normalizeMailCollectSettings(
    await loadMailCollectSettingsRaw().catch(() => ({})),
  );
  if (settings.replyByEmailEnabled === false) return { skipped: true, reason: "disabled" };
  const ticket = await loadTicketForEmail(ticketId);
  if (!ticket) return { skipped: true, reason: "ticket_not_found" };
  if (String(ticket.channel || "").toLowerCase() !== "email") {
    return { skipped: true, reason: "not_email_channel" };
  }
  const to = resolveRequesterEmail(ticket);
  if (!to) return { skipped: true, reason: "no_requester_email" };

  const threadIds = await loadThreadMessageIds(ticket.id);
  const lastId = threadIds[threadIds.length - 1] || "";
  const references = threadIds.slice(-10);
  const replyTo = await resolveCollectorMailbox(ticket.collector_id);
  const authorName = await loadAuthorName(authorUserId);
  const { subject, title, htmlContent } = await buildReplyEmail({ ticket, authorName, content });
  const domain = (replyTo.split("@")[1] || "veritas.local").replace(/[^\w.-]/g, "");
  const messageId = `<ticket-${ticket.id}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@${domain}>`;

  const sendResult = await sendMail({
    to,
    subject,
    title,
    htmlContent,
    attachments: buildMailAttachments(attachments),
    replyTo: replyTo || undefined,
    messageId,
    inReplyTo: lastId || undefined,
    references: references.length ? references : undefined,
  });

  // Recorded so the client's answer (In-Reply-To = this id) finds the ticket again.
  await recordTicketEmailMessage({
    ticketId: ticket.id,
    collectorId: ticket.collector_id || "ticket-reply",
    mailContext: {
      messageId: normalizeMessageId(sendResult?.messageId || messageId) || messageId,
      inReplyTo: lastId,
      references: references.join(" "),
      subject,
      fromAddress: sendResult?.from || replyTo || "",
    },
    direction: "outbound",
  }).catch(() => {});

  return { sent: true, to, skippedBySmtp: Boolean(sendResult?.skipped) };
}

/**
 * True when an email sender may add to this ticket: the requester, someone already in the
 * thread, a contact of the same company, or an agent. Stops "Order #4521" in a new email's
 * subject from landing in ticket #4521 of another client.
 */
export async function senderBelongsToTicket(ticketId, fromAddress) {
  const sender = cleanEmail(fromAddress);
  if (!ticketId || !sender) return false;
  const ticket = await loadTicketForEmail(ticketId);
  if (!ticket) return false;
  if (resolveRequesterEmail(ticket) === sender) return true;
  const contactEmails = collectContactEmails({
    email: ticket.contact_email,
    communications: ticket.contact_communications,
  });
  if (contactEmails.includes(sender) || cleanEmail(ticket.user_email) === sender) return true;
  const known = await pool.query(
    `SELECT 1 FROM v_b_ticket_email_messages
     WHERE ticket_id = $1 AND LOWER(BTRIM(from_address)) = $2 LIMIT 1`,
    [ticket.id, sender],
  );
  if (known.rows.length) return true;
  const agent = await pool.query(
    `SELECT 1 FROM v_b_users WHERE LOWER(BTRIM(email)) = $1
       AND COALESCE(is_active, TRUE) = TRUE AND client_id IS NULL LIMIT 1`,
    [sender],
  );
  if (agent.rows.length) return true;
  if (!ticket.client_id) return false;
  const colleague = await pool.query(
    `SELECT 1 FROM v_b_contacts c
     WHERE (c.client_id = $1
            OR EXISTS (SELECT 1 FROM v_b_contact_client_links l
                       WHERE l.contact_id = c.id AND l.client_id = $1))
       AND (LOWER(BTRIM(c.email)) = $2 OR c.communications::text ILIKE '%' || $2 || '%')
     LIMIT 1`,
    [ticket.client_id, sender],
  );
  return colleague.rows.length > 0;
}

/**
 * The client answered: a ticket waiting for them, or already resolved, goes back to open so
 * an agent sees it again. Returns the new status, or null when nothing changed.
 */
export async function reopenTicketOnClientReply(ticketId, note = "Réponse du client") {
  const result = await pool.query(
    `UPDATE v_b_tickets t SET status = 'open', updated_at = NOW()
     FROM (SELECT id, status FROM v_b_tickets WHERE id = $1 FOR UPDATE) old
     WHERE t.id = old.id AND old.status IN ('pending', 'resolved')
     RETURNING old.status AS old_status`,
    [ticketId],
  );
  const oldStatus = result.rows[0]?.old_status;
  if (!oldStatus) return null;
  await pool
    .query(
      `INSERT INTO v_b_ticket_status_history (ticket_id, old_status, new_status, changed_by, note, created_at)
       VALUES ($1, $2, 'open', NULL, $3, NOW())`,
      [ticketId, oldStatus, note],
    )
    .catch(() => {});
  return "open";
}
