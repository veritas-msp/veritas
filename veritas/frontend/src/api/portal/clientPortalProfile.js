import API_BASE_URL from "../../config";
async function handleJsonResponse(response, fallbackMessage) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || fallbackMessage);
  }
  return data;
}
export async function fetchPortalContact() {
  const response = await fetch(`${API_BASE_URL}/client-portal/contact`, {
    credentials: "include",
  });
  return handleJsonResponse(response, "Error fetching contact.");
}
/** identity (facultatif) : { prenom, nom, poste } modifiables par le contact lui-même. */
export async function updatePortalContact(communications, identity = null) {
  const response = await fetch(`${API_BASE_URL}/client-portal/contact`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      communications,
      ...(identity || {}),
    }),
  });
  return handleJsonResponse(response, "Error updating contact.");
}
