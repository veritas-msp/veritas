import crypto from "crypto";
import { pool } from "../../database/db.js";
import { resolveSmtpFromAddress } from "../../utils/mail/sendMail.js";
import { ensureMailScreeningSchema } from "../schema/ensureMailScreeningSchema.js";
import { readRfc822HeaderMap } from "./mailCollectorMime.js";

/**
 * Screening of inbound emails before they become tickets, as help desks do it today
 * (Zendesk "suspended tickets", Freshdesk "spam", Help Scout "block sender"):
 * - allow list: these senders always get through;
 * - block list (an address or a whole domain): quarantine, or reject without a trace;
 * - automatic protections: auto-replies (RFC 3834), bounces, system senders, bulk mail,
 *   mail loops, our own addresses;
 * - quarantine: held messages stay readable, with their reason, and can be released as a
 *   ticket or deleted.
 */

export const SENDER_LISTS = ["block", "allow"];
export const SENDER_MATCH_TYPES = ["email", "domain"];
export const SENDER_ACTIONS = ["quarantine", "reject"];

/** Webmail domains: blocking one would block every client using it. */
export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.fr",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "live.fr",
  "msn.com",
  "yahoo.com",
  "yahoo.fr",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "gmx.com",
  "gmx.fr",
  "gmx.de",
  "web.de",
  "proton.me",
  "protonmail.com",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "sfr.fr",
  "neuf.fr",
  "laposte.net",
  "bbox.fr",
  "yandex.com",
  "mail.com",
  "zoho.com",
]);

const SYSTEM_LOCAL_PART =
  /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|donotreply|noreply|ne-?pas-?repondre|nepasrepondre|bounces?|notifications?-noreply)([+._-].*)?$/i;

