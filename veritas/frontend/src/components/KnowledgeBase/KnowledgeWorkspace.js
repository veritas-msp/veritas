import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { readBreakpointFlags } from "../../layout/breakpoints";
import { useCan } from "../../contexts/PermissionsContext";
import { useAuthContext } from "../../contexts/AuthContext";
import { interpolate } from "../../i18n/translate";
import {
  deleteKnowledgeFolder,
  fetchKnowledgeArticle,
  fetchKnowledgeEmojis,
} from "../../api/knowledge/knowledgeBase";
import {
  createKbDocument,
  fetchKbHome,
  fetchKbTree,
  searchKb,
} from "../../api/knowledge/knowledgeWorkspace";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import KnowledgeEmojiModal from "./KnowledgeEmojiModal";
import { getKnowledgeBaseCopy } from "./knowledgeBaseI18n";
import { buildEmojiMap } from "./knowledgeEmojiHelpers";
import KbDocument from "./KbDocument";
import KbSidebar from "./KbSidebar";
import { KbCollectionDialog, KbMenuItem, KbPopover } from "./KbDialogs";
import { KbCollectionView, KbHome, KbListView, KbSearchDialog, KbTrashView } from "./KbViews";
import { getKbCopy } from "./kbI18n";
import { markdownToDocument } from "./kbMarkdownImport";
import { buildKbTree, displayTitle } from "./kbUtils";
import styles from "./kb.module.css";

// La vue courante survit au passage par un document (onglets de l'application).
let lastView = { kind: "home" };

