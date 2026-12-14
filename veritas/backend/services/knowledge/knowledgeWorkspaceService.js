// Espace de travail de la base de connaissances (côté agents) : arborescence
// collections → documents imbriqués, accueil, favoris, vues, rétroliens, déplacements,
// recherche plein texte, instantanés de l'éditeur collaboratif et fils de discussion.

import { pool } from "../../database/db.js";
import { ensureKnowledgeArticlesSchema } from "../schema/ensureKnowledgeArticlesSchema.js";
import {
  createKnowledgeArticle,
  getKnowledgeArticle,
  htmlToPlain,
  insertArticleRevision,
} from "./knowledgeArticlesService.js";
import { isUuid } from "./knowledgeFoldersService.js";

/** A revision keeps absorbing the edits of the same author for this long. */
const REVISION_WINDOW_MINUTES = 10;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function userName(row, prefix) {
  return String(row[`${prefix}_name`] || "").trim() || null;
}

function mapTreeDoc(row) {
  return {
    id: row.id,
    title: row.title || "",
    icon: row.icon || null,
    folderId: row.folder_id || null,
    parentId: row.parent_id || null,
    status: row.status,
    sortOrder: Number(row.sort_order) || 0,
    isTemplate: row.is_template === true,
    updatedAt: row.updated_at,
  };
}

function mapListDoc(row) {
  return {
    ...mapTreeDoc(row),
    excerpt: String(row.content_plain || "").slice(0, 240),
    updatedByName: userName(row, "updated_by"),
    authorName: userName(row, "author"),
    folderName: row.folder_name || null,
    lastViewedAt: row.last_viewed_at || null,
    starredAt: row.starred_at || null,
  };
}

const visibleDocsSql = (includeDrafts, alias = "a") =>
  includeDrafts
    ? `${alias}.deleted_at IS NULL`
    : `${alias}.deleted_at IS NULL AND ${alias}.status = 'published' AND ${alias}.visible_to_agents = TRUE`;

const LIST_COLUMNS = `
  a.id, a.title, a.icon, a.folder_id, a.parent_id, a.status, a.sort_order, a.is_template,
  a.updated_at, a.content_plain,
  TRIM(COALESCE(editor.username, editor.email, '')) AS updated_by_name,
  TRIM(COALESCE(author.username, author.email, '')) AS author_name,
  f.name AS folder_name`;

const LIST_JOINS = `
  LEFT JOIN v_b_users editor ON editor.id = a.updated_by_user_id
  LEFT JOIN v_b_users author ON author.id = a.author_user_id
  LEFT JOIN v_b_knowledge_folders f ON f.id = a.folder_id`;

/** Collections (folders) and every visible document, flat: the client nests them. */
export async function getWorkspaceTree({ includeDrafts }) {
  await ensureKnowledgeArticlesSchema();
  const [folders, docs] = await Promise.all([
    pool.query(
      `SELECT id, parent_id, name, icon, color, description, sort_order,
              inherit_sharing, visible_to_agents, visible_to_all_clients, visible_to_all_contacts
         FROM v_b_knowledge_folders
        ORDER BY sort_order ASC, lower(name) ASC`,
    ),
    pool.query(
      `SELECT a.id, a.title, a.icon, a.folder_id, a.parent_id, a.status, a.sort_order,
              a.is_template, a.updated_at
         FROM v_b_knowledge_articles a
        WHERE ${visibleDocsSql(includeDrafts)}
        ORDER BY a.sort_order ASC, lower(a.title) ASC`,
    ),
  ]);
  return {
    collections: folders.rows.map((row) => ({
      id: row.id,
      parentId: row.parent_id || null,
      name: row.name || "",
      icon: row.icon || null,
      color: row.color || null,
      description: row.description || "",
      sortOrder: Number(row.sort_order) || 0,
      shared:
        row.visible_to_all_clients === true ||
        row.visible_to_all_contacts === true ||
        row.inherit_sharing === false,
    })),
    documents: docs.rows.map(mapTreeDoc),
  };
}

