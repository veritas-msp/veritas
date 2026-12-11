import crypto from "crypto";
import fetch from "node-fetch";
import MailComposer from "nodemailer/lib/mail-composer";
import { buildEnvelopeFromRfc822 } from "./mailCollectorMime.js";

/**
 * Where a collector gets its emails, besides IMAP:
 * - microsoft365: a Microsoft 365 mailbox read through Microsoft Graph (Entra app, client secret)
 * - gmail: a Gmail / Google Workspace mailbox read through the Gmail API (service account with
 *   domain-wide delegation, or an OAuth refresh token)
 * - webhook: any tool (form, chatbot, monitoring, website) posts JSON to a secret URL
 * - inbound_email: an email provider (Mailgun, SendGrid, Postmark, Brevo…) pushes each email
 *   it receives to a secret URL
 * Every source ends up as raw emails, so rules, threading and ticket creation are the same.
 */

export const COLLECTOR_TYPES = ["imap", "microsoft365", "gmail", "webhook", "inbound_email"];
/** Types that Veritas polls; the others receive pushes. */
export const POLLED_COLLECTOR_TYPES = new Set(["imap", "microsoft365", "gmail"]);
export const PUSH_COLLECTOR_TYPES = new Set(["webhook", "inbound_email"]);

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";
const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const FETCH_TIMEOUT_MS = 30 * 1000;
const MAX_MESSAGES_PER_RUN = 50;

export function normalizeCollectorType(value) {
  const type = String(value || "")
    .trim()
    .toLowerCase();
  return COLLECTOR_TYPES.includes(type) ? type : "imap";
}

/** New secret for push collectors (URL token). */
export function generateInboundToken() {
  return crypto.randomBytes(24).toString("base64url");
}

/** Fields of the non-IMAP sources, kept next to the IMAP ones on the collector. */
export function normalizeCollectorSourceFields(row = {}) {
  const type = normalizeCollectorType(row?.type || row?.protocol);
  return {
    type,
    // Microsoft 365
    tenantId: String(row?.tenantId || "").trim(),
    clientId: String(row?.clientId || "").trim(),
    clientSecret: String(row?.clientSecret || "").trim(),
    // Mailbox read by Microsoft 365 / Gmail (the address clients write to).
    mailbox: String(row?.mailbox || "").trim(),
    // Gmail
    googleAuthMode: row?.googleAuthMode === "oauth" ? "oauth" : "service_account",
    serviceAccountJson: String(row?.serviceAccountJson || "").trim(),
    refreshToken: String(row?.refreshToken || "").trim(),
    // Push sources
    // Secret part of the push URL; created when the collector is saved.
    inboundToken: String(row?.inboundToken || "").trim(),
    // Address replies must be sent to (defaults to the mailbox / login).
    replyAddress: String(row?.replyAddress || "").trim(),
    // Without a matching rule: leave the message, or create a support ticket anyway.
    defaultAction: row?.defaultAction === "create_ticket_support" ? "create_ticket_support" : "",
  };
}

/** What is missing before this collector can run, or "" when it is ready. */
export function collectorConfigProblem(collector = {}) {
  const type = normalizeCollectorType(collector.type);
  if (type === "imap") {
    if (!collector.server) return "Serveur IMAP manquant.";
    if (!collector.username) return "Identifiant IMAP manquant.";
    if (!collector.password) return "Mot de passe IMAP manquant.";
    return "";
  }
  if (type === "microsoft365") {
    if (!collector.tenantId) return "ID de locataire (tenant) Microsoft manquant.";
    if (!collector.clientId) return "ID d'application (client) manquant.";
    if (!collector.clientSecret) return "Secret client manquant.";
    if (!collector.mailbox) return "Adresse de la boîte à lire manquante.";
    return "";
  }
  if (type === "gmail") {
    if (!collector.mailbox) return "Adresse de la boîte Gmail manquante.";
    if (collector.googleAuthMode === "oauth") {
      if (!collector.clientId || !collector.clientSecret || !collector.refreshToken) {
        return "Identifiants OAuth Google incomplets (client, secret, jeton de rafraîchissement).";
      }
      return "";
    }
    try {
      const key = JSON.parse(collector.serviceAccountJson || "{}");
      if (!key.client_email || !key.private_key) throw new Error("incomplete");
    } catch {
      return "Clé JSON du compte de service Google manquante ou invalide.";
    }
    return "";
  }
  if (!collector.inboundToken) return "Jeton d'URL manquant.";
  return "";
}

