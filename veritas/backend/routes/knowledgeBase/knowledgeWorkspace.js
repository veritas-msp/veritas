// API de l'espace de travail « base de connaissances » (agents) : arborescence, accueil,
// documents imbriqués, édition collaborative temps réel (SSE + Yjs), discussions.
// Le partage portail / lien public, la publication, les révisions, la corbeille unitaire
// et les fichiers restent servis par /api/knowledge-articles.

import express from "express";
import { body, param, query, validationResult } from "express-validator";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission, requirePermission } from "../../middleware/permissions.js";
import { userHasAnyPermission } from "../../services/auth/permissionService.ts";
import { getKnowledgeArticle } from "../../services/knowledge/knowledgeArticlesService.js";
import {
  applyCollabUpdate,
  joinCollabRoom,
  notifyCollabMeta,
  relayCollabAwareness,
} from "../../services/knowledge/knowledgeCollabHub.js";
import {
  createDocumentThread,
  createWorkspaceDocument,
  deleteDocumentThread,
  duplicateWorkspaceDocument,
  getDocumentMeta,
  getWorkspaceHome,
  getWorkspaceTree,
  listDocumentThreads,
  listTrashedDocuments,
  moveWorkspaceDocument,
  recordDocumentView,
  resolveDocumentThread,
  restoreWorkspaceDocument,
  saveDocumentSnapshot,
  searchWorkspace,
  setDocumentStar,
  trashWorkspaceDocument,
  updateDocumentSettings,
  updateDocumentThread,
} from "../../services/knowledge/knowledgeWorkspaceService.js";

const router = express.Router();
router.use(verifyJWT);

const EDIT_PERMISSIONS = ["knowledge_base.edit", "knowledge_base.create"];
const requireEdit = requireAnyPermission(...EDIT_PERMISSIONS);

function invalid(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ error: "Invalid request.", details: errors.array() });
  return true;
}

function fail(res, label, err, fallback) {
  if (!err.status || err.status >= 500) console.error(`[knowledge] ${label}`, err);
  res.status(err.status || 500).json({ error: err.status ? err.message : fallback });
}

const canManage = (req) => userHasAnyPermission(req.user, EDIT_PERMISSIONS);

/** Loads the document named in the URL, if this agent may read it. */
async function loadReadable(req, res) {
  const article = await getKnowledgeArticle(req.params.id);
  const manage = await canManage(req);
  const readable =
    article &&
    !article.isTrashed &&
    (manage || (article.status === "published" && article.visibleToAgents));
  if (!readable) {
    res.status(404).json({ error: "Document not found." });
    return null;
  }
  return { article, manage };
}

router.get("/tree", requirePermission("knowledge_base.view"), async (req, res) => {
  try {
    res.json(await getWorkspaceTree({ includeDrafts: await canManage(req) }));
  } catch (err) {
    fail(res, "GET /tree", err, "Error loading the knowledge base.");
  }
});

router.get("/home", requirePermission("knowledge_base.view"), async (req, res) => {
  try {
    res.json(await getWorkspaceHome(req.user.id, { includeDrafts: await canManage(req) }));
  } catch (err) {
    fail(res, "GET /home", err, "Error loading the knowledge base.");
  }
});

router.get(
  "/search",
  requirePermission("knowledge_base.view"),
  [query("q").isString().isLength({ max: 200 }), query("collectionId").optional().isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const results = await searchWorkspace(req.query.q, {
        includeDrafts: await canManage(req),
        folderId: req.query.collectionId,
      });
      res.json({ results });
    } catch (err) {
      fail(res, "GET /search", err, "Search failed.");
    }
  },
);

router.get("/trash", requirePermission("knowledge_base.delete"), async (_req, res) => {
  try {
    res.json({ documents: await listTrashedDocuments() });
  } catch (err) {
    fail(res, "GET /trash", err, "Error loading the trash.");
  }
});

router.post(
  "/docs",
  requirePermission("knowledge_base.create"),
  [
    body("collectionId").optional({ nullable: true }).isUUID(),
    body("parentId").optional({ nullable: true }).isUUID(),
    body("title").optional().isString().isLength({ max: 255 }),
    body("isTemplate").optional().isBoolean(),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const article = await createWorkspaceDocument({
        title: req.body.title,
        folderId: req.body.collectionId,
        parentId: req.body.parentId,
        userId: req.user.id,
        contentJson: req.body.contentJson,
        contentHtml: req.body.contentHtml,
        contentMarkdown: req.body.contentMarkdown,
        icon: req.body.icon,
        isTemplate: req.body.isTemplate,
      });
      res.status(201).json({ article });
    } catch (err) {
      fail(res, "POST /docs", err, "Error creating the document.");
    }
  },
);

