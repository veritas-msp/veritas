import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../../database/db.js";
import {
  ensureVisibleToClientColumn,
  hasVisibleToClientColumn,
  parseVisibleToClient,
} from "./clientFilesVisibility.js";
import { hasClientFileFoldersTable } from "../../services/schema/ensureClientFileFoldersSchema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CLIENT_FILES_DIR = path.join(__dirname, "..", "..", "uploads", "client-files");

export function safeReportFileStem(value, fallback) {
  const stem = String(value || "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return stem || fallback;
}

/**
 * Copy a generated PDF into the client's document vault (v_b_client_files).
 * Used by project report publishing.
 */
export async function publishPdfToClientFiles({
  sourcePath,
  clientId,
  clientName = null,
  fileName,
  description = "",
  category = "Rapport",
  visibleToClient = false,
  uploadedBy = null,
  folderId = null,
}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    const err = new Error("PDF report not found.");
    err.status = 404;
    throw err;
  }
  if (!fs.existsSync(CLIENT_FILES_DIR)) {
    fs.mkdirSync(CLIENT_FILES_DIR, { recursive: true });
  }
  await ensureVisibleToClientColumn();
  const hasVisibility = await hasVisibleToClientColumn();
  const shareWithClient = hasVisibility ? parseVisibleToClient(visibleToClient) : false;
  const storedName = `${Date.now()}_${fileName}`;
  const destPath = path.join(CLIENT_FILES_DIR, storedName);
  fs.copyFileSync(sourcePath, destPath);
  const stats = fs.statSync(destPath);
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
    Number(clientId),
    clientName || null,
    fileName,
    storedName,
    "application/pdf",
    stats.size,
    category,
    description,
    uploadedBy,
  ];
  if (hasVisibility) {
    columns.push("visible_to_client");
    values.push(shareWithClient);
  }
  if (folderId && (await hasClientFileFoldersTable())) {
    columns.push("folder_id");
    values.push(folderId);
  }
  const placeholders = values.map((_, index) => `$${index + 1}`);
  const returningVisibility = hasVisibility
    ? ", visible_to_client"
    : ", FALSE AS visible_to_client";
  try {
    const insertResult = await pool.query(
      `INSERT INTO v_b_client_files (${columns.join(", ")})
       VALUES (${placeholders.join(", ")})
       RETURNING id, client_id, client_name, file_name, mime_type, size_bytes, category, description, created_at${returningVisibility}`,
      values,
    );
    return { file: insertResult.rows[0], visibleToClient: shareWithClient };
  } catch (err) {
    fs.rmSync(destPath, { force: true });
    throw err;
  }
}