export async function getWorkspaceHome(userId, { includeDrafts }) {
  await ensureKnowledgeArticlesSchema();
  const visible = visibleDocsSql(includeDrafts);
  const [recentViewed, recentUpdated, starred, drafts, counts] = await Promise.all([
    pool.query(
      `SELECT ${LIST_COLUMNS}, v.last_viewed_at
         FROM v_b_knowledge_doc_views v
         JOIN v_b_knowledge_articles a ON a.id = v.article_id
         ${LIST_JOINS}
        WHERE v.user_id = $1 AND ${visible}
        ORDER BY v.last_viewed_at DESC
        LIMIT 12`,
      [userId],
    ),
    pool.query(
      `SELECT ${LIST_COLUMNS}
         FROM v_b_knowledge_articles a
         ${LIST_JOINS}
        WHERE ${visible} AND a.is_template = FALSE
        ORDER BY a.updated_at DESC
        LIMIT 20`,
    ),
    pool.query(
      `SELECT ${LIST_COLUMNS}, s.created_at AS starred_at
         FROM v_b_knowledge_doc_stars s
         JOIN v_b_knowledge_articles a ON a.id = s.article_id
         ${LIST_JOINS}
        WHERE s.user_id = $1 AND ${visible}
        ORDER BY s.created_at DESC`,
      [userId],
    ),
    includeDrafts
      ? pool.query(
          `SELECT ${LIST_COLUMNS}
             FROM v_b_knowledge_articles a
             ${LIST_JOINS}
            WHERE a.deleted_at IS NULL AND a.status = 'draft' AND a.is_template = FALSE
              AND (a.author_user_id = $1 OR a.updated_by_user_id = $1)
            ORDER BY a.updated_at DESC
            LIMIT 30`,
          [userId],
        )
      : Promise.resolve({ rows: [] }),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE a.status = 'published')::int AS published,
              COUNT(*) FILTER (WHERE a.status = 'draft')::int AS drafts,
              COUNT(*) FILTER (WHERE a.updated_at > NOW() - INTERVAL '7 days')::int AS updated_week
         FROM v_b_knowledge_articles a
        WHERE ${visible} AND a.is_template = FALSE`,
    ),
  ]);
  return {
    recentViewed: recentViewed.rows.map(mapListDoc),
    recentUpdated: recentUpdated.rows.map(mapListDoc),
    starred: starred.rows.map(mapListDoc),
    drafts: drafts.rows.map(mapListDoc),
    stats: counts.rows[0] || { published: 0, drafts: 0, updated_week: 0 },
  };
}

export async function recordDocumentView(articleId, userId) {
  if (!userId) return;
  await pool.query(
    `INSERT INTO v_b_knowledge_doc_views (article_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (article_id, user_id)
     DO UPDATE SET last_viewed_at = NOW(),
                   view_count = v_b_knowledge_doc_views.view_count + 1`,
    [articleId, userId],
  );
  await pool.query(`UPDATE v_b_knowledge_articles SET view_count = view_count + 1 WHERE id = $1`, [
    articleId,
  ]);
}

export async function setDocumentStar(articleId, userId, starred) {
  if (starred) {
    await pool.query(
      `INSERT INTO v_b_knowledge_doc_stars (article_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [articleId, userId],
    );
  } else {
    await pool.query(`DELETE FROM v_b_knowledge_doc_stars WHERE article_id = $1 AND user_id = $2`, [
      articleId,
      userId,
    ]);
  }
  return starred;
}

/** Side information of a document: star, readers, backlinks, children, breadcrumb. */
export async function getDocumentMeta(articleId, userId, { includeDrafts }) {
  await ensureKnowledgeArticlesSchema();
  const visible = visibleDocsSql(includeDrafts);
  const [star, viewers, backlinks, children, chain] = await Promise.all([
    pool.query(`SELECT 1 FROM v_b_knowledge_doc_stars WHERE article_id = $1 AND user_id = $2`, [
      articleId,
      userId,
    ]),
    pool.query(
      `SELECT v.user_id, v.last_viewed_at, v.view_count,
              TRIM(COALESCE(u.username, u.email, '')) AS name, NULL AS avatar
         FROM v_b_knowledge_doc_views v
         JOIN v_b_users u ON u.id = v.user_id
        WHERE v.article_id = $1
        ORDER BY v.last_viewed_at DESC
        LIMIT 30`,
      [articleId],
    ),
    pool.query(
      `SELECT a.id, a.title, a.icon, a.status
         FROM v_b_knowledge_articles a
        WHERE ${visible} AND a.id <> $1
          AND (a.content_html LIKE '%' || $2 || '%' OR a.content_markdown LIKE '%' || $2 || '%')
        ORDER BY a.updated_at DESC
        LIMIT 30`,
      [articleId, `/knowledge-base/${articleId}`],
    ),
    pool.query(
      `SELECT a.id, a.title, a.icon, a.status, a.updated_at, a.folder_id, a.parent_id,
              a.sort_order, a.is_template
         FROM v_b_knowledge_articles a
        WHERE ${visible} AND a.parent_id = $1
        ORDER BY a.sort_order, lower(a.title)`,
      [articleId],
    ),
    pool.query(
      `WITH RECURSIVE chain AS (
         SELECT id, parent_id, title, icon, 0 AS depth FROM v_b_knowledge_articles WHERE id = $1
         UNION ALL
         SELECT p.id, p.parent_id, p.title, p.icon, chain.depth + 1
           FROM v_b_knowledge_articles p
           JOIN chain ON chain.parent_id = p.id
          WHERE chain.depth < 24 AND p.deleted_at IS NULL
       )
       SELECT id, title, icon FROM chain WHERE id <> $1 ORDER BY depth DESC`,
      [articleId],
    ),
  ]);
  return {
    starred: star.rowCount > 0,
    viewers: viewers.rows.map((row) => ({
      userId: row.user_id,
      name: String(row.name || "").trim() || "—",
      avatar: row.avatar || null,
      lastViewedAt: row.last_viewed_at,
      viewCount: Number(row.view_count) || 0,
    })),
    backlinks: backlinks.rows.map((row) => ({
      id: row.id,
      title: row.title || "",
      icon: row.icon || null,
      status: row.status,
    })),
    children: children.rows.map(mapTreeDoc),
    parents: chain.rows.map((row) => ({ id: row.id, title: row.title || "", icon: row.icon })),
  };
}

async function descendantIds(client, articleId) {
  const { rows } = await client.query(
    `WITH RECURSIVE tree AS (
       SELECT id, 0 AS depth FROM v_b_knowledge_articles WHERE parent_id = $1
       UNION ALL
       SELECT a.id, tree.depth + 1
         FROM v_b_knowledge_articles a
         JOIN tree ON a.parent_id = tree.id
        WHERE tree.depth < 48
     )
     SELECT id FROM tree`,
    [articleId],
  );
  return rows.map((row) => row.id);
}

/** Creates a document in a collection, optionally under another document. */
export async function createWorkspaceDocument({
  title,
  folderId,
  parentId,
  userId,
  contentJson,
  contentHtml,
  contentMarkdown,
  icon,
  isTemplate,
}) {
  let folder = isUuid(folderId) ? folderId : null;
  let parent = null;
  if (isUuid(parentId)) {
    const { rows } = await pool.query(
      `SELECT id, folder_id FROM v_b_knowledge_articles WHERE id = $1 AND deleted_at IS NULL`,
      [parentId],
    );
    if (!rows[0]) throw httpError(404, "Parent document not found.");
    parent = rows[0].id;
    folder = rows[0].folder_id || null;
  }
  const article = await createKnowledgeArticle({
    title,
    folderId: folder,
    authorUserId: userId,
    contentJson,
    contentHtml,
  });
  const { rows: sortRows } = await pool.query(
    `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next
       FROM v_b_knowledge_articles
      WHERE folder_id IS NOT DISTINCT FROM $1 AND parent_id IS NOT DISTINCT FROM $2 AND id <> $3`,
    [folder, parent, article.id],
  );
  await pool.query(
    `UPDATE v_b_knowledge_articles
        SET parent_id = $2,
            sort_order = $3,
            content_markdown = $4,
            icon = COALESCE($5, icon),
            is_template = $6
      WHERE id = $1`,
    [
      article.id,
      parent,
      Number(sortRows[0]?.next) || 0,
      contentMarkdown != null ? String(contentMarkdown) : null,
      icon ? String(icon).slice(0, 64) : null,
      isTemplate === true,
    ],
  );
  return getKnowledgeArticle(article.id);
}

/**
 * Moves a document (and its sub-documents) to a collection and/or under another document,
 * at a given position among its new siblings.
 */
export async function moveWorkspaceDocument(articleId, { folderId, parentId, index }) {
  await ensureKnowledgeArticlesSchema();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT id, folder_id, parent_id FROM v_b_knowledge_articles WHERE id = $1 FOR UPDATE`,
      [articleId],
    );
    if (!rows[0]) throw httpError(404, "Document not found.");
    let folder = isUuid(folderId) ? folderId : null;
    let parent = isUuid(parentId) ? parentId : null;
    if (parent) {
      if (parent === articleId) throw httpError(400, "A document cannot contain itself.");
      const descendants = await descendantIds(client, articleId);
      if (descendants.includes(parent)) {
        throw httpError(400, "A document cannot be moved under one of its sub-documents.");
      }
      const { rows: parentRows } = await client.query(
        `SELECT folder_id FROM v_b_knowledge_articles WHERE id = $1 AND deleted_at IS NULL`,
        [parent],
      );
      if (!parentRows[0]) throw httpError(404, "Parent document not found.");
      folder = parentRows[0].folder_id || null;
    }
    if (folder) {
      const { rowCount } = await client.query(`SELECT 1 FROM v_b_knowledge_folders WHERE id = $1`, [
        folder,
      ]);
      if (!rowCount) throw httpError(404, "Collection not found.");
    }
    const { rows: siblings } = await client.query(
      `SELECT id FROM v_b_knowledge_articles
        WHERE deleted_at IS NULL AND id <> $3
          AND folder_id IS NOT DISTINCT FROM $1 AND parent_id IS NOT DISTINCT FROM $2
        ORDER BY sort_order, lower(title)`,
      [folder, parent, articleId],
    );
    const ordered = siblings.map((row) => row.id);
    const position = Number.isInteger(index)
      ? Math.max(0, Math.min(index, ordered.length))
      : ordered.length;
    ordered.splice(position, 0, articleId);
    for (let i = 0; i < ordered.length; i += 1) {
      await client.query(`UPDATE v_b_knowledge_articles SET sort_order = $2 WHERE id = $1`, [
        ordered[i],
        i,
      ]);
    }
    await client.query(
      `UPDATE v_b_knowledge_articles
          SET folder_id = $2, parent_id = $3, updated_at = NOW()
        WHERE id = $1`,
      [articleId, folder, parent],
    );
    // Les sous-documents suivent leur parent dans la nouvelle collection.
    const descendants = await descendantIds(client, articleId);
    if (descendants.length) {
      await client.query(
        `UPDATE v_b_knowledge_articles SET folder_id = $2 WHERE id = ANY($1::uuid[])`,
        [descendants, folder],
      );
    }
    await client.query("COMMIT");
    return { id: articleId, folderId: folder, parentId: parent, index: position };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Sends a document and all of its sub-documents to the trash. */
export async function trashWorkspaceDocument(articleId, userId) {
  const client = await pool.connect();
  try {
    const ids = [articleId, ...(await descendantIds(client, articleId))];
    const { rowCount } = await client.query(
      `UPDATE v_b_knowledge_articles
          SET deleted_at = NOW(), deleted_by_user_id = $2, updated_at = NOW()
        WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [ids, userId || null],
    );
    return { trashed: rowCount, ids };
  } finally {
    client.release();
  }
}

