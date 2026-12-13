import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { interpolate } from "../../i18n/translate";
import { sanitizeHtml } from "../../utils/sanitizeHtml";
import {
  fetchKnowledgeArticle,
  fetchKnowledgeArticleRevision,
  resolveKnowledgeHtml,
  resolveKnowledgeJson,
  restoreKnowledgeArticleRevision,
  toStoredKnowledgeHtml,
  toStoredKnowledgeJson,
} from "../../api/knowledge/knowledgeBase";
import {
  duplicateKbDocument,
  fetchKbDocMeta,
  fetchKbThreads,
  moveKbDocument,
  recordKbView,
  saveKbSnapshot,
  setKbStar,
  trashKbDocument,
  updateKbDocSettings,
} from "../../api/knowledge/knowledgeWorkspace";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import { KNOWLEDGE_ARTICLE_HTML_CONFIG } from "./knowledgeEditorNodes";
import KbEditor from "./KbEditor";
import { KbCollabProvider } from "./kbCollabProvider";
import {
  KbIconPicker,
  KbMenuItem,
  KbModal,
  KbMoveDialog,
  KbPopover,
  KbShareDialog,
} from "./KbDialogs";
import { KbAvatar, KbCommentsPanel, KbHistoryPanel, KbInfoPanel } from "./KbPanels";
import {
  KbIcon,
  displayTitle,
  docAncestry,
  downloadText,
  formatDateTime,
  formatRelative,
  isDefaultTitle,
  safeFileName,
  userColor,
} from "./kbUtils";
import UiKitSlidingIndicator from "../UiKit/components/UiKitSlidingIndicator";
import styles from "./kb.module.css";

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };
const SAVE_DELAY_MS = 1200;

function applyTextDiff(ytext, next) {
  const prev = ytext.toString();
  if (prev === next) return;
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < prev.length - start &&
    end < next.length - start &&
    prev[prev.length - 1 - end] === next[next.length - 1 - end]
  )
    end += 1;
  ytext.doc.transact(() => {
    if (prev.length - start - end > 0) ytext.delete(start, prev.length - start - end);
    const insert = next.slice(start, next.length - end);
    if (insert) ytext.insert(start, insert);
  });
}

function collectHeadings(editor) {
  const out = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.textContent.trim()) {
      out.push({ level: node.attrs.level, text: node.textContent.trim(), pos });
    }
    return node.type.name !== "heading";
  });
  return out;
}

