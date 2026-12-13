import API_BASE_URL from "../../config";

const jsonHeaders = { "Content-Type": "application/json" };

async function readJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code || null;
    err.status = res.status;
    throw err;
  }
  return data;
}

/**
 * Invitation de bienvenue depuis la fiche entreprise : { clientId, contactId } pour un contact
 * existant, { clientId, email, firstName } pour une nouvelle personne.
 * Réponse : { mode, contactId, email, emailSent, link }.
 */
export async function sendPortalInvitation(payload) {
  const res = await fetch(`${API_BASE_URL}/contacts/portal-invitations`, {
    method: "POST",
    credentials: "include",
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  });
  return readJson(res);
}

/** Page d'inscription : entreprise et email portés par le lien. */
export async function checkPortalSignup(token) {
  const res = await fetch(`${API_BASE_URL}/auth/portal-signup/check`, {
    method: "POST",
    credentials: "include",
    headers: jsonHeaders,
    body: JSON.stringify({ token }),
  });
  return readJson(res);
}

/** Crée la fiche contact et l'accès, puis ouvre la session. */
export async function completePortalSignup(payload) {
  const res = await fetch(`${API_BASE_URL}/auth/portal-signup`, {
    method: "POST",
    credentials: "include",
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  });
  return readJson(res);
}
