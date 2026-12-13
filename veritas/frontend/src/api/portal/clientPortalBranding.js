import API_BASE_URL from "../../config";

async function readJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code || null;
    throw err;
  }
  return data;
}

/** Réglages du portail d'une entreprise : logo, couleur, accueil, communication. */
export async function fetchClientPortalBranding(clientId) {
  const res = await fetch(`${API_BASE_URL}/clients/${clientId}/portal-branding`, {
    credentials: "include",
  });
  return readJson(res);
}

export async function saveClientPortalBranding(clientId, settings) {
  const res = await fetch(`${API_BASE_URL}/clients/${clientId}/portal-branding`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  });
  return readJson(res);
}
