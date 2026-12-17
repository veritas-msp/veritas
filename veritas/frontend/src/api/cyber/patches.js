import API_BASE_URL from "../../config";
import { readApiErrorPayload, createApiError } from "../../utils/apiErrors";

/** Cybersécurité › Correctifs: Windows vulnerabilities of the fleet and update deployments. */
const BASE = `${API_BASE_URL}/patches`;

async function request(path, { method = "GET", body, signal } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = await readApiErrorPayload(response);
  if (!response.ok) {
    throw createApiError(data.error || `Error ${response.status}`, {
      code: data.code,
      status: response.status,
    });
  }
  return data;
}

export const fetchPatchOverview = (signal) => request("/overview", { signal });
export const fetchPatchCves = (signal) => request("/cves", { signal });
export const fetchDevicePatchCves = (family, id, signal) =>
  request(`/devices/${encodeURIComponent(family)}/${encodeURIComponent(id)}/cves`, { signal });
export const fetchPatchCatalog = (signal) => request("/catalog", { signal });
export const syncPatchCatalog = () => request("/catalog/sync", { method: "POST", body: {} });
export const fetchPatchDeployments = (signal) => request("/deployments", { signal });
export const fetchPatchDeployment = (id, signal) =>
  request(`/deployments/${encodeURIComponent(id)}`, { signal });
export const createPatchDeployment = (payload) =>
  request("/deployments", { method: "POST", body: payload });
export const cancelPatchDeployment = (id) =>
  request(`/deployments/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} });
export const resumePatchDeployment = (id) =>
  request(`/deployments/${encodeURIComponent(id)}/resume`, { method: "POST", body: {} });
export const retryPatchDeployment = (id) =>
  request(`/deployments/${encodeURIComponent(id)}/retry`, { method: "POST", body: {} });
