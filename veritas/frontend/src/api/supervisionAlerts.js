import API_BASE_URL, { withApiQuery } from "../config";
import { getEquipmentDbId } from "../utils/equipmentIdentity";
import { createTrackedAbortController } from "../utils/pageLoadAbort";

async function handleResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Error ${response.status}`);
  }
  return data;
}

function authFetch(url, options = {}) {
  return fetch(url, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });
}

export async function fetchSupervisionAlertsActive({ signal } = {}) {
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/active`, {
    signal,
  });
  const data = await handleResponse(response);
  return data?.alerts || [];
}

export async function fetchSupervisionAlertDiagnostic(alertId) {
  const id = String(alertId || "").trim();
  if (!id) throw new Error("alert id required");
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/item/${encodeURIComponent(id)}/diagnostic`,
  );
  return handleResponse(response);
}

export async function fetchSupervisionAlertStates(queueItemIds = [], { signal } = {}) {
  const ids = [
    ...new Set(
      (Array.isArray(queueItemIds) ? queueItemIds : [])
        .map((id) => String(id || "").trim())
        .filter(Boolean),
    ),
  ];
  if (!ids.length) return [];
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/states`, {
      ids: ids.join(","),
    }),
    {
      signal,
    },
  );
  const data = await handleResponse(response);
  return data?.alerts || [];
}

export async function ensureSupervisionAlertsSeen(items = [], { signal } = {}) {
  const payload = (Array.isArray(items) ? items : [])
    .map((item) => itemPayload(item))
    .filter((item) => item.queueItemId && item.domain);
  if (!payload.length) return [];
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/seen`, {
    method: "POST",
    body: JSON.stringify({ items: payload }),
    signal,
  });
  const data = await handleResponse(response);
  return data?.alerts || [];
}

export async function fetchSupervisionAlertsHistory(params = {}) {
  const { signal, ...query } = params || {};
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/history`, query),
    {
      signal,
    },
  );
  const data = await handleResponse(response);
  return data?.alerts || [];
}

export async function fetchEquipmentRecentAlerts(equipmentId, params = {}) {
  const id = String(equipmentId || "").trim();
  if (!id) return [];
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/equipment/${encodeURIComponent(id)}`, params),
  );
  const data = await handleResponse(response);
  return data?.alerts || [];
}

export async function fetchSupervisionAlertEvents(alertId) {
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/${encodeURIComponent(alertId)}/events`,
  );
  const data = await handleResponse(response);
  return data?.events || [];
}

function itemPayload(item, extra = {}) {
  const clientName = String(
    item.clientName ||
      item.equipment?.clientName ||
      item.agent?.client_name ||
      item.agent?.equipment?.clientName ||
      "",
  ).trim();
  return {
    queueItemId: item.queueItemId || item.id,
    domain: item.domain,
    severity: item.severity,
    clientId: item.clientId ?? item.equipment?.clientId ?? item.agent?.client_id ?? null,
    clientName: clientName || null,
    equipmentId:
      getEquipmentDbId(item.equipment) ||
      getEquipmentDbId(item.agent?.equipment) ||
      item.equipmentId ||
      null,
    refKey:
      item.job?.id ||
      item.contract?.id ||
      item.agent?.id ||
      item.equipment?.id ||
      item.refKey ||
      null,
    title: item.title,
    subtitle: item.subtitle,
    label: item.label,
    meta: {
      tone: item.tone,
      ticketSubject: item.ticketSubject,
      ...(clientName ? { clientName } : {}),
    },
    ...extra,
  };
}

async function postAction(queueItemId, action, payload) {
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/${encodeURIComponent(queueItemId)}/${action}`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return handleResponse(response);
}

export async function ackSupervisionAlert(item, note) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "ack", itemPayload(item, { note }));
}

export async function unackSupervisionAlert(item) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "unack", itemPayload(item));
}

export async function linkSupervisionAlert(item, link = {}) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "link", itemPayload(item, link));
}

export async function resolveSupervisionAlert(item, note) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "resolve", itemPayload(item, { note, closedReason: "resolved" }));
}

export async function dismissSupervisionAlert(item, noteOrOptions) {
  const qid = item.queueItemId || item.id;
  const options =
    noteOrOptions && typeof noteOrOptions === "object" ? noteOrOptions : { note: noteOrOptions };
  return postAction(
    qid,
    "dismiss",
    itemPayload(item, {
      note: options.note || null,
      closedReason: "dismissed",
      ignoreReason: options.ignoreReason || null,
      closureDetail: options.closureDetail || null,
      meta: {
        ...(item.meta || {}),
        ...(options.meta || {}),
        ...(options.ignoreReason ? { ignoreReason: options.ignoreReason } : {}),
        ...(options.closureDetail ? { closureDetail: options.closureDetail } : {}),
      },
    }),
  );
}

export async function fetchSupervisionExclusions(params = {}) {
  const { signal, ...query } = params || {};
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/exclusions`, query),
    {
      signal,
    },
  );
  const data = await handleResponse(response);
  return data?.exclusions || [];
}

