import API_BASE_URL from "../../config";
const BASE_URL = `${API_BASE_URL}/clients/general`;
export async function fetchClients() {
  const res = await fetch(BASE_URL, {
    credentials: "include",
  });
  if (!res.ok) throw new Error("Error fetching clients");
  return await res.json();
}
