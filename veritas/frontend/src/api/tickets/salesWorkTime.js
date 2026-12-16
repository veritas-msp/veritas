import API_BASE_URL from "../../config";

const BASE = `${API_BASE_URL}/sales-work-time`;

/** Journée type des prestations : `{ dayHours: number[7], configured: boolean }`. */
export async function fetchSalesWorkTime() {
  const res = await fetch(BASE, { credentials: "include" });
  if (!res.ok) throw new Error("Unable to load work time settings");
  return res.json();
}

export async function updateSalesWorkTime(payload) {
  const res = await fetch(BASE, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Save failed");
  return data;
}
