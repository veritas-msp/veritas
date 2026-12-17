import API_BASE_URL, { withApiQuery } from "../../config";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";

async function handleResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || `Error ${response.status}`);
    // Code stable renvoyé par certaines routes : la page en tire un message traduit.
    if (data.code) err.code = data.code;
    throw err;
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

/** Une page de l'historique et le nombre total d'alertes du filtre. */
export async function fetchSupervisionAlertsHistoryPage(params = {}) {
  const { signal, ...query } = params || {};
  const response = await authFetch(
    withApiQuery(`${API_BASE_URL}/supervision/alerts/history`, query),
    { signal },
  );
  const data = await handleResponse(response);
  const alerts = Array.isArray(data?.alerts) ? data.alerts : [];
  return { alerts, total: Number(data?.total) || alerts.length };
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

/**
 * « Créer un ticket » depuis le centre de supervision : relie les alertes au ticket (support,
 * prestation) ou au projet tout juste créé. kind : "support" | "prestation" | "project".
 * Ne lève pas d'erreur : renvoie combien d'alertes sont reliées et combien ont échoué.
 */
export async function linkSupervisionAlertsToTicket(
  queueItemIds,
  { ticketId, kind, number = null },
) {
  const ids = [...new Set((Array.isArray(queueItemIds) ? queueItemIds : []).map(String))].filter(
    Boolean,
  );
  if (!ticketId || !ids.length) return { linked: 0, failed: 0 };
  const results = await Promise.allSettled(
    ids.map((id) =>
      postAction(id, "link", {
        linkedTicketId: String(ticketId),
        linkedTicketKind: kind,
        ...(number != null && String(number).trim()
          ? { linkedTicketNumber: String(number).trim() }
          : {}),
      }),
    ),
  );
  const linked = results.filter((r) => r.status === "fulfilled").length;
  return { linked, failed: results.length - linked };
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

/** Fusionne des alertes enfants sur une alerte parente. */

/** Détache une alerte enfant de son parent. */

/** Bulk history actions: trash | restore | purge | reopen */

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
export function subscribeSupervisionAlertStream({
  onEvent,
  onError,
  onReconnect,
  onOpen,
  onClose,
} = {}) {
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
        onOpen?.();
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
        // Fin propre du flux (redémarrage du serveur) : on attend un peu avant de se reconnecter.
        if (!cancelled) {
          onClose?.();
          await sleep(delayMs);
        }
      } catch (err) {
        if (cancelled || err?.name === "AbortError") break;
        onClose?.();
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

/* --------------------------------------------------- interventions et suites */

async function sendJson(path, method, body) {
  const response = await authFetch(`${API_BASE_URL}${path}`, {
    method,
    body: body == null ? undefined : JSON.stringify(body),
  });
  return handleResponse(response);
}

/** « Je prends » : l'alerte rejoint une intervention (créée si besoin). */
export async function takeSupervisionAlert(item, note) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "take", { note: note ?? null });
}

/**
 * Relit tout de suite dans Checkmk l'équipement d'une alerte (sans synchro de tout le parc).
 * @returns {Promise<{ alert: object | null, hostName: string }>} l'alerte après la relecture.
 */
export async function refreshSupervisionAlert(item) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "refresh", {});
}

/**
 * « Clore l'alerte » (administrateurs) : ferme à la main une alerte qu'aucun outil ne fermera
 * plus. Si l'outil signale toujours le problème, elle revient à la synchro suivante.
 * @returns {Promise<{ alert: object, event: object | null }>}
 */
export async function closeSupervisionAlert(item, note) {
  const qid = item.queueItemId || item.id;
  return postAction(qid, "close", { note: note || null });
}

export async function fetchSupervisionIntervention(id, { signal } = {}) {
  const response = await authFetch(
    `${API_BASE_URL}/supervision/interventions/${encodeURIComponent(id)}`,
    { signal },
  );
  return handleResponse(response);
}

export async function updateSupervisionIntervention(id, patch = {}) {
  return sendJson(`/supervision/interventions/${encodeURIComponent(id)}`, "PATCH", patch);
}

export async function addSupervisionInterventionEntry(id, entry = {}) {
  return sendJson(`/supervision/interventions/${encodeURIComponent(id)}/entries`, "POST", entry);
}
