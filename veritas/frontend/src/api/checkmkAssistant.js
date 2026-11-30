import API_BASE_URL from "../config";

async function handleResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Error ${response.status}`);
  }
  return data;
}

/** Public URL Checkmk must call (absolute, even when the API base is relative). */
export function checkmkWebhookUrl() {
  const base = String(API_BASE_URL || "/api").replace(/\/$/, "");
  try {
    return new URL(`${base}/checkmk/webhook`, window.location.origin).href;
  } catch {
    return `${base}/checkmk/webhook`;
  }
}

export async function fetchCheckmkWebhookSettings() {
  const response = await fetch(`${API_BASE_URL}/checkmk/webhook-settings`, {
    credentials: "include",
  });
  return handleResponse(response);
}

export async function saveCheckmkWebhookSettings({ enabled, triggerSync = true }) {
  const response = await fetch(`${API_BASE_URL}/checkmk/webhook-settings`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: Boolean(enabled), triggerSync: triggerSync !== false }),
  });
  return handleResponse(response);
}

export async function rotateCheckmkWebhookSecret() {
  const response = await fetch(`${API_BASE_URL}/checkmk/webhook-settings/rotate-secret`, {
    method: "POST",
    credentials: "include",
  });
  return handleResponse(response);
}

export async function fetchCheckmkMappingAssistant(clientId = null) {
  const query =
    clientId != null && clientId !== "" ? `?clientId=${encodeURIComponent(clientId)}` : "";
  const response = await fetch(`${API_BASE_URL}/checkmk/mapping-assistant${query}`, {
    credentials: "include",
  });
  return handleResponse(response);
}

/** Same route as a manual mapping from the equipment card (permissions + equipment log). */
export async function applyCheckmkMapping({ clientId, family, equipmentId, hostName, site }) {
  const response = await fetch(
    `${API_BASE_URL}/clients/modules/${encodeURIComponent(clientId)}/${encodeURIComponent(family)}/checkmk-mapping`,
    {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        equipment_id: equipmentId,
        checkmk_host_name: hostName,
        checkmk_site: site || null,
      }),
    },
  );
  return handleResponse(response);
}
