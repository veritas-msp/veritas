import crypto from "node:crypto";
import express from "express";
import fetch from "node-fetch";
import { pool } from "../../../database/db.js";
import verifyJWT from "../../../middleware/auth.js";
import { requirePermission } from "../../../middleware/permissions.js";
import {
  getMonitoringAutomationConfig,
  saveMonitoringAutomationConfig,
} from "../../../utils/supervision/monitoringAutomationConfig.js";
import {
  recordMonitoringEvent,
  setMonitoringEventStatus,
} from "../../../services/supervision/monitoringEventQueue.js";
import { runEquipmentMonitoringAlertScan } from "../../../services/supervision/equipmentMonitoringAlertScan.js";
import { listMappedCheckmkTargets } from "../../../services/integrations/checkmkFleetSync.js";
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
    let created = 0;
    let matched = 0;
    try {
      do {
        entry.again = false;
        const targets = (await listMappedCheckmkTargets()).filter(
          (target) =>
            hostKey(target.hostName) === key &&
            (clientId == null || Number(target.clientId) === Number(clientId)),
        );
        if (!targets.length) return { matched: 0, created: 0 };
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
              // Provenance affichée dans le centre : l'alerte arrive par le webhook.
              channel: "webhook",
            }).catch((err) =>
              console.warn(`[checkmk/webhook] sync ${target.hostName}:`, err?.message || err),
            );
          }
          const scan = await runEquipmentMonitoringAlertScan({
            clientId: target.clientId,
            equipmentIds: [target.equipmentId],
          });
          created += Number(scan?.created) || 0;
        }
        matched = targets.length;
      } while (entry.again);
      return { matched, created };
    } finally {
      inFlight.delete(key);
    }
  })();
  return entry.promise;
}

/** What a call carried, without anything else the caller may have sent. */
function webhookSummary(body = {}) {
  return {
    host_name: webhookHostName(body),
    service: body.service ? String(body.service).slice(0, 200) : null,
    state: body.state || body.status || body.NOTIFY_HOSTSTATE || null,
    what: body.what ? String(body.what).slice(0, 20) : null,
  };
}

/*
 * Refused calls (webhook off, wrong secret) are kept too, so the admin can see that
 * Checkmk does call but is turned away. The URL is public: at most one per minute.
 */
let lastRejectedAt = 0;
function recordRejectedCall(body, reason) {
  const now = Date.now();
  if (now - lastRejectedAt < 60_000) return;
  lastRejectedAt = now;
  recordMonitoringEvent({
    source: "checkmk_webhook",
    eventType: "checkmk_alert",
    payload: { ...webhookSummary(body), veritas_rejected: reason },
    status: "rejected",
  }).catch((err) => console.warn("[checkmk/webhook] rejected call:", err?.message || err));
}

router.post("/webhook", async (req, res) => {
  try {
    const config = await getMonitoringAutomationConfig();
    const webhook = config?.checkmkWebhook || {};
    if (webhook.enabled !== true) {
      recordRejectedCall(req.body, "disabled");
      return res.status(403).json({ error: "Webhook disabled" });
    }
    if (!verifyWebhookSecret(req, webhook.secret)) {
      recordRejectedCall(req.body, "secret");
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
    const closeEvent = (status, result = null) =>
      Promise.all([
        setMonitoringEventStatus(event?.id, status),
        result && event?.id
          ? pool.query(
              `UPDATE v_b_monitoring_events
                  SET payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('veritas_result', $2::jsonb)
                WHERE id = $1`,
              [event.id, JSON.stringify(result)],
            )
          : null,
      ]).catch((err) => console.warn("[checkmk/webhook] event status:", err?.message || err));
    if (!hostName) {
      closeEvent("ignored");
      return;
    }
    refreshHost(hostName, {
      clientId: Number.isFinite(clientId) ? clientId : null,
      triggerSync: webhook.triggerSync !== false,
    })
      .then((result) =>
        closeEvent(result?.matched ? "processed" : "ignored", {
          equipments: Number(result?.matched) || 0,
          created: Number(result?.created) || 0,
        }),
      )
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
const WEBHOOK_TEST_BODY = Object.freeze({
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
    const recent = await pool.query(
      `SELECT id, created_at, processed_at, status, payload
         FROM v_b_monitoring_events
        WHERE source = 'checkmk_webhook'
          AND COALESCE(payload->>'veritas_test', '') <> 'true'
        ORDER BY created_at DESC
        LIMIT 30`,
    );
    const row = last.rows[0];
    return {
      recent: recent.rows.map((event) => {
        const payload = event.payload || {};
        const result = payload.veritas_result || {};
        return {
          id: event.id,
          receivedAt: event.created_at,
          processedAt: event.processed_at,
          status: event.status,
          host: webhookHostName(payload),
          service: payload.service || null,
          state: payload.state || payload.NOTIFY_HOSTSTATE || null,
          what: payload.what || null,
          rejected: payload.veritas_rejected || null,
          equipments: result.equipments ?? null,
          created: result.created ?? null,
        };
      }),
      lastReceivedAt: row?.created_at || null,
      lastHost: row ? webhookHostName(row.payload || {}) : null,
      lastState: row?.payload?.state || row?.payload?.NOTIFY_HOSTSTATE || null,
      lastService: row?.payload?.service || null,
      lastStatus: row?.status || null,
      last24h: count.rows[0]?.n || 0,
    };
  } catch (err) {
    console.warn("[checkmk/webhook] activity:", err?.message || err);
    return { lastReceivedAt: null, last24h: 0, recent: [] };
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
