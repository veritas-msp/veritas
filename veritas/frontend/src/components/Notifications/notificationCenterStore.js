import { useSyncExternalStore } from "react";
import {
  archiveAllNotifications,
  archiveNotification,
  fetchNotificationCenterState,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  notificationStreamUrl,
  unarchiveNotification,
} from "../../api/notifications/notifications";

/**
 * Centre de notifications du navigateur : une seule instance pour toute l'application.
 *
 * - Temps réel : flux SSE (/notifications/stream). À chaque signal, la liste est relue ; si le
 *   signal annonce une création, les nouvelles non lues sont annoncées (fenêtre, son,
 *   notification système) par l'annonceur que la cloche enregistre.
 * - Sans flux (proxy, trop de connexions), relevé toutes les 30 s ; au retour sur l'onglet,
 *   relecture immédiate.
 * - Actions optimistes : la cloche réagit tout de suite, le serveur suit.
 */

const PAGE_SIZE = 30;
const FALLBACK_POLL_MS = 30000;
/** Même avec le flux, un relevé de sécurité de temps en temps (flux muet derrière un proxy). */
const SAFETY_POLL_MS = 5 * 60 * 1000;
const REFRESH_DEBOUNCE_MS = 250;
const CHANGED_EVENT = "veritas:notifications-changed";
/** Signal envoyé par les pages (ticket lu…) : la cloche se relit. */
export const NOTIFICATIONS_UPDATED_EVENT = "veritas:notifications-updated";

const VIEW_STORAGE_KEY = "veritas.notifications.view";
const VIEWS = ["unread", "inbox", "archived"];

function readStoredView() {
  try {
    const value = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return value === "unread" ? "unread" : "inbox";
  } catch {
    return "inbox";
  }
}

const initialState = {
  view: "inbox",
  items: [],
  total: 0,
  unreadCount: 0,
  loading: false,
  loadingMore: false,
  error: false,
  loaded: false,
  centerState: null,
  live: false,
};

let state = initialState;
const listeners = new Set();
let subscribers = 0;
let eventSource = null;
let pollTimer = null;
let refreshTimer = null;
let requestSeq = 0;
let announcer = null;
/** Notifications déjà vues par cet onglet : jamais annoncées deux fois. */
const knownIds = new Set();
let knownSeeded = false;

function setState(patch) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  listeners.forEach((listener) => listener());
}

function emitChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
}

export function getNotificationCenterState() {
  return state;
}