/** Entreprises dont les alertes sont en sourdine. */
export async function fetchMutedClients({ signal } = {}) {
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/muted-clients`, { signal });
  const data = await handleResponse(response);
  return data?.clients || [];
}

/** Historique des périodes de maintenance / exclusions d’un périphérique. */
export async function fetchSupervisionExclusionHistory(params = {}) {
  const { signal, ...query } = params || {};
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/exclusions/history`, query),
    { signal },
  );
  const data = await handleResponse(response);
  return data?.exclusions || [];
}

/** Tendance disponibilité parc (snapshot semaine courante vs semaine précédente). */
export async function fetchParkAvailabilityTrend({ clientId, signal } = {}) {
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/park-snapshots/trend`, {
      ...(clientId != null && clientId !== "" ? { clientId } : {}),
    }),
    { signal },
  );
  return handleResponse(response);
}

export async function fetchParkSnapshots({ clientId, weeks = 12, signal } = {}) {
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/park-snapshots`, {
      weeks,
      ...(clientId != null && clientId !== "" ? { clientId } : {}),
    }),
    { signal },
  );
  const data = await handleResponse(response);
  return data?.snapshots || [];
}

export async function createSupervisionExclusion(payload = {}) {
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/exclusions`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const data = await handleResponse(response);
  return data?.exclusion || null;
}

export async function deleteSupervisionExclusion(id) {
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/exclusions/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
  return handleResponse(response);
}

export async function reopenSupervisionAlert(item) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "reopen", itemPayload(item));
}

export async function trashSupervisionAlert(alert) {
  const alertId = alert?.id;
  if (!alertId) throw new Error("alert id required");
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/item/${encodeURIComponent(alertId)}/trash`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
  return handleResponse(response);
}

export async function restoreSupervisionAlert(alert) {
  const alertId = alert?.id;
  if (!alertId) throw new Error("alert id required");
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/item/${encodeURIComponent(alertId)}/restore`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
  return handleResponse(response);
}

export async function purgeSupervisionAlert(alert) {
  const alertId = alert?.id;
  if (!alertId) throw new Error("alert id required");
  const response = await authFetch(
    `${API_BASE_URL}/supervision/alerts/item/${encodeURIComponent(alertId)}`,
    {
      method: "DELETE",
    },
  );
  return handleResponse(response);
}

/** Fusionne des alertes enfants sur une alerte parente. */
export async function mergeSupervisionAlerts({
  parentAlertId = null,
  parentQueueItemId = null,
  childAlertIds = [],
  childQueueItemIds = [],
} = {}) {
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/merge`, {
    method: "POST",
    body: JSON.stringify({
      parentAlertId,
      parentQueueItemId,
      childAlertIds,
      childQueueItemIds,
    }),
  });
  return handleResponse(response);
}

/** Détache une alerte enfant de son parent. */
export async function unmergeSupervisionAlert({ alertId = null, queueItemId = null } = {}) {
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/unmerge`, {
    method: "POST",
    body: JSON.stringify({ alertId, queueItemId }),
  });
  return handleResponse(response);
}

/** Bulk history actions: trash | restore | purge | reopen */
export async function bulkActOnSupervisionAlerts(action, alertIds = []) {
  const ids = (Array.isArray(alertIds) ? alertIds : [])
    .map((id) => String(id || "").trim())
    .filter(Boolean);
  if (!ids.length) throw new Error("alertIds required");
  const response = await authFetch(`${API_BASE_URL}/supervision/alerts/bulk`, {
    method: "POST",
    body: JSON.stringify({ action, alertIds: ids }),
  });
  return handleResponse(response);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Live multi-user sync for supervision alert actions (SSE).
 * Reconnects automatically until unsubscribe() is called.
 */
/**
 * Flux temps réel des alertes. Se reconnecte seul ; `onReconnect` est appelé quand le flux
 * revient après une coupure, pour rattraper ce qui a pu être manqué entre-temps.
 */
export function subscribeSupervisionAlertStream({ onEvent, onError, onReconnect } = {}) {
  let cancelled = false;
  let controller = null;
  let connectedOnce = false;

  const run = async () => {
    let delayMs = 1000;
    while (!cancelled) {
      controller = createTrackedAbortController();
      try {
        const res = await fetch(`${API_BASE_URL}/supervision/alerts/stream`, {
          credentials: "include",
          headers: {
            Accept: "text/event-stream",
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error("Supervision alerts stream unavailable");
        }
        delayMs = 1000;
        const reader = res.body?.getReader();
        if (!reader) throw new Error("Stream not supported");
        if (connectedOnce) onReconnect?.();
        connectedOnce = true;
        const decoder = new TextDecoder();
        let buffer = "";
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, {
            stream: true,
          });
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() || "";
          for (const chunk of chunks) {
            const line = chunk.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            try {
              const payload = JSON.parse(line.slice(6));
              if (payload.type === "heartbeat" || payload.type === "connected") continue;
              onEvent?.(payload);
            } catch {
              /* ignore malformed chunk */
            }
          }
        }
      } catch (err) {
        if (cancelled || err?.name === "AbortError") break;
        onError?.(err);
        await sleep(delayMs);
        delayMs = Math.min(delayMs * 2, 15000);
      }
    }
  };

  run();

  return () => {
    cancelled = true;
    controller?.abort();
  };
}
