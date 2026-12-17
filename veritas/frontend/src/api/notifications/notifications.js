import API_BASE_URL from "../../config";
async function handleJsonResponse(response, fallbackMessage) {
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error || payload?.message || fallbackMessage;
    throw new Error(message);
  }
  return payload;
}
function jsonRequest(path, method = "GET", body = undefined) {
  return fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

/** `view` : "unread" | "inbox" | "archived" (remplace unreadOnly / archivedOnly). */
export async function fetchNotifications({
  limit = 30,
  offset = 0,
  view = null,
  unreadOnly = false,
  archivedOnly = false,
  ticketId = null,
} = {}) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  if (view) params.set("view", view);
  if (unreadOnly) params.set("unreadOnly", "true");
  if (archivedOnly) params.set("archivedOnly", "true");
  if (ticketId) params.set("ticketId", ticketId);
  const response = await fetch(`${API_BASE_URL}/notifications?${params.toString()}`, {
    method: "GET",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleJsonResponse(response, "Error fetching notifications");
}
export async function fetchUnreadNotificationCount() {
  const response = await fetch(`${API_BASE_URL}/notifications/unread-count`, {
    method: "GET",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  const payload = await handleJsonResponse(response, "Error counting notifications");
  return Number(payload?.count) || 0;
}
export async function markNotificationRead(notificationId) {
  const response = await fetch(`${API_BASE_URL}/notifications/${notificationId}/read`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleJsonResponse(response, "Error updating notification");
}
export async function archiveNotification(notificationId) {
  const response = await fetch(`${API_BASE_URL}/notifications/${notificationId}/archive`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleJsonResponse(response, "Error archiving notification");
}
export async function markAllNotificationsRead(ticketId = null) {
  const response = await fetch(`${API_BASE_URL}/notifications/read-all`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(
      ticketId
        ? {
            ticketId,
          }
        : {},
    ),
  });
  return handleJsonResponse(response, "Error marking notifications");
}
export async function archiveAllNotifications(ticketId = null, { readOnly = false } = {}) {
  const response = await jsonRequest("/notifications/archive-all", "POST", {
    ...(ticketId ? { ticketId } : {}),
    ...(readOnly ? { readOnly: true } : {}),
  });
  return handleJsonResponse(response, "Error archiving notifications");
}
export async function markNotificationUnread(notificationId) {
  const response = await jsonRequest(`/notifications/${notificationId}/unread`, "PATCH");
  return handleJsonResponse(response, "Error updating notification");
}
export async function unarchiveNotification(notificationId) {
  const response = await jsonRequest(`/notifications/${notificationId}/unarchive`, "PATCH");
  return handleJsonResponse(response, "Error restoring notification");
}
/** Réception active (administrateur, utilisateur) et façon d'annoncer les nouvelles. */
export async function fetchNotificationCenterState() {
  const response = await jsonRequest("/notifications/state");
  return handleJsonResponse(response, "Error fetching notification state");
}
export async function sendTestNotification(locale = "fr") {
  const response = await jsonRequest("/notifications/test", "POST", { locale });
  return handleJsonResponse(response, "Error sending test notification");
}
export async function fetchAdminInAppSettings() {
  const response = await jsonRequest("/notifications/admin-settings");
  return handleJsonResponse(response, "Error fetching notification settings");
}
export async function saveAdminInAppSettings(settings) {
  const response = await jsonRequest("/notifications/admin-settings", "PUT", { settings });
  return handleJsonResponse(response, "Error saving notification settings");
}
/** Flux temps réel (SSE) de la cloche. */
export function notificationStreamUrl() {
  return `${API_BASE_URL}/notifications/stream`;
}
export async function fetchNotificationPreferences() {
  const response = await fetch(`${API_BASE_URL}/notifications/preferences`, {
    method: "GET",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleJsonResponse(response, "Error fetching preferences");
}
export async function saveNotificationPreferences(userPreferences) {
  const response = await fetch(`${API_BASE_URL}/notifications/preferences`, {
    method: "PUT",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      userPreferences,
    }),
  });
  return handleJsonResponse(response, "Error saving preferences");
}