export function subscribeNotificationCenter(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** La cloche enregistre ici ce qui annonce une nouvelle notification (fenêtre, son…). */
export function setNotificationAnnouncer(fn) {
  announcer = typeof fn === "function" ? fn : null;
}

function rememberIds(items) {
  items.forEach((item) => item?.id && knownIds.add(String(item.id)));
}

async function loadCenterState() {
  try {
    const centerState = await fetchNotificationCenterState();
    setState({ centerState });
  } catch {
    /* garde l'état précédent */
  }
}

/** Relit la vue courante (et le compteur). */
export async function refreshNotifications({ announceNew = false } = {}) {
  const seq = ++requestSeq;
  const view = state.view;
  setState((prev) => ({ loading: !prev.loaded || prev.view !== view ? true : prev.loading }));
  try {
    const [listPayload, unreadPayload] = await Promise.all([
      fetchNotifications({ view, limit: Math.min(100, Math.max(PAGE_SIZE, state.items.length)) }),
      // Les nouvelles à annoncer sont toujours parmi les non lues, quelle que soit la vue.
      announceNew && view !== "unread"
        ? fetchNotifications({ view: "unread", limit: 10 })
        : Promise.resolve(null),
    ]);
    if (seq !== requestSeq) return;
    const items = Array.isArray(listPayload?.items) ? listPayload.items : [];
    const unreadItems =
      view === "unread" ? items : Array.isArray(unreadPayload?.items) ? unreadPayload.items : [];
    if (announceNew && knownSeeded && announcer) {
      const fresh = unreadItems.filter((item) => item?.id && !knownIds.has(String(item.id)));
      if (fresh.length) {
        try {
          announcer(fresh, state.centerState?.delivery || {});
        } catch {
          /* une annonce ratée ne bloque pas la liste */
        }
      }
    }
    rememberIds(items);
    rememberIds(unreadItems);
    knownSeeded = true;
    setState({
      items,
      total: Number(listPayload?.total) || items.length,
      unreadCount: Number(listPayload?.unreadCount ?? state.unreadCount) || 0,
      loading: false,
      error: false,
      loaded: true,
    });
    emitChanged();
  } catch {
    if (seq !== requestSeq) return;
    setState({ loading: false, error: true });
  }
}

function scheduleRefresh(options) {
  const announceNew = Boolean(options?.announceNew);
  if (refreshTimer) {
    clearTimeout(refreshTimer.id);
    refreshTimer.announceNew = refreshTimer.announceNew || announceNew;
  } else {
    refreshTimer = { announceNew };
  }
  refreshTimer.id = setTimeout(() => {
    const announce = refreshTimer.announceNew;
    refreshTimer = null;
    refreshNotifications({ announceNew: announce });
  }, REFRESH_DEBOUNCE_MS);
}

export function setNotificationView(view) {
  if (!VIEWS.includes(view) || view === state.view) return;
  // Les archives se consultent ponctuellement : on ne les garde pas comme vue d'ouverture.
  try {
    if (view !== "archived") window.localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    /* stockage indisponible */
  }
  requestSeq += 1;
  setState({ view, items: [], total: 0, loaded: false, loading: true, error: false });
  refreshNotifications();
}

export async function loadMoreNotifications() {
  if (state.loadingMore || state.items.length >= state.total) return;
  const view = state.view;
  setState({ loadingMore: true });
  try {
    const payload = await fetchNotifications({
      view,
      limit: PAGE_SIZE,
      offset: state.items.length,
    });
    if (view !== state.view) return;
    const next = Array.isArray(payload?.items) ? payload.items : [];
    rememberIds(next);
    setState((prev) => {
      const seen = new Set(prev.items.map((item) => String(item.id)));
      return {
        items: [...prev.items, ...next.filter((item) => !seen.has(String(item.id)))],
        total: Number(payload?.total) || prev.total,
      };
    });
  } catch {
    /* le bouton reste là pour réessayer */
  } finally {
    setState({ loadingMore: false });
  }
}

/** Applique un changement local, appelle le serveur, relit si le serveur refuse. */
async function optimistic(patchFn, request) {
  setState(patchFn);
  try {
    await request();
    emitChanged();
  } catch {
    refreshNotifications();
  }
}

function findItem(id) {
  return state.items.find((item) => String(item.id) === String(id)) || null;
}

export function markRead(id) {
  const item = findItem(id);
  if (item?.isRead) return Promise.resolve();
  return optimistic(
    (prev) => ({
      items:
        prev.view === "unread"
          ? prev.items.filter((entry) => String(entry.id) !== String(id))
          : prev.items.map((entry) =>
              String(entry.id) === String(id) ? { ...entry, isRead: true } : entry,
            ),
      total: prev.view === "unread" ? Math.max(0, prev.total - 1) : prev.total,
      unreadCount: Math.max(0, prev.unreadCount - 1),
    }),
    () => markNotificationRead(id),
  );
}

export function markUnread(id) {
  return optimistic(
    (prev) => ({
      items: prev.items.map((entry) =>
        String(entry.id) === String(id) ? { ...entry, isRead: false } : entry,
      ),
      unreadCount: prev.unreadCount + 1,
    }),
    () => markNotificationUnread(id),
  );
}

export function archive(id) {
  const item = findItem(id);
  return optimistic(
    (prev) => ({
      items: prev.items.filter((entry) => String(entry.id) !== String(id)),
      total: Math.max(0, prev.total - 1),
      unreadCount: item && !item.isRead ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
    }),
    () => archiveNotification(id),
  );
}

export function restore(id) {
  return optimistic(
    (prev) => ({
      items: prev.items.filter((entry) => String(entry.id) !== String(id)),
      total: Math.max(0, prev.total - 1),
    }),
    () => unarchiveNotification(id),
  );
}

export function markAllRead() {
  return optimistic(
    (prev) => ({
      items: prev.view === "unread" ? [] : prev.items.map((entry) => ({ ...entry, isRead: true })),
      total: prev.view === "unread" ? 0 : prev.total,
      unreadCount: 0,
    }),
    () => markAllNotificationsRead(null),
  );
}

export function archiveRead() {
  return optimistic(
    (prev) => {
      const kept = prev.items.filter((entry) => !entry.isRead);
      return { items: kept, total: Math.max(0, prev.total - (prev.items.length - kept.length)) };
    },
    () => archiveAllNotifications(null, { readOnly: true }),
  );
}

/* ——————————————————————— Temps réel ——————————————————————— */

function startPolling(intervalMs) {
  stopPolling();
  pollTimer = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden" && state.live) {
      return;
    }
    refreshNotifications({ announceNew: true });
  }, intervalMs);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function openStream() {
  if (typeof window === "undefined" || typeof window.EventSource === "undefined") {
    startPolling(FALLBACK_POLL_MS);
    return;
  }
  closeStream();
  const source = new window.EventSource(notificationStreamUrl(), { withCredentials: true });
  eventSource = source;
  source.onopen = () => {
    setState({ live: true });
    startPolling(SAFETY_POLL_MS);
  };
  source.onmessage = (event) => {
    let payload = null;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload?.type === "connected") {
      // Reconnexion après une coupure : on rattrape ce qui a pu arriver entre-temps.
      if (state.loaded) scheduleRefresh({ announceNew: true });
      return;
    }
    if (payload?.type === "notifications") {
      scheduleRefresh({ announceNew: payload.reason === "created" });
    }
  };
  source.onerror = () => {
    setState({ live: false });
    // Fermé pour de bon (401, 503…) : relevé périodique. Sinon le navigateur se reconnecte.
    if (source.readyState === window.EventSource.CLOSED) {
      if (eventSource === source) eventSource = null;
      startPolling(FALLBACK_POLL_MS);
    } else if (!pollTimer) {
      startPolling(FALLBACK_POLL_MS);
    }
  };
}

