/**
 * Notifications de la cloche (centre de notifications des agents).
 *
 * Chaque événement passe par `deliverInAppNotifications` : on retire l'auteur, on applique le
 * réglage de l'administrateur et la préférence de chaque destinataire, on enregistre toutes les
 * notifications en une requête, puis on prévient les onglets ouverts (flux temps réel).
 * Les réglages vivent dans inAppNotificationCatalog.js (une seule source de vérité).
 */
import { pool } from "../../database/db.js";
import {
  loadNotificationEventsConfigRaw,
  saveInAppSettingsRaw,
} from "../tickets/ticketAutomationConfigStore.js";
import { upsertUserSetting } from "../../utils/auth/userSettingsStore.js";
import { getTestNotificationSample } from "../../utils/notifications/inAppNotificationI18n.js";
import { buildInAppNotificationText } from "../../utils/notifications/inAppNotificationText.js";
import { broadcastUserNotificationsChanged } from "../../utils/notifications/userNotificationStream.js";
import { decryptSetting } from "../../utils/platform/settingsHelper.js";
import { userHasAnyPermission } from "../auth/permissionService.ts";
import { listTicketSubscriberUserIds } from "./entitySubscriptionService.js";
import {
  getInAppEventDef,
  isInAppEventDelivered,
  normalizeAdminInAppSettings,
  normalizeUserInAppPreferences,
  resolveEffectiveInAppPreferences,
} from "./inAppNotificationCatalog.js";

const IN_APP_USER_SETTINGS_KEY = "in_app_notification_settings";
const PREVIEW_LENGTH = 160;
/** Réglages admin relus au plus toutes les 5 s (plusieurs événements par action). */
const ADMIN_CACHE_MS = 5000;
const TEAM_CACHE_MS = 30000;
const LOCALE_CACHE_MS = 60000;
/** Conservation : archivées 90 jours, toutes 365 jours. */
const ARCHIVED_RETENTION_DAYS = 90;
const ANY_RETENTION_DAYS = 365;

let adminCache = null;
let teamCache = null;
let localeCache = null;

/* ——————————————————————— Réglages ——————————————————————— */

/** Ancien nom, gardé pour les appelants (routes des tickets, e-mails). */
export const normalizeInAppSettings = normalizeAdminInAppSettings;

export async function loadInAppSettings({ fresh = false } = {}) {
  if (!fresh && adminCache && Date.now() - adminCache.at < ADMIN_CACHE_MS) return adminCache.value;
  const config = await loadNotificationEventsConfigRaw().catch(() => ({}));
  const value = normalizeAdminInAppSettings(config?.inAppSettings);
  adminCache = { value, at: Date.now() };
  return value;
}

export async function saveAdminInAppSettings(raw) {
  const next = normalizeAdminInAppSettings({ ...(raw || {}), version: 2 });
  await saveInAppSettingsRaw(next);
  adminCache = { value: next, at: Date.now() };
  return next;
}

export async function loadUserInAppPreferences(userId) {
  if (!userId) return normalizeUserInAppPreferences();
  const result = await pool.query(
    `SELECT setting_value
       FROM v_b_users_settings
      WHERE user_id = $1 AND setting_key = $2
      LIMIT 1`,
    [userId, IN_APP_USER_SETTINGS_KEY],
  );
  return normalizeUserInAppPreferences(result.rows[0]?.setting_value);
}

export async function saveUserInAppPreferences(userId, rawPreferences) {
  const normalized = normalizeUserInAppPreferences(rawPreferences);
  await upsertUserSetting(userId, IN_APP_USER_SETTINGS_KEY, normalized);
  return normalized;
}

export async function getUserInAppPreferencesPayload(userId) {
  const [adminDefaults, userPreferences] = await Promise.all([
    loadInAppSettings(),
    loadUserInAppPreferences(userId),
  ]);
  return {
    adminDefaults,
    userPreferences,
    effective: resolveEffectiveInAppPreferences(adminDefaults, userPreferences),
  };
}

async function loadAppLocale() {
  if (localeCache && Date.now() - localeCache.at < LOCALE_CACHE_MS) return localeCache.value;
  let value = "fr";
  try {
    const result = await pool.query(
      `SELECT key, value, value_encrypted, value_iv, value_auth_tag
         FROM v_b_settings
        WHERE key = 'app_default_locale'
        LIMIT 1`,
    );
    if (result.rows[0]) value = String(decryptSetting(result.rows[0]) || "fr").trim() || "fr";
  } catch {
    /* table absente (installation en cours) : français */
  }
  localeCache = { value, at: Date.now() };
  return value;
}

