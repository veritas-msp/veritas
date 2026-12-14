import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { resolveFileUploadedBy } from "../../utils/fileUploadedBy.js";
import {
  ensureVisibleToClientColumn,
  hasVisibleToClientColumn,
  parseVisibleToClient,
  visibilitySelectSql,
} from "../../utils/clients/clientFilesVisibility.js";
import {
  ensureClientFileFoldersSchema,
  hasClientFileFoldersTable,
} from "../../services/schema/ensureClientFileFoldersSchema.js";
import { notifyVaultDocumentShared } from "../../services/notifications/systemNotificationService.js";
import { allowAssetEmbedding } from "../../middleware/securityHeaders.js";
import {
  decodeMulterFilename,
  mapFileRowFilename,
  repairStoredFilename,
} from "../../utils/multerFilename.js";
import {
  buildContentDisposition,
  ensureFileNameExtension,
} from "../../utils/contentDisposition.js";
const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, "..", "..", "uploads", "client-files");
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, {
    recursive: true,
  });
}
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "text/html",
  "application/xhtml+xml",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-zip",
  "multipart/x-zip",
]);
const ALLOWED_CATEGORIES = new Set([
  "Facture",
  "Facture matériel",
  "Image client",
  "Baie de brassage",
  "Plan de réseau",
  "Procédure",
  "Contrat",
  "Rapport",
  "Autre",
]);
const ZIP_EXTENSIONS = new Set([".zip"]);
const HTML_EXTENSIONS = new Set([".html", ".htm"]);
const JSON_EXTENSIONS = new Set([".json"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(value) {
  return UUID_RE.test(String(value || "").trim());
}
function resolveUploadOriginalName(file) {
  return decodeMulterFilename(file?.originalname);
}

function sanitizeDisplayFileName(raw, fallback = "", { mimeType = "" } = {}) {
  let name = String(raw || "")
    .trim()
    .replace(/[/\\]+/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "");
  if (!name) {
    name = String(fallback || "")
      .trim()
      .replace(/[/\\]+/g, "_")
      .replace(/[\u0000-\u001f\u007f]/g, "");
  }
  if (!name) name = "document";
  name = ensureFileNameExtension(name, { mimeType, sourceName: fallback });
  if (name.length > 255) name = name.slice(0, 255);
  return name;
}
function isAllowedUpload(file) {
  if (!file) return false;
  if (ALLOWED_MIME.has(file.mimetype)) return true;
  const ext = path.extname(resolveUploadOriginalName(file) || "").toLowerCase();
  // Some browsers send empty / octet-stream for ZIP blobs.
  if (ZIP_EXTENSIONS.has(ext) && (!file.mimetype || file.mimetype === "application/octet-stream")) {
    return true;
  }
  if (
    HTML_EXTENSIONS.has(ext) &&
    (!file.mimetype ||
      file.mimetype === "application/octet-stream" ||
      file.mimetype === "text/plain")
  ) {
    return true;
  }
  if (
    JSON_EXTENSIONS.has(ext) &&
    (!file.mimetype ||
      file.mimetype === "application/octet-stream" ||
      file.mimetype === "text/plain" ||
      file.mimetype === "application/json")
  ) {
    return true;
  }
  return false;
}
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    const original = resolveUploadOriginalName(file);
    const safe = original.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${timestamp}_${safe}`);
  },
});
const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    if (isAllowedUpload(file)) {
      cb(null, true);
    } else {
      cb(new Error(`File type not allowed: ${file.mimetype || "unknown"}`));
    }
  },
});
function healStoredFilename(row) {
  const mapped = mapFileRowFilename(row);
  if (!mapped || mapped === row || mapped.file_name === row.file_name) return mapped || row;
  pool
    .query(`UPDATE v_b_client_files SET file_name = $1 WHERE id = $2 AND file_name = $3`, [
      mapped.file_name,
      row.id,
      row.file_name,
    ])
    .catch(() => {});
  return mapped;
}
function runSingleFileUpload(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    const status = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({
      error: err.message || "Upload failed.",
    });
  });
}
async function resolveVisibilitySelect() {
  await ensureVisibleToClientColumn();
  const hasVisibility = await hasVisibleToClientColumn();
  return visibilitySelectSql(hasVisibility);
}

async function resolveFolderIdForClient(clientId, folderId) {
  if (folderId == null || folderId === "" || folderId === "root") return null;
  if (!isUuid(folderId)) {
    const err = new Error("folderId invalide.");
    err.status = 400;
    throw err;
  }
  if (!(await hasClientFileFoldersTable())) {
    const err = new Error("Dossiers indisponibles.");
    err.status = 503;
    throw err;
  }
  const { rows } = await pool.query(
    `SELECT id FROM v_b_client_file_folders
      WHERE id = $1 AND client_id = $2 AND is_deleted = FALSE
      LIMIT 1`,
    [folderId, clientId],
  );
  if (!rows.length) {
    const err = new Error("Dossier introuvable.");
    err.status = 404;
    throw err;
  }
  return rows[0].id;
}

function mapFolderRow(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    parentId: row.parent_id || null,
    name: row.name || "",
    sortOrder: Number(row.sort_order) || 0,
    visibleToClient: row.visible_to_client === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fileCount: Number(row.file_count) || 0,
    childCount: Number(row.child_count) || 0,
  };
}

async function assertFolderMoveAllowed(clientId, folderId, newParentId) {
  if (!newParentId) return;
  if (String(newParentId) === String(folderId)) {
    const err = new Error("A folder cannot be moved into itself.");
    err.status = 400;
    throw err;
  }
  const { rows } = await pool.query(
    `WITH RECURSIVE descendants AS (
       SELECT id FROM v_b_client_file_folders
        WHERE id = $1 AND client_id = $2 AND is_deleted = FALSE
       UNION ALL
       SELECT f.id
         FROM v_b_client_file_folders f
         JOIN descendants d ON f.parent_id = d.id
        WHERE f.client_id = $2 AND f.is_deleted = FALSE
     )
     SELECT 1 FROM descendants WHERE id = $3 LIMIT 1`,
    [folderId, clientId, newParentId],
  );
  if (rows.length) {
    const err = new Error("A folder cannot be moved into one of its subfolders.");
    err.status = 400;
    throw err;
  }
}

async function hasFolderVisibilityColumn() {
  try {
    const { rows } = await pool.query(
      `SELECT 1
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'v_b_client_file_folders'
          AND column_name = 'visible_to_client'
        LIMIT 1`,
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

router.get(
  "/",
  verifyJWT,
  requireAnyPermission("documents.view", "clients_detail.vault"),
  async (req, res) => {
    try {
      await ensureClientFileFoldersSchema();
      const { clientId, category, folderId } = req.query;
      const conditions = ["is_deleted = FALSE"];
      const values = [];
      if (clientId) {
        conditions.push(`client_id = $${values.length + 1}`);
        values.push(Number(clientId));
      }
      if (category && category !== "all") {
        conditions.push(`category = $${values.length + 1}`);
        values.push(category);
      }
      const hasFolders = await hasClientFileFoldersTable();
      if (hasFolders && folderId !== undefined && folderId !== "all") {
        if (!folderId || folderId === "root" || folderId === "null") {
          conditions.push("folder_id IS NULL");
        } else if (isUuid(folderId)) {
          values.push(folderId);
          conditions.push(`folder_id = $${values.length}`);
        }
      }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      const visibilitySelect = await resolveVisibilitySelect();
      const folderSelect = hasFolders ? "folder_id" : "NULL::uuid AS folder_id";
      const result = await pool.query(
        `SELECT id, client_id, client_name, file_name, mime_type, size_bytes,
              category, description, uploaded_by, created_at, ${folderSelect}, ${visibilitySelect}
       FROM v_b_client_files
       ${where}
       ORDER BY created_at DESC`,
        values,
      );
      res.json(result.rows.map(healStoredFilename));
    } catch (err) {
      console.error("[GET /client-files]", err.message);
      res.status(500).json({
        error: "Error retrieving files",
      });
    }
  },
);

router.get(
  "/folders",
  verifyJWT,
  requireAnyPermission("documents.view", "clients_detail.vault"),
  async (req, res) => {
    try {
      await ensureClientFileFoldersSchema();
      if (!(await hasClientFileFoldersTable())) {
        return res.json({ folders: [] });
      }
      const clientId = Number(req.query.clientId);
      if (!Number.isFinite(clientId) || clientId <= 0) {
        return res.status(400).json({ error: "clientId required." });
      }
      const treeMode =
        String(req.query.tree || "") === "1" ||
        String(req.query.tree || "").toLowerCase() === "true";
      const values = [clientId];
      let parentClause = "";
      if (!treeMode) {
        const parentRaw = req.query.parentId;
        parentClause = "AND f.parent_id IS NULL";
        if (parentRaw && parentRaw !== "root" && parentRaw !== "null") {
          if (!isUuid(parentRaw)) {
            return res.status(400).json({ error: "parentId invalide." });
          }
          values.push(parentRaw);
          parentClause = `AND f.parent_id = $${values.length}`;
        }
      }
      const { rows } = await pool.query(
        `SELECT f.*,
              (SELECT COUNT(*)::int FROM v_b_client_files cf
                WHERE cf.folder_id = f.id AND cf.is_deleted = FALSE) AS file_count,
              (SELECT COUNT(*)::int FROM v_b_client_file_folders c
                WHERE c.parent_id = f.id AND c.is_deleted = FALSE) AS child_count
         FROM v_b_client_file_folders f
        WHERE f.client_id = $1 AND f.is_deleted = FALSE ${parentClause}
        ORDER BY f.sort_order ASC, lower(f.name) ASC`,
        values,
      );
      res.json({ folders: rows.map(mapFolderRow) });
    } catch (err) {
      console.error("[GET /client-files/folders]", err.message);
      res.status(500).json({ error: "Error retrieving folders." });
    }
  },
);

router.post(
  "/folders",
  verifyJWT,
  requireAnyPermission("documents.create", "clients_detail.vault"),
  async (req, res) => {
    try {
      await ensureClientFileFoldersSchema();
      if (!(await hasClientFileFoldersTable())) {
        return res.status(503).json({ error: "Dossiers indisponibles." });
      }
      const clientId = Number(req.body?.clientId);
      const name = String(req.body?.name || "")
        .trim()
        .slice(0, 160);
      if (!Number.isFinite(clientId) || clientId <= 0) {
        return res.status(400).json({ error: "clientId required." });
      }
      if (!name) {
        return res.status(400).json({ error: "Folder name required." });
      }
      const parentId = await resolveFolderIdForClient(clientId, req.body?.parentId);
      const visibleToClient = parseVisibleToClient(
        req.body?.visibleToClient ?? req.body?.visible_to_client,
      );
      const hasVisibility = await hasFolderVisibilityColumn();
      const { rows: sortRows } = await pool.query(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next
         FROM v_b_client_file_folders
        WHERE client_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND is_deleted = FALSE`,
        [clientId, parentId],
      );
      const sortOrder = Number(sortRows[0]?.next) || 0;
      const { rows } = await pool.query(
        hasVisibility
          ? `INSERT INTO v_b_client_file_folders (client_id, parent_id, name, sort_order, visible_to_client)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *, 0 AS file_count, 0 AS child_count`
          : `INSERT INTO v_b_client_file_folders (client_id, parent_id, name, sort_order)
           VALUES ($1, $2, $3, $4)
           RETURNING *, 0 AS file_count, 0 AS child_count`,
        hasVisibility
          ? [clientId, parentId, name, sortOrder, visibleToClient]
          : [clientId, parentId, name, sortOrder],
      );
      res.status(201).json({ folder: mapFolderRow(rows[0]) });
    } catch (err) {
      console.error("[POST /client-files/folders]", err.message);
      res.status(err.status || 500).json({ error: err.message || "Error creating folder." });
    }
  },
);