router.get(
  "/docs/:id/meta",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      res.json(await getDocumentMeta(req.params.id, req.user.id, { includeDrafts: ctx.manage }));
    } catch (err) {
      fail(res, "GET /docs/:id/meta", err, "Error loading the document.");
    }
  },
);

router.post(
  "/docs/:id/view",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      await recordDocumentView(req.params.id, req.user.id);
      res.json({ ok: true });
    } catch (err) {
      fail(res, "POST /docs/:id/view", err, "Error.");
    }
  },
);

router.put(
  "/docs/:id/star",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID(), body("starred").isBoolean()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      const starred = await setDocumentStar(req.params.id, req.user.id, req.body.starred === true);
      res.json({ starred });
    } catch (err) {
      fail(res, "PUT /docs/:id/star", err, "Error.");
    }
  },
);

router.post(
  "/docs/:id/move",
  requireEdit,
  [
    param("id").isUUID(),
    body("collectionId").optional({ nullable: true }).isUUID(),
    body("parentId").optional({ nullable: true }).isUUID(),
    body("index").optional({ nullable: true }).isInt({ min: 0, max: 100000 }),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const result = await moveWorkspaceDocument(req.params.id, {
        folderId: req.body.collectionId,
        parentId: req.body.parentId,
        index: req.body.index != null ? Number(req.body.index) : null,
      });
      notifyCollabMeta(req.params.id, { moved: true });
      res.json(result);
    } catch (err) {
      fail(res, "POST /docs/:id/move", err, "Error moving the document.");
    }
  },
);

router.post(
  "/docs/:id/duplicate",
  requirePermission("knowledge_base.create"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const article = await duplicateWorkspaceDocument(req.params.id, req.user.id);
      res.status(201).json({ article });
    } catch (err) {
      fail(res, "POST /docs/:id/duplicate", err, "Error duplicating the document.");
    }
  },
);

router.post(
  "/docs/:id/trash",
  requirePermission("knowledge_base.delete"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const result = await trashWorkspaceDocument(req.params.id, req.user.id);
      if (!result.trashed) return res.status(404).json({ error: "Document not found." });
      for (const id of result.ids) notifyCollabMeta(id, { trashed: true });
      res.json(result);
    } catch (err) {
      fail(res, "POST /docs/:id/trash", err, "Error deleting the document.");
    }
  },
);

router.post(
  "/docs/:id/restore",
  requirePermission("knowledge_base.delete"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const result = await restoreWorkspaceDocument(req.params.id);
      if (!result.restored) return res.status(404).json({ error: "Document not in the trash." });
      res.json(result);
    } catch (err) {
      fail(res, "POST /docs/:id/restore", err, "Error restoring the document.");
    }
  },
);

router.put(
  "/docs/:id/snapshot",
  requireEdit,
  [
    param("id").isUUID(),
    body("title").optional().isString().isLength({ max: 255 }),
    body("contentHtml").optional().isString(),
    body("contentMarkdown").optional().isString(),
    body("fullWidth").optional().isBoolean(),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const { article, changed } = await saveDocumentSnapshot(req.params.id, {
        title: req.body.title,
        contentJson: req.body.contentJson,
        contentHtml: req.body.contentHtml,
        contentMarkdown: req.body.contentMarkdown,
        fullWidth: req.body.fullWidth,
        editorUserId: req.user.id,
      });
      if (changed) {
        notifyCollabMeta(req.params.id, {
          savedAt: article.updatedAt,
          updatedByName: article.updatedByName,
          title: article.title,
          fullWidth: article.fullWidth,
        });
      }
      res.json({
        changed,
        updatedAt: article.updatedAt,
        updatedByName: article.updatedByName,
        title: article.title,
      });
    } catch (err) {
      fail(res, "PUT /docs/:id/snapshot", err, "Error saving the document.");
    }
  },
);

