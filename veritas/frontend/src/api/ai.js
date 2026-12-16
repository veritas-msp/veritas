import API_BASE_URL from "../config";
async function handleResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Error ${response.status}`);
    err.code = data.code;
    err.payload = data;
    throw err;
  }
  return data;
}
export async function fetchAiStatus() {
  const response = await fetch(`${API_BASE_URL}/ai/status`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleResponse(response);
}
export async function suggestTicketPriorityAi({
  ticketId = null,
  title = "",
  description = "",
  type = null,
  category = null,
  locale = "fr",
}) {
  const response = await fetch(`${API_BASE_URL}/ai/suggest-priority`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ticketId,
      title,
      description,
      type,
      category,
      locale,
    }),
  });
  return handleResponse(response);
}
export async function suggestTicketReplyAi({ ticketId, internal = false, locale = "fr" }) {
  const response = await fetch(`${API_BASE_URL}/ai/suggest-reply`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ticketId,
      internal,
      locale,
    }),
  });
  return handleResponse(response);
}
export async function correctTicketTextAi({
  text,
  ticketId = null,
  internal = false,
  locale = "fr",
  mode = "enrich",
}) {
  const response = await fetch(`${API_BASE_URL}/ai/correct-text`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text,
      ticketId,
      internal,
      locale,
      mode,
    }),
  });
  return handleResponse(response);
}
export async function testAiConnection({ provider, apiKey, model } = {}) {
  const response = await fetch(`${API_BASE_URL}/ai/test`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      provider,
      apiKey,
      model,
    }),
  });
  return handleResponse(response);
}
export async function generateTicketRunbookAi({ ticketId, locale = "fr" }) {
  const response = await fetch(`${API_BASE_URL}/ai/generate-ticket-runbook`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ticketId,
      locale,
    }),
  });
  return handleResponse(response);
}
export async function generateDashboardBriefingAi({
  stats,
  source = "home",
  locale = "fr",
  scopeKey = "",
}) {
  const response = await fetch(`${API_BASE_URL}/ai/dashboard-briefing`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      stats,
      source,
      locale,
      scopeKey,
    }),
  });
  return handleResponse(response);
}
export async function fetchAiBriefings({ featureKey, scopeKey = "", limit = 50 } = {}) {
  const params = new URLSearchParams({
    featureKey: String(featureKey || ""),
    scopeKey: String(scopeKey || ""),
    limit: String(limit),
  });
  const response = await fetch(`${API_BASE_URL}/ai/briefings?${params}`, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
  });
  return handleResponse(response);
}
/**
 * Synthèse IA du rapport d'entreprise : résumé, points forts / risques, points d'attention
 * structurés, commentaire par domaine et prochaines actions.
 */
export async function generateEnterpriseSummaryAi({ profile, locale = "fr", scopeKey = "" }) {
  const response = await fetch(`${API_BASE_URL}/ai/enterprise-summary`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      profile,
      locale,
      scopeKey,
    }),
  });
  return handleResponse(response);
}
