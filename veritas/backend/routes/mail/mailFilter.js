import express from "express";
import { body, param, query, validationResult } from "express-validator";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { releaseQuarantinedEmail } from "../../services/mail/mailCollectorIngest.js";
import {
  addSenderRule,
  countHeldQuarantine,
  deleteSenderRule,
  listQuarantine,
  listSenderRules,
  loadQuarantinedMail,
  markQuarantineHandled,
  SENDER_ACTIONS,
  SENDER_LISTS,
  SENDER_MATCH_TYPES,
} from "../../services/mail/mailScreening.js";

/**
 * Administration › Collecte mail › Filtrage and Quarantaine.
 * Mounted at /api/mail-filter.
 */
const router = express.Router();
router.use(verifyJWT, requireAnyPermission("admin_panel.mail_collect", "tickets.manage"));

function invalid(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ error: errors.array()[0]?.msg || "Invalid request." });
  return true;
}

function sendError(res, err, fallback) {
  const status = Number(err?.status) || 500;
  if (status >= 500) console.error(`[mail-filter] ${fallback}:`, err);
  return res.status(status).json({ error: status >= 500 ? fallback : err.message });
}

router.get("/senders", async (_req, res) => {
  try {
    return res.json({ rules: await listSenderRules() });
  } catch (err) {
    return sendError(res, err, "Unable to load sender lists.");
  }
});

router.post(
  "/senders",
  [
    body("list").isIn(SENDER_LISTS),
    body("matchType").isIn(SENDER_MATCH_TYPES),
    body("value").isString().isLength({ min: 3, max: 320 }),
    body("action").optional().isIn(SENDER_ACTIONS),
    body("note").optional().isString().isLength({ max: 500 }),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const rule = await addSenderRule({ ...req.body, user: req.user });
      return res.status(201).json({ rule });
    } catch (err) {
      return sendError(res, err, "Unable to save the sender.");
    }
  },
);

router.delete("/senders/:id", [param("id").isString().isLength({ min: 1 })], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const removed = await deleteSenderRule(req.params.id);
    return removed ? res.json({ success: true }) : res.status(404).json({ error: "Not found." });
  } catch (err) {
    return sendError(res, err, "Unable to remove the sender.");
  }
});

router.get(
  "/quarantine",
  [
    query("status").optional().isIn(["held", "released", "deleted", "all"]),
    query("search").optional().isString().isLength({ max: 200 }),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const [messages, heldCount] = await Promise.all([
        listQuarantine({
          status: String(req.query.status || "held"),
          search: String(req.query.search || ""),
        }),
        countHeldQuarantine(),
      ]);
      return res.json({ messages, heldCount });
    } catch (err) {
      return sendError(res, err, "Unable to load the quarantine.");
    }
  },
);

router.post(
  "/quarantine/:id/release",
  [param("id").isString(), body("allowSender").optional().isBoolean()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const result = await releaseQuarantinedEmail(req.params.id, {
        user: req.user,
        allowSender: req.body?.allowSender === true,
      });
      if (result.error === "not_found") return res.status(404).json({ error: "Not found." });
      if (result.error === "already_handled") {
        return res.status(409).json({ error: "This message was already handled." });
      }
      if (result.error === "no_source") {
        return res.status(410).json({ error: "The content of this message was not kept." });
      }
      return res.json(result);
    } catch (err) {
      return sendError(res, err, "Unable to release the message.");
    }
  },
);

router.post("/quarantine/:id/delete", [param("id").isString()], async (req, res) => {
  if (invalid(req, res)) return;
  try {
    const row = await loadQuarantinedMail(req.params.id);
    if (!row) return res.status(404).json({ error: "Not found." });
    const done = await markQuarantineHandled(req.params.id, { status: "deleted", user: req.user });
    if (!done) return res.status(409).json({ error: "This message was already handled." });
    return res.json({ success: true });
  } catch (err) {
    return sendError(res, err, "Unable to delete the message.");
  }
});

/** Block the sender (or its domain) of a quarantined message, and delete the message. */
router.post(
  "/quarantine/:id/block",
  [
    param("id").isString(),
    body("matchType").isIn(SENDER_MATCH_TYPES),
    body("action").optional().isIn(SENDER_ACTIONS),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const row = await loadQuarantinedMail(req.params.id);
      if (!row) return res.status(404).json({ error: "Not found." });
      const rule = await addSenderRule({
        list: "block",
        matchType: req.body.matchType,
        value: row.from_address,
        action: req.body.action || "quarantine",
        note: "Bloqué depuis la quarantaine",
        user: req.user,
      });
      if (row.status === "held") {
        await markQuarantineHandled(req.params.id, { status: "deleted", user: req.user });
      }
      return res.json({ rule });
    } catch (err) {
      return sendError(res, err, "Unable to block the sender.");
    }
  },
);

export default router;
