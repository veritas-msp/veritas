import API_BASE_URL from "../../config";
const BASE_URL = `${API_BASE_URL}/office365`;
export async function fetchOffice365Data(clientId = null) {
  const url = clientId ? `${BASE_URL}/sync-all?clientId=${clientId}` : `${BASE_URL}/sync-all`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
    credentials: "include",
  });
  const raw = await res.json().catch(() => ({}));
  if (!res.ok || !raw.success) {
    const errorMessage = raw.error || raw.message || "Error syncing Office 365";
    throw new Error(errorMessage);
  }
  const snapshot = raw.data || {};
  return {
    success: true,
    licences: snapshot.licences || [],
    users: snapshot.users || [],
    adoptionScore: snapshot.adoptionScore || null,
    lastUpdate: raw.lastUpdate || snapshot.lastUpdate || null,
  };
}