/* ——————————————————————— Destinataires ——————————————————————— */

/** Garde les destinataires qui reçoivent cet événement (admin + préférence personnelle). */
export async function filterNotifiableUserIds(userIds = [], eventKey) {
  if (!getInAppEventDef(eventKey)) return [];
  const admin = await loadInAppSettings();
  if (!admin.enabled || admin.events[eventKey]?.enabled === false) return [];
  const uniqueIds = [...new Set(userIds.map((id) => String(id || "").trim()).filter(Boolean))];
  if (!uniqueIds.length) return [];
  const prefsResult = await pool.query(
    `SELECT u.id AS user_id, s.setting_value
       FROM v_b_users u
       LEFT JOIN v_b_users_settings s
         ON s.user_id = u.id AND s.setting_key = $1
      WHERE u.id = ANY($2::uuid[])
        AND COALESCE(u.is_active, true) = true`,
    [IN_APP_USER_SETTINGS_KEY, uniqueIds],
  );
  return prefsResult.rows
    .filter((row) => isInAppEventDelivered(admin, row.setting_value, eventKey))
    .map((row) => String(row.user_id));
}

/** Agents actifs qui voient les tickets : relais quand un ticket n'a pas d'assigné. */
export async function listTicketTeamUserIds() {
  if (teamCache && Date.now() - teamCache.at < TEAM_CACHE_MS) return teamCache.value;
  const result = await pool.query(
    `SELECT id, role, profile
       FROM v_b_users
      WHERE COALESCE(is_active, true) = true
        AND client_id IS NULL
        AND contact_id IS NULL
        AND COALESCE(role, '') <> 'client'`,
  );
  const ids = [];
  for (const row of result.rows) {
    const allowed = await userHasAnyPermission(
      { id: row.id, role: row.role, profile: row.profile },
      ["tickets.view"],
    ).catch(() => false);
    if (allowed) ids.push(String(row.id));
  }
  teamCache = { value: ids, at: Date.now() };
  return ids;
}

async function loadTicketPeople(ticketId) {
  const [assignees, watchers] = await Promise.all([
    pool
      .query(`SELECT user_id FROM v_b_ticket_assignees WHERE ticket_id = $1`, [ticketId])
      .catch(() => ({ rows: [] })),
    pool
      .query(`SELECT user_id FROM v_b_ticket_watchers WHERE ticket_id = $1`, [ticketId])
      .catch(() => ({ rows: [] })),
  ]);
  return {
    assigneeIds: assignees.rows.map((row) => String(row.user_id)).filter(Boolean),
    watcherIds: watchers.rows.map((row) => String(row.user_id)).filter(Boolean),
  };
}

/**
 * Destinataires d'un événement de ticket : assignés, observateurs, abonnés (cloche) et, si le
 * ticket n'a personne et que l'événement le prévoit, l'équipe support.
 */
export async function getTicketRecipientIds(
  ticketId,
  {
    notifyAssignees = true,
    notifyWatchers = true,
    notifySubscribers = true,
    notifyTeamWhenUnassigned = false,
  } = {},
) {
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return [];
  const ids = new Set();
  const { assigneeIds, watcherIds } = await loadTicketPeople(ticketId);
  const allAssignees = [
    ...(ticket.assigned_user_id ? [String(ticket.assigned_user_id)] : []),
    ...assigneeIds,
  ];
  if (notifyAssignees) allAssignees.forEach((id) => ids.add(id));
  if (notifyWatchers) watcherIds.forEach((id) => ids.add(id));
  if (notifySubscribers) {
    const subscriberIds = await listTicketSubscriberUserIds(ticketId, { channel: "inapp" }).catch(
      () => [],
    );
    subscriberIds.forEach((id) => ids.add(String(id)));
  }
  if (notifyTeamWhenUnassigned && allAssignees.length === 0) {
    (await listTicketTeamUserIds().catch(() => [])).forEach((id) => ids.add(id));
  }
  return [...ids];
}

/* ——————————————————————— Contexte ——————————————————————— */