async function fetchJson(url, options = {}, what = "request") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    const reason = err?.name === "AbortError" ? "délai dépassé" : err?.message || String(err);
    throw new Error(`${what} : ${reason}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const detail =
      data?.error_description ||
      data?.error?.message ||
      (typeof data?.error === "string" ? data.error : "") ||
      text.slice(0, 200);
    const err = new Error(`${what} : HTTP ${response.status}${detail ? ` — ${detail}` : ""}`);
    /** @type {any} */ (err).status = response.status;
    throw err;
  }
  return data ?? text;
}

// ---------------------------------------------------------------------------
// Microsoft 365 (Graph)
// ---------------------------------------------------------------------------

const tokenCache = new Map();

async function cachedToken(key, load) {
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60 * 1000) return cached.token;
  const { token, expiresIn } = await load();
  tokenCache.set(key, { token, expiresAt: Date.now() + Math.max(60, expiresIn || 3600) * 1000 });
  return token;
}

export async function getGraphToken(collector) {
  return cachedToken(`graph:${collector.tenantId}:${collector.clientId}`, async () => {
    const body = new URLSearchParams({
      client_id: collector.clientId,
      client_secret: collector.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    });
    const data = await fetchJson(
      `https://login.microsoftonline.com/${encodeURIComponent(collector.tenantId)}/oauth2/v2.0/token`,
      { method: "POST", body },
      "Connexion Microsoft 365",
    );
    return { token: data.access_token, expiresIn: Number(data.expires_in) };
  });
}

async function graph(collector, pathAndQuery, options = {}, what = "Microsoft Graph") {
  const token = await getGraphToken(collector);
  return fetchJson(
    `${GRAPH_BASE}/users/${encodeURIComponent(collector.mailbox)}${pathAndQuery}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    },
    what,
  );
}

const GRAPH_WELL_KNOWN = new Set([
  "inbox",
  "archive",
  "deleteditems",
  "junkemail",
  "drafts",
  "sentitems",
]);

/** Folder id from a path such as "Inbox/Traités" (well-known names work as is). */
async function resolveGraphFolderId(collector, folderPath) {
  const segments = String(folderPath || "inbox")
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!segments.length) return "inbox";
  let parentId = "";
  for (const [index, name] of segments.entries()) {
    if (index === 0 && GRAPH_WELL_KNOWN.has(name.toLowerCase().replace(/\s+/g, ""))) {
      parentId = name.toLowerCase().replace(/\s+/g, "");
      continue;
    }
    const base = parentId ? `/mailFolders/${parentId}/childFolders` : "/mailFolders";
    const filter = encodeURIComponent(`displayName eq '${name.replace(/'/g, "''")}'`);
    const data = await graph(collector, `${base}?$filter=${filter}&$top=1&$select=id`);
    const id = data?.value?.[0]?.id;
    if (!id) throw new Error(`Dossier Microsoft 365 introuvable : ${segments.join("/")}`);
    parentId = id;
  }
  return parentId;
}

