import API_BASE_URL from "../../config";

const BASE = `${API_BASE_URL}/notification-sounds`;

async function handleJsonResponse(response, fallbackMessage) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || fallbackMessage);
  return data;
}

/** URL lisible par un élément <audio> (route publique, pas d'en-tête requis). */
export function notificationSoundFileUrl(id) {
  return `${BASE}/${encodeURIComponent(id)}/file`;
}

/**
 * { sounds: [{ id, name, fileName, size, … }], usages: { usage: soundId|"builtin"|"none" },
 *   volume, animation, resolvedNotice } — animation : popup « Nouvelle alerte » (fade, slide,
 *   zoom, none, shake) ; resolvedNotice : avis « Alerte résolue » ({ enabled, severity,
 *   position, durationSeconds, animation }, voir resolvedNoticeSettings.js).
 */
export async function fetchNotificationSounds({ signal } = {}) {
  const response = await fetch(BASE, { credentials: "include", signal });
  return handleJsonResponse(response, "Error loading sounds.");
}

export async function uploadNotificationSound({ file, name }) {
  const form = new FormData();
  if (name) form.append("name", name);
  form.append("file", file);
  const response = await fetch(BASE, { method: "POST", credentials: "include", body: form });
  return handleJsonResponse(response, "Error uploading sound.");
}

export async function renameNotificationSound(id, name) {
  const response = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return handleJsonResponse(response, "Error renaming sound.");
}

export async function deleteNotificationSound(id) {
  const response = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  return handleJsonResponse(response, "Error deleting sound.");
}

export async function saveNotificationSoundUsages({ usages, volume, animation, resolvedNotice }) {
  const response = await fetch(`${BASE}/usages`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usages, volume, animation, resolvedNotice }),
  });
  return handleJsonResponse(response, "Error saving sound settings.");
}
