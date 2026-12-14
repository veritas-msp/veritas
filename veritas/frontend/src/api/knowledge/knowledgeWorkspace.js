import API_BASE_URL from "../../config";

const BASE = `${API_BASE_URL}/knowledge`;

async function request(path, { method = "GET", body, fallback = "Request failed." } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error || fallback);
    err.status = response.status;
    throw err;
  }
  return data;
}

export const kbCollabUrl = (id) => `${BASE}/docs/${encodeURIComponent(id)}/collab`;

export const fetchKbTree = () =>
  request("/tree", { fallback: "Error loading the knowledge base." });
export const fetchKbHome = () =>
  request("/home", { fallback: "Error loading the knowledge base." });
export const fetchKbTrash = () =>
  request("/trash", { fallback: "Error loading the trash." }).then((d) => d.documents || []);

export function searchKb(q, collectionId) {
  const params = new URLSearchParams({ q });
  if (collectionId) params.set("collectionId", collectionId);
  return request(`/search?${params}`, { fallback: "Search failed." }).then((d) => d.results || []);
}

export const createKbDocument = (payload) =>
  request("/docs", {
    method: "POST",
    body: payload,
    fallback: "Error creating the document.",
  }).then((d) => d.article);

export const fetchKbDocMeta = (id) => request(`/docs/${id}/meta`);
export const recordKbView = (id) => request(`/docs/${id}/view`, { method: "POST" }).catch(() => {});
export const setKbStar = (id, starred) =>
  request(`/docs/${id}/star`, { method: "PUT", body: { starred } }).then((d) => d.starred);
export const moveKbDocument = (id, { collectionId, parentId, index }) =>
  request(`/docs/${id}/move`, {
    method: "POST",
    body: { collectionId: collectionId || null, parentId: parentId || null, index },
    fallback: "Error moving the document.",
  });
export const duplicateKbDocument = (id) =>
  request(`/docs/${id}/duplicate`, { method: "POST" }).then((d) => d.article);
export const trashKbDocument = (id) =>
  request(`/docs/${id}/trash`, { method: "POST", fallback: "Error deleting the document." });
export const restoreKbDocument = (id) =>
  request(`/docs/${id}/restore`, { method: "POST", fallback: "Error restoring the document." });
export const saveKbSnapshot = (id, payload) =>
  request(`/docs/${id}/snapshot`, { method: "PUT", body: payload, fallback: "Save failed." });
export const updateKbDocSettings = (id, payload) =>
  request(`/docs/${id}/settings`, { method: "PATCH", body: payload }).then((d) => d.article);

export const postKbCollabUpdate = (id, payload) =>
  request(`/docs/${id}/collab/update`, { method: "POST", body: payload });
export const postKbCollabAwareness = (id, payload) =>
  request(`/docs/${id}/collab/awareness`, { method: "POST", body: payload });

export const fetchKbThreads = (id) => request(`/docs/${id}/threads`).then((d) => d.threads || []);
export const createKbThread = (id, payload) =>
  request(`/docs/${id}/threads`, { method: "POST", body: payload }).then((d) => d.thread);
export const updateKbThread = (id, threadId, payload) =>
  request(`/docs/${id}/threads/${threadId}`, { method: "PATCH", body: payload }).then(
    (d) => d.thread,
  );
export const deleteKbThread = (id, threadId) =>
  request(`/docs/${id}/threads/${threadId}`, { method: "DELETE" });
