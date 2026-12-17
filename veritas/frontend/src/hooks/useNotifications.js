import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../api/notifications/notifications";
import {
  NOTIFICATIONS_UPDATED_EVENT,
  onNotificationsChanged,
} from "../components/Notifications/notificationCenterStore";

/** Une page a lu ou changé des notifications : la cloche se relit. */
export function emitNotificationsUpdated() {
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
}

/**
 * Notifications non lues d'un ticket, pour repérer les nouveaux messages dans sa fiche.
 * La cloche a son propre centre (components/Notifications/notificationCenterStore.js).
 *
 * `markReadOnView` : ouvrir le ticket vaut lecture — ses notifications passent en lues (la
 * cloche se vide), mais les messages restent repérés « nouveaux » le temps de la visite.
 */
export function useNotifications({ ticketId = null, enabled = true, markReadOnView = true } = {}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const mountedRef = useRef(true);
  const markedTicketRef = useRef(null);
  const active = Boolean(enabled && ticketId);

  const refresh = useCallback(async () => {
    if (!active) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const payload = await fetchNotifications({ view: "unread", limit: 100, ticketId });
      if (!mountedRef.current) return;
      const unread = Array.isArray(payload?.items) ? payload.items : [];
      // Après le marquage « lu » à l'ouverture, on garde les repères de la visite.
      setItems((prev) => {
        if (markedTicketRef.current !== ticketId) return unread;
        const ids = new Set(prev.map((item) => String(item.id)));
        return [...prev, ...unread.filter((item) => !ids.has(String(item.id)))];
      });
      if (markReadOnView && unread.length) {
        markedTicketRef.current = ticketId;
        await markAllNotificationsRead(ticketId).catch(() => {});
        emitNotificationsUpdated();
      } else if (markReadOnView) {
        markedTicketRef.current = ticketId;
      }
    } catch {
      /* la fiche reste utilisable sans repères */
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [active, ticketId, markReadOnView]);

  const markRead = useCallback(async (notificationId) => {
    setItems((prev) => prev.filter((item) => String(item.id) !== String(notificationId)));
    await markNotificationRead(notificationId).catch(() => {});
    emitNotificationsUpdated();
  }, []);

  const markAllRead = useCallback(async () => {
    setItems([]);
    if (!ticketId) return;
    await markAllNotificationsRead(ticketId).catch(() => {});
    emitNotificationsUpdated();
  }, [ticketId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    markedTicketRef.current = null;
    refresh();
  }, [refresh]);

  // Nouveau message arrivé pendant la visite (flux temps réel de la cloche).
  useEffect(() => {
    if (!active) return undefined;
    return onNotificationsChanged(() => refresh());
  }, [active, refresh]);

  const unreadByCommentId = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      if (item.commentId) map.set(String(item.commentId), item);
    });
    return map;
  }, [items]);

  return {
    items,
    loading,
    unreadCount: items.length,
    refresh,
    markRead,
    markAllRead,
    unreadByCommentId,
  };
}
