import crypto from "crypto";
import { pool } from "../../database/db.js";

/**
 * Flux temps réel de la cloche (SSE), un par onglet connecté.
 *
 * Le serveur ne pousse qu'un signal « tes notifications ont changé » (création, lecture,
 * archivage) : le navigateur relit alors sa liste. Rien de confidentiel ne transite et un
 * signal perdu se rattrape au prochain. Avec plusieurs serveurs derrière un répartiteur, le
 * signal passe aussi par PostgreSQL (NOTIFY) pour atteindre l'onglet, quel que soit son serveur.
 */
const CHANNEL = "veritas_user_notifications";
/** NOTIFY refuse plus de 8 000 octets : au-delà, on découpe la liste des destinataires. */
const MAX_IDS_PER_NOTIFY = 150;
/** Connexions ouvertes par serveur ; au-delà, l'onglet se rabat sur le relevé périodique. */
export const MAX_NOTIFICATION_STREAM_CLIENTS = 2000;
const INSTANCE_ID = crypto.randomUUID();

/** userId → onglets connectés (réponses HTTP ouvertes). */
const clientsByUser = new Map();
let clientCount = 0;
let listener = null;
let listenerStarting = null;
let retryTimer = null;
let retryDelayMs = 2000;

function frame(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function writeToUsers(userIds, payload) {
  const data = frame(payload);
  for (const rawId of userIds) {
    const clients = clientsByUser.get(String(rawId));
    if (!clients) continue;
    for (const res of clients) {
      try {
        res.write(data);
      } catch {
        removeNotificationStreamClient(String(rawId), res);
      }
    }
  }
}

function scheduleListenerRetry() {
  if (retryTimer || !clientCount) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    ensureListener();
  }, retryDelayMs);
  retryTimer.unref?.();
  retryDelayMs = Math.min(retryDelayMs * 2, 60000);
}

function dropListener(client) {
  if (listener !== client) return;
  listener = null;
  try {
    client.release(true);
  } catch {
    /* déjà rendue */
  }
  scheduleListenerRetry();
}

async function ensureListener() {
  if (listener || listenerStarting) return listenerStarting;
  listenerStarting = (async () => {
    let client;
    try {
      client = await pool.connect();
      client.on("notification", (msg) => {
        if (msg.channel !== CHANNEL || !msg.payload) return;
        try {
          const { origin, userIds, payload } = JSON.parse(msg.payload);
          // Ce serveur a déjà écrit à ses propres onglets.
          if (origin === INSTANCE_ID || !Array.isArray(userIds) || !payload) return;
          writeToUsers(userIds, payload);
        } catch {
          /* message illisible : ignoré */
        }
      });
      client.on("error", (err) => {
        console.warn("[notification-stream] listener:", err?.message || err);
        dropListener(client);
      });
      await client.query(`LISTEN ${CHANNEL}`);
      listener = client;
      retryDelayMs = 2000;
    } catch (err) {
      console.warn("[notification-stream] LISTEN unavailable:", err?.message || err);
      if (client) {
        try {
          client.release(true);
        } catch {
          /* ignore */
        }
      }
      scheduleListenerRetry();
    } finally {
      listenerStarting = null;
    }
  })();
  return listenerStarting;
}

/** Branche un onglet ; `false` si le serveur en tient déjà trop. */
export function addNotificationStreamClient(userId, res) {
  const key = String(userId || "");
  if (!key) return false;
  if (clientCount >= MAX_NOTIFICATION_STREAM_CLIENTS) return false;
  if (!clientsByUser.has(key)) clientsByUser.set(key, new Set());
  const set = clientsByUser.get(key);
  if (!set.has(res)) {
    set.add(res);
    clientCount += 1;
  }
  ensureListener();
  return true;
}

export function removeNotificationStreamClient(userId, res) {
  const key = String(userId || "");
  const set = clientsByUser.get(key);
  if (!set || !set.has(res)) return;
  set.delete(res);
  clientCount = Math.max(0, clientCount - 1);
  if (!set.size) clientsByUser.delete(key);
  // Plus personne à servir : on rend la connexion d'écoute à la base.
  if (!clientCount && listener) {
    const client = listener;
    listener = null;
    client
      .query(`UNLISTEN ${CHANNEL}`)
      .catch(() => {})
      .finally(() => {
        try {
          client.release();
        } catch {
          /* ignore */
        }
      });
  }
}

export function getNotificationStreamClientCount() {
  return clientCount;
}

/**
 * Prévient les onglets de ces utilisateurs que leurs notifications ont changé.
 * `reason` : "created" (nouvelle notification : le navigateur peut l'annoncer) ou "sync".
 */
export function broadcastUserNotificationsChanged(userIds = [], { reason = "sync" } = {}) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map(String).filter(Boolean))];
  if (!ids.length) return;
  const payload = { type: "notifications", reason, at: new Date().toISOString() };
  writeToUsers(ids, payload);
  for (let index = 0; index < ids.length; index += MAX_IDS_PER_NOTIFY) {
    const chunk = ids.slice(index, index + MAX_IDS_PER_NOTIFY);
    const body = JSON.stringify({ origin: INSTANCE_ID, userIds: chunk, payload });
    pool.query("SELECT pg_notify($1, $2)", [CHANNEL, body]).catch(() => {
      /* base injoignable : les autres serveurs rattraperont au relevé périodique */
    });
  }
}
