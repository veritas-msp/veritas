import express from "express";
import { body, param, validationResult } from "express-validator";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { requirePro } from "../../middleware/edition.js";
import { getTechNewsFeed, clearTechNewsCache } from "../../utils/techNews/techNewsFeed.js";
import {
  ALLOWED_REACTION_EMOJIS,
  addReactionStreamClient,
  broadcastReactionHeartbeat,
  ensureTechNewsReactionsTable,
  getReactionsForArticles,
  removeReactionStreamClient,
  toggleTechNewsReaction,
} from "../../utils/techNews/techNewsReactions.js";
import {
  ALLOWED_FEED_CATEGORIES,
  ALLOWED_FEED_LOCALES,
  createTechNewsFeed,
  deleteTechNewsFeed,
  getTechNewsFeedsMeta,
  listTechNewsFeeds,
  resetTechNewsFeeds,
  updateTechNewsFeed,
} from "../../utils/techNews/techNewsFeedsConfig.js";
const router = express.Router();
function handleFeedError(res, err, context) {
  console.error(context, err);
  res.status(err.status || 500).json({
    error: err.message || "Server error.",
  });
}
router.get(
  "/feeds/meta",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  (_req, res) => {
    res.json(getTechNewsFeedsMeta());
  },
);
router.get(
  "/feeds",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  async (_req, res) => {
    try {
      const feeds = await listTechNewsFeeds();
      res.json({
        feeds,
      });
    } catch (err) {
      handleFeedError(res, err, "GET /tech-news/feeds");
    }
  },
);
router.post(
  "/feeds",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  [
    body("locale").optional().isString().isIn(ALLOWED_FEED_LOCALES),
    body("source").isString().trim().notEmpty(),
    body("url").isString().trim().notEmpty(),
    body("category").optional().isIn(ALLOWED_FEED_CATEGORIES),
    body("enabled").optional().isBoolean(),
    body("sortOrder").optional().isInt(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Invalid request",
        details: errors.array(),
      });
    }
    try {
      const feed = await createTechNewsFeed(req.body);
      clearTechNewsCache();
      res.status(201).json({
        feed,
      });
    } catch (err) {
      handleFeedError(res, err, "POST /tech-news/feeds");
    }
  },
);
router.post(
  "/feeds/reset",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  async (_req, res) => {
    try {
      const feeds = await resetTechNewsFeeds();
      clearTechNewsCache();
      res.json({
        feeds,
      });
    } catch (err) {
      handleFeedError(res, err, "POST /tech-news/feeds/reset");
    }
  },
);
router.patch(
  "/feeds/:id",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  [
    param("id").isInt({
      min: 1,
    }),
    body("locale").optional().isString().isIn(ALLOWED_FEED_LOCALES),
    body("source").optional().isString().trim().notEmpty(),
    body("url").optional().isString().trim().notEmpty(),
    body("category").optional().isIn(ALLOWED_FEED_CATEGORIES),
    body("enabled").optional().isBoolean(),
    body("sortOrder").optional().isInt(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Invalid request",
        details: errors.array(),
      });
    }
    try {
      const feed = await updateTechNewsFeed(req.params.id, req.body);
      clearTechNewsCache();
      res.json({
        feed,
      });
    } catch (err) {
      handleFeedError(res, err, "PATCH /tech-news/feeds/:id");
    }
  },
);
router.delete(
  "/feeds/:id",
  verifyJWT,
  requirePermission("admin_panel.tech_news"),
  requirePro,
  [
    param("id").isInt({
      min: 1,
    }),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Invalid request",
        details: errors.array(),
      });
    }
    try {
      await deleteTechNewsFeed(req.params.id);
      clearTechNewsCache();
      res.json({
        success: true,
      });
    } catch (err) {
      handleFeedError(res, err, "DELETE /tech-news/feeds/:id");
    }
  },
);
router.get("/", verifyJWT, async (_req, res) => {
  try {
    const data = await getTechNewsFeed();
    res.json(data);
  } catch (err) {
    console.error("GET /tech-news", err);
    res.status(500).json({
      error: "Unable to load news.",
    });
  }
});
router.get("/reactions", verifyJWT, async (req, res) => {
  try {
    const raw = req.query.ids || req.query.articleIds || "";
    const articleIds = String(raw)
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const data = await getReactionsForArticles(articleIds, req.user?.id);
    res.json({
      emojis: ALLOWED_REACTION_EMOJIS,
      ...data,
    });
  } catch (err) {
    console.error("GET /tech-news/reactions", err);
    res.status(500).json({
      error: "Unable to load reactions.",
    });
  }
});
router.post(
  "/reactions",
  verifyJWT,
  [
    body("articleId").isString().trim().notEmpty(),
    body("emoji").isString().trim().isIn(ALLOWED_REACTION_EMOJIS),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: "Invalid request",
        details: errors.array(),
      });
    }
    try {
      const result = await toggleTechNewsReaction(req.body.articleId, req.user.id, req.body.emoji);
      res.json(result);
    } catch (err) {
      console.error("POST /tech-news/reactions", err);
      res.status(err.status || 500).json({
        error: err.message || "Reaction error.",
      });
    }
  },
);
router.get("/reactions/stream", verifyJWT, async (req, res) => {
  try {
    await ensureTechNewsReactionsTable();
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(
      `data: ${JSON.stringify({
        type: "connected",
      })}\n\n`,
    );
    addReactionStreamClient(res);
    const heartbeat = setInterval(() => {
      broadcastReactionHeartbeat();
    }, 25000);
    req.on("close", () => {
      clearInterval(heartbeat);
      removeReactionStreamClient(res);
    });
  } catch (err) {
    console.error("GET /tech-news/reactions/stream", err);
    if (!res.headersSent) {
      res.status(500).json({
        error: "Realtime stream unavailable.",
      });
    }
  }
});
export default router;
