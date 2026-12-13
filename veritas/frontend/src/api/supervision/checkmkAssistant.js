import API_BASE_URL from "../../config";
import { updateEquipmentCheckMKMapping } from "../equipment/equipment";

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

/** Veritas s'envoie un appel webhook comme Checkmk : { ok, status, ms, reason }. */
export async function testCheckmkWebhook() {
  const response = await fetch(`${API_BASE_URL}/checkmk/webhook-settings/test`, {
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

/** Hosts ranked for one equipment, by the same engine as the bulk assistant. */
export async function fetchCheckmkEquipmentCandidates(family, equipmentId) {
  const query = new URLSearchParams({ family, equipmentId: String(equipmentId) });
  const response = await fetch(`${API_BASE_URL}/checkmk/mapping-assistant/equipment?${query}`, {
    credentials: "include",
  });
  return handleResponse(response);
}

/** Exactly the call the equipment card makes (same route, permissions and equipment log). */
export function applyCheckmkMapping({ clientId, family, equipmentId, hostName, site }) {
  return updateEquipmentCheckMKMapping(clientId, family, null, {
    equipment_id: equipmentId,
    checkmk_host_name: hostName,
    checkmk_site: site || null,
    checkmk_service_name: null,
  });
}

/** Live state, measurements and metric history of one Checkmk service (alert panel). */
export async function fetchCheckmkServiceInsight({ host, service, hours = 24 }) {
  const params = new URLSearchParams({ host, service, hours: String(hours) });
  const response = await fetch(`${API_BASE_URL}/checkmk/service-insight?${params}`, {
    credentials: "include",
  });
  return handleResponse(response);
}

/** Small 6-hour curve of the metric behind a Checkmk alert (alert rows). */
/** Storage trend behind a Proxmox alert, same shape as the Checkmk sparkline. */
export async function fetchProxmoxAlertSparkline(queueItemId) {
  const params = new URLSearchParams({ queueItemId });
  const response = await fetch(`${API_BASE_URL}/proxmox/alert-sparkline?${params}`, {
    credentials: "include",
  });
  return handleResponse(response);
}

export async function fetchCheckmkServiceSparkline({ host, service }) {
  const params = new URLSearchParams({ host, service });
  const response = await fetch(`${API_BASE_URL}/checkmk/service-sparkline?${params}`, {
    credentials: "include",
  });
  return handleResponse(response);
}