function graphMailbox(collector) {
  const folderIds = new Map();
  return {
    async messageFlagsAdd(id, flags = []) {
      if (!flags.some((flag) => String(flag).toLowerCase() === "\\seen")) return;
      await graph(collector, `/messages/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ isRead: true }),
      });
    },
    async messageMove(id, folder) {
      if (!folderIds.has(folder))
        folderIds.set(folder, await resolveGraphFolderId(collector, folder));
      await graph(collector, `/messages/${encodeURIComponent(id)}/move`, {
        method: "POST",
        body: JSON.stringify({ destinationId: folderIds.get(folder) }),
      });
    },
  };
}

async function listGraphMessages(collector, { folder, unreadOnly, limit }) {
  const folderId = await resolveGraphFolderId(collector, folder || collector.inboxFolder);
  const params = [
    `$top=${Math.min(MAX_MESSAGES_PER_RUN, limit)}`,
    "$select=id,isRead,receivedDateTime,subject,from,toRecipients",
  ];
  if (unreadOnly) params.push(`$filter=${encodeURIComponent("isRead eq false")}`);
  const data = await graph(collector, `/mailFolders/${folderId}/messages?${params.join("&")}`);
  return Array.isArray(data?.value) ? data.value : [];
}

async function fetchGraphMessages(collector) {
  const items = await listGraphMessages(collector, {
    unreadOnly: collector.unreadOnly !== false,
    limit: MAX_MESSAGES_PER_RUN,
  });
  items.sort((a, b) => String(a.receivedDateTime).localeCompare(String(b.receivedDateTime)));
  const messages = [];
  for (const item of items) {
    const raw = await graph(
      collector,
      `/messages/${encodeURIComponent(item.id)}/$value`,
      {},
      "Lecture d'un e-mail Microsoft 365",
    );
    messages.push({ uid: item.id, source: Buffer.from(String(raw), "utf8") });
  }
  return messages;
}

async function listGraphFolders(collector) {
  const data = await graph(
    collector,
    `/mailFolders?$top=100&$select=id,displayName,childFolderCount`,
  );
  const folders = [];
  for (const folder of Array.isArray(data?.value) ? data.value : []) {
    folders.push(folder.displayName);
    if (Number(folder.childFolderCount) > 0) {
      const children = await graph(
        collector,
        `/mailFolders/${folder.id}/childFolders?$top=100&$select=displayName`,
      ).catch(() => ({ value: [] }));
      for (const child of children?.value || [])
        folders.push(`${folder.displayName}/${child.displayName}`);
    }
  }
  return folders.sort((a, b) => a.localeCompare(b, "fr"));
}

// ---------------------------------------------------------------------------
// Gmail / Google Workspace
// ---------------------------------------------------------------------------

function signServiceAccountJwt(key, subject) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      iss: key.client_email,
      sub: subject,
      scope: GMAIL_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(key.private_key).toString("base64url")}`;
}

export async function getGmailToken(collector) {
  if (collector.googleAuthMode === "oauth") {
    return cachedToken(`gmail-oauth:${collector.clientId}:${collector.mailbox}`, async () => {
      const data = await fetchJson(
        GOOGLE_TOKEN_URL,
        {
          method: "POST",
          body: new URLSearchParams({
            client_id: collector.clientId,
            client_secret: collector.clientSecret,
            refresh_token: collector.refreshToken,
            grant_type: "refresh_token",
          }),
        },
        "Connexion Google",
      );
      return { token: data.access_token, expiresIn: Number(data.expires_in) };
    });
  }
  const key = JSON.parse(collector.serviceAccountJson || "{}");
  return cachedToken(`gmail-sa:${key.client_email}:${collector.mailbox}`, async () => {
    const data = await fetchJson(
      GOOGLE_TOKEN_URL,
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: signServiceAccountJwt(key, collector.mailbox),
        }),
      },
      "Connexion Google (compte de service)",
    );
    return { token: data.access_token, expiresIn: Number(data.expires_in) };
  });
}

async function gmail(collector, pathAndQuery, options = {}, what = "Gmail") {
  const token = await getGmailToken(collector);
  return fetchJson(
    `${GMAIL_BASE}${pathAndQuery}`,
    {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    },
    what,
  );
}

/** Label id from a name ("INBOX", "Support/Traités"); Gmail folders are labels. */
async function resolveGmailLabelId(collector, name, labelsCache) {
  const wanted = String(name || "INBOX").trim() || "INBOX";
  if (/^inbox$/i.test(wanted)) return "INBOX";
  if (!labelsCache.list) {
    const data = await gmail(collector, "/labels");
    labelsCache.list = Array.isArray(data?.labels) ? data.labels : [];
  }
  const label = labelsCache.list.find(
    (row) => row.id === wanted || String(row.name).toLowerCase() === wanted.toLowerCase(),
  );
  if (!label) throw new Error(`Libellé Gmail introuvable : ${wanted}`);
  return label.id;
}

function gmailMailbox(collector) {
  const labelsCache = {};
  return {
    async messageFlagsAdd(id, flags = []) {
      if (!flags.some((flag) => String(flag).toLowerCase() === "\\seen")) return;
      await gmail(collector, `/messages/${encodeURIComponent(id)}/modify`, {
        method: "POST",
        body: JSON.stringify({ removeLabelIds: ["UNREAD"] }),
      });
    },
    async messageMove(id, folder) {
      const target = await resolveGmailLabelId(collector, folder, labelsCache);
      const source = await resolveGmailLabelId(collector, collector.inboxFolder, labelsCache);
      await gmail(collector, `/messages/${encodeURIComponent(id)}/modify`, {
        method: "POST",
        body: JSON.stringify({
          addLabelIds: [target],
          removeLabelIds: source && source !== target ? [source] : [],
        }),
      });
    },
  };
}