router.patch(
  "/folders/:id",
  verifyJWT,
  requireAnyPermission("documents.edit", "clients_detail.vault"),
  async (req, res) => {
    try {
      await ensureClientFileFoldersSchema();
      if (!(await hasClientFileFoldersTable()) || !isUuid(req.params.id)) {
        return res.status(404).json({ error: "Folder not found." });
      }
      const existing = await pool.query(
        `SELECT * FROM v_b_client_file_folders WHERE id = $1 AND is_deleted = FALSE`,
        [req.params.id],
      );
      if (!existing.rows.length) return res.status(404).json({ error: "Folder not found." });
      const current = existing.rows[0];
      const name = req.body?.name != null ? String(req.body.name).trim().slice(0, 160) : null;
      if (name != null && !name) {
        return res.status(400).json({ error: "Folder name required." });
      }
      const hasVisibilityBody =
        req.body?.visibleToClient !== undefined || req.body?.visible_to_client !== undefined;
      const sets = ["updated_at = NOW()"];
      const values = [];
      if (name != null) {
        values.push(name);
        sets.push(`name = $${values.length}`);
      }
      if (req.body?.parentId !== undefined) {
        const parentId = await resolveFolderIdForClient(current.client_id, req.body.parentId);
        await assertFolderMoveAllowed(current.client_id, req.params.id, parentId);
        values.push(parentId);
        sets.push(`parent_id = $${values.length}`);
      }
      if (hasVisibilityBody) {
        if (!(await hasFolderVisibilityColumn())) {
          return res
            .status(503)
            .json({ error: "Folder visibility unavailable (migration in progress)." });
        }
        values.push(parseVisibleToClient(req.body.visibleToClient ?? req.body.visible_to_client));
        sets.push(`visible_to_client = $${values.length}`);
      }
      if (values.length === 0) {
        return res.status(400).json({ error: "No data to update." });
      }
      values.push(req.params.id);
      const { rows } = await pool.query(
        `UPDATE v_b_client_file_folders
          SET ${sets.join(", ")}
        WHERE id = $${values.length} AND is_deleted = FALSE
        RETURNING *`,
        values,
      );
      if (!rows.length) return res.status(404).json({ error: "Folder not found." });
      res.json({ folder: mapFolderRow({ ...rows[0], file_count: 0, child_count: 0 }) });
    } catch (err) {
      console.error("[PATCH /client-files/folders/:id]", err.message);
      res.status(err.status || 500).json({ error: err.message || "Error updating folder." });
    }
  },
);