function resolveTicketFamilyFromRow(ticket = {}) {
  const type = String(ticket.type || "")
    .trim()
    .toLowerCase();
  if (type === "prestation" || type === "installation") return "sales";
  const category = String(ticket.category || "");
  if (
    (type === "demande" || type === "request") &&
    (category.startsWith("prestation-") || category.startsWith("installation-"))
  ) {
    return "sales";
  }
  return "support";
}

async function resolveTicketContext(ticketId) {
  if (!ticketId) return null;
  const result = await pool.query(
    `SELECT t.id,
            t.ticket_number,
            t.title,
            t.status,
            t.type,
            t.category,
            t.client_id,
            t.assigned_user_id,
            c.name AS client_name
       FROM v_b_tickets t
       LEFT JOIN v_b_clients c ON c.id = t.client_id
      WHERE t.id = $1
      LIMIT 1`,
    [ticketId],
  );
  return result.rows[0] || null;
}

/** Nom et nature de l'auteur : agent, client (portail, e-mail) ou Veritas (automatique). */
async function resolveActor(userId, { fallbackKind = "system", name = "" } = {}) {
  const explicitName = String(name || "").trim();
  if (!userId) return { id: null, name: explicitName, kind: fallbackKind };
  const result = await pool
    .query(
      `SELECT COALESCE(NULLIF(TRIM(username), ''), email) AS display_name, role, client_id, contact_id
         FROM v_b_users
        WHERE id = $1
        LIMIT 1`,
      [userId],
    )
    .catch(() => ({ rows: [] }));
  const row = result.rows[0];
  if (!row) return { id: String(userId), name: explicitName, kind: fallbackKind };
  const isClient = row.role === "client" || row.client_id != null || row.contact_id != null;
  return {
    id: String(userId),
    name: explicitName || row.display_name || "",
    kind: isClient ? "client" : "agent",
  };
}

function ticketPayload(ticket) {
  return {
    ticketFamily: resolveTicketFamilyFromRow(ticket),
    ticketNumber: ticket.ticket_number ?? null,
    ticketTitle: ticket.title || "",
    clientName: ticket.client_name || "",
    clientId: ticket.client_id != null ? String(ticket.client_id) : null,
  };
}

function actorPayload(actor) {
  return {
    actorUserId: actor?.id || null,
    actorName: actor?.name || "",
    actorKind: actor?.kind || "system",
  };
}

function previewOf(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PREVIEW_LENGTH);
}

/* ——————————————————————— Envoi ——————————————————————— */

async function insertUserNotifications(rows = []) {
  if (!rows.length) return [];
  const result = await pool.query(
    `INSERT INTO v_b_user_notifications
       (user_id, type, title, body, ticket_id, comment_id, payload, created_at)
     SELECT u, t, ti, b, tk, cm, p, NOW()
       FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::uuid[], $6::uuid[], $7::jsonb[])
         AS x(u, t, ti, b, tk, cm, p)
     RETURNING id, user_id`,
    [
      rows.map((row) => row.userId),
      rows.map((row) => row.type),
      rows.map((row) => String(row.title || row.type).slice(0, 250)),
      rows.map((row) => row.body || null),
      rows.map((row) => row.ticketId || null),
      rows.map((row) => row.commentId || null),
      rows.map((row) => JSON.stringify(row.payload || {})),
    ],
  );
  return result.rows;
}

/**
 * Point d'entrée unique : filtre les destinataires, enregistre, prévient les onglets.
 * `excludeUserIds` : l'auteur de l'action n'est jamais prévenu de son propre geste.
 */
export async function deliverInAppNotifications({
  eventKey,
  userIds = [],
  excludeUserIds = [],
  ticketId = null,
  commentId = null,
  payload = {},
  title = "",
  body = "",
}) {
  const excluded = new Set(excludeUserIds.filter(Boolean).map(String));
  const candidates = userIds.map(String).filter((id) => id && !excluded.has(id));
  if (!candidates.length) return { notified: 0 };
  const recipients = await filterNotifiableUserIds(candidates, eventKey);
  if (!recipients.length) return { notified: 0 };
  const text = title
    ? { title, body }
    : buildInAppNotificationText(eventKey, payload, await loadAppLocale());
  await insertUserNotifications(
    recipients.map((userId) => ({
      userId,
      type: eventKey,
      title: text.title,
      body: text.body,
      ticketId,
      commentId,
      payload,
    })),
  );
  broadcastUserNotificationsChanged(recipients, { reason: "created" });
  return { notified: recipients.length };
}