async function listGmailMessageIds(collector, { folder, unreadOnly, limit }) {
  const labelId = await resolveGmailLabelId(collector, folder || collector.inboxFolder, {});
  const params = new URLSearchParams({ maxResults: String(Math.min(MAX_MESSAGES_PER_RUN, limit)) });
  params.append("labelIds", labelId);
  if (unreadOnly) params.append("labelIds", "UNREAD");
  const data = await gmail(collector, `/messages?${params.toString()}`);
  return (Array.isArray(data?.messages) ? data.messages : []).map((row) => row.id);
}

async function fetchGmailRaw(collector, id) {
  const data = await gmail(
    collector,
    `/messages/${encodeURIComponent(id)}?format=raw`,
    {},
    "Lecture d'un e-mail Gmail",
  );
  return {
    source: Buffer.from(String(data?.raw || ""), "base64url"),
    internalDate: Number(data?.internalDate) || 0,
    unread: Array.isArray(data?.labelIds) && data.labelIds.includes("UNREAD"),
  };
}

async function fetchGmailMessages(collector) {
  const ids = await listGmailMessageIds(collector, {
    unreadOnly: collector.unreadOnly !== false,
    limit: MAX_MESSAGES_PER_RUN,
  });
  const messages = [];
  for (const id of ids) {
    const { source, internalDate } = await fetchGmailRaw(collector, id);
    messages.push({ uid: id, source, internalDate });
  }
  // Gmail lists newest first: handle the oldest first so a reply never precedes its email.
  return messages.sort((a, b) => a.internalDate - b.internalDate);
}

async function listGmailFolders(collector) {
  const data = await gmail(collector, "/labels");
  return (Array.isArray(data?.labels) ? data.labels : [])
    .filter((label) => label.type === "user" || label.id === "INBOX")
    .map((label) => (label.id === "INBOX" ? "INBOX" : label.name))
    .sort((a, b) => a.localeCompare(b, "fr"));
}

// ---------------------------------------------------------------------------
// Common entry points for polled API sources
// ---------------------------------------------------------------------------

/** Raw emails waiting in the mailbox, and the actions to mark or move them. */
export async function fetchApiCollectorMessages(collector) {
  if (collector.type === "microsoft365") {
    return { mailbox: graphMailbox(collector), messages: await fetchGraphMessages(collector) };
  }
  if (collector.type === "gmail") {
    return { mailbox: gmailMailbox(collector), messages: await fetchGmailMessages(collector) };
  }
  throw new Error(`Type de collecteur non relevé : ${collector.type}`);
}

/** Checks the credentials and the mailbox; returns a short description. */
export async function testApiCollectorConnection(collector) {
  if (collector.type === "microsoft365") {
    const folderId = await resolveGraphFolderId(collector, collector.inboxFolder);
    const folder = await graph(
      collector,
      `/mailFolders/${folderId}?$select=displayName,totalItemCount,unreadItemCount`,
    );
    return {
      message: `Microsoft 365 OK pour ${collector.mailbox} — ${folder?.displayName || "Boîte de réception"} : ${folder?.unreadItemCount ?? 0} non lu(s) sur ${folder?.totalItemCount ?? 0}`,
      identity: { user: collector.mailbox, host: "Microsoft Graph", authenticated: true },
    };
  }
  if (collector.type === "gmail") {
    const profile = await gmail(collector, "/profile");
    await resolveGmailLabelId(collector, collector.inboxFolder, {});
    return {
      message: `Gmail OK pour ${profile?.emailAddress || collector.mailbox} (${profile?.messagesTotal ?? 0} messages)`,
      identity: {
        user: profile?.emailAddress || collector.mailbox,
        host: "Gmail API",
        authenticated: true,
      },
    };
  }
  throw new Error(`Pas de test de connexion pour le type ${collector.type}`);
}

export async function listApiCollectorFolders(collector) {
  if (collector.type === "microsoft365") return listGraphFolders(collector);
  if (collector.type === "gmail") return listGmailFolders(collector);
  return [];
}