router.delete(
  "/folders/:id",
  verifyJWT,
  requireAnyPermission("documents.delete", "clients_detail.vault"),
  async (req, res) => {
    try {
      await ensureClientFileFoldersSchema();
      if (!(await hasClientFileFoldersTable()) || !isUuid(req.params.id)) {
        return res.status(404).json({ error: "Folder not found." });
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `SELECT id, parent_id FROM v_b_client_file_folders WHERE id = $1 AND is_deleted = FALSE`,
          [req.params.id],
        );
        if (!rows[0]) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Folder not found." });
        }
        const parentId = rows[0].parent_id || null;
        await client.query(
          `UPDATE v_b_client_files SET folder_id = $2, updated_at = NOW()
          WHERE folder_id = $1 AND is_deleted = FALSE`,
          [req.params.id, parentId],
        );
        await client.query(
          `UPDATE v_b_client_file_folders SET parent_id = $2, updated_at = NOW()
          WHERE parent_id = $1 AND is_deleted = FALSE`,
          [req.params.id, parentId],
        );
        await client.query(
          `UPDATE v_b_client_file_folders SET is_deleted = TRUE, updated_at = NOW()
          WHERE id = $1`,
          [req.params.id],
        );
        await client.query("COMMIT");
        res.json({ success: true });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("[DELETE /client-files/folders/:id]", err.message);
      res.status(500).json({ error: "Error deleting folder." });
    }
  },
);

