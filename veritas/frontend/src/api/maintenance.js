import API_BASE_URL from "../config";
const BASE_URL = `${API_BASE_URL}/maintenance`;
export async function getMaintenanceStatus() {
  const res = await fetch(`${BASE_URL}/status`);
  if (!res.ok) throw new Error("Error fetching maintenance status");
  return await res.json();
}
export async function toggleMaintenance(enabled, message, options = {}) {
  const { tickerSpeed, tickerDirection, tickerColor, tickerGap } = options;
  const res = await fetch(`${BASE_URL}/toggle`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      enabled,
      message,
      tickerSpeed,
      tickerDirection,
      tickerColor,
      tickerGap,
    }),
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("Session expired. Please sign in again.");
    }
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      errorData.error || errorData.detail || errorData.hint || "Error updating maintenance status",
    );
  }
  return await res.json();
}
export async function deployApplication() {
  const res = await fetch(`${BASE_URL}/deploy`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("Session expired. Please sign in again.");
    }
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.details || "Error during deployment");
  }
  return await res.json();
}