function formatAddress(entry) {
  if (!entry?.address) return "";
  return entry.name ? `${entry.name} <${entry.address}>` : entry.address;
}

/** Latest emails of the mailbox, for the "see the mailbox" preview. */
export async function peekApiCollectorMessages(
  collector,
  { folder = "", limit = 30, unreadOnly = false } = {},
) {
  const max = Math.min(MAX_MESSAGES_PER_RUN, Math.max(1, Number(limit) || 30));
  const targetFolder = folder || collector.inboxFolder || "INBOX";
  let messages = [];
  if (collector.type === "microsoft365") {
    const items = await listGraphMessages(collector, {
      folder: targetFolder,
      unreadOnly,
      limit: max,
    });
    messages = items.map((item) => ({
      uid: item.id,
      subject: String(item.subject || "(sans objet)"),
      from: formatAddress({
        name: item.from?.emailAddress?.name,
        address: item.from?.emailAddress?.address,
      }),
      to: (item.toRecipients || [])
        .map((row) =>
          formatAddress({ name: row.emailAddress?.name, address: row.emailAddress?.address }),
        )
        .slice(0, 3)
        .join(", "),
      date: item.receivedDateTime || "",
      seen: Boolean(item.isRead),
    }));
  } else if (collector.type === "gmail") {
    const ids = await listGmailMessageIds(collector, {
      folder: targetFolder,
      unreadOnly,
      limit: max,
    });
    for (const id of ids) {
      const { source, internalDate, unread } = await fetchGmailRaw(collector, id);
      const envelope = buildEnvelopeFromRfc822(source);
      messages.push({
        uid: id,
        subject: envelope.subject || "(sans objet)",
        from: formatAddress(envelope.from[0]),
        to: envelope.to.map(formatAddress).slice(0, 3).join(", "),
        date: internalDate ? new Date(internalDate).toISOString() : "",
        seen: !unread,
      });
    }
  }
  messages.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return {
    folder: targetFolder,
    total: messages.length,
    unseen: messages.filter((item) => !item.seen).length,
    user: collector.mailbox,
    host: collector.type === "gmail" ? "Gmail API" : "Microsoft Graph",
    messages,
  };
}

// ---------------------------------------------------------------------------
// Push sources: webhook JSON and inbound email providers
// ---------------------------------------------------------------------------

function firstString(...values) {
  for (const value of values) {
    if (value == null) continue;
    const text = Array.isArray(value) ? value[0] : value;
    if (text != null && String(text).trim()) return String(text).trim();
  }
  return "";
}

function wrapMessageId(value, domain) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^<[^>]+>$/.test(raw)) return raw;
  if (raw.includes("@")) return `<${raw.replace(/[<>\s]/g, "")}>`;
  return `<${raw.replace(/[^\w.-]/g, "_")}@${domain}>`;
}

/** Header value from a raw header block ("Name: value" lines, folded lines joined). */
function headerFromBlock(block, name) {
  const unfolded = String(block || "").replace(/\r?\n[ \t]+/g, " ");
  const match = unfolded.match(new RegExp(`^${name}\\s*:\\s*(.*)$`, "im"));
  return match ? match[1].trim() : "";
}

/**
 * One email in a common shape, from a webhook JSON or a provider's parsed fields.
 * Fields: from {name,address}, to, cc, subject, text, html, messageId, inReplyTo, references,
 * date, attachments [{filename, contentType, content: Buffer}].
 */
export function buildRawEmailFromFields(fields = {}, { domain = "inbound.veritas" } = {}) {
  const attachments = (Array.isArray(fields.attachments) ? fields.attachments : [])
    .filter((file) => file?.content?.length)
    .map((file) => ({
      filename: file.filename || "piece-jointe",
      contentType: file.contentType || "application/octet-stream",
      content: file.content,
    }));
  const from = fields.from?.address
    ? { name: fields.from.name || "", address: fields.from.address }
    : { name: "", address: `unknown@${domain}` };
  const references = []
    .concat(fields.references || [])
    .flatMap((value) => String(value || "").split(/\s+/))
    .map((value) => wrapMessageId(value, domain))
    .filter(Boolean);
  const mail = new MailComposer({
    from,
    to: fields.to || undefined,
    cc: fields.cc || undefined,
    subject: fields.subject || "(sans objet)",
    text: fields.text || undefined,
    html: fields.html || undefined,
    messageId: wrapMessageId(fields.messageId, domain) || undefined,
    inReplyTo: wrapMessageId(fields.inReplyTo, domain) || undefined,
    references: references.length ? references : undefined,
    date: fields.date ? new Date(fields.date) : new Date(),
    attachments,
  });
  return mail.compile().build();
}

