import API_BASE_URL from "../../config";

async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_BASE_URL}/virt${path}`, {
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

export const listVirtConnections = (provider) =>
  request(`/connections?provider=${encodeURIComponent(provider)}`);
export const createVirtConnection = (body) => request("/connections", { method: "POST", body });
export const updateVirtConnection = (id, body) =>
  request(`/connections/${id}`, { method: "PATCH", body });
export const deleteVirtConnection = (id) => request(`/connections/${id}`, { method: "DELETE" });
export const testVirtConnection = (body) => request("/test", { method: "POST", body });
export const syncVirtConnection = (id) => request(`/connections/${id}/sync`, { method: "POST" });
export const fetchVirtInventory = (id) => request(`/connections/${id}/inventory`);
export const listHypervAgents = () => request("/hyperv/agents");
