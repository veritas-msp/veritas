import API_BASE_URL from "../config";

const BASE_URL = `${API_BASE_URL}/clients`;

async function request(path, { method = "GET", body, signal } = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: "include",
    signal,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Error ${response.status}`);
    error.status = response.status;
    error.code = data.code || null;
    throw error;
  }
  return data;
}

function query(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== "") params.append(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Campagnes d'un client (liste vide en cas d'erreur, pour les vues secondaires). */
export async function getClientCampaigns(clientId, filters = {}, options = {}) {
  try {
    const data = await request(`/${clientId}/campaigns${query({ status: filters.status })}`, {
      signal: options.signal,
    });
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    console.error("Error fetching campaigns:", error);
    return [];
  }
}

export async function getAllCampaigns(filters = {}, options = {}) {
  const data = await request(
    `/all-campaigns${query({ status: filters.status, client_id: filters.client_id })}`,
    { signal: options.signal },
  );
  return Array.isArray(data) ? data : [];
}

export function createClientCampaign(clientId, campaign) {
  return request(`/${clientId}/campaigns`, { method: "POST", body: campaign });
}

export function getCampaign(campaignId, options = {}) {
  return request(`/campaigns/${campaignId}`, { signal: options.signal });
}

/** Met à jour nom, dates, cadrage (`config`, fusion partielle) ou bilan (`closing`). */
export function updateCampaign(campaignId, patch) {
  return request(`/campaigns/${campaignId}`, { method: "PUT", body: patch });
}

export function deleteCampaign(campaignId) {
  return request(`/campaigns/${campaignId}`, { method: "DELETE" });
}

export function captureCampaign(campaignId) {
  return request(`/campaigns/${campaignId}/capture`, { method: "POST", body: {} });
}

export function launchCampaign(campaignId) {
  return request(`/campaigns/${campaignId}/launch`, { method: "POST", body: {} });
}

export function pauseCampaign(campaignId, reason = "") {
  return request(`/campaigns/${campaignId}/pause`, { method: "POST", body: { reason } });
}

export function resumeCampaign(campaignId) {
  return request(`/campaigns/${campaignId}/resume`, { method: "POST", body: {} });
}

export function finishCampaign(campaignId, { closing, useLatest = false } = {}) {
  return request(`/campaigns/${campaignId}/finish`, {
    method: "POST",
    body: { closing, useLatest },
  });
}

export function reopenCampaign(campaignId) {
  return request(`/campaigns/${campaignId}/reopen`, { method: "POST", body: {} });
}

export function resetCampaign(campaignId) {
  return request(`/campaigns/${campaignId}/reset`, { method: "POST", body: {} });
}

export function getCampaignUsers(campaignId, options = {}) {
  return request(`/campaigns/${campaignId}/users`, { signal: options.signal });
}

/** add : [{id, upn, name}] ; remove : [id] ; reason ∈ breakGlass|service|shared|leaving|external|other */
export function updateCampaignExclusions(campaignId, { add = [], remove = [], reason, note } = {}) {
  return request(`/campaigns/${campaignId}/exclusions`, {
    method: "PUT",
    body: { add, remove, reason, note },
  });
}

/** type ∈ note|report_published|report_sent */
export function addCampaignEvent(campaignId, { type = "note", text = "", payload = {} } = {}) {
  return request(`/campaigns/${campaignId}/events`, {
    method: "POST",
    body: { type, text, payload },
  });
}

export function sendCampaignCommunication(campaignId, message) {
  return request(`/campaigns/${campaignId}/communications`, { method: "POST", body: message });
}

/** Communication faite hors de Veritas : { occurredAt (AAAA-MM-JJ), channel, recipientsText, subject, body }. */
export function addExternalCampaignCommunication(campaignId, entry) {
  return request(`/campaigns/${campaignId}/communications/external`, {
    method: "POST",
    body: entry,
  });
}

export function updateExternalCampaignCommunication(campaignId, eventId, entry) {
  return request(`/campaigns/${campaignId}/communications/${eventId}`, {
    method: "PUT",
    body: entry,
  });
}

export function deleteExternalCampaignCommunication(campaignId, eventId) {
  return request(`/campaigns/${campaignId}/communications/${eventId}`, { method: "DELETE" });
}

export function createCampaignStep(campaignId, step) {
  return request(`/campaigns/${campaignId}/steps`, { method: "POST", body: step });
}

export function updateCampaignStep(campaignId, stepId, patch) {
  return request(`/campaigns/${campaignId}/steps/${stepId}`, { method: "PUT", body: patch });
}

export function deleteCampaignStep(campaignId, stepId) {
  return request(`/campaigns/${campaignId}/steps/${stepId}`, { method: "DELETE" });
}

export function reorderCampaignSteps(campaignId, ids) {
  return request(`/campaigns/${campaignId}/steps/reorder`, { method: "PUT", body: { ids } });
}