function parseAddressField(value) {
  if (!value) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    const address = firstString(value.address, value.email, value.Address, value.Email);
    const name = firstString(value.name, value.Name, value.displayName);
    return address ? { name, address } : null;
  }
  const text = firstString(value);
  const angle = text.match(/^(.*)<([^>]+)>\s*$/);
  if (angle) return { name: angle[1].trim().replace(/^"|"$/g, ""), address: angle[2].trim() };
  return text.includes("@") ? { name: "", address: text } : null;
}

function decodeBase64Attachment(file) {
  const content = firstString(file?.contentBase64, file?.content, file?.Content, file?.data);
  if (!content) return null;
  try {
    return {
      filename: firstString(file?.filename, file?.name, file?.Name) || "piece-jointe",
      contentType:
        firstString(file?.contentType, file?.ContentType, file?.mimeType) ||
        "application/octet-stream",
      content: Buffer.from(content, "base64"),
    };
  } catch {
    return null;
  }
}

/**
 * Webhook JSON → email fields. Accepts the simple Veritas format and common aliases:
 * { subject|title, description|message|body|text, html, from|email + name,
 *   externalId|id, threadId|replyTo, ticketNumber, attachments: [{filename, contentType, contentBase64}] }
 */
export function webhookPayloadToFields(payload = {}, { domain = "webhook.veritas" } = {}) {
  const from =
    parseAddressField(payload.from) ||
    parseAddressField({
      address: firstString(payload.email, payload.fromEmail, payload.requesterEmail),
      name: firstString(payload.name, payload.fromName, payload.requesterName),
    });
  if (from && !from.name) from.name = firstString(payload.name, payload.fromName);
  let subject = firstString(payload.subject, payload.title) || "Nouvelle demande";
  const ticketNumber = firstString(payload.ticketNumber, payload.ticket_number);
  if (ticketNumber && !subject.includes(`#${ticketNumber}`))
    subject = `${subject} [Ticket #${ticketNumber}]`;
  const threadId = firstString(payload.threadId, payload.inReplyTo, payload.replyTo);
  if (threadId && !/^re\s*:/i.test(subject)) subject = `Re: ${subject}`;
  const extraFields =
    payload.fields && typeof payload.fields === "object" && !Array.isArray(payload.fields)
      ? Object.entries(payload.fields)
          .map(
            ([key, value]) =>
              `${key} : ${typeof value === "object" ? JSON.stringify(value) : value}`,
          )
          .join("\n")
      : "";
  const text = [
    firstString(payload.description, payload.message, payload.body, payload.text),
    extraFields,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    from,
    subject,
    text,
    html: firstString(payload.html),
    messageId: firstString(payload.externalId, payload.id, payload.messageId)
      ? wrapMessageId(firstString(payload.externalId, payload.id, payload.messageId), domain)
      : "",
    inReplyTo: threadId ? wrapMessageId(threadId, domain) : "",
    references: threadId ? [wrapMessageId(threadId, domain)] : [],
    attachments: (Array.isArray(payload.attachments) ? payload.attachments : [])
      .map(decodeBase64Attachment)
      .filter(Boolean),
  };
}

function multerFilesToAttachments(files = []) {
  return (Array.isArray(files) ? files : [])
    .filter((file) => file?.buffer?.length && !/^(email|body-mime|message)$/i.test(file.fieldname))
    .map((file) => ({
      filename: file.originalname || file.fieldname,
      contentType: file.mimetype,
      content: file.buffer,
    }));
}

/**
 * @param {{ body?: any, files?: any[], contentType?: string }} request
 * @returns {Array<Buffer | Promise<Buffer>>}
 *
 * Raw emails from an inbound-email provider's request. Recognises raw MIME (body
 * message/rfc822, SendGrid "raw" `email`, Mailgun `body-mime`), Postmark and Brevo JSON,
 * and parsed multipart fields (Mailgun, SendGrid).
 */
