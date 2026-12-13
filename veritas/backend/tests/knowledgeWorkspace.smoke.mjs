// Essai de bout en bout du service « espace de travail » KB contre la base locale.
// Lancer depuis backend/ : node tests/knowledgeWorkspace.smoke.mjs
// Crée des documents de test préfixés « [smoke] » puis les supprime définitivement.
import assert from "node:assert/strict";
import * as Y from "yjs";
import { pool } from "../database/db.js";
import { ensureKnowledgeArticlesSchema } from "../services/schema/ensureKnowledgeArticlesSchema.js";
import {
  getKnowledgeArticle,
  listKnowledgeArticleRevisions,
  permanentlyDeleteKnowledgeArticle,
} from "../services/knowledge/knowledgeArticlesService.js";
import {
  createDocumentThread,
  createWorkspaceDocument,
  deleteDocumentThread,
  getDocumentMeta,
  getWorkspaceHome,
  getWorkspaceTree,
  listDocumentThreads,
  moveWorkspaceDocument,
  recordDocumentView,
  resolveDocumentThread,
  restoreWorkspaceDocument,
  saveDocumentSnapshot,
  searchWorkspace,
  setDocumentStar,
  trashWorkspaceDocument,
  duplicateWorkspaceDocument,
} from "../services/knowledge/knowledgeWorkspaceService.js";
import {
  applyCollabUpdate,
  flushCollabRooms,
  joinCollabRoom,
  resetCollabDoc,
} from "../services/knowledge/knowledgeCollabHub.js";

const created = [];
const step = (label) => console.log(`✓ ${label}`);

function fakeSse() {
  const listeners = {};
  const messages = [];
  return {
    req: { user: { id: null }, on: (ev, fn) => (listeners[ev] = fn) },
    res: {
      setHeader() {},
      flushHeaders() {},
      write(chunk) {
        const m = String(chunk).match(/^data: (.*)\n\n$/s);
        if (m) messages.push(JSON.parse(m[1]));
      },
      end() {},
    },
    messages,
    close: () => listeners.close?.(),
  };
}