/* ——————————————————————— Événements de ticket ——————————————————————— */

export async function notifyInAppTicketCommented({
  ticketId,
  commentId,
  authorUserId,
  authorName = "",
  isInternal = false,
  contentPreview = "",
}) {
  const settings = await loadInAppSettings();
  const eventSettings = settings.events.ticket_commented;
  if (!settings.enabled || !eventSettings.enabled) return { notified: 0 };
  if (isInternal && eventSettings.excludeInternalComments) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  // Sans auteur : message arrivé par e-mail ou WhatsApp (client), sauf note interne (automate).
  const actor = await resolveActor(authorUserId, {
    fallbackKind: isInternal ? "system" : "client",
    name: authorName,
  });
  const fromClient = !isInternal && actor.kind === "client";
  const recipients = await getTicketRecipientIds(ticketId, {
    notifyAssignees: eventSettings.notifyAssignees,
    notifyWatchers: eventSettings.notifyWatchers,
    notifyTeamWhenUnassigned: fromClient && eventSettings.notifyTeamWhenUnassigned,
  });
  return deliverInAppNotifications({
    eventKey: "ticket_commented",
    userIds: recipients,
    excludeUserIds: [actor.id],
    ticketId,
    commentId: commentId || null,
    payload: {
      ...ticketPayload(ticket),
      ...actorPayload(actor),
      isInternal: Boolean(isInternal),
      preview: previewOf(contentPreview),
    },
  });
}

/** Personnes (ou membres d'une équipe) mentionnées avec @ dans un message de ticket. */
export async function notifyInAppTicketMentioned({
  ticketId,
  commentId,
  authorUserId,
  mentionedUserIds = [],
  isInternal = false,
  contentPreview = "",
} = {}) {
  const settings = await loadInAppSettings();
  const eventSettings = settings.events.ticket_mentioned;
  if (!settings.enabled || !eventSettings.enabled) return { notified: 0 };
  if (isInternal && eventSettings.excludeInternalComments) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(authorUserId, { fallbackKind: "agent" });
  return deliverInAppNotifications({
    eventKey: "ticket_mentioned",
    userIds: Array.isArray(mentionedUserIds) ? mentionedUserIds : [],
    excludeUserIds: [actor.id],
    ticketId,
    commentId: commentId || null,
    payload: {
      ...ticketPayload(ticket),
      ...actorPayload(actor),
      isInternal: Boolean(isInternal),
      preview: previewOf(contentPreview),
      mentioned: true,
    },
  });
}

export async function notifyInAppTicketAssigned({ ticketId, assignedUserId, assignedByUserId }) {
  const userId = assignedUserId ? String(assignedUserId) : "";
  if (!userId) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(assignedByUserId, { fallbackKind: "system" });
  return deliverInAppNotifications({
    eventKey: "ticket_assigned",
    userIds: [userId],
    excludeUserIds: [actor.id],
    ticketId,
    payload: { ...ticketPayload(ticket), ...actorPayload(actor) },
  });
}

export async function notifyInAppTicketCreated({ ticketId, createdByUserId }) {
  const settings = await loadInAppSettings();
  const eventSettings = settings.events.ticket_created;
  if (!settings.enabled || !eventSettings.enabled) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const { assigneeIds } = await loadTicketPeople(ticketId);
  const unassigned = !ticket.assigned_user_id && assigneeIds.length === 0;
  const actor = await resolveActor(createdByUserId, { fallbackKind: "client" });
  const recipients = await getTicketRecipientIds(ticketId, {
    notifyAssignees: eventSettings.notifyAssignees,
    notifyWatchers: eventSettings.notifyWatchers,
    notifyTeamWhenUnassigned: eventSettings.notifyTeamWhenUnassigned,
  });
  return deliverInAppNotifications({
    eventKey: "ticket_created",
    userIds: recipients,
    excludeUserIds: [actor.id],
    ticketId,
    payload: { ...ticketPayload(ticket), ...actorPayload(actor), unassigned },
  });
}