export function inboundRequestToRawEmails({ body, files = [], contentType = "" } = {}) {
  const type = String(contentType || "").toLowerCase();
  if (Buffer.isBuffer(body)) {
    if (type.includes("json")) {
      return inboundRequestToRawEmails({ body: JSON.parse(body.toString("utf8") || "{}"), files });
    }
    return body.length ? [body] : [];
  }
  if (typeof body === "string") return body.trim() ? [Buffer.from(body, "utf8")] : [];
  const fields = body && typeof body === "object" ? body : {};
  const rawFile = (Array.isArray(files) ? files : []).find((file) =>
    /^(email|body-mime|message)$/i.test(file.fieldname),
  );
  const rawText = firstString(fields.email, fields["body-mime"], fields.RawEmail, fields.raw);
  if (rawFile?.buffer?.length) return [rawFile.buffer];
  if (rawText && /^[\w-]+:\s/m.test(rawText.slice(0, 2000))) return [Buffer.from(rawText, "utf8")];

  // Brevo: { items: [ … ] }
  if (Array.isArray(fields.items)) {
    return fields.items.map((item) =>
      buildRawEmailFromFields({
        from: parseAddressField(item.From || item.from),
        to: (item.To || [])
          .map((row) => parseAddressField(row)?.address)
          .filter(Boolean)
          .join(", "),
        cc: (item.Cc || [])
          .map((row) => parseAddressField(row)?.address)
          .filter(Boolean)
          .join(", "),
        subject: firstString(item.Subject),
        text: firstString(item.RawTextBody, item.ExtractedMarkdownMessage),
        html: firstString(item.RawHtmlBody),
        messageId: firstString(item.MessageId),
        inReplyTo: firstString(item.InReplyTo),
        references: item.InReplyTo ? [item.InReplyTo] : [],
      }),
    );
  }

  // Postmark: FromFull, TextBody, HtmlBody, Headers[{Name, Value}], Attachments[{Name, Content}]
  if (fields.FromFull || fields.TextBody !== undefined || fields.HtmlBody !== undefined) {
    const headers = Array.isArray(fields.Headers) ? fields.Headers : [];
    const header = (name) =>
      firstString(headers.find((row) => String(row?.Name).toLowerCase() === name)?.Value);
    return [
      buildRawEmailFromFields({
        from: parseAddressField({
          address: fields.FromFull?.Email || fields.From,
          name: fields.FromFull?.Name || fields.FromName,
        }),
        to: firstString(fields.To),
        cc: firstString(fields.Cc),
        subject: firstString(fields.Subject),
        text: firstString(fields.TextBody),
        html: firstString(fields.HtmlBody),
        messageId: header("message-id") || firstString(fields.MessageID),
        inReplyTo: header("in-reply-to"),
        references: header("references") ? [header("references")] : [],
        date: firstString(fields.Date) || undefined,
        attachments: (fields.Attachments || []).map(decodeBase64Attachment).filter(Boolean),
      }),
    ];
  }

  // Mailgun / SendGrid parsed fields.
  const headerBlock = firstString(fields.headers, fields["message-headers"]);
  let mailgunHeaders = [];
  try {
    mailgunHeaders = fields["message-headers"] ? JSON.parse(fields["message-headers"]) : [];
  } catch {
    mailgunHeaders = [];
  }
  const header = (name) =>
    firstString(
      fields[name],
      fields[name.replace(/(^|-)([a-z])/g, (_m, dash, ch) => `${dash}${ch.toUpperCase()}`)],
      (Array.isArray(mailgunHeaders) ? mailgunHeaders : []).find(
        (row) => Array.isArray(row) && String(row[0]).toLowerCase() === name,
      )?.[1],
      headerFromBlock(headerBlock, name),
    );
  const from = parseAddressField(firstString(fields.from, fields.From, fields.sender));
  if (!from) return [];
  return [
    buildRawEmailFromFields({
      from,
      to: firstString(fields.to, fields.To, fields.recipient),
      cc: firstString(fields.cc, fields.Cc),
      subject: firstString(fields.subject, fields.Subject),
      text: firstString(fields["body-plain"], fields.text),
      html: firstString(fields["body-html"], fields.html),
      messageId: header("message-id"),
      inReplyTo: header("in-reply-to"),
      references: header("references") ? [header("references")] : [],
      attachments: multerFilesToAttachments(files),
    }),
  ];
}
