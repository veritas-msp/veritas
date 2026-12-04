import API_BASE_URL from "../config";

const BASE = `${API_BASE_URL}/report-templates`;

async function handleJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || data.message || `Error ${res.status}`);
  }
  return data;
}

/** Modèles de rapports personnalisés (actifs seulement, sauf `all`). */
export async function fetchReportTemplates({ all = false } = {}) {
  const res = await fetch(`${BASE}${all ? "?all=1" : ""}`, { credentials: "include" });
  const data = await handleJson(res);
  return Array.isArray(data.templates) ? data.templates : [];
}

export async function fetchReportTemplate(id) {
  const res = await fetch(`${BASE}/${encodeURIComponent(id)}`, { credentials: "include" });
  const data = await handleJson(res);
  return data.template || null;
}

export async function createReportTemplate(payload) {
  const res = await fetch(BASE, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  const data = await handleJson(res);
  return data.template;
}

export async function updateReportTemplate(id, payload) {
  const res = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  const data = await handleJson(res);
  return data.template;
}

export async function reorderReportTemplates(ids) {
  const res = await fetch(`${BASE}/order`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  return handleJson(res);
}

export async function deleteReportTemplate(id) {
  const res = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  });
  return handleJson(res);
}