try {
  await ensureKnowledgeArticlesSchema();
  const { rows: cols } = await pool.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_name = 'v_b_knowledge_articles' AND column_name IN ('parent_id','content_markdown','full_width','is_template')`,
  );
  assert.equal(cols.length, 4, "new article columns exist");
  step("migration appliquée");

  const { rows: users } = await pool.query(
    `SELECT id FROM v_b_users ORDER BY created_at NULLS LAST LIMIT 1`,
  );
  const userId = users[0]?.id;
  assert.ok(userId, "a user exists");

  const parent = await createWorkspaceDocument({ title: "[smoke] Parent", userId });
  created.push(parent.id);
  const child = await createWorkspaceDocument({
    title: "[smoke] Enfant",
    parentId: parent.id,
    userId,
  });
  created.push(child.id);
  assert.equal(child.parentId, parent.id);
  const sibling = await createWorkspaceDocument({ title: "[smoke] Voisin", userId });
  created.push(sibling.id);
  step("création de documents imbriqués");

  const tree = await getWorkspaceTree({ includeDrafts: true });
  assert.ok(tree.documents.some((d) => d.id === child.id && d.parentId === parent.id));
  step("arborescence");

  await assert.rejects(moveWorkspaceDocument(parent.id, { parentId: child.id }), /sub-documents/);
  await moveWorkspaceDocument(sibling.id, { parentId: parent.id, index: 0 });
  const meta = await getDocumentMeta(parent.id, userId, { includeDrafts: true });
  assert.deepEqual(
    meta.children.map((c) => c.id),
    [sibling.id, child.id],
  );
  step("déplacement + ordre + anti-cycle");

  const r1 = await saveDocumentSnapshot(child.id, {
    title: "[smoke] Enfant v2",
    contentJson: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Bonjour zygomorphe" }] }],
    },
    contentHtml: `<p>Bonjour zygomorphe <a href="/knowledge-base/${parent.id}">lien</a></p>`,
    contentMarkdown: "Bonjour zygomorphe",
    editorUserId: userId,
  });
  assert.equal(r1.changed, true);
  const revsBefore = (await listKnowledgeArticleRevisions(child.id)).length;
  await saveDocumentSnapshot(child.id, {
    contentHtml: `<p>Bonjour zygomorphe encore <a href="/knowledge-base/${parent.id}">lien</a></p>`,
    editorUserId: userId,
  });
  const revsAfter = (await listKnowledgeArticleRevisions(child.id)).length;
  assert.equal(revsAfter, revsBefore, "same-session saves update the same revision");
  step("instantané + révision regroupée");

  const results = await searchWorkspace("zygomorphe", { includeDrafts: true });
  assert.ok(results.some((r) => r.id === child.id && r.snippet.includes("zygomorphe")));
  const backlinks = (await getDocumentMeta(parent.id, userId, { includeDrafts: true })).backlinks;
  assert.ok(
    backlinks.some((b) => b.id === child.id),
    "backlink detected",
  );
  step("recherche + rétroliens");

  await recordDocumentView(child.id, userId);
  await setDocumentStar(child.id, userId, true);
  const home = await getWorkspaceHome(userId, { includeDrafts: true });
  assert.ok(home.starred.some((d) => d.id === child.id));
  assert.ok(home.recentViewed.some((d) => d.id === child.id));
  step("favoris + consultés");

  const thread = await createDocumentThread(child.id, {
    body: "Question ?",
    anchorText: "Bonjour",
    userId,
  });
  const reply = await createDocumentThread(child.id, {
    body: "Réponse",
    parentId: thread.id,
    userId,
  });
  assert.equal(reply.parentId, thread.id);
  const resolved = await resolveDocumentThread(child.id, reply.id, { resolved: true, userId });
  assert.ok(resolved.resolvedAt && resolved.id === thread.id);
  await deleteDocumentThread(child.id, reply.id, { userId, canModerate: false });
  assert.equal((await listDocumentThreads(child.id)).length, 1);
  step("discussions");

  const dup = await duplicateWorkspaceDocument(child.id, userId);
  created.push(dup.id);
  assert.equal(dup.parentId, parent.id);
  step("duplication");

  const trashed = await trashWorkspaceDocument(parent.id, userId);
  assert.equal(trashed.trashed, 4);
  await restoreWorkspaceDocument(child.id);
  assert.equal(
    (await getKnowledgeArticle(child.id)).parentId,
    null,
    "orphan goes to collection root",
  );
  await restoreWorkspaceDocument(parent.id);
  step("corbeille en cascade + restauration");

  // Collaboration : deux connexions, la première initialise, la seconde reçoit.
  const a = fakeSse();
  a.req.user.id = userId;
  await joinCollabRoom(sibling.id, a.req, a.res);
  const initA = a.messages.find((m) => m.type === "init");
  assert.equal(initA.needsSeed, true);
  const b = fakeSse();
  b.req.user.id = userId;
  await joinCollabRoom(sibling.id, b.req, b.res);
  const initB = b.messages.find((m) => m.type === "init");
  assert.equal(initB.needsSeed, false, "only one seeder");
  const doc = new Y.Doc();
  doc.getText("title").insert(0, "Titre collaboratif");
  const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
  await applyCollabUpdate(sibling.id, { connId: initA.connId, update }, userId);
  assert.ok(
    b.messages.some((m) => m.type === "update"),
    "update relayed",
  );
  assert.ok(!a.messages.some((m) => m.type === "update"), "not echoed to sender");
  a.close();
  b.close();
  await flushCollabRooms();
  const { rows: stored } = await pool.query(
    `SELECT state FROM v_b_knowledge_doc_collab WHERE article_id = $1`,
    [sibling.id],
  );
  const check = new Y.Doc();
  Y.applyUpdate(check, new Uint8Array(stored[0].state));
  assert.equal(check.getText("title").toString(), "Titre collaboratif");
  await resetCollabDoc(sibling.id);
  step("temps réel : init, relais, persistance, reset");

  console.log("\nTout est OK.");
} catch (err) {
  console.error("ÉCHEC :", err);
  process.exitCode = 1;
} finally {
  for (const id of created.reverse()) await permanentlyDeleteKnowledgeArticle(id).catch(() => {});
  await pool.end();
  setTimeout(() => process.exit(process.exitCode || 0), 200);
}