function closeStream() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function handleVisibility() {
  if (document.visibilityState !== "visible") return;
  scheduleRefresh({ announceNew: false });
  if (!eventSource) openStream();
}

function handleExternalUpdate() {
  scheduleRefresh({ announceNew: false });
  loadCenterState();
}

function startCenter() {
  state = { ...initialState, view: readStoredView() };
  refreshNotifications();
  loadCenterState();
  openStream();
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleExternalUpdate);
}

function stopCenter() {
  closeStream();
  stopPolling();
  if (refreshTimer) clearTimeout(refreshTimer.id);
  refreshTimer = null;
  document.removeEventListener("visibilitychange", handleVisibility);
  window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleExternalUpdate);
  state = initialState;
  knownIds.clear();
  knownSeeded = false;
}

/** À appeler par le composant qui porte la cloche : démarre au premier, s'arrête au dernier. */
export function retainNotificationCenter() {
  subscribers += 1;
  if (subscribers === 1) startCenter();
  return () => {
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) stopCenter();
  };
}

/** Relit aussi l'état de réception (après un changement de préférences). */
export function reloadNotificationCenterState() {
  return loadCenterState();
}

export function onNotificationsChanged(listener) {
  window.addEventListener(CHANGED_EVENT, listener);
  return () => window.removeEventListener(CHANGED_EVENT, listener);
}

export function useNotificationCenter() {
  return useSyncExternalStore(subscribeNotificationCenter, getNotificationCenterState);
}
