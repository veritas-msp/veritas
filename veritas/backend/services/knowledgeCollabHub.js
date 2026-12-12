// Édition simultanée des documents de la base de connaissances.
//
// Chaque document ouvert a une « salle » en mémoire : un Y.Doc (CRDT) fusionnant les
// modifications de tous les agents, et la liste des connexions SSE ouvertes dessus.
// Les clients envoient leurs mises à jour Yjs en POST ; le serveur les applique, les
// relaie aux autres connexions et persiste l'état fusionné (debounce) en base.
// La présence (curseurs, sélection, nom/couleur) passe par l'« awareness » Yjs,
// simplement relayée : le serveur ne la décode pas.

import crypto from "crypto";
import * as Y from "yjs";
import { pool } from "../database/db.js";

const PERSIST_DELAY_MS = 1500;
const ROOM_IDLE_MS = 60_000;
const HEARTBEAT_MS = 25_000;

/** @type {Map<string, Room>} */
const rooms = new Map();

/**
 * @typedef {{ res: import("express").Response, userId: string|null, clientIds: Set<number>, heartbeat: NodeJS.Timeout }} Conn
 * @typedef {{
 *   articleId: string,
 *   doc: Y.Doc,
 *   conns: Map<string, Conn>,
 *   awareness: Map<string, string>,
 *   seeded: boolean,
 *   seederConnId: string|null,
 *   persistTimer: NodeJS.Timeout|null,
 *   idleTimer: NodeJS.Timeout|null,
 *   dirty: boolean,
 * }} Room
 */

const toB64 = (u8) => Buffer.from(u8).toString("base64");
const fromB64 = (value) => new Uint8Array(Buffer.from(String(value || ""), "base64"));