export async function notifyInAppTicketStatusChanged({ ticketId, newStatus, changedByUserId }) {
  const settings = await loadInAppSettings();
  const isResolved = String(newStatus || "").toLowerCase() === "resolved";
  const eventKey = isResolved ? "ticket_resolved" : "ticket_updated";
  const eventSettings = settings.events[eventKey];
  if (!settings.enabled || !eventSettings?.enabled) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(changedByUserId, { fallbackKind: "system" });
  const recipients = await getTicketRecipientIds(ticketId, {
    notifyAssignees: eventSettings.notifyAssignees,
    notifyWatchers: eventSettings.notifyWatchers,
  });
  return deliverInAppNotifications({
    eventKey,
    userIds: recipients,
    excludeUserIds: [actor.id],
    ticketId,
    payload: {
      ...ticketPayload(ticket),
      ...actorPayload(actor),
      newStatus: String(newStatus || ticket.status || ""),
    },
  });
}

export async function notifyInAppTicketSatisfaction({
  ticketId,
  rating,
  ratings = null,
  averageRating = null,
  message = "",
  authorUserId,
  authorName = "",
}) {
  const settings = await loadInAppSettings();
  const eventSettings = settings.events.ticket_satisfaction;
  if (!settings.enabled || !eventSettings?.enabled) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(authorUserId, { fallbackKind: "client", name: authorName });
  const stars = Math.max(1, Math.min(5, Number(rating) || 0));
  const avg =
    averageRating != null && !Number.isNaN(Number(averageRating)) ? Number(averageRating) : stars;
  const recipients = await getTicketRecipientIds(ticketId, {
    notifyAssignees: eventSettings.notifyAssignees,
    notifyWatchers: eventSettings.notifyWatchers,
  });
  return deliverInAppNotifications({
    eventKey: "ticket_satisfaction",
    userIds: recipients,
    excludeUserIds: [actor.kind === "agent" ? actor.id : null],
    ticketId,
    payload: {
      ...ticketPayload(ticket),
      ...actorPayload({ ...actor, kind: "client" }),
      rating: stars,
      ratings: ratings && typeof ratings === "object" ? ratings : null,
      averageRating: avg,
      preview: previewOf(message),
    },
  });
}

export async function notifyInAppTicketValidationRequested({
  ticketId,
  validationRequestId,
  validatorUserId,
  requestedByUserId,
  message = "",
  ticketFamily = null,
}) {
  if (!validatorUserId) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(requestedByUserId, { fallbackKind: "agent" });
  return deliverInAppNotifications({
    eventKey: "ticket_validation_requested",
    userIds: [String(validatorUserId)],
    excludeUserIds: [actor.id],
    ticketId,
    payload: {
      ...ticketPayload(ticket),
      ...(ticketFamily ? { ticketFamily } : {}),
      ...actorPayload(actor),
      validationRequestId: validationRequestId || null,
      preview: previewOf(message),
    },
  });
}

export async function notifyInAppTicketValidationResponded({
  ticketId,
  validationRequestId,
  requestedByUserId,
  validatorUserId,
  decision,
  responseMessage = "",
  ticketFamily = null,
}) {
  if (!requestedByUserId) return { notified: 0 };
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(validatorUserId, { fallbackKind: "agent" });
  return deliverInAppNotifications({
    eventKey: "ticket_validation_responded",
    userIds: [String(requestedByUserId)],
    excludeUserIds: [actor.id],
    ticketId,
    payload: {
      ...ticketPayload(ticket),
      ...(ticketFamily ? { ticketFamily } : {}),
      ...actorPayload(actor),
      validationRequestId: validationRequestId || null,
      decision: decision === "approved" ? "approved" : "rejected",
      preview: previewOf(responseMessage),
    },
  });
}

/** Message d'une conversation annexe adressé à un ou plusieurs agents. */
export async function notifyInAppSideConversation({
  ticketId,
  sideConversationId,
  recipientUserIds = [],
  authorUserId = null,
  subject = "",
  contentPreview = "",
} = {}) {
  const ticket = await resolveTicketContext(ticketId);
  if (!ticket) return { notified: 0 };
  const actor = await resolveActor(authorUserId, { fallbackKind: "client" });
  return deliverInAppNotifications({
    eventKey: "ticket_side_conversation",
    userIds: Array.isArray(recipientUserIds) ? recipientUserIds : [],
    excludeUserIds: [actor.id],
    ticketId,
    payload: {
      ...ticketPayload(ticket),
      ...actorPayload(actor),
      sideConversationId: sideConversationId || null,
      subject: String(subject || "")
        .trim()
        .slice(0, 80),
      preview: previewOf(contentPreview),
    },
  });
}