router.patch(
  "/docs/:id/settings",
  requireEdit,
  [
    param("id").isUUID(),
    body("isTemplate").optional().isBoolean(),
    body("fullWidth").optional().isBoolean(),
    body("icon").optional({ nullable: true }).isString().isLength({ max: 64 }),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const article = await updateDocumentSettings(req.params.id, {
        isTemplate: req.body.isTemplate,
        fullWidth: req.body.fullWidth,
        icon: req.body.icon,
      });
      notifyCollabMeta(req.params.id, { article: true });
      res.json({ article });
    } catch (err) {
      fail(res, "PATCH /docs/:id/settings", err, "Error saving the document.");
    }
  },
);

/* ───────── Édition collaborative ───────── */

router.get(
  "/docs/:id/collab",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      await joinCollabRoom(req.params.id, req, res);
    } catch (err) {
      if (!res.headersSent) fail(res, "GET /docs/:id/collab", err, "Realtime unavailable.");
    }
  },
);

router.post(
  "/docs/:id/collab/update",
  requireEdit,
  [param("id").isUUID(), body("connId").isUUID(), body("update").isString()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      await applyCollabUpdate(req.params.id, req.body, req.user.id);
      res.json({ ok: true });
    } catch (err) {
      fail(res, "POST /docs/:id/collab/update", err, "Realtime update failed.");
    }
  },
);

router.post(
  "/docs/:id/collab/awareness",
  requirePermission("knowledge_base.view"),
  // Presence is a few hundred bytes of base64: cap it so a viewer cannot flood the room.
  [
    param("id").isUUID(),
    body("connId").isUUID(),
    body("update").isString().isLength({ max: 16_384 }),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      relayCollabAwareness(req.params.id, req.body, req.user.id);
      res.json({ ok: true });
    } catch (err) {
      fail(res, "POST /docs/:id/collab/awareness", err, "Presence update failed.");
    }
  },
);

/* ───────── Discussions ───────── */

router.get(
  "/docs/:id/threads",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      res.json({ threads: await listDocumentThreads(req.params.id) });
    } catch (err) {
      fail(res, "GET /docs/:id/threads", err, "Error loading comments.");
    }
  },
);

router.post(
  "/docs/:id/threads",
  requirePermission("knowledge_base.view"),
  [
    param("id").isUUID(),
    body("id").optional().isUUID(),
    body("parentId").optional({ nullable: true }).isUUID(),
    body("body").isString().isLength({ min: 1, max: 10000 }),
    body("anchorText").optional({ nullable: true }).isString(),
  ],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      const thread = await createDocumentThread(req.params.id, {
        id: req.body.id,
        parentId: req.body.parentId,
        body: req.body.body,
        anchorText: req.body.anchorText,
        userId: req.user.id,
      });
      notifyCollabMeta(req.params.id, { threads: true });
      res.status(201).json({ thread });
    } catch (err) {
      fail(res, "POST /docs/:id/threads", err, "Error posting the comment.");
    }
  },
);

router.patch(
  "/docs/:id/threads/:threadId",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID(), param("threadId").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      let thread;
      if (typeof req.body.resolved === "boolean") {
        thread = await resolveDocumentThread(req.params.id, req.params.threadId, {
          resolved: req.body.resolved,
          userId: req.user.id,
        });
      } else {
        thread = await updateDocumentThread(req.params.id, req.params.threadId, {
          body: req.body.body,
          userId: req.user.id,
          canModerate: ctx.manage,
        });
      }
      notifyCollabMeta(req.params.id, { threads: true });
      res.json({ thread });
    } catch (err) {
      fail(res, "PATCH /docs/:id/threads/:threadId", err, "Error updating the comment.");
    }
  },
);

router.delete(
  "/docs/:id/threads/:threadId",
  requirePermission("knowledge_base.view"),
  [param("id").isUUID(), param("threadId").isUUID()],
  async (req, res) => {
    if (invalid(req, res)) return;
    try {
      const ctx = await loadReadable(req, res);
      if (!ctx) return;
      const result = await deleteDocumentThread(req.params.id, req.params.threadId, {
        userId: req.user.id,
        canModerate: ctx.manage,
      });
      notifyCollabMeta(req.params.id, { threads: true });
      res.json(result);
    } catch (err) {
      fail(res, "DELETE /docs/:id/threads/:threadId", err, "Error deleting the comment.");
    }
  },
);

export default router;