export default function KbDocument({
  articleId,
  tree,
  copy,
  shareCopy,
  locale,
  user,
  perms,
  emojis,
  emojiMap,
  searchDocs,
  onOpenDoc,
  onOpenCollection,
  onCreateDoc,
  onTreeChanged,
  onDocPatched,
  onGone,
}) {
  const [article, setArticle] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [meta, setMeta] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [collab, setCollab] = useState(null);
  const [editor, setEditor] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [saveState, setSaveState] = useState("idle");
  const [title, setTitle] = useState("");
  const [presence, setPresence] = useState([]);
  const [panel, setPanel] = useState(() => localStorage.getItem("kb.panel") || null);
  const [threads, setThreads] = useState([]);
  const [draft, setDraft] = useState(null);
  const [focusThreadId, setFocusThreadId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [headings, setHeadings] = useState([]);
  const [plainText, setPlainText] = useState("");
  const [trashed, setTrashed] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [iconAnchor, setIconAnchor] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [markdown, setMarkdown] = useState("");
  const [historyKey, setHistoryKey] = useState(0);

  const canEdit = perms.canEdit && !trashed;
  const articleRef = useRef(null);
  articleRef.current = article;
  const editorRef = useRef(null);
  editorRef.current = editor;
  const seedPending = useRef(false);
  const saveTimer = useRef(null);
  const dirty = useRef(false);
  const titleRef = useRef(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const me = useMemo(() => {
    const name = user?.username || user?.email || "Agent";
    return { id: user?.id, name, color: userColor(user?.id || name), avatar: null };
  }, [user]);

  useEffect(() => {
    if (panel) localStorage.setItem("kb.panel", panel);
    else localStorage.removeItem("kb.panel");
  }, [panel]);

  /* ─── Chargement ─── */

  const loadArticle = useCallback(async () => {
    try {
      const next = await fetchKnowledgeArticle(articleId);
      setArticle(next);
      setTrashed(Boolean(next.isTrashed));
      setLoadError(null);
      return next;
    } catch (err) {
      setLoadError(err.message || "error");
      return null;
    }
  }, [articleId]);

  const loadMeta = useCallback(() => {
    fetchKbDocMeta(articleId)
      .then(setMeta)
      .catch(() => {});
  }, [articleId]);

  const loadThreads = useCallback(() => {
    fetchKbThreads(articleId)
      .then(setThreads)
      .catch(() => {});
  }, [articleId]);

  useEffect(() => {
    setArticle(null);
    setMeta(null);
    setPreview(null);
    setDraft(null);
    setFocusThreadId(null);
    setThreads([]);
    setLoadError(null);
    loadArticle();
    loadMeta();
    loadThreads();
    recordKbView(articleId);
  }, [articleId, loadArticle, loadMeta, loadThreads]);

  /* ─── Sauvegarde de l'instantané (titre + contenu) ─── */

  const saveNow = useCallback(async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const ed = editorRef.current;
    if (!dirty.current || !ed || !collab || !perms.canEdit) return;
    dirty.current = false;
    setSaveState("saving");
    try {
      // L'identifiant vient de la session collaborative : jamais celui d'un autre document.
      const payload = {
        title: collab.ydoc.getText("title").toString(),
        contentJson: toStoredKnowledgeJson(ed.getJSON()),
        contentHtml: toStoredKnowledgeHtml(ed.getHTML()),
        contentMarkdown: ed.storage.markdown?.getMarkdown?.() || "",
      };
      const result = await saveKbSnapshot(collab.provider.docId, payload);
      setSaveState("saved");
      setArticle((prev) =>
        prev
          ? {
              ...prev,
              updatedAt: result.updatedAt,
              updatedByName: result.updatedByName,
              title: result.title,
            }
          : prev,
      );
    } catch {
      dirty.current = true;
      setSaveState("error");
      if (mounted.current) saveTimer.current = setTimeout(() => saveNow(), 5000);
    }
  }, [collab, perms.canEdit]);

  const scheduleSave = useCallback(() => {
    if (!perms.canEdit) return;
    dirty.current = true;
    setSaveState("pending");
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveNow(), SAVE_DELAY_MS);
  }, [perms.canEdit, saveNow]);

  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  useEffect(
    () => () => {
      if (dirty.current) saveRef.current();
    },
    [articleId],
  );

  /* ─── Session collaborative ─── */

  const seed = useCallback(() => {
    const ed = editorRef.current;
    const art = articleRef.current;
    if (!seedPending.current || !ed || !art || !collab) return;
    seedPending.current = false;
    const ytitle = collab.ydoc.getText("title");
    if (ytitle.length === 0 && !isDefaultTitle(art.title)) ytitle.insert(0, art.title || "");
    ed.commands.setContent(resolveKnowledgeJson(art.contentJson || EMPTY_DOC), false);
  }, [collab]);

  const articleLoadedId = article?.id || null;
  useEffect(() => {
    if (!articleLoadedId) return undefined;
    const ydoc = new Y.Doc();
    const ytitle = ydoc.getText("title");
    const handlers = {};
    const provider = new KbCollabProvider({
      docId: articleLoadedId,
      ydoc,
      canEdit: perms.canEdit,
      onStatus: (s) => handlers.status?.(s),
      onInit: (p) => handlers.init?.(p),
      onSeed: () => handlers.seed?.(),
      onMeta: (m) => handlers.meta?.(m),
      onReset: () => handlers.reset?.(),
    });
    const syncTitle = () => setTitle(ytitle.toString());
    ytitle.observe(syncTitle);
    syncTitle();
    setCollab({ ydoc, provider, handlers });
    return () => {
      ytitle.unobserve(syncTitle);
      provider.destroy();
      ydoc.destroy();
      setCollab(null);
      setEditor(null);
    };
  }, [articleLoadedId, resetKey, perms.canEdit]);

  // Les gestionnaires changent à chaque rendu : on les rebranche sans recréer la session.
  if (collab) {
    collab.handlers.status = setStatus;
    collab.handlers.init = ({ needsSeed }) => {
      if (needsSeed) {
        seedPending.current = true;
        seed();
      }
    };
    collab.handlers.seed = () => {
      seedPending.current = true;
      seed();
    };
    collab.handlers.reset = () => {
      toast.info(copy.resetNotice);
      loadArticle().then(() => setResetKey((k) => k + 1));
      setHistoryKey((k) => k + 1);
    };
    collab.handlers.meta = (m) => {
      if (m.threads) loadThreads();
      if (m.article) {
        loadArticle();
        loadMeta();
      }
      if (m.trashed) {
        setTrashed(true);
        toast.info(copy.trashedNotice);
      }
      if (m.moved) onTreeChanged?.();
      if (m.savedAt) {
        setArticle((prev) =>
          prev ? { ...prev, updatedAt: m.savedAt, updatedByName: m.updatedByName } : prev,
        );
        if (m.title != null) onDocPatched?.(articleId, { title: m.title });
        setHistoryKey((k) => k + 1);
      }
    };
  }

  useEffect(() => {
    if (editor && seedPending.current) seed();
  }, [editor, seed]);

  // Présence : qui est sur le document, d'après l'awareness Yjs.
  useEffect(() => {
    if (!collab) return undefined;
    const { awareness } = collab.provider;
    const update = () => {
      const seen = new Map();
      awareness.getStates().forEach((state, clientId) => {
        const u = state?.user;
        if (!u?.name) return;
        const key = u.id || u.name;
        if (!seen.has(key)) seen.set(key, { ...u, self: clientId === collab.ydoc.clientID });
      });
      setPresence([...seen.values()].sort((a, b) => Number(b.self) - Number(a.self)));
    };
    awareness.on("change", update);
    update();
    return () => awareness.off("change", update);
  }, [collab]);

  const cursorUser = useMemo(
    () => ({ id: me.id, name: me.name, color: me.color, avatar: me.avatar }),
    [me],
  );

  /* ─── Titre ─── */

  const onTitleInput = (event) => {
    if (!collab || !canEdit) return;
    const next = event.target.value.replace(/\n/g, " ");
    applyTextDiff(collab.ydoc.getText("title"), next);
    onDocPatched?.(articleId, { title: next });
    scheduleSave();
  };

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  /* ─── Éditeur ─── */

  const refreshOutline = useRef(null);
  const onAnyChange = useCallback((ed) => {
    clearTimeout(refreshOutline.current);
    refreshOutline.current = setTimeout(() => {
      setHeadings(collectHeadings(ed));
      setPlainText(ed.getText());
    }, 300);
  }, []);

  const onReady = useCallback((ed) => {
    setEditor(ed);
    setHeadings(collectHeadings(ed));
    setPlainText(ed.getText());
  }, []);

  const onCreateLinkedDoc = useCallback(
    (docTitle) => onCreateDoc?.({ title: docTitle, parentId: articleId, open: false }),
    [onCreateDoc, articleId],
  );

  const onCommentClick = useCallback((threadId) => {
    setPanel("comments");
    setFocusThreadId(threadId);
  }, []);

  const onCreateComment = useCallback((threadId, anchorText) => {
    setPanel("comments");
    setDraft({ threadId, anchorText });
    setFocusThreadId(threadId);
  }, []);

  /* ─── Actions ─── */

  const toggleStar = async () => {
    try {
      const starred = await setKbStar(articleId, !meta?.starred);
      setMeta((prev) => ({ ...(prev || {}), starred }));
      onTreeChanged?.({ home: true });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const patchSettings = async (payload) => {
    try {
      const next = await updateKbDocSettings(articleId, payload);
      setArticle(next);
      onDocPatched?.(articleId, { icon: next.icon, isTemplate: next.isTemplate });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const duplicate = async () => {
    setMenuAnchor(null);
    await saveNow();
    try {
      const copyDoc = await duplicateKbDocument(articleId);
      onTreeChanged?.();
      onOpenDoc(copyDoc.id, copyDoc.title);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const move = async (target) => {
    setDialog(null);
    try {
      await moveKbDocument(articleId, target);
      toast.success(copy.moved);
      onTreeChanged?.();
      loadMeta();
    } catch (err) {
      toast.error(err.message || copy.moveFailed);
    }
  };

  const trash = async () => {
    setDialog(null);
    await saveNow();
    try {
      await trashKbDocument(articleId);
      toast.success(copy.movedToTrash);
      onTreeChanged?.();
      onGone?.(articleRef.current);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const openMarkdown = () => {
    setMenuAnchor(null);
    setMarkdown(editor?.storage.markdown?.getMarkdown?.() || "");
    setDialog("markdown");
  };

  const applyMarkdown = () => {
    if (!editor || !canEdit) return;
    editor.commands.setContent(markdown, true);
    setDialog(null);
    toast.success(copy.markdownApplied);
  };

  const fullTitle = displayTitle(title || article?.title, copy);

  // Onglet de l'application : suit le titre (y compris celui tapé par un autre agent).
  useEffect(() => {
    if (!article) return undefined;
    const timer = setTimeout(() => {
      window.updateTabTitle?.(
        "KnowledgeBaseArticle",
        { articleId, mode: "read", title: fullTitle },
        fullTitle,
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [article, articleId, fullTitle]);

  const exportMarkdown = () => {
    setMenuAnchor(null);
    const md = editor?.storage.markdown?.getMarkdown?.() || "";
    downloadText(`${safeFileName(fullTitle)}.md`, `# ${fullTitle}\n\n${md}\n`);
  };

  const exportHtml = () => {
    setMenuAnchor(null);
    const body = editor?.getHTML() || "";
    downloadText(
      `${safeFileName(fullTitle)}.html`,
      `<!doctype html><html><head><meta charset="utf-8"><title>${fullTitle}</title></head><body><h1>${fullTitle}</h1>${body}</body></html>`,
      "text/html",
    );
  };

  const print = () => {
    setMenuAnchor(null);
    window.print();
  };

  const openPreview = async (rev) => {
    if (!rev) {
      setPreview(null);
      return;
    }
    try {
      const full = await fetchKnowledgeArticleRevision(articleId, rev.id);
      setPreview({ ...rev, ...full });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const restorePreview = async () => {
    if (!preview) return;
    setDialog(null);
    try {
      dirty.current = false;
      await restoreKnowledgeArticleRevision(articleId, preview.id);
      setPreview(null);
      toast.success(copy.revisionRestored);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const scrollToHeading = (pos) => {
    if (!editor) return;
    try {
      const dom = editor.view.nodeDOM(pos);
      (dom instanceof HTMLElement ? dom : dom?.parentElement)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    } catch {
      /* ignore */
    }
  };

  /* ─── Rendu ─── */

  if (loadError) {
    return (
      <div className={styles.centerState}>
        <Icon icon="mdi:file-question-outline" width={48} />
        <p>{copy.docNotFound}</p>
      </div>
    );
  }
  if (!article) {
    return (
      <div className={styles.docSkeleton}>
        <div />
        <div />
        <div />
      </div>
    );
  }

  const ancestry = docAncestry(articleId, tree);
  const parents = ancestry.documents.length ? ancestry.documents : meta?.parents || [];
  const isDraft = article.status !== "published";
  const fullWidth = article.fullWidth === true;
  const statusLabel =
    status === "offline"
      ? copy.offline
      : status === "connecting"
        ? copy.connecting
        : !canEdit
          ? copy.readOnly
          : saveState === "saving" || saveState === "pending" || status === "saving"
            ? copy.saving
            : copy.saved;
  const others = presence.filter((p) => !p.self);

  return (
    <div className={styles.docPage}>
      <header className={styles.docHeader}>
        <nav className={styles.breadcrumb}>
          {ancestry.collections.map((col) => (
            <button key={col.id} type="button" onClick={() => onOpenCollection(col.id)}>
              <KbIcon
                icon={col.icon}
                emojiMap={emojiMap}
                fallback="mdi:folder"
                size={15}
                color={col.color}
              />
              <span>{col.name}</span>
            </button>
          ))}
          {parents.map((doc) => (
            <button key={doc.id} type="button" onClick={() => onOpenDoc(doc.id, doc.title)}>
              <KbIcon icon={doc.icon} emojiMap={emojiMap} size={15} />
              <span>{displayTitle(doc.title, copy)}</span>
            </button>
          ))}
          <span className={styles.breadcrumbCurrent}>{fullTitle}</span>
        </nav>
        <div className={styles.docHeaderRight}>
          <span
            className={`${styles.saveStatus} ${status === "offline" || saveState === "error" ? styles.saveStatusWarn : ""}`}
            title={
              article.updatedAt
                ? `${copy.lastUpdate} : ${formatDateTime(article.updatedAt, locale)}`
                : undefined
            }
          >
            {status === "connected" || status === "saving" ? (
              <span className={styles.liveDot} />
            ) : null}
            {statusLabel}
          </span>
          {presence.length ? (
            <div className={styles.presence} title={copy.viewing}>
              {presence.slice(0, 5).map((p) => (
                <KbAvatar
                  key={p.id || p.name}
                  name={p.name}
                  avatar={p.avatar}
                  color={p.color}
                  size={28}
                  title={p.self ? `${p.name} (${copy.you})` : p.name}
                />
              ))}
              {presence.length > 5 ? (
                <span className={styles.presenceMore}>+{presence.length - 5}</span>
              ) : null}
            </div>
          ) : null}
          {isDraft ? <span className={styles.badgeDraft}>{copy.draft}</span> : null}
          {article.isTemplate ? (
            <span className={styles.badgeTemplate}>{copy.template}</span>
          ) : null}
          <button
            type="button"
            className={`${styles.iconBtn} ${meta?.starred ? styles.starOn : ""}`}
            title={meta?.starred ? copy.unstar : copy.star}
            onClick={toggleStar}
          >
            <Icon icon={meta?.starred ? "mdi:star" : "mdi:star-outline"} width={20} />
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${panel === "comments" ? styles.iconBtnActive : ""}`}
            title={copy.comments}
            onClick={() => setPanel((p) => (p === "comments" ? null : "comments"))}
          >
            <Icon icon="mdi:comment-text-multiple-outline" width={20} />
            {threads.filter((t) => !t.parentId && !t.resolvedAt).length ? (
              <span className={styles.countBadge}>
                {threads.filter((t) => !t.parentId && !t.resolvedAt).length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${panel === "history" ? styles.iconBtnActive : ""}`}
            title={copy.history}
            onClick={() => setPanel((p) => (p === "history" ? null : "history"))}
          >
            <Icon icon="mdi:history" width={20} />
          </button>
          {perms.canEdit ? (
            <button
              type="button"
              className={isDraft ? styles.btnPrimary : styles.btnGhost}
              onClick={() => setDialog("share")}
              disabled={trashed}
            >
              <Icon icon={isDraft ? "mdi:send-outline" : "mdi:share-variant-outline"} width={17} />
              {isDraft ? copy.publish : copy.share}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconBtn}
            title={copy.more}
            onClick={(e) => setMenuAnchor(e.currentTarget)}
          >
            <Icon icon="mdi:dots-horizontal" width={20} />
          </button>
        </div>
      </header>

      {trashed ? (
        <div className={styles.banner}>
          <Icon icon="mdi:trash-can-outline" width={18} />
          {copy.trashedBanner}
        </div>
      ) : null}
      {preview ? (
        <div className={`${styles.banner} ${styles.bannerInfo}`}>
          <Icon icon="mdi:history" width={18} />
          <span>
            {interpolate(copy.previewingRevision, {
              n: preview.revision,
              date: formatDateTime(preview.createdAt, locale),
            })}
          </span>
          <span className={styles.flexSpacer} />
          <button type="button" className={styles.btnGhostSm} onClick={() => setPreview(null)}>
            {copy.backToDocument}
          </button>
          {perms.canEdit ? (
            <button
              type="button"
              className={styles.btnPrimarySm}
              onClick={() => setDialog("restore")}
            >
              {copy.restoreRevision}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className={styles.docBody}>
        <div className={styles.docScroll}>
          {headings.length >= 2 && !preview ? (
            <aside className={styles.toc}>
              <div className={styles.tocTitle}>{copy.outline}</div>
              {headings.map((h) => (
                <button
                  key={`${h.pos}`}
                  type="button"
                  className={styles.tocItem}
                  style={{ paddingLeft: 6 + (h.level - 1) * 12 }}
                  onClick={() => scrollToHeading(h.pos)}
                >
                  {h.text}
                </button>
              ))}
            </aside>
          ) : null}
          <article className={`${styles.docColumn} ${fullWidth ? styles.docColumnWide : ""}`}>
            <div className={styles.docIconRow}>
              <button
                type="button"
                className={styles.docIconBtn}
                disabled={!canEdit}
                onClick={(e) => setIconAnchor(e.currentTarget)}
                title={copy.pickIcon}
              >
                {article.icon ? (
                  <KbIcon icon={article.icon} emojiMap={emojiMap} size={40} />
                ) : canEdit ? (
                  <span className={styles.docIconAdd}>
                    <Icon icon="mdi:emoticon-plus-outline" width={18} /> {copy.pickIcon}
                  </span>
                ) : null}
              </button>
            </div>
            {preview ? (
              <>
                <h1 className={styles.docTitleStatic}>{displayTitle(preview.title, copy)}</h1>
                <div
                  className="kb-prose"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(
                      resolveKnowledgeHtml(preview.contentHtml || ""),
                      KNOWLEDGE_ARTICLE_HTML_CONFIG,
                    ),
                  }}
                />
              </>
            ) : (
              <>
                <textarea
                  ref={titleRef}
                  className={styles.docTitle}
                  rows={1}
                  value={title}
                  readOnly={!canEdit}
                  placeholder={copy.titlePlaceholder}
                  onChange={onTitleInput}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" ||
                      (e.key === "ArrowDown" && e.target.selectionStart === title.length)
                    ) {
                      e.preventDefault();
                      editor?.commands.focus("start");
                    }
                  }}
                />
                <div className={styles.docByline}>
                  {article.updatedByName
                    ? `${interpolate(copy.updatedBy, { name: article.updatedByName })} · ${formatRelative(article.updatedAt, locale)}`
                    : formatRelative(article.updatedAt, locale)}
                  {others.length ? (
                    <span className={styles.editingWith}>
                      · {copy.editingWith} : {others.map((p) => p.name).join(", ")}
                    </span>
                  ) : null}
                </div>
                {collab ? (
                  <KbEditor
                    key={`${articleId}-${resetKey}`}
                    articleId={articleId}
                    ydoc={collab.ydoc}
                    provider={collab.provider}
                    user={cursorUser}
                    editable={canEdit}
                    canComment={!trashed}
                    copy={copy}
                    emojiMap={emojiMap}
                    searchDocs={searchDocs}
                    onCreateLinkedDoc={perms.canCreate ? onCreateLinkedDoc : null}
                    onReady={onReady}
                    onLocalChange={scheduleSave}
                    onAnyChange={onAnyChange}
                    onOpenDoc={(id) => onOpenDoc(id)}
                    onCommentClick={onCommentClick}
                    onCreateComment={onCreateComment}
                    fullWidth={fullWidth}
                  />
                ) : null}
              </>
            )}

            {!preview && (meta?.children?.length || perms.canCreate) ? (
              <section className={styles.docFooterSection}>
                <h3>{copy.childDocs}</h3>
                <div className={styles.childGrid}>
                  {(meta?.children || []).map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      className={styles.childCard}
                      onClick={() => onOpenDoc(doc.id, doc.title)}
                    >
                      <KbIcon icon={doc.icon} emojiMap={emojiMap} size={18} />
                      <span>{displayTitle(doc.title, copy)}</span>
                      {doc.status === "draft" ? (
                        <span className={styles.badgeDraftSm}>{copy.draft}</span>
                      ) : null}
                    </button>
                  ))}
                  {perms.canCreate && !trashed ? (
                    <button
                      type="button"
                      className={`${styles.childCard} ${styles.childCardAdd}`}
                      onClick={() => onCreateDoc({ parentId: articleId })}
                    >
                      <Icon icon="mdi:plus" width={18} />
                      <span>{copy.newChildDoc}</span>
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}
            {!preview && meta?.backlinks?.length ? (
              <section className={styles.docFooterSection}>
                <h3>{copy.backlinks}</h3>
                <div className={styles.childGrid}>
                  {meta.backlinks.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      className={styles.childCard}
                      onClick={() => onOpenDoc(doc.id, doc.title)}
                    >
                      <Icon icon="mdi:link-variant" width={16} />
                      <span>{displayTitle(doc.title, copy)}</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </div>

        {panel ? (
          <aside className={styles.sidePanel}>
            <div className={styles.sidePanelTabs}>
              <UiKitSlidingIndicator
                activeClassName={styles.sideTabActive}
                variant="none"
                matchRadius={false}
                className={styles.sideTabIndicator}
              />
              {[
                ["comments", "mdi:comment-text-multiple-outline", copy.comments],
                ["history", "mdi:history", copy.history],
                ["info", "mdi:information-outline", copy.info],
              ].map(([id, icon, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`${styles.sideTab} ${panel === id ? styles.sideTabActive : ""}`}
                  onClick={() => setPanel(id)}
                >
                  <Icon icon={icon} width={16} />
                  {label}
                </button>
              ))}
              <span className={styles.flexSpacer} />
              <button
                type="button"
                className={styles.iconBtnSm}
                onClick={() => setPanel(null)}
                aria-label={copy.close}
              >
                <Icon icon="mdi:close" width={16} />
              </button>
            </div>
            {panel === "comments" ? (
              <KbCommentsPanel
                articleId={articleId}
                threads={threads}
                setThreads={setThreads}
                draft={draft}
                onDraftDone={() => setDraft(null)}
                focusThreadId={focusThreadId}
                copy={copy}
                locale={locale}
                userId={user?.id}
                canModerate={perms.canEdit}
                editor={editor}
              />
            ) : null}
            {panel === "history" ? (
              <KbHistoryPanel
                articleId={articleId}
                copy={copy}
                locale={locale}
                previewId={preview?.id}
                onPreview={openPreview}
                refreshKey={historyKey}
              />
            ) : null}
            {panel === "info" ? (
              <KbInfoPanel
                article={article}
                meta={meta}
                copy={copy}
                locale={locale}
                emojiMap={emojiMap}
                onOpenDoc={(id) => onOpenDoc(id)}
                plainText={plainText}
                canEdit={perms.canEdit}
                onArticleChange={(next) => next && setArticle(next)}
              />
            ) : null}
          </aside>
        ) : null}
      </div>

      {menuAnchor ? (
        <KbPopover anchor={menuAnchor} onClose={() => setMenuAnchor(null)} width={250}>
          {perms.canCreate && !trashed ? (
            <KbMenuItem
              icon="mdi:file-plus-outline"
              label={copy.newChildDoc}
              onClick={() => (setMenuAnchor(null), onCreateDoc({ parentId: articleId }))}
            />
          ) : null}
          {canEdit ? (
            <KbMenuItem
              icon="mdi:folder-move-outline"
              label={copy.move}
              onClick={() => (setMenuAnchor(null), setDialog("move"))}
            />
          ) : null}
          {perms.canCreate && !trashed ? (
            <KbMenuItem icon="mdi:content-duplicate" label={copy.duplicate} onClick={duplicate} />
          ) : null}
          {canEdit ? (
            <KbMenuItem
              icon="mdi:file-star-outline"
              label={article.isTemplate ? copy.unmakeTemplate : copy.makeTemplate}
              onClick={() => (
                setMenuAnchor(null),
                patchSettings({ isTemplate: !article.isTemplate })
              )}
            />
          ) : null}
          {canEdit ? (
            <KbMenuItem
              icon="mdi:arrow-expand-horizontal"
              label={copy.fullWidth}
              checked={fullWidth}
              onClick={() => (setMenuAnchor(null), patchSettings({ fullWidth: !fullWidth }))}
            />
          ) : null}
          <div className={styles.menuSep} />
          <KbMenuItem
            icon="mdi:language-markdown-outline"
            label={copy.markdown}
            onClick={openMarkdown}
          />
          <KbMenuItem
            icon="mdi:download-outline"
            label={copy.downloadMarkdown}
            onClick={exportMarkdown}
          />
          <KbMenuItem icon="mdi:language-html5" label={copy.downloadHtml} onClick={exportHtml} />
          <KbMenuItem icon="mdi:printer-outline" label={copy.print} onClick={print} />
          <KbMenuItem
            icon="mdi:information-outline"
            label={copy.info}
            onClick={() => (setMenuAnchor(null), setPanel("info"))}
          />
          {perms.canDelete && !trashed ? (
            <>
              <div className={styles.menuSep} />
              <KbMenuItem
                icon="mdi:trash-can-outline"
                label={copy.trashDoc}
                danger
                onClick={() => (setMenuAnchor(null), setDialog("trash"))}
              />
            </>
          ) : null}
        </KbPopover>
      ) : null}

      {iconAnchor ? (
        <KbIconPicker
          anchor={iconAnchor}
          emojis={emojis}
          emojiMap={emojiMap}
          copy={copy}
          onClose={() => setIconAnchor(null)}
          onPick={(value) => {
            setIconAnchor(null);
            patchSettings({ icon: value });
          }}
        />
      ) : null}

      {dialog === "share" ? (
        <KbShareDialog
          article={article}
          copy={copy}
          shareCopy={shareCopy}
          canEdit={perms.canEdit}
          onClose={() => setDialog(null)}
          onSaved={(next) => {
            if (next) setArticle((prev) => ({ ...prev, ...next }));
            onDocPatched?.(articleId, { status: next?.status });
            setHistoryKey((k) => k + 1);
          }}
        />
      ) : null}
      {dialog === "move" ? (
        <KbMoveDialog
          docId={articleId}
          tree={tree}
          copy={copy}
          emojiMap={emojiMap}
          onClose={() => setDialog(null)}
          onMove={move}
        />
      ) : null}
      {dialog === "markdown" ? (
        <KbModal
          title={copy.markdownTitle}
          onClose={() => setDialog(null)}
          width={820}
          footer={
            <>
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() =>
                  navigator.clipboard?.writeText(markdown).then(() => toast.success(copy.copied))
                }
              >
                <Icon icon="mdi:content-copy" width={16} />
                {copy.copyMarkdown}
              </button>
              <button type="button" className={styles.btnGhost} onClick={exportMarkdown}>
                <Icon icon="mdi:download-outline" width={16} />
                {copy.downloadMarkdown}
              </button>
              <span className={styles.flexSpacer} />
              {canEdit ? (
                <button type="button" className={styles.btnPrimary} onClick={applyMarkdown}>
                  {copy.markdownApply}
                </button>
              ) : null}
            </>
          }
        >
          <p className={styles.modalIntro}>{copy.markdownHint}</p>
          <textarea
            className={styles.markdownArea}
            value={markdown}
            readOnly={!canEdit}
            spellCheck={false}
            onChange={(e) => setMarkdown(e.target.value)}
          />
        </KbModal>
      ) : null}
      <ConfirmModal
        open={dialog === "trash"}
        title={copy.trashDoc}
        message={interpolate(copy.trashDocConfirm, { title: fullTitle })}
        confirmLabel={copy.trashDoc}
        cancelLabel={copy.cancel}
        variant="danger"
        icon="mdi:trash-can-outline"
        onClose={() => setDialog(null)}
        onConfirm={trash}
      />
      <ConfirmModal
        open={dialog === "restore"}
        title={copy.restoreRevision}
        message={copy.restoreRevisionConfirm}
        confirmLabel={copy.restoreRevision}
        cancelLabel={copy.cancel}
        icon="mdi:history"
        onClose={() => setDialog(null)}
        onConfirm={restorePreview}
      />
    </div>
  );
}