function normalizeEmailAddress(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  const angle = raw.match(/<([^>]+)>/);
  const email = (angle ? angle[1] : raw).replace(/^mailto:/, "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

export function emailDomain(address) {
  const email = normalizeEmailAddress(address);
  return email ? email.slice(email.lastIndexOf("@") + 1) : "";
}

/** Value as stored: a full address, or a bare domain ("@x.com", "*.x.com" → "x.com"). */
export function normalizeSenderValue(value, matchType) {
  if (matchType === "email") return normalizeEmailAddress(value);
  const domain = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^.*@/, "")
    .replace(/^\*?\.?/, "")
    .replace(/\.$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? domain : "";
}

/** Exact address, or the domain and its subdomains — never a substring ("x.com" ≠ "box.com"). */
export function senderRuleMatches(rule, address) {
  const email = normalizeEmailAddress(address);
  if (!email || !rule?.value) return false;
  if ((rule.matchType ?? rule.match_type) === "email") return email === rule.value;
  const domain = emailDomain(email);
  return domain === rule.value || domain.endsWith(`.${rule.value}`);
}

function rowToRule(row) {
  return {
    id: row.id,
    list: row.list,
    matchType: row.match_type,
    value: row.value,
    action: row.action,
    note: row.note || "",
    createdBy: row.created_by_name || "",
    createdAt: row.created_at,
  };
}

export async function listSenderRules() {
  await ensureMailScreeningSchema();
  const result = await pool.query(
    `SELECT * FROM v_b_mail_sender_rules ORDER BY list, match_type, value`,
  );
  return result.rows.map(rowToRule);
}

/**
 * Adds an address or a domain to the block or allow list (updates it if already there).
 * Throws a 400 error with a readable message when the value cannot be used.
 */
export async function addSenderRule({ list, matchType, value, action, note = "", user = null }) {
  const listKey = SENDER_LISTS.includes(list) ? list : "block";
  const type = SENDER_MATCH_TYPES.includes(matchType) ? matchType : "email";
  const normalized = normalizeSenderValue(value, type);
  const fail = (message) => {
    const err = new Error(message);
    /** @type {any} */ (err).status = 400;
    throw err;
  };
  if (!normalized) {
    fail(type === "email" ? "Adresse e-mail invalide." : "Nom de domaine invalide.");
  }
  if (listKey === "block" && type === "domain" && PUBLIC_EMAIL_DOMAINS.has(normalized)) {
    fail(
      `${normalized} est une messagerie publique : bloquez l'adresse de l'expéditeur, pas tout le domaine.`,
    );
  }
  if (listKey === "block") {
    const own = await loadOwnAddresses();
    const ownHit =
      type === "email"
        ? own.has(normalized)
        : [...own].some((addr) => emailDomain(addr) === normalized);
    if (ownHit) fail("Impossible de bloquer une adresse ou un domaine du support lui-même.");
  }
  await ensureMailScreeningSchema();
  const result = await pool.query(
    `INSERT INTO v_b_mail_sender_rules (id, list, match_type, value, action, note, created_by, created_by_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (list, match_type, value)
       DO UPDATE SET action = EXCLUDED.action, note = EXCLUDED.note
     RETURNING *`,
    [
      crypto.randomUUID(),
      listKey,
      type,
      normalized,
      SENDER_ACTIONS.includes(action) ? action : "quarantine",
      String(note || "").slice(0, 500),
      user?.id ? String(user.id) : null,
      String(user?.username || user?.email || "").slice(0, 200) || null,
    ],
  );
  // An address is in one list only: adding it to one removes it from the other.
  await pool.query(
    `DELETE FROM v_b_mail_sender_rules WHERE list <> $1 AND match_type = $2 AND value = $3`,
    [listKey, type, normalized],
  );
  return rowToRule(result.rows[0]);
}

export async function deleteSenderRule(id) {
  await ensureMailScreeningSchema();
  const result = await pool.query(`DELETE FROM v_b_mail_sender_rules WHERE id = $1`, [id]);
  return result.rowCount > 0;
}

/** Addresses of the support itself (collector mailboxes, reply addresses, SMTP sender). */
async function loadOwnAddresses(collectors = null) {
  const own = new Set();
  let rows = collectors;
  if (!rows) {
    const { loadMailCollectorsRaw } = await import("../tickets/ticketAutomationConfigStore.js");
    rows = await loadMailCollectorsRaw().catch(() => []);
  }
  for (const collector of Array.isArray(rows) ? rows : []) {
    for (const value of [collector?.username, collector?.mailbox, collector?.replyAddress]) {
      const email = normalizeEmailAddress(value);
      if (email) own.add(email);
    }
  }
  const smtpFrom = normalizeEmailAddress(await resolveSmtpFromAddress().catch(() => ""));
  if (smtpFrom) own.add(smtpFrom);
  return own;
}

/**
 * Automatic mail that must not become a ticket on its own, from its headers.
 * Returns { reason, detail } or null.
 */
/**
 * Subjects of automatic replies and helpdesk acknowledgements ("Réponse automatique",
 * "Votre ticket a bien été créé"…), for systems that do not set the RFC 3834 headers.
 */
// "\b" ignores accented letters ("créé", "été"), so word edges are written as look-arounds.
const WORD_END = String.raw`(?![\p{L}\p{N}])`;
const WORD_START = String.raw`(?<![\p{L}\p{N}])`;
const subjectPattern = (source) =>
  new RegExp(source.replaceAll("<", WORD_START).replaceAll(">", WORD_END), "iu");
const AUTO_REPLY_SUBJECT_PATTERNS = [
  subjectPattern(
    String.raw`^\s*(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|auto[- ]?response|out of (the )?office|absente? du bureau|abwesenheitsnotiz|automatische antwort|risposta automatica|respuesta autom[áa]tica)>`,
  ),
  subjectPattern(
    String.raw`^\s*(accus[ée] de r[ée]ception|acknowledge?ment|we('| ha)ve received your (request|message|e-?mail))>`,
  ),
  subjectPattern(
    String.raw`<(votre|your) (demande|ticket|request|case|message)>.{0,40}<(a bien [ée]t[ée]|est bien|has been|was)\s+(cr[ée][ée]e?|enregistr[ée]e?|re[çc]ue?|created|received|logged|opened)>`,
  ),
  subjectPattern(
    String.raw`<(ticket|demande|request|case)\s*(n[°o]\.?|#)\s*\d+\s*(a [ée]t[ée]|has been|was)\s+(cr[ée][ée]e?|created|opened|re[çc]ue?|received)>`,
  ),
];

export function isAutoReplySubject(subject) {
  const text = String(subject || "").replace(/\s+/g, " ");
  return Boolean(text) && AUTO_REPLY_SUBJECT_PATTERNS.some((pattern) => pattern.test(text));
}

export function detectAutomatedMail(headers = {}, fromAddress = "", settings = {}, subject = "") {
  const header = (name) => String(headers[name] || "").trim();
  const lower = (name) => header(name).toLowerCase();
  const localPart = normalizeEmailAddress(fromAddress).split("@")[0] || "";
  const contentType = lower("content-type");
  if (
    contentType.startsWith("multipart/report") &&
    /report-type\s*=\s*"?(delivery-status|disposition-notification)/.test(contentType)
  ) {
    return {
      reason: "bounce",
      detail: contentType.includes("disposition") ? "Accusé de lecture" : "Échec de remise",
    };
  }
  if (/^(mailer-daemon|postmaster)$/i.test(localPart)) {
    return { reason: "bounce", detail: localPart };
  }
  if (settings.screenAutoReplies !== false) {
    const autoSubmitted = lower("auto-submitted");
    if (autoSubmitted && autoSubmitted !== "no") {
      return { reason: "auto_reply", detail: `Auto-Submitted: ${header("auto-submitted")}` };
    }
    for (const name of ["x-autoreply", "x-autorespond", "x-autoresponder", "x-autogenerated"]) {
      if (header(name)) return { reason: "auto_reply", detail: `${name}: ${header(name)}` };
    }
    if (lower("precedence") === "auto_reply") {
      return { reason: "auto_reply", detail: "Precedence: auto_reply" };
    }
    const subjectText = String(subject || header("subject"));
    if (isAutoReplySubject(subjectText)) {
      return { reason: "auto_reply", detail: `Objet : ${subjectText.slice(0, 120)}` };
    }
  }
  if (settings.screenSystemSenders !== false && SYSTEM_LOCAL_PART.test(localPart)) {
    return { reason: "system_sender", detail: normalizeEmailAddress(fromAddress) };
  }
  if (settings.screenBulkMail !== false) {
    const precedence = lower("precedence");
    if (["bulk", "list", "junk"].includes(precedence)) {
      return { reason: "bulk", detail: `Precedence: ${precedence}` };
    }
    if (header("list-unsubscribe") || header("list-id")) {
      return {
        reason: "bulk",
        detail: header("list-id") ? `List-Id: ${header("list-id")}` : "List-Unsubscribe",
      };
    }
  }
  return null;
}

/** Subject without numbers, so "Ticket #12 créé" and "Ticket #13 créé" look the same. */
export function loopSubjectKey(subject) {
  return String(subject || "")
    .toLowerCase()
    .replace(/^((re|tr|fw|fwd|aw|wg|r|rif)\s*:\s*)+/i, "")
    .replace(/[\d#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tickets created in the last hour by this sender with the same subject (numbers aside).
 * Two help desks acknowledging each other create one new ticket per round with that pattern;
 * a client answering in one thread stays on one ticket and is not counted twice.
 */
async function countRecentTicketsWithSameSubject(address, subject) {
  const key = loopSubjectKey(subject);
  if (key.length < 4) return 0;
  const result = await pool.query(
    `SELECT COUNT(DISTINCT ticket_id) AS total FROM v_b_ticket_email_messages
     WHERE LOWER(BTRIM(from_address)) = $1
       AND LOWER(COALESCE(direction, 'inbound')) = 'inbound'
       AND ticket_id IS NOT NULL
       AND created_at > NOW() - INTERVAL '1 hour'
       AND BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(
             REGEXP_REPLACE(LOWER(COALESCE(subject, '')), '^((re|tr|fw|fwd|aw|wg|r|rif)\\s*:\\s*)+', ''),
             '[0-9#]+', '', 'g'), '\\s+', ' ', 'g')) = $2`,
    [address, key],
  );
  return Number(result.rows[0]?.total) || 0;
}

/**
 * Claims the right to send an automatic acknowledgement to this address: at most one per hour
 * (RFC 3834 §2), so two auto-responders cannot keep answering each other.
 */
export async function claimAutoAckSlot(address, minutes = 60) {
  const email = normalizeEmailAddress(address);
  if (!email) return false;
  await ensureMailScreeningSchema();
  const result = await pool.query(
    `INSERT INTO v_b_mail_auto_ack (address, last_sent_at) VALUES ($1, NOW())
     ON CONFLICT (address) DO UPDATE SET last_sent_at = NOW()
       WHERE v_b_mail_auto_ack.last_sent_at < NOW() - ($2::int * INTERVAL '1 minute')
     RETURNING address`,
    [email, minutes],
  );
  return result.rowCount > 0;
}

async function countRecentFromSender(address) {
  const result = await pool.query(
    // Every inbound message is recorded there, quarantined ones included.
    `SELECT COUNT(*) AS total FROM v_b_ticket_email_messages
     WHERE LOWER(BTRIM(from_address)) = $1
       AND LOWER(COALESCE(direction, 'inbound')) = 'inbound'
       AND created_at > NOW() - INTERVAL '1 hour'`,
    [address],
  );
  return Number(result.rows[0]?.total) || 0;
}

/**
 * Verdict for one inbound email: { verdict: "accept" | "quarantine" | "reject", reason, detail }.
 * `context` carries what does not change between messages of one run (rules, own addresses).
 */
export async function screenInboundMail({ mailContext, source, settings = {}, context }) {
  const from = normalizeEmailAddress(mailContext?.fromAddress);
  const rules = context?.rules || (await listSenderRules());
  const allowRule = rules.find((rule) => rule.list === "allow" && senderRuleMatches(rule, from));
  if (allowRule) return { verdict: "accept", reason: "allowlisted", detail: allowRule.value };
  const own = context?.ownAddresses || (await loadOwnAddresses());
  if (from && own.has(from)) {
    return { verdict: "reject", reason: "own_address", detail: from };
  }
  const blockRule = rules.find((rule) => rule.list === "block" && senderRuleMatches(rule, from));
  if (blockRule) {
    return {
      verdict: blockRule.action === "reject" ? "reject" : "quarantine",
      reason: blockRule.matchType === "domain" ? "blocked_domain" : "blocked_sender",
      detail: blockRule.value,
    };
  }
  const automated = detectAutomatedMail(
    readRfc822HeaderMap(source),
    from,
    settings,
    mailContext?.subject,
  );
  if (automated) return { verdict: "quarantine", ...automated };
  if (from && settings.loopProtectionEnabled !== false) {
    const max = Math.max(5, Number(settings.loopMaxPerSenderPerHour) || 20);
    const recent = await countRecentFromSender(from);
    if (recent >= max) {
      return { verdict: "quarantine", reason: "loop", detail: `${recent} messages en 1 h` };
    }
    const sameSubject = await countRecentTicketsWithSameSubject(from, mailContext?.subject);
    if (sameSubject >= 3) {
      return {
        verdict: "quarantine",
        reason: "loop",
        detail: `${sameSubject} tickets avec le même objet en 1 h`,
      };
    }
  }
  return { verdict: "accept", reason: "", detail: "" };
}

/** Everything that stays the same while one batch of emails is screened. */
export async function loadScreeningContext() {
  await ensureMailScreeningSchema();
  const [rules, ownAddresses] = await Promise.all([listSenderRules(), loadOwnAddresses()]);
  return { rules, ownAddresses };
}

const MAX_QUARANTINE_RAW_BYTES = 25 * 1024 * 1024;

export async function quarantineInboundMail({ collector, mailContext, source, reason, detail }) {
  await ensureMailScreeningSchema();
  const raw = Buffer.isBuffer(source) ? source : Buffer.from(String(source || ""), "utf8");
  const keepRaw = raw.length <= MAX_QUARANTINE_RAW_BYTES;
  const preview = String(mailContext?.body || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
  const result = await pool.query(
    `INSERT INTO v_b_mail_quarantine
       (id, collector_id, message_id, from_address, from_name, subject, preview, reason, detail, raw_source, size_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      crypto.randomUUID(),
      collector?.id ? String(collector.id) : null,
      mailContext?.messageId || null,
      normalizeEmailAddress(mailContext?.fromAddress),
      String(mailContext?.fromName || "").slice(0, 300),
      String(mailContext?.subject || "").slice(0, 1000),
      preview,
      reason,
      keepRaw ? String(detail || "") : `${detail || ""} (message trop lourd, contenu non conservé)`,
      keepRaw ? raw : null,
      raw.length,
    ],
  );
  return result.rows[0]?.id || null;
}

export async function listQuarantine({ status = "held", search = "", limit = 200 } = {}) {
  await ensureMailScreeningSchema();
  const params = [
    status === "all" ? null : status,
    `%${String(search || "")
      .trim()
      .toLowerCase()}%`,
  ];
  const result = await pool.query(
    `SELECT id, collector_id, from_address, from_name, subject, preview, reason, detail,
            size_bytes, status, ticket_number, handled_by, handled_at, received_at,
            raw_source IS NOT NULL AS has_source
     FROM v_b_mail_quarantine
     WHERE ($1::text IS NULL OR status = $1)
       AND (LOWER(from_address) LIKE $2 OR LOWER(subject) LIKE $2 OR LOWER(from_name) LIKE $2)
     ORDER BY received_at DESC
     LIMIT ${Math.min(500, Math.max(1, Number(limit) || 200))}`,
    params,
  );
  return result.rows.map((row) => ({
    id: row.id,
    collectorId: row.collector_id,
    fromAddress: row.from_address,
    fromName: row.from_name,
    subject: row.subject,
    preview: row.preview,
    reason: row.reason,
    detail: row.detail,
    sizeBytes: row.size_bytes,
    status: row.status,
    ticketNumber: row.ticket_number,
    handledBy: row.handled_by,
    handledAt: row.handled_at,
    receivedAt: row.received_at,
    hasSource: row.has_source,
  }));
}

export async function countHeldQuarantine() {
  await ensureMailScreeningSchema();
  const result = await pool.query(
    `SELECT COUNT(*) AS n FROM v_b_mail_quarantine WHERE status = 'held'`,
  );
  return Number(result.rows[0]?.n) || 0;
}

export async function loadQuarantinedMail(id) {
  await ensureMailScreeningSchema();
  const result = await pool.query(`SELECT * FROM v_b_mail_quarantine WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

/** Final state of a held message. Returns false when it was already handled. */
export async function markQuarantineHandled(id, { status, ticketNumber = null, user = null }) {
  const result = await pool.query(
    `UPDATE v_b_mail_quarantine
     SET status = $2::text, ticket_number = $3, handled_by = $4, handled_at = NOW(),
         raw_source = CASE WHEN $2::text = 'deleted' THEN NULL ELSE raw_source END
     WHERE id = $1 AND status IN ('held', 'releasing')`,
    [id, status, ticketNumber, String(user?.username || user?.email || "") || null],
  );
  return result.rowCount > 0;
}

/**
 * Takes a held message for release, so two clicks cannot create two tickets.
 * Returns false when someone else already took or handled it.
 */
export async function claimQuarantinedMail(id) {
  await ensureMailScreeningSchema();
  const result = await pool.query(
    `UPDATE v_b_mail_quarantine SET status = 'releasing' WHERE id = $1 AND status = 'held'`,
    [id],
  );
  return result.rowCount > 0;
}

/** Gives a message back to the quarantine when its release failed. */
export async function unclaimQuarantinedMail(id) {
  await pool.query(
    `UPDATE v_b_mail_quarantine SET status = 'held' WHERE id = $1 AND status = 'releasing'`,
    [id],
  );
}

/** Drops quarantined messages older than the retention period. */
export async function purgeQuarantine(retentionDays = 30) {
  await ensureMailScreeningSchema();
  const days = Math.min(365, Math.max(1, Number(retentionDays) || 30));
  const result = await pool.query(
    `DELETE FROM v_b_mail_quarantine WHERE received_at < NOW() - ($1::int * INTERVAL '1 day')`,
    [days],
  );
  return result.rowCount;
}