export default function KnowledgeWorkspace({ onNavigate }) {
  const location = useLocation();
  const articleId = useMemo(() => {
    const match = String(location.pathname || "").match(/^\/knowledge-base\/([^/]+)(?:\/edit)?$/);
    return match ? decodeURIComponent(match[1]) : null;
  }, [location.pathname]);

  const locale = useAppLocale();
  const copy = useMemo(() => getKbCopy(locale), [locale]);
  const shareCopy = useMemo(() => getKnowledgeBaseCopy(locale), [locale]);
  const { user } = useAuthContext() || {};
  const canCreate = useCan("knowledge_base.create");
  const canEditPerm = useCan("knowledge_base.edit");
  const canDelete = useCan("knowledge_base.delete");
  const perms = useMemo(
    () => ({ canCreate, canEdit: canEditPerm || canCreate, canDelete }),
    [canCreate, canEditPerm, canDelete],
  );

  const [raw, setRaw] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [home, setHome] = useState(null);
  const [emojis, setEmojis] = useState([]);
  const [view, setViewState] = useState(lastView);
  const { isPhone } = useBreakpoint();
  // Téléphone : le panneau s'ouvre par-dessus la page, donc replié au départ.
  const [collapsed, setCollapsed] = useState(
    () => readBreakpointFlags().isPhone || localStorage.getItem("kb.sidebar") === "collapsed",
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [collectionDialog, setCollectionDialog] = useState(null);
  const [deletingCollection, setDeletingCollection] = useState(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [newDocAnchor, setNewDocAnchor] = useState(null);
  const importRef = useRef(null);

  const setView = useCallback((next) => {
    lastView = next;
    setViewState(next);
  }, []);

  const loadTree = useCallback(async () => {
    try {
      setRaw(await fetchKbTree());
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message);
    }
  }, []);

  const loadHome = useCallback(() => {
    fetchKbHome()
      .then(setHome)
      .catch(() => {});
  }, []);

  const loadEmojis = useCallback(() => {
    fetchKnowledgeEmojis()
      .then((list) => setEmojis(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTree();
    loadHome();
    loadEmojis();
  }, [loadTree, loadHome, loadEmojis]);

  // L'accueil est rafraîchi à chaque retour dessus (récents, favoris).
  useEffect(() => {
    if (!articleId && view.kind === "home") loadHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId, view.kind]);

  useEffect(() => {
    // La préférence mémorisée est celle des grands écrans : le téléphone ne l'écrase pas.
    if (isPhone) return;
    localStorage.setItem("kb.sidebar", collapsed ? "collapsed" : "open");
  }, [collapsed, isPhone]);

  // Téléphone : ouvrir un document ou une vue referme le panneau superposé.
  useEffect(() => {
    if (isPhone) setCollapsed(true);
  }, [isPhone, articleId, view]);

  const tree = useMemo(() => buildKbTree(raw?.collections || [], raw?.documents || []), [raw]);
  const emojiMap = useMemo(() => buildEmojiMap(emojis), [emojis]);
  const templates = useMemo(() => (raw?.documents || []).filter((d) => d.isTemplate), [raw]);

  /* ─── Navigation ─── */

  const openDoc = useCallback(
    (id, title) => {
      if (!id) return;
      onNavigate?.("KnowledgeBaseArticle", {
        articleId: id,
        mode: "read",
        title: title || undefined,
      });
    },
    [onNavigate],
  );

  const openView = useCallback(
    (next) => {
      setView(next);
      if (articleId) onNavigate?.("KnowledgeBase");
    },
    [articleId, onNavigate, setView],
  );

  const openCollection = useCallback((id) => openView({ kind: "collection", id }), [openView]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ─── Création ─── */

  const defaultCollectionId = () => {
    if (!articleId && view.kind === "collection") return view.id;
    if (articleId) return tree.docById.get(articleId)?.folderId || null;
    return null;
  };

  const createDoc = useCallback(
    async ({ collectionId, parentId, title, open = true, templateId, content } = {}) => {
      try {
        let body = content || {};
        if (templateId) {
          const template = await fetchKnowledgeArticle(templateId);
          body = {
            contentJson: template.contentJson,
            contentHtml: template.contentHtml,
            contentMarkdown: template.contentMarkdown,
            icon: template.icon,
          };
        }
        const doc = await createKbDocument({
          collectionId: parentId
            ? undefined
            : collectionId !== undefined
              ? collectionId
              : defaultCollectionId(),
          parentId: parentId || undefined,
          title: title || "",
          ...body,
        });
        await loadTree();
        if (open) openDoc(doc.id, doc.title);
        return doc;
      } catch (err) {
        toast.error(err.message);
        return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadTree, openDoc, articleId, view, tree],
  );

  const importMarkdown = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!files.length) return;
    let created = 0;
    let last = null;
    for (const file of files) {
      try {
        const text = await file.text();
        const parsed = markdownToDocument(text, file.name);
        last = await createKbDocument({
          collectionId: defaultCollectionId(),
          title: parsed.title,
          contentJson: parsed.contentJson,
          contentHtml: parsed.contentHtml,
          contentMarkdown: parsed.contentMarkdown,
        });
        created += 1;
      } catch (err) {
        toast.error(`${file.name} : ${err.message}`);
      }
    }
    if (created) {
      toast.success(interpolate(copy.importDone, { count: created }));
      await loadTree();
      if (created === 1 && last) openDoc(last.id, last.title);
    }
  };

  const searchDocs = useCallback(
    (q) => {
      const query = String(q || "").trim();
      if (!query) {
        return Promise.resolve(
          [...(raw?.documents || [])]
            .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
            .slice(0, 8),
        );
      }
      return searchKb(query);
    },
    [raw],
  );

  /* ─── Mises à jour locales de l'arbre ─── */

  const onDocPatched = useCallback((id, patch) => {
    setRaw((prev) => {
      if (!prev) return prev;
      const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      return {
        ...prev,
        documents: prev.documents.map((d) => (d.id === id ? { ...d, ...clean } : d)),
      };
    });
  }, []);

  const onTreeChanged = useCallback(
    (opts) => {
      loadTree();
      if (opts?.home !== false) loadHome();
    },
    [loadTree, loadHome],
  );

  const onDocGone = useCallback(
    (doc) => {
      if (doc?.parentId) openDoc(doc.parentId);
      else if (doc?.folderId) openCollection(doc.folderId);
      else openView({ kind: "home" });
    },
    [openDoc, openCollection, openView],
  );

  const deleteCollection = async () => {
    const col = deletingCollection;
    setDeletingCollection(null);
    try {
      await deleteKnowledgeFolder(col.id);
      if (view.kind === "collection" && view.id === col.id) setView({ kind: "home" });
      loadTree();
    } catch (err) {
      toast.error(err.message);
    }
  };

  /* ─── Rendu ─── */

  let main;
  if (loadError && !raw) {
    main = (
      <div className={styles.centerState}>
        <Icon icon="mdi:cloud-alert-outline" width={44} />
        <p>{copy.loadError}</p>
        <button type="button" className={styles.btnGhost} onClick={loadTree}>
          ↻
        </button>
      </div>
    );
  } else if (!raw) {
    main = (
      <div className={styles.docSkeleton}>
        <div />
        <div />
        <div />
      </div>
    );
  } else if (articleId) {
    main = (
      <KbDocument
        key={articleId}
        articleId={articleId}
        tree={tree}
        copy={copy}
        shareCopy={shareCopy}
        locale={locale}
        user={user}
        perms={perms}
        emojis={emojis}
        emojiMap={emojiMap}
        searchDocs={searchDocs}
        onOpenDoc={openDoc}
        onOpenCollection={openCollection}
        onCreateDoc={createDoc}
        onTreeChanged={onTreeChanged}
        onDocPatched={onDocPatched}
        onGone={onDocGone}
      />
    );
  } else if (view.kind === "collection") {
    main = (
      <KbCollectionView
        collection={tree.colById.get(view.id)}
        tree={tree}
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        perms={perms}
        onOpenDoc={openDoc}
        onCreateDoc={createDoc}
        onEdit={(col) => setCollectionDialog({ collection: col })}
        onOpenCollection={openCollection}
      />
    );
  } else if (view.kind === "starred") {
    main = (
      <KbListView
        title={copy.starred}
        icon="mdi:star-outline"
        docs={home?.starred}
        empty={copy.noStarred}
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        onOpenDoc={openDoc}
      />
    );
  } else if (view.kind === "drafts") {
    main = (
      <KbListView
        title={copy.drafts}
        icon="mdi:file-document-edit-outline"
        docs={home?.drafts}
        empty={copy.noDrafts}
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        onOpenDoc={openDoc}
      />
    );
  } else if (view.kind === "templates") {
    main = (
      <KbListView
        title={copy.templates}
        icon="mdi:file-star-outline"
        docs={templates}
        empty={copy.noTemplates}
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        onOpenDoc={openDoc}
      />
    );
  } else if (view.kind === "trash") {
    main = (
      <KbTrashView
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        onOpenDoc={openDoc}
        onChanged={onTreeChanged}
      />
    );
  } else {
    main = (
      <KbHome
        home={home}
        user={user}
        copy={copy}
        locale={locale}
        emojiMap={emojiMap}
        onOpenDoc={openDoc}
        onCreateDoc={createDoc}
        perms={perms}
      />
    );
  }

  // Rejoue l'animation d'entrée à chaque changement de section ou de document.
  const paneKey = articleId ? `doc:${articleId}` : `${view.kind}:${view.id || ""}`;

  return (
    <div className={styles.workspacePage}>
      <div className={styles.workspace}>
        <KbSidebar
          tree={tree}
          copy={copy}
          emojiMap={emojiMap}
          perms={perms}
          activeDocId={articleId}
          activeView={view}
          starred={home?.starred || []}
          templateCount={templates.length}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((v) => !v)}
          onOpenDoc={openDoc}
          onOpenView={openView}
          onCreateDoc={createDoc}
          onNewDocMenu={setNewDocAnchor}
          onNewCollection={(parentId) => setCollectionDialog({ parentId })}
          onEditCollection={(col) => setCollectionDialog({ collection: col })}
          onDeleteCollection={setDeletingCollection}
          onSearch={() => setSearchOpen(true)}
          onImport={() => importRef.current?.click()}
          onEmojis={() => setEmojiOpen(true)}
          onTreeChanged={onTreeChanged}
        />
        {isPhone && !collapsed ? (
          <button
            type="button"
            className={styles.sidebarBackdrop}
            onClick={() => setCollapsed(true)}
            aria-label={copy.collapseSidebar}
          />
        ) : null}
        <main className={styles.main}>
          <div key={paneKey} className={styles.mainPane}>
            {main}
          </div>
        </main>

        <input
          ref={importRef}
          type="file"
          accept=".md,.markdown,.txt,text/markdown"
          multiple
          hidden
          onChange={importMarkdown}
        />

        {searchOpen ? (
          <KbSearchDialog
            tree={tree}
            copy={copy}
            locale={locale}
            emojiMap={emojiMap}
            onOpenDoc={openDoc}
            onClose={() => setSearchOpen(false)}
          />
        ) : null}
        {collectionDialog ? (
          <KbCollectionDialog
            collection={collectionDialog.collection}
            parentId={collectionDialog.parentId}
            copy={copy}
            shareCopy={shareCopy}
            emojis={emojis}
            emojiMap={emojiMap}
            onClose={() => setCollectionDialog(null)}
            onSaved={(col) => {
              loadTree();
              if (col?.id && !collectionDialog.collection) openCollection(col.id);
            }}
          />
        ) : null}
        {newDocAnchor ? (
          <KbPopover
            anchor={newDocAnchor}
            onClose={() => setNewDocAnchor(null)}
            align="start"
            width={260}
          >
            <KbMenuItem
              icon="mdi:file-outline"
              label={copy.newDoc}
              onClick={() => (setNewDocAnchor(null), createDoc({}))}
            />
            {templates.length ? <div className={styles.menuSep} /> : null}
            {templates.map((tpl) => (
              <KbMenuItem
                key={tpl.id}
                icon="mdi:file-star-outline"
                label={displayTitle(tpl.title, copy)}
                onClick={() => (setNewDocAnchor(null), createDoc({ templateId: tpl.id }))}
              />
            ))}
            <div className={styles.menuSep} />
            <KbMenuItem
              icon="mdi:language-markdown-outline"
              label={copy.importMarkdown}
              onClick={() => (setNewDocAnchor(null), importRef.current?.click())}
            />
            <KbMenuItem
              icon="mdi:folder-plus-outline"
              label={copy.newCollection}
              onClick={() => (setNewDocAnchor(null), setCollectionDialog({}))}
            />
          </KbPopover>
        ) : null}
        <KnowledgeEmojiModal
          open={emojiOpen}
          copy={shareCopy}
          canManage={perms.canEdit}
          onClose={() => setEmojiOpen(false)}
          onChanged={loadEmojis}
        />
        <ConfirmModal
          open={Boolean(deletingCollection)}
          title={copy.deleteCollection}
          message={interpolate(copy.deleteCollectionConfirm, {
            name: deletingCollection?.name || "",
          })}
          confirmLabel={copy.delete}
          cancelLabel={copy.cancel}
          variant="danger"
          onClose={() => setDeletingCollection(null)}
          onConfirm={deleteCollection}
        />
      </div>
    </div>
  );
}