/* ——————————————————————— Planning ——————————————————————— */

export async function notifyInAppPlanningEventAssigned({
  eventRow,
  assignedUserId,
  actorUser = {},
  enterpriseName = "",
}) {
  const userId = String(assignedUserId || eventRow?.assigned_user_id || "").trim();
  if (!userId) return { notified: 0 };
  const actor = await resolveActor(actorUser?.id || null, { fallbackKind: "system" });
  return deliverInAppNotifications({
    eventKey: "planning_event_assigned",
    userIds: [userId],
    excludeUserIds: [actor.id],
    ticketId: eventRow?.ticket_id || null,
    payload: {
      ...actorPayload(actor),
      eventId: eventRow?.id != null ? String(eventRow.id) : null,
      eventTitle: String(eventRow?.title || "").slice(0, 160),
      eventType: eventRow?.type || "",
      start: eventRow?.start ? new Date(eventRow.start).toISOString() : null,
      end: eventRow?.end ? new Date(eventRow.end).toISOString() : null,
      clientName: enterpriseName || "",
      clientId: eventRow?.client_id != null ? String(eventRow.client_id) : null,
    },
  });
}

export async function notifyInAppPlanningTourPublished({
  technicianId,
  actor: actorUser = {},
  tourId = null,
  tourDate = null,
  tourDateLabel = "",
  stopsCount = 0,
}) {
  if (!technicianId) return { notified: 0 };
  const actor = await resolveActor(actorUser?.id || null, { fallbackKind: "system" });
  return deliverInAppNotifications({
    eventKey: "planning_tour_published",
    userIds: [String(technicianId)],
    excludeUserIds: [actor.id],
    payload: {
      ...actorPayload(actor),
      tourId: tourId != null ? String(tourId) : null,
      tourDate: tourDate || null,
      tourDateLabel: tourDateLabel || "",
      stopsCount: Number(stopsCount) || 0,
    },
  });
}

/* ——————————————————————— Lecture et actions ——————————————————————— */

const NOTIFICATION_COLUMNS =
  "id, type, title, body, ticket_id, comment_id, payload, read_at, archived_at, created_at";

function mapNotificationRow(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body || "",
    ticketId: row.ticket_id || null,
    commentId: row.comment_id || null,
    payload: row.payload && typeof row.payload === "object" ? row.payload : {},
    readAt: row.read_at || null,
    archivedAt: row.archived_at || null,
    createdAt: row.created_at,
    isRead: Boolean(row.read_at),
    isArchived: Boolean(row.archived_at),
  };
}

/**
 * `view` : "unread" (non lues), "inbox" (toutes sauf archivées), "archived".
 * Les anciens paramètres (`unreadOnly`, `archivedOnly`) restent compris.
 */
export async function listUserNotifications(
  userId,
  {
    limit = 30,
    offset = 0,
    view = null,
    unreadOnly = false,
    ticketId = null,
    archivedOnly = false,
  } = {},
) {
  const resolvedView = view || (archivedOnly ? "archived" : unreadOnly ? "unread" : "inbox");
  const params = [userId];
  const filters = ["user_id = $1"];
  filters.push(resolvedView === "archived" ? "archived_at IS NOT NULL" : "archived_at IS NULL");
  if (resolvedView === "unread") filters.push("read_at IS NULL");
  if (ticketId) {
    params.push(ticketId);
    filters.push(`ticket_id = $${params.length}`);
  }
  const where = filters.join(" AND ");
  const countParams = [...params];
  params.push(Math.min(Math.max(Number(limit) || 30, 1), 100));
  const limitParam = `$${params.length}`;
  params.push(Math.max(Number(offset) || 0, 0));
  const offsetParam = `$${params.length}`;
  const [result, countResult, unreadResult] = await Promise.all([
    pool.query(
      `SELECT ${NOTIFICATION_COLUMNS}
         FROM v_b_user_notifications
        WHERE ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params,
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total FROM v_b_user_notifications WHERE ${where}`,
      countParams,
    ),
    getUnreadNotificationCount(userId),
  ]);
  return {
    items: result.rows.map(mapNotificationRow),
    total: countResult.rows[0]?.total ?? result.rows.length,
    unreadCount: unreadResult,
  };
}

