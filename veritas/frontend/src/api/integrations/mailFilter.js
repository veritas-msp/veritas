import API_BASE_URL from "../../config";

/** Sender block / allow lists, quarantine of inbound emails, and blocking from a ticket. */
async function request(path, { method = "GET", body } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error || payload?.message || `HTTP ${response.status}`);
  }
  return payload;
}

export const fetchSenderRules = () => request("/mail-filter/senders");
export const addSenderRule = (rule) =>
  request("/mail-filter/senders", { method: "POST", body: rule });
export const deleteSenderRule = (id) =>
  request(`/mail-filter/senders/${encodeURIComponent(id)}`, { method: "DELETE" });

export function fetchQuarantine({ status = "held", search = "" } = {}) {
  const query = new URLSearchParams({ status });
  if (search) query.set("search", search);
  return request(`/mail-filter/quarantine?${query.toString()}`);
}
export const releaseQuarantined = (id, { allowSender = false } = {}) =>
  request(`/mail-filter/quarantine/${encodeURIComponent(id)}/release`, {
    method: "POST",
    body: { allowSender },
  });
export const deleteQuarantined = (id) =>
  request(`/mail-filter/quarantine/${encodeURIComponent(id)}/delete`, { method: "POST" });
export const blockQuarantinedSender = (id, matchType, action = "quarantine") =>
  request(`/mail-filter/quarantine/${encodeURIComponent(id)}/block`, {
    method: "POST",
    body: { matchType, action },
  });

export const fetchTicketSender = (ticketId) =>
  request(`/tickets/${encodeURIComponent(ticketId)}/sender`);
export const blockTicketSender = (ticketId, { matchType, action, markSpam }) =>
  request(`/tickets/${encodeURIComponent(ticketId)}/block-sender`, {
    method: "POST",
    body: { matchType, action, markSpam },
  });

/** Same list as the server: blocking one of these domains would block countless clients. */
export const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "outlook.fr",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "live.fr",
  "msn.com",
  "yahoo.com",
  "yahoo.fr",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "gmx.com",
  "gmx.fr",
  "gmx.de",
  "web.de",
  "proton.me",
  "protonmail.com",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "sfr.fr",
  "neuf.fr",
  "laposte.net",
  "bbox.fr",
  "yandex.com",
  "mail.com",
  "zoho.com",
]);

export function emailDomainOf(address) {
  const email = String(address || "")
    .trim()
    .toLowerCase();
  const at = email.lastIndexOf("@");
  return at > 0 ? email.slice(at + 1) : "";
}