function send(res, payload) {
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcast(room, payload, exceptConnId = null) {
  for (const [connId, conn] of room.conns) {
    if (connId === exceptConnId) continue;
    send(conn.res, payload);
  }
}

function docIsEmpty(doc) {
  return doc.getXmlFragment("default").length === 0 && doc.getText("title").length === 0;
}

async function loadState(articleId) {
  try {
    const { rows } = await pool.query(
      `SELECT state FROM v_b_knowledge_doc_collab WHERE article_id = $1`,
      [articleId],
    );
    return rows[0]?.state ? new Uint8Array(rows[0].state) : null;
  } catch (err) {
    if (err.code === "42P01") return null;
    throw err;
  }
}

async function persistRoom(room) {
  if (room.persistTimer) {
    clearTimeout(room.persistTimer);
    room.persistTimer = null;
  }
  if (!room.dirty) return;
  room.dirty = false;
  const state = Buffer.from(Y.encodeStateAsUpdate(room.doc));
  try {
    await pool.query(
      `INSERT INTO v_b_knowledge_doc_collab (article_id, state, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (article_id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [room.articleId, state],
    );
  } catch (err) {
    // Document supprimé entre-temps (FK) : rien à garder.
    if (err.code !== "23503") {
      room.dirty = true;
      console.error("[knowledge-collab] persist failed:", err.message);
    }
  }
}

function schedulePersist(room) {
  room.dirty = true;
  if (room.persistTimer) return;
  room.persistTimer = setTimeout(() => {
    room.persistTimer = null;
    persistRoom(room).catch(() => {});
  }, PERSIST_DELAY_MS);
}

const loading = new Map();

async function getRoom(articleId) {
  const existing = rooms.get(articleId);
  if (existing) return existing;
  if (loading.has(articleId)) return loading.get(articleId);
  const promise = (async () => {
    const doc = new Y.Doc({ gc: true });
    const state = await loadState(articleId);
    if (state && state.length) Y.applyUpdate(doc, state);
    /** @type {Room} */
    const room = {
      articleId,
      doc,
      conns: new Map(),
      awareness: new Map(),
      seeded: !docIsEmpty(doc),
      seederConnId: null,
      persistTimer: null,
      idleTimer: null,
      dirty: false,
    };
    rooms.set(articleId, room);
    return room;
  })();
  loading.set(articleId, promise);
  try {
    return await promise;
  } finally {
    loading.delete(articleId);
  }
}

function scheduleIdleClose(room) {
  if (room.idleTimer) clearTimeout(room.idleTimer);
  room.idleTimer = setTimeout(async () => {
    if (room.conns.size > 0) return;
    await persistRoom(room).catch(() => {});
    if (room.conns.size === 0 && rooms.get(room.articleId) === room) {
      rooms.delete(room.articleId);
      room.doc.destroy();
    }
  }, ROOM_IDLE_MS);
}

/** Who is currently connected to a document (deduplicated by user). */
export function listRoomUsers(articleId) {
  const room = rooms.get(articleId);
  if (!room) return [];
  return [...new Set([...room.conns.values()].map((conn) => conn.userId).filter(Boolean))];
}

/**
 * Opens the SSE stream of a document for one agent.
 * The first message (`init`) carries the full Yjs state and the presence of others.
 */
export async function joinCollabRoom(articleId, req, res) {
  const room = await getRoom(articleId);
  if (room.idleTimer) {
    clearTimeout(room.idleTimer);
    room.idleTimer = null;
  }
  const connId = crypto.randomUUID();
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  let needsSeed = false;
  if (!room.seeded && !room.seederConnId) {
    room.seederConnId = connId;
    needsSeed = true;
  }
  const heartbeat = setInterval(() => {
    if (!send(res, { type: "heartbeat" })) clearInterval(heartbeat);
  }, HEARTBEAT_MS);
  room.conns.set(connId, {
    res,
    userId: req.user?.id || null,
    clientIds: new Set(),
    heartbeat,
  });
  send(res, {
    type: "init",
    connId,
    needsSeed,
    state: toB64(Y.encodeStateAsUpdate(room.doc)),
    awareness: [...room.awareness.values()],
  });
  broadcast(room, { type: "peers", userIds: listRoomUsers(articleId) });

  req.on("close", () => {
    clearInterval(heartbeat);
    const conn = room.conns.get(connId);
    room.conns.delete(connId);
    room.awareness.delete(connId);
    if (conn?.clientIds?.size) {
      broadcast(room, { type: "awareness-remove", clientIds: [...conn.clientIds] });
    }
    if (room.seederConnId === connId) {
      room.seederConnId = null;
      // Le premier arrivé n'a pas eu le temps d'initialiser le document : on passe la main.
      if (!room.seeded) {
        const next = room.conns.keys().next();
        if (!next.done) {
          room.seederConnId = next.value;
          send(room.conns.get(next.value).res, { type: "seed" });
        }
      }
    }
    broadcast(room, { type: "peers", userIds: listRoomUsers(articleId) });
    if (room.conns.size === 0) {
      persistRoom(room).catch(() => {});
      scheduleIdleClose(room);
    }
  });
}

function requireConn(room, connId, userId) {
  const conn = room?.conns.get(String(connId || ""));
  if (!conn) {
    const err = new Error("Collaboration session expired.");
    err.status = 409;
    throw err;
  }
  if (conn.userId && userId && conn.userId !== userId) {
    const err = new Error("Forbidden.");
    err.status = 403;
    throw err;
  }
  return conn;
}

/** Applies a Yjs update sent by one connection and relays it to the others. */
export async function applyCollabUpdate(articleId, { connId, update, clientId }, userId) {
  const room = rooms.get(articleId);
  const conn = requireConn(room, connId, userId);
  const bytes = fromB64(update);
  if (!bytes.length) return;
  if (Number.isInteger(clientId)) conn.clientIds.add(clientId);
  Y.applyUpdate(room.doc, bytes, connId);
  if (!room.seeded && !docIsEmpty(room.doc)) {
    room.seeded = true;
    room.seederConnId = null;
  }
  broadcast(room, { type: "update", update: toB64(bytes) }, connId);
  schedulePersist(room);
}

/** Relays a presence (awareness) update; the last one per connection is kept for newcomers. */
export function relayCollabAwareness(articleId, { connId, update, clientId }, userId) {
  const room = rooms.get(articleId);
  const conn = requireConn(room, connId, userId);
  if (Number.isInteger(clientId)) conn.clientIds.add(clientId);
  const payload = String(update || "");
  if (!payload) return;
  room.awareness.set(connId, payload);
  broadcast(room, { type: "awareness", update: payload }, connId);
}

/**
 * Forgets the collaborative state of a document whose content was replaced outside the
 * editor (revision restored, Markdown import): open editors reload from the snapshot.
 */
export async function resetCollabDoc(articleId) {
  const room = rooms.get(articleId);
  if (room?.persistTimer) clearTimeout(room.persistTimer);
  try {
    await pool.query(`DELETE FROM v_b_knowledge_doc_collab WHERE article_id = $1`, [articleId]);
  } catch (err) {
    if (err.code !== "42P01") throw err;
  }
  if (!room) return;
  rooms.delete(articleId);
  const conns = [...room.conns.values()];
  room.conns.clear();
  for (const conn of conns) {
    clearInterval(conn.heartbeat);
    send(conn.res, { type: "reset" });
    try {
      conn.res.end();
    } catch {
      /* ignore */
    }
  }
  room.doc.destroy();
}

/** Notifies the open editors of a document that something other than its text changed. */
export function notifyCollabMeta(articleId, payload) {
  const room = rooms.get(articleId);
  if (room) broadcast(room, { type: "meta", ...payload });
}

/** Writes every pending state (graceful shutdown). */
export async function flushCollabRooms() {
  await Promise.all([...rooms.values()].map((room) => persistRoom(room).catch(() => {})));
}
