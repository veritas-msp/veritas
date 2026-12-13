// Transport Yjs de la base de connaissances : flux SSE descendant (état initial, mises
// à jour des autres, présence) et POST montants. Le serveur fusionne et relaie.

import * as Y from "yjs";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import {
  kbCollabUrl,
  postKbCollabAwareness,
  postKbCollabUpdate,
} from "../../api/knowledge/knowledgeWorkspace";

const toB64 = (bytes) => {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

const fromB64 = (value) => {
  const binary = atob(String(value || ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
};

export class KbCollabProvider {
  /**
   * @param {{ docId: string, ydoc: Y.Doc, canEdit: boolean,
   *   onStatus?: (s: string) => void, onInit?: (p: { needsSeed: boolean, first: boolean }) => void,
   *   onSeed?: () => void, onMeta?: (m: object) => void, onPeers?: (ids: string[]) => void,
   *   onReset?: () => void }} options
   */
  constructor(options) {
    this.docId = options.docId;
    this.doc = options.ydoc;
    this.canEdit = options.canEdit;
    this.options = options;
    this.awareness = new Awareness(this.doc);
    this.connId = null;
    this.pending = [];
    this.sending = false;
    this.initCount = 0;
    this.destroyed = false;
    this.status = "connecting";
    this.awarenessTimer = null;

    this.handleDocUpdate = (update, origin) => {
      if (origin === this || !this.canEdit) return;
      this.pending.push(update);
      this.flush();
    };
    this.handleAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin !== "local") return;
      const changed = [...added, ...updated, ...removed];
      if (!changed.includes(this.doc.clientID)) return;
      this.scheduleAwareness();
    };
    this.doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);
    this.handleUnload = () => this.sendLeave();
    window.addEventListener("beforeunload", this.handleUnload);
    this.connect();
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus?.(status);
  }

  connect() {
    if (this.destroyed) return;
    this.source?.close();
    const source = new EventSource(kbCollabUrl(this.docId), { withCredentials: true });
    this.source = source;
    source.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      this.handleMessage(msg);
    };
    source.onerror = () => {
      this.connId = null;
      this.setStatus("connecting");
      // EventSource se reconnecte tout seul, sauf si le serveur a fermé définitivement.
      if (source.readyState === EventSource.CLOSED && !this.destroyed) {
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => this.connect(), 3000);
      }
    };
  }

  handleMessage(msg) {
    switch (msg.type) {
      case "init": {
        this.connId = msg.connId;
        const first = this.initCount === 0;
        this.initCount += 1;
        if (msg.state) Y.applyUpdate(this.doc, fromB64(msg.state), this);
        for (const update of msg.awareness || []) {
          try {
            applyAwarenessUpdate(this.awareness, fromB64(update), this);
          } catch {
            /* ignore */
          }
        }
        this.setStatus("connected");
        // Après une coupure, le serveur peut ignorer nos modifications faites hors ligne.
        if (!first && this.canEdit) this.pending.push(Y.encodeStateAsUpdate(this.doc));
        this.flush();
        this.scheduleAwareness(0);
        this.options.onInit?.({ needsSeed: msg.needsSeed === true, first });
        break;
      }
      case "update":
        Y.applyUpdate(this.doc, fromB64(msg.update), this);
        break;
      case "awareness":
        try {
          applyAwarenessUpdate(this.awareness, fromB64(msg.update), this);
        } catch {
          /* ignore */
        }
        break;
      case "awareness-remove":
        removeAwarenessStates(
          this.awareness,
          (msg.clientIds || []).filter((id) => id !== this.doc.clientID),
          this,
        );
        break;
      case "seed":
        this.options.onSeed?.();
        break;
      case "peers":
        this.options.onPeers?.(msg.userIds || []);
        break;
      case "meta":
        this.options.onMeta?.(msg);
        break;
      case "reset":
        this.connId = null;
        this.options.onReset?.();
        break;
      default:
        break;
    }
  }

  async flush() {
    if (this.sending || !this.connId || !this.pending.length || this.destroyed) return;
    this.sending = true;
    const batch = this.pending;
    this.pending = [];
    const update = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);
    try {
      this.setStatus("saving");
      await postKbCollabUpdate(this.docId, {
        connId: this.connId,
        update: toB64(update),
        clientId: this.doc.clientID,
      });
      this.setStatus(this.pending.length ? "saving" : "connected");
    } catch (err) {
      // Remis en file : renvoyé à la reconnexion (l'état complet part de toute façon).
      this.pending.unshift(update);
      if (err?.status === 409) {
        this.connId = null;
        this.setStatus("connecting");
        this.connect();
      } else {
        this.setStatus("offline");
        clearTimeout(this.flushRetry);
        this.flushRetry = setTimeout(() => this.flush(), 2000);
      }
    } finally {
      this.sending = false;
    }
    if (this.pending.length && this.connId) this.flush();
  }

  scheduleAwareness(delay = 120) {
    if (this.awarenessTimer) return;
    this.awarenessTimer = setTimeout(() => {
      this.awarenessTimer = null;
      if (!this.connId || this.destroyed) return;
      const update = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
      postKbCollabAwareness(this.docId, {
        connId: this.connId,
        update: toB64(update),
        clientId: this.doc.clientID,
      }).catch(() => {});
    }, delay);
  }

  sendLeave() {
    if (!this.connId) return;
    try {
      this.awareness.setLocalState(null);
      const update = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
      fetch(kbCollabUrl(this.docId) + "/awareness", {
        method: "POST",
        credentials: "include",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connId: this.connId,
          update: toB64(update),
          clientId: this.doc.clientID,
        }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }

  destroy() {
    if (this.destroyed) return;
    // Dernières frappes non envoyées : on tente un envoi immédiat.
    if (this.pending.length && this.connId && this.canEdit) {
      const update = Y.mergeUpdates(this.pending);
      this.pending = [];
      fetch(kbCollabUrl(this.docId) + "/update", {
        method: "POST",
        credentials: "include",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          connId: this.connId,
          update: toB64(update),
          clientId: this.doc.clientID,
        }),
      }).catch(() => {});
    }
    this.sendLeave();
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.flushRetry);
    clearTimeout(this.awarenessTimer);
    window.removeEventListener("beforeunload", this.handleUnload);
    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);
    this.source?.close();
    this.awareness.destroy();
  }
}
