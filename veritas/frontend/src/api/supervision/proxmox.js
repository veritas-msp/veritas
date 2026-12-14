import API_BASE_URL from "../../config";

async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_BASE_URL}/proxmox${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error || `HTTP ${response.status}`);
    error.payload = payload;
    throw error;
  }
  return payload;
}

export const listProxmoxClusters = () => request("/clusters");
export const createProxmoxCluster = (body) => request("/clusters", { method: "POST", body });
export const updateProxmoxCluster = (id, body) =>
  request(`/clusters/${id}`, { method: "PATCH", body });
export const deleteProxmoxCluster = (id) => request(`/clusters/${id}`, { method: "DELETE" });
export const testProxmoxConnection = (body) => request("/test", { method: "POST", body });
export const syncProxmoxCluster = (id) => request(`/clusters/${id}/sync`, { method: "POST" });
export const fetchProxmoxInventory = (id) => request(`/clusters/${id}/inventory`);
