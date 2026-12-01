import crypto from "node:crypto";
import express from "express";
import fetch from "node-fetch";
import { pool } from "../../../database/db.js";
import verifyJWT from "../../../middleware/auth.js";
import { requirePermission } from "../../../middleware/permissions.js";
import {
  getMonitoringAutomationConfig,
  saveMonitoringAutomationConfig,
} from "../../../utils/monitoringAutomationConfig.js";
import {
  recordMonitoringEvent,
  setMonitoringEventStatus,
} from "../../../services/monitoringEventQueue.js";
import { runEquipmentMonitoringAlertScan } from "../../../services/equipmentMonitoringAlertScan.js";
import { listMappedCheckmkTargets } from "../../../services/checkmkFleetSync.js";
import { buildSystemCheckmkReq, runEquipmentMonitoringSync } from "./equipmentMonitoringSync.js";
import { hostKey } from "./bulkLiveStatus.js";

const router = express.Router();

/** Constant-time comparison of the shared secret (header or Bearer token). */
export function verifyWebhookSecret(req, secret) {
  if (!secret) return false;
  const header = req.headers["x-veritas-webhook-secret"] || req.headers["authorization"];
  if (!header) return false;
  const token = String(header)
    .replace(/^Bearer\s+/i, "")
    .trim();
  const a = crypto.createHash("sha256").update(token).digest();
  const b = crypto.createHash("sha256").update(String(secret)).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Host name as sent by Checkmk notification scripts (NOTIFY_HOSTNAME) or custom payloads. */
export function webhookHostName(body = {}) {
  const value =
    body.host_name ||
    body.hostName ||
    body.hostname ||
    body.HOSTNAME ||
    body.NOTIFY_HOSTNAME ||
    null;
  return value ? String(value).trim() : null;
}

/*
 * One refresh at a time per host. A notification arriving while that host is being
 * refreshed only asks for one more pass, so a storm of notifications costs at most
 * two refreshes per host.
 */
const inFlight = new Map();

async function refreshHost(hostName, { clientId = null, triggerSync = true } = {}) {
  const key = hostKey(hostName);
  const state = inFlight.get(key);
  if (state) {
    state.again = true;
    return state.promise;
  }
  const entry = { again: false, promise: null };
  inFlight.set(key, entry);
  entry.promise = (async () => {
    try {
      do {
        entry.again = false;
        const targets = (await listMappedCheckmkTargets()).filter(
          (target) =>
            hostKey(target.hostName) === key &&
            (clientId == null || Number(target.clientId) === Number(clientId)),
        );
        if (!targets.length) return { matched: 0 };
        const req = buildSystemCheckmkReq();
        for (const target of targets) {
          if (triggerSync) {
            await runEquipmentMonitoringSync(req, {
              equipmentId: target.equipmentId,
              clientId: target.clientId,
              family: target.family,
              hostName: target.hostName,
              site: target.site,
              force: true,
              syncMode: "fleet",
            }).catch((err) =>
              console.warn(`[checkmk/webhook] sync ${target.hostName}:`, err?.message || err),
            );
          }
          await runEquipmentMonitoringAlertScan({
            clientId: target.clientId,
            equipmentIds: [target.equipmentId],
          });
        }
      } while (entry.again);
      return { matched: true };
    } finally {
      inFlight.delete(key);
    }
  })();
  return entry.promise;
}

router.post("/webhook", async (req, res) => {
  try {
    const config = await getMonitoringAutomationConfig();
    const webhook = config?.checkmkWebhook || {};
    if (webhook.enabled !== true) {
      return res.status(403).json({ error: "Webhook disabled" });
    }
    if (!verifyWebhookSecret(req, webhook.secret)) {
      return res.status(401).json({ error: "Invalid webhook secret" });
    }
    const body = req.body || {};
    const hostName = webhookHostName(body);
    const rawClientId = body.client_id || body.clientId || null;
    const clientId = rawClientId != null && rawClientId !== "" ? Number(rawClientId) : null;
    const state = String(body.state || body.status || body.NOTIFY_HOSTSTATE || "").toLowerCase();
    const event = await recordMonitoringEvent({
      source: "checkmk_webhook",
      eventType: "checkmk_alert",
      clientId: Number.isFinite(clientId) ? clientId : null,
      payload: body,
      status: "pending",
    });
    // Answer Checkmk at once (its notification scripts time out), refresh in the background.
    res.status(202).json({ ok: true, accepted: true, host: hostName, state });
    const closeEvent = (status) =>
      setMonitoringEventStatus(event?.id, status).catch((err) =>
        console.warn("[checkmk/webhook] event status:", err?.message || err),
      );
    if (!hostName) {
      closeEvent("ignored");
      return;
    }
    refreshHost(hostName, {
      clientId: Number.isFinite(clientId) ? clientId : null,
      triggerSync: webhook.triggerSync !== false,
    })
      .then((result) => closeEvent(result?.matched ? "processed" : "ignored"))
      .catch((err) => {
        console.error("[checkmk/webhook] refresh:", err?.message || err);
        closeEvent("failed");
      });
  } catch (err) {
    console.error("[checkmk/webhook]", err.message);
    if (!res.headersSent) res.status(500).json({ error: "Webhook error" });
  }
});

/** Corps envoyé par le bouton « Tester » : reconnu et exclu du « dernier appel reçu ». */
export const WEBHOOK_TEST_BODY = Object.freeze({
  host_name: "veritas-webhook-test",
  state: "OK",
  what: "TEST",
  veritas_test: true,
});

/**
 * Dernier appel venu de Checkmk (hors tests) et nombre d'appels sur 24 h : de quoi voir,
 * depuis l'administration, si Checkmk appelle bien Veritas.
 */
async function webhookActivity() {
  try {
    const last = await pool.query(
      `SELECT created_at, status, payload
         FROM v_b_monitoring_events
        WHERE source = 'checkmk_webhook'
          AND COALESCE(payload->>'veritas_test', '') <> 'true'
        ORDER BY created_at DESC
        LIMIT 1`,
    );
    const count = await pool.query(
      `SELECT COUNT(*)::int AS n
         FROM v_b_monitoring_events
        WHERE source = 'checkmk_webhook'
          AND COALESCE(payload->>'veritas_test', '') <> 'true'
          AND created_at > NOW() - INTERVAL '24 hours'`,
    );
    const row = last.rows[0];
    return {
      lastReceivedAt: row?.created_at || null,
      lastHost: row ? webhookHostName(row.payload || {}) : null,
      lastState: row?.payload?.state || row?.payload?.NOTIFY_HOSTSTATE || null,
      lastService: row?.payload?.service || null,
      lastStatus: row?.status || null,
      last24h: count.rows[0]?.n || 0,
    };
  } catch (err) {
    console.warn("[checkmk/webhook] activity:", err?.message || err);
    return { lastReceivedAt: null, last24h: 0 };
  }
}

function publicWebhookSettings(webhook = {}) {
  const secret = webhook.secret ? String(webhook.secret) : "";
  return {
    enabled: webhook.enabled === true,
    triggerSync: webhook.triggerSync !== false,
    hasSecret: Boolean(secret),
    secretHint: secret ? `…${secret.slice(-4)}` : null,
  };
}

router.get(
  "/webhook-settings",
  verifyJWT,
  requirePermission("admin_panel.integrations"),
  async (_req, res) => {
    try {
      const config = await getMonitoringAutomationConfig({ fresh: true });
      res.json({ ...publicWebhookSettings(config?.checkmkWebhook), ...(await webhookActivity()) });
    } catch (err) {
      console.error("[checkmk/webhook-settings] GET:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

router.put(
  "/webhook-settings",
  verifyJWT,
  requirePermission("admin_panel.integrations"),
  async (req, res) => {
    try {
      const current = (await getMonitoringAutomationConfig({ fresh: true }))?.checkmkWebhook || {};
      const enabled = req.body?.enabled === true;
      const patch = {
        enabled,
        triggerSync: req.body?.triggerSync !== false,
      };
      let secret = null;
      if (enabled && !current.secret) {
        secret = crypto.randomBytes(24).toString("base64url");
        patch.secret = secret;
      }
      const config = await saveMonitoringAutomationConfig({ checkmkWebhook: patch });
      res.json({ ...publicWebhookSettings(config?.checkmkWebhook), ...(secret ? { secret } : {}) });
    } catch (err) {
      console.error("[checkmk/webhook-settings] PUT:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

/** New secret, shown once. The previous one stops working immediately. */
router.post(
  "/webhook-settings/rotate-secret",
  verifyJWT,
  requirePermission("admin_panel.integrations"),
  async (_req, res) => {
    try {
      const secret = crypto.randomBytes(24).toString("base64url");
      const config = await saveMonitoringAutomationConfig({ checkmkWebhook: { secret } });
      res.json({ ...publicWebhookSettings(config?.checkmkWebhook), secret });
    } catch (err) {
      console.error("[checkmk/webhook-settings] rotate:", err.message);
      res.status(500).json({ error: "Server error" });
    }
  },
);

/**
 * « Tester le webhook » : Veritas s'envoie un appel comme le ferait Checkmk (URL réelle,
 * secret enregistré) et dit ce qu'il a obtenu. Prouve que la route, le secret et
 * l'activation sont bons ; ne prouve pas que le serveur Checkmk peut joindre cette URL.
 */
router.post(
  "/webhook-settings/test",
  verifyJWT,
  requirePermission("admin_panel.integrations"),
  async (_req, res) => {
    try {
      const config = await getMonitoringAutomationConfig({ fresh: true });
      const webhook = config?.checkmkWebhook || {};
      if (webhook.enabled !== true) return res.json({ ok: false, reason: "disabled" });
      if (!webhook.secret) return res.json({ ok: false, reason: "no_secret" });
      const started = Date.now();
      const response = await fetch(
        `http://127.0.0.1:${process.env.PORT || 3001}/api/checkmk/webhook`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Veritas-Webhook-Secret": String(webhook.secret),
          },
          body: JSON.stringify(WEBHOOK_TEST_BODY),
        },
      );
      res.json({
        ok: response.status === 202,
        status: response.status,
        ms: Date.now() - started,
        reason: response.status === 202 ? null : `http_${response.status}`,
      });
    } catch (err) {
      console.error("[checkmk/webhook-settings] test:", err?.message || err);
      res.json({ ok: false, reason: "unreachable", detail: err?.message || null });
    }
  },
);

export default router;