router.post(
  "/",
  verifyJWT,
  requireAnyPermission("documents.create", "clients_detail.vault"),
  runSingleFileUpload,
  async (req, res) => {
    try {
      if (!req.file)
        return res.status(400).json({
          error: "No file received.",
        });
      await ensureClientFileFoldersSchema();
      const {
        clientId,
        clientName,
        category = "Autre",
        description = "",
        visibleToClient,
        folderId,
        fileName,
        file_name,
        displayName: bodyDisplayName,
      } = req.body;
      if (!clientId) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({
          error: "clientId required.",
        });
      }
      await ensureVisibleToClientColumn();
      const hasVisibility = await hasVisibleToClientColumn();
      const shareWithClient = hasVisibility ? parseVisibleToClient(visibleToClient) : false;
      const resolvedClientId = Number(clientId);
      if (!Number.isFinite(resolvedClientId) || resolvedClientId <= 0) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({
          error: "clientId invalide.",
        });
      }
      let resolvedFolderId = null;
      try {
        resolvedFolderId = await resolveFolderIdForClient(resolvedClientId, folderId);
      } catch (folderErr) {
        fs.unlinkSync(req.file.path);
        return res.status(folderErr.status || 400).json({ error: folderErr.message });
      }
      const ext = path.extname(resolveUploadOriginalName(req.file) || "").toLowerCase();
      const mimeType =
        req.file.mimetype && req.file.mimetype !== "application/octet-stream"
          ? req.file.mimetype
          : ext === ".zip"
            ? "application/zip"
            : HTML_EXTENSIONS.has(ext)
              ? "text/html"
              : JSON_EXTENSIONS.has(ext)
                ? "application/json"
                : req.file.mimetype || "application/octet-stream";
      const safeCategory = ALLOWED_CATEGORIES.has(category) ? category : "Autre";
      const hasFolders = await hasClientFileFoldersTable();
      const originalName = resolveUploadOriginalName(req.file);
      const displayName = sanitizeDisplayFileName(
        fileName || file_name || bodyDisplayName,
        originalName,
        { mimeType },
      );
      const columns = [
        "client_id",
        "client_name",
        "file_name",
        "file_path",
        "mime_type",
        "size_bytes",
        "category",
        "description",
        "uploaded_by",
      ];
      const values = [
        resolvedClientId,
        clientName || null,
        displayName,
        req.file.filename,
        mimeType,
        req.file.size,
        safeCategory,
        description,
        resolveFileUploadedBy(req.user),
      ];
      if (hasFolders) {
        columns.push("folder_id");
        values.push(resolvedFolderId);
      }
      if (hasVisibility) {
        columns.push("visible_to_client");
        values.push(shareWithClient);
      }
      const placeholders = values.map((_, index) => `$${index + 1}`);
      const returningVisibility = hasVisibility
        ? ", visible_to_client"
        : ", FALSE AS visible_to_client";
      const returningFolder = hasFolders ? ", folder_id" : ", NULL::uuid AS folder_id";
      const result = await pool.query(
        `INSERT INTO v_b_client_files (${columns.join(", ")})
       VALUES (${placeholders.join(", ")})
       RETURNING id, client_id, client_name, file_name, mime_type, size_bytes, category, description, created_at${returningFolder}${returningVisibility}`,
        values,
      );
      const row = healStoredFilename(result.rows[0]);
      if (shareWithClient) {
        notifyVaultDocumentShared({
          clientId: Number(clientId),
          file: row,
        }).catch((err) =>
          console.warn("[POST /client-files] notifyVaultDocumentShared:", err?.message || err),
        );
      }
      res.status(201).json(row);
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      console.error("[POST /client-files]", err.message);
      res.status(500).json({
        error: err.message || "Error during upload.",
      });
    }
  },
);
router.get(
  "/:id/download",
  verifyJWT,
  requireAnyPermission("documents.view", "clients_detail.vault"),
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT file_path, file_name, mime_type FROM v_b_client_files WHERE id = $1 AND is_deleted = FALSE`,
        [req.params.id],
      );
      if (!result.rows.length)
        return res.status(404).json({
          error: "File not found.",
        });
      const { file_path, file_name, mime_type } = result.rows[0];
      const fullPath = path.join(UPLOADS_DIR, file_path);
      if (!fs.existsSync(fullPath))
        return res.status(404).json({
          error: "File missing on disk.",
        });
      const safeName = ensureFileNameExtension(repairStoredFilename(file_name), {
        mimeType: mime_type,
      });
      res.setHeader("Content-Type", mime_type || "application/octet-stream");
      res.setHeader("Content-Disposition", buildContentDisposition("attachment", safeName));
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      console.error("[GET /client-files/:id/download]", err.message);
      res.status(500).json({
        error: "Error during download.",
      });
    }
  },
);
router.get(
  ["/:id/preview", "/:id/preview/:name"],
  verifyJWT,
  requireAnyPermission("documents.view", "clients_detail.vault"),
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT file_path, file_name, mime_type FROM v_b_client_files WHERE id = $1 AND is_deleted = FALSE`,
        [req.params.id],
      );
      if (!result.rows.length)
        return res.status(404).json({
          error: "File not found.",
        });
      const { file_path, file_name, mime_type } = result.rows[0];
      const fullPath = path.join(UPLOADS_DIR, file_path);
      if (!fs.existsSync(fullPath))
        return res.status(404).json({
          error: "File missing on disk.",
        });
      const safeName = ensureFileNameExtension(repairStoredFilename(file_name), {
        mimeType: mime_type,
      });
      res.setHeader("Content-Type", mime_type || "application/octet-stream");
      res.setHeader("Content-Disposition", buildContentDisposition("inline", safeName));
      allowAssetEmbedding(res);
      if (req.method === "HEAD") return res.end();
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      console.error("[GET /client-files/:id/preview]", err.message);
      res.status(500).json({
        error: "Error during preview.",
      });
    }
  },
);
router.patch(
  "/:id",
  verifyJWT,
  requireAnyPermission("documents.edit", "clients_detail.vault"),
  async (req, res) => {
    try {
      const role = String(req.user?.role || "").toLowerCase();
      if (role === "client") {
        return res.status(403).json({
          error: "Access restricted to agents.",
        });
      }
      const hasDescription = req.body?.description !== undefined;
      const hasVisibility =
        req.body?.visibleToClient !== undefined || req.body?.visible_to_client !== undefined;
      const hasCategory = req.body?.category !== undefined;
      const hasFolderId = req.body?.folderId !== undefined || req.body?.folder_id !== undefined;
      const hasFileName =
        req.body?.fileName !== undefined ||
        req.body?.file_name !== undefined ||
        req.body?.name !== undefined;
      if (!hasDescription && !hasVisibility && !hasCategory && !hasFolderId && !hasFileName) {
        return res.status(400).json({
          error: "No data to update.",
        });
      }
      const sets = [];
      const values = [];
      if (hasFileName) {
        const current = await pool.query(
          `SELECT file_name, mime_type FROM v_b_client_files WHERE id = $1 AND is_deleted = FALSE`,
          [req.params.id],
        );
        if (!current.rows.length) {
          return res.status(404).json({
            error: "File not found.",
          });
        }
        const nextName = sanitizeDisplayFileName(
          req.body.fileName ?? req.body.file_name ?? req.body.name,
          current.rows[0].file_name,
          { mimeType: current.rows[0].mime_type },
        );
        if (!nextName) {
          return res.status(400).json({
            error: "Document name is required.",
          });
        }
        values.push(nextName);
        sets.push(`file_name = $${values.length}`);
      }
      if (hasCategory) {
        const category = String(req.body.category || "").trim();
        if (!ALLOWED_CATEGORIES.has(category)) {
          return res.status(400).json({
            error: "Invalid document category.",
          });
        }
        values.push(category);
        sets.push(`category = $${values.length}`);
      }
      if (hasDescription) {
        const description = String(req.body.description || "").trim();
        if (description.length > 2000) {
          return res.status(400).json({
            error: "Description too long (2000 characters max).",
          });
        }
        values.push(description);
        sets.push(`description = $${values.length}`);
      }
      if (hasVisibility) {
        await ensureVisibleToClientColumn();
        if (!(await hasVisibleToClientColumn())) {
          return res.status(503).json({
            error: "Portal visibility unavailable (migration in progress).",
          });
        }
        const visibleToClient = parseVisibleToClient(
          req.body.visibleToClient ?? req.body.visible_to_client,
        );
        values.push(visibleToClient);
        sets.push(`visible_to_client = $${values.length}`);
      }
      let previouslyVisible = null;
      if (hasVisibility) {
        const before = await pool.query(
          `SELECT visible_to_client FROM v_b_client_files WHERE id = $1 AND is_deleted = FALSE`,
          [req.params.id],
        );
        previouslyVisible = before.rows[0]?.visible_to_client === true;
      }
      if (hasFolderId) {
        await ensureClientFileFoldersSchema();
        const fileRow = await pool.query(
          `SELECT client_id FROM v_b_client_files WHERE id = $1 AND is_deleted = FALSE`,
          [req.params.id],
        );
        if (!fileRow.rows.length) {
          return res.status(404).json({ error: "File not found." });
        }
        const nextFolderId = await resolveFolderIdForClient(
          fileRow.rows[0].client_id,
          req.body.folderId ?? req.body.folder_id,
        );
        values.push(nextFolderId);
        sets.push(`folder_id = $${values.length}`);
      }
      values.push(req.params.id);
      const visibilitySelect = await resolveVisibilitySelect();
      const hasFolders = await hasClientFileFoldersTable();
      const folderSelect = hasFolders ? "folder_id" : "NULL::uuid AS folder_id";
      const result = await pool.query(
        `UPDATE v_b_client_files
       SET ${sets.join(", ")}, updated_at = NOW()
       WHERE id = $${values.length} AND is_deleted = FALSE
       RETURNING id, client_id, client_name, file_name, mime_type, size_bytes,
                 category, description, uploaded_by, created_at, ${folderSelect}, ${visibilitySelect}`,
        values,
      );
      if (!result.rows.length) {
        return res.status(404).json({
          error: "File not found.",
        });
      }
      const row = healStoredFilename(result.rows[0]);
      if (hasVisibility && row.visible_to_client === true && previouslyVisible === false) {
        notifyVaultDocumentShared({
          clientId: row.client_id,
          file: row,
        }).catch((err) =>
          console.warn("[PATCH /client-files] notifyVaultDocumentShared:", err?.message || err),
        );
      }
      res.json(row);
    } catch (err) {
      console.error("[PATCH /client-files/:id]", err.message);
      res.status(500).json({
        error: "Error updating document",
      });
    }
  },
);
router.delete(
  "/:id",
  verifyJWT,
  requireAnyPermission("documents.delete", "clients_detail.vault"),
  async (req, res) => {
    try {
      const result = await pool.query(
        `UPDATE v_b_client_files SET is_deleted = TRUE, updated_at = NOW()
       WHERE id = $1 AND is_deleted = FALSE RETURNING id`,
        [req.params.id],
      );
      if (!result.rows.length)
        return res.status(404).json({
          error: "File not found or already deleted.",
        });
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("[DELETE /client-files/:id]", err.message);
      res.status(500).json({
        error: "Error during deletion.",
      });
    }
  },
);
export default router;
