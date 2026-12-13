import crypto from "crypto";
import { pool } from "../database/db.js";

/**
 * Flux temps réel du centre de supervision (SSE).
 *
 * Chaque serveur garde ses propres navigateurs connectés. Pour que tous les serveurs (s'il y en a
 * plusieurs derrière un répartiteur) voient chaque changement, la diffusion passe aussi par
 * PostgreSQL (NOTIFY) : chaque serveur écoute le canal et relaie aux navigateurs qu'il tient.
 * Sans base joignable, la diffusion reste locale : rien n'est perdu sur un serveur seul.
 */
const CHANNEL = "veritas_supervision_alerts";
/** NOTIFY refuse plus de 8 000 octets : au-delà, on envoie « rechargez » au lieu du contenu. */
const MAX_NOTIFY_BYTES = 7000;
/** Connexions ouvertes par serveur, au-delà le flux répond 503 et la page recharge toutes les 30 s. */
export const MAX_STREAM_CLIENTS = 500;
const INSTANCE_ID = crypto.randomUUID();

const streamClients = new Set();
let listener = null;
let listenerStarting = null;
let retryTimer = null;
let retryDelayMs = 2000;

function writeLocal(data) {
  for (const client of streamClients) {
    try {
      client.write(data);
    } catch {
      streamClients.delete(client);
    }
  }
}

function frame(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function scheduleListenerRetry() {
  if (retryTimer || !streamClients.size) return;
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
          const { origin, payload } = JSON.parse(msg.payload);
          // Ce serveur a déjà écrit à ses propres navigateurs.
          if (origin === INSTANCE_ID || !payload) return;
          writeLocal(frame(payload));
        } catch {
          /* message illisible : ignoré */
        }
      });
      client.on("error", (err) => {
        console.warn("[supervision-stream] listener:", err?.message || err);
        dropListener(client);
      });
      await client.query(`LISTEN ${CHANNEL}`);
      listener = client;
      retryDelayMs = 2000;
    } catch (err) {
      console.warn("[supervision-stream] LISTEN unavailable:", err?.message || err);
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

/** Ajoute un navigateur au flux ; `false` si le serveur en tient déjà trop. */
export function addSupervisionAlertStreamClient(res) {
  if (streamClients.size >= MAX_STREAM_CLIENTS) return false;
  streamClients.add(res);
  ensureListener();
  return true;
}

export function removeSupervisionAlertStreamClient(res) {
  streamClients.delete(res);
  // Plus personne à servir : on rend la connexion d'écoute à la base.
  if (!streamClients.size && listener) {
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

export function getSupervisionAlertStreamClientCount() {
  return streamClients.size;
}

export function broadcastSupervisionAlertUpdate(payload) {
  writeLocal(frame(payload));
  let body = JSON.stringify({ origin: INSTANCE_ID, payload });
  if (Buffer.byteLength(body, "utf8") > MAX_NOTIFY_BYTES) {
    body = JSON.stringify({ origin: INSTANCE_ID, payload: { type: "resync" } });
  }
  pool.query("SELECT pg_notify($1, $2)", [CHANNEL, body]).catch(() => {
    /* base injoignable : les autres serveurs rattraperont au prochain rechargement */
  });
}

export function broadcastSupervisionAlertHeartbeat() {
  writeLocal(frame({ type: "heartbeat", at: new Date().toISOString() }));
}