export async function getUnreadNotificationCount(userId) {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count
       FROM v_b_user_notifications
      WHERE user_id = $1 AND read_at IS NULL AND archived_at IS NULL`,
    [userId],
  );
  return result.rows[0]?.count ?? 0;
}

/** État de la cloche pour cet utilisateur : réception active ? et comment l'annoncer. */
export async function getNotificationCenterState(userId) {
  const payload = await getUserInAppPreferencesPayload(userId);
  return {
    adminEnabled: payload.adminDefaults.enabled,
    userEnabled: payload.userPreferences.enabled,
    delivery: payload.userPreferences.delivery,
  };
}

async function updateOne(userId, notificationId, setSql, extraWhere = "") {
  const result = await pool.query(
    `UPDATE v_b_user_notifications
        SET ${setSql}
      WHERE id = $1 AND user_id = $2 ${extraWhere}
      RETURNING ${NOTIFICATION_COLUMNS}`,
    [notificationId, userId],
  );
  if (!result.rows.length) return null;
  broadcastUserNotificationsChanged([userId]);
  return mapNotificationRow(result.rows[0]);
}

export function markNotificationRead(userId, notificationId) {
  return updateOne(userId, notificationId, "read_at = COALESCE(read_at, NOW())");
}

export function markNotificationUnread(userId, notificationId) {
  return updateOne(userId, notificationId, "read_at = NULL", "AND archived_at IS NULL");
}

export function archiveNotification(userId, notificationId) {
  return updateOne(
    userId,
    notificationId,
    "archived_at = COALESCE(archived_at, NOW()), read_at = COALESCE(read_at, NOW())",
  );
}

export function unarchiveNotification(userId, notificationId) {
  return updateOne(userId, notificationId, "archived_at = NULL");
}

export async function markAllNotificationsRead(userId, { ticketId = null } = {}) {
  const params = [userId];
  let sql = `UPDATE v_b_user_notifications SET read_at = NOW()
              WHERE user_id = $1 AND read_at IS NULL AND archived_at IS NULL`;
  if (ticketId) {
    params.push(ticketId);
    sql += ` AND ticket_id = $${params.length}`;
  }
  const result = await pool.query(sql, params);
  if (result.rowCount) broadcastUserNotificationsChanged([userId]);
  return result.rowCount || 0;
}

/** `readOnly` : n'archive que ce qui est déjà lu (« ranger ce que j'ai vu »). */
export async function archiveAllNotifications(userId, { ticketId = null, readOnly = false } = {}) {
  const params = [userId];
  let sql = `UPDATE v_b_user_notifications
                SET archived_at = NOW(), read_at = COALESCE(read_at, NOW())
              WHERE user_id = $1 AND archived_at IS NULL`;
  if (readOnly) sql += " AND read_at IS NOT NULL";
  if (ticketId) {
    params.push(ticketId);
    sql += ` AND ticket_id = $${params.length}`;
  }
  const result = await pool.query(sql, params);
  if (result.rowCount) broadcastUserNotificationsChanged([userId]);
  return result.rowCount || 0;
}

/** Conservation : supprime les archivées de plus de 90 jours et tout ce qui a plus d'un an. */
export async function purgeOldUserNotifications() {
  const result = await pool.query(
    `DELETE FROM v_b_user_notifications
      WHERE (archived_at IS NOT NULL AND archived_at < NOW() - ($1 || ' days')::interval)
         OR created_at < NOW() - ($2 || ' days')::interval`,
    [String(ARCHIVED_RETENTION_DAYS), String(ANY_RETENTION_DAYS)],
  );
  return result.rowCount || 0;
}

/**
 * Notification d'essai, envoyée à soi-même depuis ses préférences : elle passe par le même
 * chemin que les vraies (flux temps réel, fenêtre, son), sans dépendre des réglages.
 */
export async function createTestUserNotification(userId, type = "ticket_commented", locale = "fr") {
  const sample = getTestNotificationSample(type, locale);
  const result = await pool.query(
    `INSERT INTO v_b_user_notifications (user_id, type, title, body, payload, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
     RETURNING ${NOTIFICATION_COLUMNS}`,
    [
      userId,
      sample.type,
      sample.title,
      sample.body,
      JSON.stringify({ isTest: true, testType: sample.type }),
    ],
  );
  broadcastUserNotificationsChanged([userId], { reason: "created" });
  return mapNotificationRow(result.rows[0]);
}
