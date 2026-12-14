import crypto from "crypto";
import express from "express";
import multer from "multer";
import { createFailureLimiter, createRateLimiter } from "../../../middleware/rateLimit.js";
import {
  normalizeMailCollector,
  processPushedEmails,
} from "../../../services/mail/mailCollectorIngest.js";
import {
  buildRawEmailFromFields,
  inboundRequestToRawEmails,
  PUSH_COLLECTOR_TYPES,
  webhookPayloadToFields,
} from "../../../services/mail/mailCollectorSources.js";
import { loadMailCollectorsRaw } from "../../../services/tickets/ticketAutomationConfigStore.js";

/**
 * Public entry of push collectors: POST /api/inbound/<token>.
 * The token (random, per collector) is the only secret: it is what the admin pastes in the
 * form tool, the monitoring or the email provider (Mailgun, SendGrid, Postmark, Brevo…).
 */

const MAX_PUSH_BYTES = 25 * 1024 * 1024;
const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PUSH_BYTES,
    files: 30,
    fieldSize: MAX_PUSH_BYTES,
    fields: 200,
    parts: 250,
  },
});
const rateLimit = createRateLimiter({ name: "inbound-push", windowMs: 60_000, max: 120 });
const badTokenLimit = createFailureLimiter({ name: "inbound-bad-token", max: 20 });

function sameToken(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

async function findPushCollector(token) {
  const rows = await loadMailCollectorsRaw().catch(() => []);
  return (Array.isArray(rows) ? rows : [])
    .map((row, idx) => normalizeMailCollector(row, idx))
    .find(
      (collector) =>
        PUSH_COLLECTOR_TYPES.has(collector.type) && sameToken(collector.inboundToken, token),
    );
}

/** Body as sent: raw MIME (message/rfc822, text/plain) is read here, JSON is already parsed. */
const readRawBody = express.raw({
  type: ["message/rfc822", "text/plain", "application/octet-stream"],
  limit: MAX_PUSH_BYTES,
});

function parseMultipart(req, res, next) {
  if (!String(req.headers["content-type"] || "").includes("multipart/form-data")) return next();
  return upload.any()(req, res, next);
}

/**
 * The token is checked before the body is read: an unknown caller must not make the server
 * buffer megabytes of attachments in memory.
 */
async function resolveCollector(req, res, next) {
  const wait = badTokenLimit.isBlocked(req);
  if (wait) {
    res.setHeader("Retry-After", String(wait));
    return res.status(429).json({ error: "Too many invalid attempts." });
  }
  const collector = await findPushCollector(req.params.token);
  if (!collector) {
    badTokenLimit.fail(req);
    return res.status(404).json({ error: "Unknown collector." });
  }
  if (!collector.enabled || !collector.ingestEnabled) {
    return res.status(409).json({ error: "This collector is disabled." });
  }
  res.locals.collector = collector;
  return next();
}

router.post(
  "/:token",
  rateLimit,
  resolveCollector,
  readRawBody,
  parseMultipart,
  async (req, res) => {
    const collector = res.locals.collector;
    try {
      const contentType = String(req.headers["content-type"] || "");
      let sources;
      if (collector.type === "webhook") {
        const payloads = Array.isArray(req.body) ? req.body : [req.body || {}];
        sources = payloads.map((payload) => {
          const fields = webhookPayloadToFields(payload);
          if (!fields.from?.address) {
            const err = new Error("Field 'email' (or 'from') is required.");
            /** @type {any} */ (err).status = 400;
            throw err;
          }
          return buildRawEmailFromFields(fields, { domain: "webhook.veritas" });
        });
      } else {
        sources = inboundRequestToRawEmails({
          body: req.body,
          files: /** @type {any[]} */ (req.files) || [],
          contentType,
        });
      }
      sources = await Promise.all(sources);
      if (!sources.length)
        return res.status(400).json({ error: "No message found in the request." });
      const stats = await processPushedEmails(collector, sources);
      return res.status(200).json({
        received: stats.fetched,
        tickets: stats.tickets,
        ignored: stats.ignored,
      });
    } catch (err) {
      const status = Number(err?.status) || 500;
      if (status >= 500) console.error("[inbound] push failed:", err);
      return res.status(status).json({ error: status >= 500 ? "Processing failed." : err.message });
    }
  },
);

export default router;