/**
 * Takes a document out of the trash with its sub-documents. If its parent is still in the
 * trash, it comes back at the root of its collection.
 */
export async function restoreWorkspaceDocument(articleId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const ids = [articleId, ...(await descendantIds(client, articleId))];
    const { rowCount } = await client.query(
      `UPDATE v_b_knowledge_articles
          SET deleted_at = NULL, deleted_by_user_id = NULL, updated_at = NOW()
        WHERE id = ANY($1::uuid[]) AND deleted_at IS NOT NULL`,
      [ids],
    );
    await client.query(
      `UPDATE v_b_knowledge_articles a
          SET parent_id = NULL
        WHERE a.id = $1
          AND a.parent_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM v_b_knowledge_articles p
             WHERE p.id = a.parent_id AND p.deleted_at IS NOT NULL
          )`,
      [articleId],
    );
    await client.query("COMMIT");
    return { restored: rowCount };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function listTrashedDocuments() {
  await ensureKnowledgeArticlesSchema();
  const { rows } = await pool.query(
    `SELECT ${LIST_COLUMNS}, a.deleted_at,
            TRIM(COALESCE(d.username, d.email, '')) AS deleted_by_name
       FROM v_b_knowledge_articles a
       ${LIST_JOINS}
       LEFT JOIN v_b_users d ON d.id = a.deleted_by_user_id
      WHERE a.deleted_at IS NOT NULL
      ORDER BY a.deleted_at DESC
      LIMIT 500`,
  );
  return rows.map((row) => ({
    ...mapListDoc(row),
    deletedAt: row.deleted_at,
    deletedByName: String(row.deleted_by_name || "").trim() || null,
  }));
}

export async function updateDocumentSettings(articleId, { isTemplate, fullWidth, icon }) {
  const sets = [];
  const values = [articleId];
  const add = (column, value) => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  if (typeof isTemplate === "boolean") add("is_template", isTemplate);
  if (typeof fullWidth === "boolean") add("full_width", fullWidth);
  if (icon !== undefined) add("icon", icon ? String(icon).slice(0, 64) : null);
  if (!sets.length) return getKnowledgeArticle(articleId);
  const { rowCount } = await pool.query(
    `UPDATE v_b_knowledge_articles SET ${sets.join(", ")}, updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL`,
    values,
  );
  if (!rowCount) throw httpError(404, "Document not found.");
  return getKnowledgeArticle(articleId);
}

export async function duplicateWorkspaceDocument(articleId, userId) {
  const source = await getKnowledgeArticle(articleId);
  if (!source || source.isTrashed) throw httpError(404, "Document not found.");
  const copy = await createWorkspaceDocument({
    title: `${source.title || ""} (copie)`.trim(),
    folderId: source.folderId,
    parentId: source.parentId,
    userId,
    contentJson: source.contentJson,
    contentHtml: source.contentHtml,
    contentMarkdown: source.contentMarkdown,
    icon: source.icon,
  });
  return copy;
}

/**
 * Stores what the collaborative editor currently shows (title, JSON, HTML, Markdown).
 * Successive saves of one author within a few minutes update the same revision, so the
 * history keeps one entry per editing session rather than one per keystroke.
 */
export async function saveDocumentSnapshot(
  articleId,
  { title, contentJson, contentHtml, contentMarkdown, fullWidth, editorUserId },
) {
  await ensureKnowledgeArticlesSchema();
  const existing = await getKnowledgeArticle(articleId);
  if (!existing || existing.isTrashed) throw httpError(404, "Document not found.");
  const nextTitle =
    title != null ? String(title).trim().slice(0, 255) || "Sans titre" : existing.title;
  const html = contentHtml != null ? String(contentHtml) : existing.contentHtml;
  const json = contentJson && typeof contentJson === "object" ? contentJson : existing.contentJson;
  const markdown = contentMarkdown != null ? String(contentMarkdown) : existing.contentMarkdown;
  const width = fullWidth != null ? Boolean(fullWidth) : existing.fullWidth;
  const changed =
    nextTitle !== existing.title ||
    html !== existing.contentHtml ||
    markdown !== existing.contentMarkdown ||
    width !== existing.fullWidth;
  if (!changed) return { article: existing, changed: false };
  await pool.query(
    `UPDATE v_b_knowledge_articles
        SET title = $2,
            content_json = $3::jsonb,
            content_html = $4,
            content_plain = $5,
            content_markdown = $6,
            full_width = $7,
            updated_by_user_id = COALESCE($8, updated_by_user_id),
            updated_at = NOW()
      WHERE id = $1`,
    [
      articleId,
      nextTitle,
      JSON.stringify(json),
      html,
      htmlToPlain(html),
      markdown,
      width,
      editorUserId || null,
    ],
  );
  const article = await getKnowledgeArticle(articleId);
  if (nextTitle !== existing.title || html !== existing.contentHtml) {
    const { rows } = await pool.query(
      `SELECT id, editor_user_id, change_kind, created_at
         FROM v_b_knowledge_article_revisions
        WHERE article_id = $1
        ORDER BY revision DESC
        LIMIT 1`,
      [articleId],
    );
    const last = rows[0];
    const sameSession =
      last &&
      last.change_kind === "saved" &&
      String(last.editor_user_id || "") === String(editorUserId || "") &&
      Date.now() - new Date(last.created_at).getTime() < REVISION_WINDOW_MINUTES * 60_000;
    if (sameSession) {
      await pool.query(
        `UPDATE v_b_knowledge_article_revisions
            SET title = $2, content_json = $3::jsonb, content_html = $4, content_plain = $5,
                status = $6, folder_id = $7
          WHERE id = $1`,
        [
          last.id,
          article.title,
          JSON.stringify(article.contentJson),
          article.contentHtml,
          article.contentPlain,
          article.status,
          article.folderId,
        ],
      );
    } else {
      await insertArticleRevision(article, { editorUserId, changeKind: "saved" });
    }
  }
  return { article, changed: true };
}

function snippetAround(text, query, radius = 90) {
  const source = String(text || "").replace(/\s+/g, " ");
  const lower = source.toLowerCase();
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  let at = -1;
  for (const term of terms) {
    at = lower.indexOf(term);
    if (at >= 0) break;
  }
  if (at < 0) return source.slice(0, radius * 2);
  const start = Math.max(0, at - radius);
  const end = Math.min(source.length, at + radius);
  return `${start > 0 ? "…" : ""}${source.slice(start, end)}${end < source.length ? "…" : ""}`;
}

/** Title and full-text search; every word must appear, title hits rank first. */
export async function searchWorkspace(query, { includeDrafts, folderId, limit = 40 }) {
  await ensureKnowledgeArticlesSchema();
  const q = String(query || "")
    .trim()
    .slice(0, 200);
  if (!q) return [];
  const terms = q.split(/\s+/).filter(Boolean).slice(0, 8);
  const values = [];
  const conditions = [visibleDocsSql(includeDrafts)];
  for (const term of terms) {
    values.push(`%${term.toLowerCase().replace(/[%_\\]/g, "\\$&")}%`);
    conditions.push(
      `(lower(a.title) LIKE $${values.length} OR lower(COALESCE(a.content_plain, '')) LIKE $${values.length})`,
    );
  }
  if (isUuid(folderId)) {
    values.push(folderId);
    conditions.push(`a.folder_id = $${values.length}`);
  }
  values.push(`%${q.toLowerCase().replace(/[%_\\]/g, "\\$&")}%`);
  const phrase = values.length;
  values.push(Math.min(100, Math.max(1, Number(limit) || 40)));
  const { rows } = await pool.query(
    `SELECT ${LIST_COLUMNS}
       FROM v_b_knowledge_articles a
       ${LIST_JOINS}
      WHERE ${conditions.join(" AND ")}
      ORDER BY (lower(a.title) LIKE $${phrase}) DESC, a.updated_at DESC
      LIMIT $${values.length}`,
    values,
  );
  return rows.map((row) => ({
    ...mapListDoc(row),
    snippet: snippetAround(row.content_plain, q),
  }));
}

/* ───────────── Discussions ───────────── */

function mapThreadRow(row) {
  return {
    id: row.id,
    articleId: row.article_id,
    parentId: row.parent_id || null,
    authorUserId: row.author_user_id || null,
    authorName: String(row.author_name || "").trim() || "—",
    authorAvatar: row.author_avatar || null,
    body: row.body || "",
    anchorText: row.anchor_text || null,
    resolvedAt: row.resolved_at || null,
    resolvedByName: String(row.resolved_by_name || "").trim() || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || null,
  };
}

const THREAD_SELECT = `
  SELECT t.*,
         TRIM(COALESCE(u.username, u.email, '')) AS author_name,
         NULL AS author_avatar,
         TRIM(COALESCE(r.username, r.email, '')) AS resolved_by_name
    FROM v_b_knowledge_doc_threads t
    LEFT JOIN v_b_users u ON u.id = t.author_user_id
    LEFT JOIN v_b_users r ON r.id = t.resolved_by_user_id`;

export async function listDocumentThreads(articleId) {
  await ensureKnowledgeArticlesSchema();
  const { rows } = await pool.query(
    `${THREAD_SELECT} WHERE t.article_id = $1 ORDER BY t.created_at ASC`,
    [articleId],
  );
  return rows.map(mapThreadRow);
}

export async function createDocumentThread(articleId, { id, parentId, body, anchorText, userId }) {
  const text = String(body || "").trim();
  if (!text) throw httpError(400, "Comment is empty.");
  let parent = null;
  if (isUuid(parentId)) {
    const { rows } = await pool.query(
      `SELECT id, parent_id FROM v_b_knowledge_doc_threads WHERE id = $1 AND article_id = $2`,
      [parentId, articleId],
    );
    if (!rows[0]) throw httpError(404, "Thread not found.");
    parent = rows[0].parent_id || rows[0].id;
  }
  const { rows } = await pool.query(
    `INSERT INTO v_b_knowledge_doc_threads (id, article_id, parent_id, author_user_id, body, anchor_text)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      isUuid(id) ? id : null,
      articleId,
      parent,
      userId || null,
      text.slice(0, 10000),
      parent
        ? null
        : String(anchorText || "")
            .trim()
            .slice(0, 500) || null,
    ],
  );
  const { rows: full } = await pool.query(`${THREAD_SELECT} WHERE t.id = $1`, [rows[0].id]);
  return mapThreadRow(full[0]);
}

async function loadThread(articleId, threadId) {
  const { rows } = await pool.query(`${THREAD_SELECT} WHERE t.id = $1 AND t.article_id = $2`, [
    threadId,
    articleId,
  ]);
  return rows[0] ? mapThreadRow(rows[0]) : null;
}

export async function updateDocumentThread(articleId, threadId, { body, userId, canModerate }) {
  const thread = await loadThread(articleId, threadId);
  if (!thread) throw httpError(404, "Comment not found.");
  if (thread.authorUserId !== userId && !canModerate) throw httpError(403, "Forbidden.");
  const text = String(body || "").trim();
  if (!text) throw httpError(400, "Comment is empty.");
  await pool.query(
    `UPDATE v_b_knowledge_doc_threads SET body = $2, updated_at = NOW() WHERE id = $1`,
    [threadId, text.slice(0, 10000)],
  );
  return loadThread(articleId, threadId);
}

export async function resolveDocumentThread(articleId, threadId, { resolved, userId }) {
  const thread = await loadThread(articleId, threadId);
  if (!thread) throw httpError(404, "Comment not found.");
  await pool.query(
    `UPDATE v_b_knowledge_doc_threads
        SET resolved_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
            resolved_by_user_id = CASE WHEN $2 THEN $3::uuid ELSE NULL END
      WHERE id = $1`,
    [thread.parentId || threadId, resolved === true, userId || null],
  );
  return loadThread(articleId, thread.parentId || threadId);
}

export async function deleteDocumentThread(articleId, threadId, { userId, canModerate }) {
  const thread = await loadThread(articleId, threadId);
  if (!thread) throw httpError(404, "Comment not found.");
  if (thread.authorUserId !== userId && !canModerate) throw httpError(403, "Forbidden.");
  await pool.query(`DELETE FROM v_b_knowledge_doc_threads WHERE id = $1`, [threadId]);
  return { id: threadId, parentId: thread.parentId };
}
