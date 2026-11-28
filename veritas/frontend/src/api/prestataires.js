import API_BASE_URL from "../config";

const BASE_URL = `${API_BASE_URL}/prestataires`;

export async function fetchPrestataires(clientId = null, options = {}) {
  const url = clientId ? `${BASE_URL}?client_id=${clientId}` : BASE_URL;
  const res = await fetch(url, {
    credentials: "include",
    signal: options.signal,
  });
  if (!res.ok) throw new Error("Error fetching providers");
  return await res.json();
}

export async function fetchPrestatairesList(clientId = null, options = {}) {
  const params = new URLSearchParams();
  if (clientId != null && clientId !== "") {
    params.set("client_id", String(clientId));
  }
  params.set("_", String(Date.now()));
  const query = params.toString();
  const url = `${BASE_URL}/list${query ? `?${query}` : ""}`;
  const res = await fetch(url, {
    credentials: "include",
    signal: options.signal,
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
    },
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const message = errorData.details || errorData.error || "Error fetching provider list";
    throw new Error(message);
  }
  return await res.json();
}

export async function fetchPrestataire(prestataireId, options = {}) {
  const res = await fetch(`${BASE_URL}/${prestataireId}`, {
    credentials: "include",
    signal: options.signal,
    cache: "no-store",
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error fetching provider");
  }
  return await res.json();
}

export async function getPrestataireLogs(prestataireId, page = 1, limit = 25, options = {}) {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(limit));
  if (options.sortBy) params.set("sortBy", String(options.sortBy));
  if (options.sortDir) params.set("sortDir", String(options.sortDir));
  const res = await fetch(`${BASE_URL}/${prestataireId}/logs?${params}`, {
    credentials: "include",
    signal: options.signal,
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 404) {
      return { logs: [], total: 0, page, limit, totalPages: 0 };
    }
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error fetching provider logs");
  }
  return await res.json();
}

export async function purgePrestataireLogs(prestataireId) {
  const res = await fetch(`${BASE_URL}/${prestataireId}/logs`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error purging provider logs");
  }
  return await res.json();
}

export async function fetchPrestataireMentionedTickets(prestataireId, options = {}) {
  const params = new URLSearchParams();
  if (options.limit != null) params.set("limit", String(options.limit));
  const query = params.toString();
  const res = await fetch(
    `${BASE_URL}/${prestataireId}/mentioned-tickets${query ? `?${query}` : ""}`,
    {
      credentials: "include",
      signal: options.signal,
      cache: "no-store",
    },
  );
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error fetching mentioned tickets");
  }
  return await res.json();
}

export async function addPrestataire(prestataire) {
  const res = await fetch(BASE_URL, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(prestataire),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error adding provider");
  }
  return await res.json();
}

export async function updatePrestataire(prestataireId, prestataire) {
  const res = await fetch(`${BASE_URL}/${prestataireId}`, {
    method: "PUT",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(prestataire),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error updating provider");
  }
  return await res.json();
}

export async function deletePrestataire(prestataireId) {
  const res = await fetch(`${BASE_URL}/${prestataireId}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error deleting provider");
  }
  return await res.json();
}

export async function bulkUpdatePrestataires({ prestataireIds = [], action = "delete" } = {}) {
  const res = await fetch(`${BASE_URL}/bulk`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      prestataireIds,
      action,
    }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error bulk updating providers");
  }
  return await res.json();
}

export async function addPrestataireMembership(prestataireId, { client_id } = {}) {
  const res = await fetch(`${BASE_URL}/${prestataireId}/memberships`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id,
    }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error adding company membership");
  }
  return await res.json();
}

export async function removePrestataireMembership(prestataireId, clientId) {
  const res = await fetch(`${BASE_URL}/${prestataireId}/memberships/${clientId}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.details || errorData.error || "Error removing company membership");
  }
  return await res.json();
}
