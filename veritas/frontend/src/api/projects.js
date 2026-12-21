import API_BASE_URL from "../config";

const BASE_URL = `${API_BASE_URL}/projects`;

async function buildError(response) {
  const data = await response.json().catch(() => ({}));
  const err = new Error(
    data.error || data.message || `Error ${response.status}: ${response.statusText}`,
  );
  err.status = response.status;
  err.code = data.code;
  err.payload = data;
  return err;
}

async function request(path, { method = "GET", body, signal } = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: "include",
    signal,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw await buildError(response);
  if (response.status === 204) return null;
  return await response.json();
}

function toQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.append(key, String(value));
  });
  const query = search.toString();
  return query ? `?${query}` : "";
}

/** Projects: list, filterable by status, client or project lead. */
export async function getProjects(filters = {}, options = {}) {
  const data = await request(
    toQuery({
      status: filters.status,
      client_id: filters.clientId ?? filters.client_id,
      referent_id: filters.referentId ?? filters.referent_id,
    }),
    { signal: options.signal },
  );
  return Array.isArray(data) ? data : [];
}

export function getProject(projectId, options = {}) {
  return request(`/${encodeURIComponent(projectId)}`, { signal: options.signal });
}

export function createProject(payload) {
  return request("", { method: "POST", body: payload });
}

export function updateProject(projectId, payload) {
  return request(`/${encodeURIComponent(projectId)}`, { method: "PUT", body: payload });
}

export function deleteProject(projectId) {
  return request(`/${encodeURIComponent(projectId)}`, { method: "DELETE" });
}

/** Project linked to a support ticket, or null. */
export async function getProjectByTicket(ticketId, options = {}) {
  const data = await request(`/by-ticket/${encodeURIComponent(ticketId)}`, {
    signal: options.signal,
  });
  return data?.project || null;
}

// Action plan -----------------------------------------------------------------
export async function getProjectSteps(projectId, options = {}) {
  const data = await request(`/${encodeURIComponent(projectId)}/steps`, {
    signal: options.signal,
  });
  return Array.isArray(data) ? data : [];
}

export function createProjectStep(projectId, payload) {
  return request(`/${encodeURIComponent(projectId)}/steps`, { method: "POST", body: payload });
}

export function updateProjectStep(projectId, stepId, payload) {
  return request(`/${encodeURIComponent(projectId)}/steps/${encodeURIComponent(stepId)}`, {
    method: "PUT",
    body: payload,
  });
}

export function deleteProjectStep(projectId, stepId) {
  return request(`/${encodeURIComponent(projectId)}/steps/${encodeURIComponent(stepId)}`, {
    method: "DELETE",
  });
}

export function reorderProjectSteps(projectId, stepOrders) {
  return request(`/${encodeURIComponent(projectId)}/steps/reorder`, {
    method: "PUT",
    body: { stepOrders },
  });
}

// Linked tickets --------------------------------------------------------------
export async function getProjectTickets(projectId, options = {}) {
  const data = await request(`/${encodeURIComponent(projectId)}/tickets`, {
    signal: options.signal,
  });
  return Array.isArray(data) ? data : [];
}

export function attachTicketToProject(projectId, ticketId) {
  return request(`/${encodeURIComponent(projectId)}/tickets`, {
    method: "POST",
    body: { ticket_id: ticketId },
  });
}

export function detachTicketFromProject(projectId, ticketId) {
  return request(`/${encodeURIComponent(projectId)}/tickets/${encodeURIComponent(ticketId)}`, {
    method: "DELETE",
  });
}

// Client communication ----------------------------------------------------------
export async function getProjectCommunications(projectId, options = {}) {
  const data = await request(`/${encodeURIComponent(projectId)}/communications`, {
    signal: options.signal,
  });
  return Array.isArray(data) ? data : [];
}

export function sendProjectCommunication(projectId, payload) {
  return request(`/${encodeURIComponent(projectId)}/communications`, {
    method: "POST",
    body: payload,
  });
}

/** An exchange that happened outside Veritas (call, meeting…), written into the history. */
export function logProjectCommunication(projectId, payload) {
  return request(`/${encodeURIComponent(projectId)}/communications/logged`, {
    method: "POST",
    body: payload,
  });
}

/** Categories already given to projects, most used first: [{ name, count }]. */
export async function getProjectCategories(options = {}) {
  const data = await request("/categories", { signal: options.signal });
  return Array.isArray(data) ? data : [];
}

/** A piece of information posted in the project feed, optionally tied to a task. */
export function postProjectNote(projectId, payload) {
  return request(`/${encodeURIComponent(projectId)}/communications/notes`, {
    method: "POST",
    body: payload,
  });
}

export function updateProjectCommunication(projectId, messageId, payload) {
  return request(
    `/${encodeURIComponent(projectId)}/communications/${encodeURIComponent(messageId)}`,
    { method: "PUT", body: payload },
  );
}

export function deleteProjectCommunication(projectId, messageId) {
  return request(
    `/${encodeURIComponent(projectId)}/communications/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
}

// PDF report -----------------------------------------------------------------
export function getProjectReportUrl(projectId, { includeTime = false } = {}) {
  return `${BASE_URL}/${encodeURIComponent(projectId)}/report.pdf${includeTime ? "?includeTime=1" : ""}`;
}

export async function downloadProjectReport(projectId, fileName, { includeTime = false } = {}) {
  const response = await fetch(getProjectReportUrl(projectId, { includeTime }), {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) throw await buildError(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName || `project_report_${projectId}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

export function publishProjectReport(
  projectId,
  { visibleToClient = false, includeTime = false, description = "" } = {},
) {
  return request(`/${encodeURIComponent(projectId)}/publish-report`, {
    method: "POST",
    body: {
      visibleToClient: Boolean(visibleToClient),
      includeTime: Boolean(includeTime),
      description,
    },
  });
}
