import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageGuideTour from "../PageGuide/PageGuideTour";
import { getKnowledgeBaseGuide } from "../PageGuide/knowledgeBaseGuideSteps";
import { useRegisterPageGuide } from "../../hooks/useRegisterPageGuide";
import { useLocation } from "react-router-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { useCan } from "../../contexts/PermissionsContext";
import { interpolate } from "../../i18n/translate";
import { formatPageInfo } from "../../i18n/commonI18n";
import { useCommonCopy } from "../../hooks/useCommonCopy";
import { useDefaultPageSize } from "../../hooks/useDefaultPageSize";
import {
  createKnowledgeArticle,
  createKnowledgeFolder,
  deleteKnowledgeArticle,
  deleteKnowledgeArticles,
  deleteKnowledgeFolder,
  fetchKnowledgeArticles,
  fetchKnowledgeCategories,
  fetchKnowledgeEmojis,
  fetchKnowledgeFolders,
  moveKnowledgeArticles,
  permanentlyDeleteKnowledgeArticle,
  permanentlyDeleteKnowledgeArticles,
  reorderKnowledgeArticles,
  reorderKnowledgeFolders,
  restoreKnowledgeArticleFromTrash,
  restoreKnowledgeArticlesFromTrash,
  updateKnowledgeArticle,
  updateKnowledgeFolder,
} from "../../api/knowledgeBase";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import PageSkeleton from "../Misc/Skeleton/PageSkeleton";
import SmartTooltip from "../SmartTooltip";
import cyberStyles from "../CybersecuritePage/CybersecuritePage.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import { getKnowledgeBaseCopy } from "./knowledgeBaseI18n";
import KnowledgeArticleEditor from "./KnowledgeArticleEditor";
import KnowledgeCategoryModal from "./KnowledgeCategoryModal";
import KnowledgeEmojiModal from "./KnowledgeEmojiModal";
import KnowledgeFolderModal from "./KnowledgeFolderModal";
import KnowledgeFolderTree, { flattenFolderOptions } from "./KnowledgeFolderTree";
import { articleTemplates, templateToHtml } from "./knowledgeArticleHelpers";
import styles from "./knowledgeBase.module.css";
import { UiKitCrmListToolbar, UiKitEmptyState } from "../UiKit";

function KnowledgeBaseShell({ children }) {
  return (
    <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={cyberStyles.mspLayout}>
        <div className={cyberStyles.mspMain}>{children}</div>
      </div>
    </div>
  );
}

/** Two-line preview of the article text. */
function articleExcerpt(article) {
  const text = String(article?.contentPlain || article?.excerpt || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > 220 ? `${text.slice(0, 217).trimEnd()}…` : text;
}

/** Who can read the article, in a few words. */
function audienceLabels(article, copy) {
  const out = [];
  if (article.visibleToAgents) out.push(copy.audienceAgents);
  if (article.visibleToAllClients) out.push(copy.audienceAllClients);
  else if (article.clientCount)
    out.push(interpolate(copy.audienceClients, { count: String(article.clientCount) }));
  if (article.visibleToAllContacts) out.push(copy.audienceAllContacts);
  else if (article.contactCount)
    out.push(interpolate(copy.audienceContacts, { count: String(article.contactCount) }));
  if (!article.visibleToAllClients && article.clientTagCount)
    out.push(interpolate(copy.audienceClientTags, { count: String(article.clientTagCount) }));
  if (!article.visibleToAllContacts && article.contactTagCount)
    out.push(interpolate(copy.audienceContactTags, { count: String(article.contactTagCount) }));
  return out.length ? out : [copy.audienceNone];
}

/** "il y a 3 jours" style date, falling back to the plain date. */
function formatRelative(value, locale) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const steps = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  try {
    const rtf = new Intl.RelativeTimeFormat(locale || undefined, { numeric: "auto" });
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
    }
    return rtf.format(0, "minute");
  } catch {
    return formatDate(value, locale);
  }
}

function formatDate(value, locale) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(
    locale === "en"
      ? "en-GB"
      : locale === "de"
        ? "de-DE"
        : locale === "it"
          ? "it-IT"
          : locale === "es"
            ? "es-ES"
            : "fr-FR",
  );
}

export default function KnowledgeBasePage({ onNavigate }) {
  const location = useLocation();
  const articleMatch = useMemo(() => {
    const match = String(location.pathname || "").match(/^\/knowledge-base\/([^/]+)(?:\/(edit))?$/);
    if (!match) return null;
    return {
      articleId: decodeURIComponent(match[1]),
      mode: match[2] === "edit" ? "edit" : "read",
    };
  }, [location.pathname]);
  const articleId = articleMatch?.articleId || null;
  const articleMode = articleMatch?.mode || "read";
  const locale = useAppLocale();
  const copy = useMemo(() => getKnowledgeBaseCopy(locale), [locale]);
  const common = useCommonCopy();
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useDefaultPageSize();
  const [pageGuideOpen, setPageGuideOpen] = useState(false);
  const openPageGuide = useCallback(() => setPageGuideOpen(true), []);
  useRegisterPageGuide(openPageGuide);
  const kbGuide = useMemo(() => getKnowledgeBaseGuide(locale), [locale]);
  const canCreate = useCan("knowledge_base.create");
  const canEdit = useCan("knowledge_base.edit") || canCreate;
  const canDelete = useCan("knowledge_base.delete");
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [creating, setCreating] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmPurge, setConfirmPurge] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [trashCount, setTrashCount] = useState(0);
  const [folderTree, setFolderTree] = useState([]);
  const [navArticles, setNavArticles] = useState([]);
  const [navEmojis, setNavEmojis] = useState([]);
  const [emojiModal, setEmojiModal] = useState(null);
  const [currentFolder, setCurrentFolder] = useState("all");
  const isTrashView = currentFolder === "trash";
  const [folderModal, setFolderModal] = useState(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [confirmFolderDelete, setConfirmFolderDelete] = useState(null);
  const [moveTarget, setMoveTarget] = useState("");
  const [categories, setCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [categoryModal, setCategoryModal] = useState(false);
  const searchInputRef = useRef(null);

  const loadFolders = useCallback(async () => {
    try {
      const result = await fetchKnowledgeFolders();
      setFolderTree(result.tree || []);
    } catch {
      setFolderTree([]);
    }
  }, []);

  const loadNavArticles = useCallback(async () => {
    try {
      const [activeRows, trashedRows] = await Promise.all([
        fetchKnowledgeArticles({ status: "all" }),
        fetchKnowledgeArticles({ status: "all", trashed: "only" }).catch(() => []),
      ]);
      setNavArticles(
        (activeRows || []).map((row) => ({
          id: row.id,
          title: row.title,
          folderId: row.folderId || null,
          status: row.status,
          icon: row.icon || null,
          sortOrder: Number(row.sortOrder) || 0,
        })),
      );
      setTrashCount(Array.isArray(trashedRows) ? trashedRows.length : 0);
    } catch {
      setNavArticles([]);
      setTrashCount(0);
    }
  }, []);

  const loadNavEmojis = useCallback(async () => {
    try {
      setNavEmojis(await fetchKnowledgeEmojis());
    } catch {
      setNavEmojis([]);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await fetchKnowledgeCategories());
    } catch {
      setCategories([]);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchKnowledgeArticles({
        search: search.trim() || undefined,
        status: isTrashView ? "all" : status,
        folderId: isTrashView
          ? "trash"
          : search.trim() || currentFolder === "all"
            ? undefined
            : currentFolder,
        category: categoryFilter || undefined,
        trashed: isTrashView ? "only" : undefined,
      });
      setArticles(rows);
      setSelected((prev) => {
        const ids = new Set(rows.map((row) => row.id));
        return new Set([...prev].filter((id) => ids.has(id)));
      });
      if (isTrashView) setTrashCount(rows.length);
    } catch (err) {
      setArticles([]);
      toast.error(err.message || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [search, status, currentFolder, categoryFilter, copy.loadError, isTrashView]);

  useEffect(() => {
    if (articleId) return undefined;
    loadFolders();
    loadNavArticles();
    loadNavEmojis();
    loadCategories();
  }, [loadFolders, loadNavArticles, loadNavEmojis, loadCategories, articleId]);

  useEffect(() => {
    if (articleId) return undefined;
    const timer = window.setTimeout(
      () => {
        load();
      },
      search ? 250 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [load, search, articleId]);

  const openArticle = useCallback(
    (id, mode, title) => {
      onNavigate?.("KnowledgeBaseArticle", { articleId: id, mode, title });
    },
    [onNavigate],
  );

  const backToList = useCallback(() => {
    onNavigate?.("KnowledgeBase");
  }, [onNavigate]);

  const create = useCallback(
    async (template = null) => {
      setCreating(true);
      try {
        const article = await createKnowledgeArticle({
          title: template?.title || copy.untitled,
          category: template?.category || undefined,
          folderId:
            currentFolder !== "all" && currentFolder !== "root" && currentFolder !== "trash"
              ? currentFolder
              : null,
          contentJson: template?.json || undefined,
          contentHtml: template?.json ? templateToHtml(template.json) : undefined,
        });
        toast.success(copy.created);
        setTemplateOpen(false);
        openArticle(article.id, "edit", article.title || copy.untitled);
      } catch (err) {
        toast.error(err.message || copy.createError);
      } finally {
        setCreating(false);
      }
    },
    [copy.untitled, copy.created, copy.createError, openArticle, currentFolder],
  );

  const toggleSelected = useCallback((id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allSelected = articles.length > 0 && articles.every((row) => selected.has(row.id));

  const toggleSelectAll = useCallback(() => {
    setSelected((prev) => {
      if (articles.length > 0 && articles.every((row) => prev.has(row.id))) return new Set();
      return new Set(articles.map((row) => row.id));
    });
  }, [articles]);

  const confirmSingleDelete = useCallback(async () => {
    if (!confirmDelete || confirmDelete === "bulk") return;
    setDeleting(true);
    try {
      await deleteKnowledgeArticle(confirmDelete.id);
      toast.success(copy.deleted);
      setConfirmDelete(null);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(confirmDelete.id);
        return next;
      });
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.deleteError);
    } finally {
      setDeleting(false);
    }
  }, [confirmDelete, copy.deleted, copy.deleteError, load, loadNavArticles]);

  const confirmBulkDelete = useCallback(async () => {
    const ids = [...selected];
    if (!ids.length) return;
    setDeleting(true);
    try {
      const result = await deleteKnowledgeArticles(ids);
      const deleted = Number(result?.deleted) || 0;
      const requested = Number(result?.requested) || ids.length;
      if (deleted && deleted < requested) {
        toast.success(
          interpolate(copy.bulkDeletePartial, {
            success: String(deleted),
            failure: String(requested - deleted),
          }),
        );
      } else {
        toast.success(interpolate(copy.bulkDeleted, { count: String(deleted || ids.length) }));
      }
      setConfirmDelete(null);
      setSelected(new Set());
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.bulkDeleteError);
    } finally {
      setDeleting(false);
    }
  }, [
    selected,
    copy.bulkDeleted,
    copy.bulkDeletePartial,
    copy.bulkDeleteError,
    load,
    loadNavArticles,
  ]);

  const restoreOne = useCallback(
    async (id) => {
      setDeleting(true);
      try {
        await restoreKnowledgeArticleFromTrash(id);
        toast.success(copy.restoredFromTrash);
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        await load();
        await loadNavArticles();
      } catch (err) {
        toast.error(err.message || copy.deleteError);
      } finally {
        setDeleting(false);
      }
    },
    [copy.restoredFromTrash, copy.deleteError, load, loadNavArticles],
  );

  const restoreSelected = useCallback(async () => {
    const ids = [...selected];
    if (!ids.length) return;
    setDeleting(true);
    try {
      const result = await restoreKnowledgeArticlesFromTrash(ids);
      toast.success(
        interpolate(copy.bulkRestored, { count: String(result?.restored || ids.length) }),
      );
      setSelected(new Set());
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.deleteError);
    } finally {
      setDeleting(false);
    }
  }, [selected, copy.bulkRestored, copy.deleteError, load, loadNavArticles]);

  const confirmPurgeAction = useCallback(async () => {
    if (!confirmPurge) return;
    setDeleting(true);
    try {
      if (confirmPurge === "bulk") {
        const ids = [...selected];
        const result = await permanentlyDeleteKnowledgeArticles(ids);
        toast.success(
          interpolate(copy.bulkPermanentlyDeleted, {
            count: String(result?.deleted || ids.length),
          }),
        );
        setSelected(new Set());
      } else {
        await permanentlyDeleteKnowledgeArticle(confirmPurge.id);
        toast.success(copy.permanentlyDeleted);
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(confirmPurge.id);
          return next;
        });
      }
      setConfirmPurge(null);
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.deleteError);
    } finally {
      setDeleting(false);
    }
  }, [
    confirmPurge,
    selected,
    copy.bulkPermanentlyDeleted,
    copy.permanentlyDeleted,
    copy.deleteError,
    load,
    loadNavArticles,
  ]);

  const saveFolder = useCallback(
    async (payload) => {
      setFolderBusy(true);
      try {
        if (folderModal?.mode === "create") {
          await createKnowledgeFolder({
            name: payload.name,
            parentId: folderModal.parentId,
            icon: payload.icon,
          });
          toast.success(copy.folderCreated);
        } else if (folderModal?.folder?.id) {
          await updateKnowledgeFolder(folderModal.folder.id, payload);
          toast.success(copy.folderSaved);
        }
        setFolderModal(null);
        await loadFolders();
      } catch (err) {
        toast.error(err.message || copy.folderError);
      } finally {
        setFolderBusy(false);
      }
    },
    [folderModal, copy.folderCreated, copy.folderSaved, copy.folderError, loadFolders],
  );

  const removeFolder = useCallback(async () => {
    if (!confirmFolderDelete?.id) return;
    setFolderBusy(true);
    try {
      await deleteKnowledgeFolder(confirmFolderDelete.id);
      toast.success(copy.folderDeleted);
      if (currentFolder === confirmFolderDelete.id) setCurrentFolder("all");
      setConfirmFolderDelete(null);
      await loadFolders();
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.folderError);
    } finally {
      setFolderBusy(false);
    }
  }, [
    confirmFolderDelete,
    currentFolder,
    copy.folderDeleted,
    copy.folderError,
    loadFolders,
    load,
    loadNavArticles,
  ]);

  const handleReorderFolders = useCallback(
    async ({ parentId, orderedIds }) => {
      try {
        await reorderKnowledgeFolders(parentId, orderedIds);
        await loadFolders();
        await loadNavArticles();
      } catch (err) {
        toast.error(err.message || copy.dragReorderError || copy.folderError);
        throw err;
      }
    },
    [copy.dragReorderError, copy.folderError, loadFolders, loadNavArticles],
  );

  const handleReorderArticles = useCallback(
    async ({ folderId, orderedIds }) => {
      const previous = navArticles;
      setNavArticles((prev) => {
        const byId = new Map(prev.map((row) => [row.id, row]));
        const next = [...prev];
        orderedIds.forEach((id, index) => {
          const row = byId.get(id);
          if (!row) return;
          const idx = next.findIndex((item) => item.id === id);
          if (idx >= 0) {
            next[idx] = { ...row, folderId: folderId || null, sortOrder: index };
          }
        });
        return next;
      });
      try {
        await reorderKnowledgeArticles(folderId, orderedIds);
        await loadFolders();
        await loadNavArticles();
        await load();
      } catch (err) {
        setNavArticles(previous);
        toast.error(err.message || copy.dragReorderError || copy.folderError);
        throw err;
      }
    },
    [copy.dragReorderError, copy.folderError, load, loadFolders, loadNavArticles, navArticles],
  );

  const moveSelected = useCallback(async () => {
    const ids = [...selected];
    if (!ids.length) return;
    try {
      const result = await moveKnowledgeArticles(ids, moveTarget || null);
      toast.success(interpolate(copy.moved, { count: String(result.moved || ids.length) }));
      setSelected(new Set());
      setMoveTarget("");
      await loadFolders();
      await load();
      await loadNavArticles();
    } catch (err) {
      toast.error(err.message || copy.moveError);
    }
  }, [selected, moveTarget, copy.moved, copy.moveError, loadFolders, load, loadNavArticles]);

  const folderOptions = useMemo(() => flattenFolderOptions(folderTree), [folderTree]);

  const selectedCount = selected.size;
  const totalPages = Math.max(1, Math.ceil(articles.length / pageSize) || 1);
  const paginatedArticles = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return articles.slice(start, start + pageSize);
  }, [articles, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, status, currentFolder, categoryFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  if (articleId) {
    return (
      <KnowledgeBaseShell>
        <KnowledgeArticleEditor
          articleId={articleId}
          mode={articleMode}
          copy={copy}
          locale={locale}
          canEdit={canEdit}
          canDelete={canDelete}
          onBack={backToList}
          onRequestEdit={(title) => openArticle(articleId, "edit", title || copy.untitled)}
        />
        <PageGuideTour
          open={pageGuideOpen}
          steps={kbGuide.steps}
          title={kbGuide.tourTitle}
          locale={locale}
          onClose={() => setPageGuideOpen(false)}
        />
      </KnowledgeBaseShell>
    );
  }

  return (
    <KnowledgeBaseShell>
      <main
        className={`${cyberStyles.mspContent} ${cyberStyles.mspContentList} ${layout.contentNoHero}`}
      >
        <h1 className={layout.srOnly}>{copy.pageTitle}</h1>
        <div className={`${layout.shell} ${layout.shellWide} ${layout.shellFull}`}>
          <div className={styles.content}>
            <div className={styles.contentSplit}>
              <div className={styles.folderColumn} data-guide="kb-folders">
                <KnowledgeFolderTree
                  copy={copy}
                  tree={folderTree}
                  currentFolder={currentFolder}
                  status={status}
                  articles={navArticles}
                  trashCount={trashCount}
                  emojis={navEmojis}
                  canManage={canEdit}
                  onSelect={setCurrentFolder}
                  onStatusChange={setStatus}
                  onSearchFocus={() => {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select?.();
                  }}
                  onOpenArticle={openArticle}
                  onCreate={(parentId) => setFolderModal({ mode: "create", parentId })}
                  onRename={(node) => setFolderModal({ mode: "rename", folder: node })}
                  onShare={(node) => setFolderModal({ mode: "share", folder: node })}
                  onDelete={(node) => setConfirmFolderDelete(node)}
                  onChangeIcon={(node) =>
                    setEmojiModal({ mode: "pick", target: "folder", id: node.id, title: node.name })
                  }
                  onChangeArticleIcon={(article) =>
                    setEmojiModal({
                      mode: "pick",
                      target: "article",
                      id: article.id,
                      title: article.title,
                    })
                  }
                  onReorderFolders={handleReorderFolders}
                  onReorderArticles={handleReorderArticles}
                />
              </div>
              <div className={styles.listColumn}>
                <div data-guide="kb-toolbar">
                  <UiKitCrmListToolbar
                    className={styles.toolbar}
                    title={copy.pageTitle}
                    searchInputRef={searchInputRef}
                    titleIcon="mdi:book-open-variant-outline"
                    searchValue={search}
                    onSearchChange={setSearch}
                    onSearchClear={() => setSearch("")}
                    searchPlaceholder={copy.searchPlaceholder}
                    searchAriaLabel={copy.searchPlaceholder}
                    clearSearchLabel={copy.clearSearch}
                    leading={
                      canDelete || canEdit ? (
                        articles.length > 0 ? (
                          <label className={styles.selectAll}>
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={toggleSelectAll}
                              aria-label={copy.selectAll}
                            />
                          </label>
                        ) : null
                      ) : null
                    }
                    filters={
                      <>
                        <div
                          className={layout.statusChips}
                          role="group"
                          aria-label={copy.filterAll}
                        >
                          {(isTrashView
                            ? [
                                {
                                  key: "all",
                                  label: copy.trash,
                                  icon: "mdi:delete-outline",
                                  tone: "gray",
                                },
                              ]
                            : [
                                {
                                  key: "all",
                                  label: copy.filterAll,
                                  icon: "mdi:file-document-multiple-outline",
                                  tone: "blue",
                                },
                                {
                                  key: "draft",
                                  label: copy.filterDraft,
                                  icon: "mdi:file-edit-outline",
                                  tone: "amber",
                                },
                                {
                                  key: "published",
                                  label: copy.filterPublished,
                                  icon: "mdi:check-circle-outline",
                                  tone: "green",
                                },
                              ]
                          ).map((item) => {
                            const active = isTrashView || status === item.key;
                            return (
                              <button
                                key={item.key}
                                type="button"
                                className={`${layout.statusChip} ${active ? layout.statusChipActive : ""} ${isTrashView ? layout.statusChipDisabled : ""}`}
                                onClick={() => setStatus(item.key)}
                                disabled={isTrashView}
                                aria-pressed={active}
                              >
                                <span
                                  className={`${layout.statusChipIcon} ${layout[`kpiIcon_${item.tone}`]}`}
                                >
                                  <Icon icon={item.icon} />
                                </span>
                                <span className={layout.statusChipLabel}>{item.label}</span>
                              </button>
                            );
                          })}
                        </div>
                        <select
                          className={layout.sortSelect}
                          value={categoryFilter}
                          onChange={(event) => setCategoryFilter(event.target.value)}
                          aria-label={copy.categoryFilterAll}
                        >
                          <option value="">{copy.categoryFilterAll}</option>
                          {categories.map((row) => (
                            <option key={row.id} value={row.name}>
                              {row.name}
                            </option>
                          ))}
                        </select>
                      </>
                    }
                    filtersAriaLabel={copy.filterAll}
                    moreMenuItems={
                      canEdit
                        ? [
                            {
                              key: "categories",
                              label: copy.categoryManage,
                              icon: "mdi:tag-outline",
                              onClick: () => setCategoryModal(true),
                            },
                          ]
                        : []
                    }
                    createAction={
                      canCreate
                        ? {
                            label: copy.newArticle,
                            onClick: () => setTemplateOpen(true),
                            disabled: creating,
                          }
                        : null
                    }
                  />
                </div>
                {loading ? (
                  <PageSkeleton variant="list" rows={8} label={copy.loading} />
                ) : articles.length === 0 ? (
                  <div className={layout.emptyStateInCard} data-guide="kb-list">
                    <UiKitEmptyState
                      bare
                      icon="mdi:book-open-variant-outline"
                      title={
                        isTrashView
                          ? copy.trashEmpty
                          : search || status !== "all" || categoryFilter
                            ? copy.emptyFiltered
                            : currentFolder !== "all"
                              ? copy.emptyFolder
                              : copy.emptyTitle
                      }
                      text={isTrashView ? copy.trashEmptyHint : copy.emptyHint}
                    />
                  </div>
                ) : (
                  <div className={styles.list} data-guide="kb-list">
                    {paginatedArticles.map((article) => (
                      <div
                        key={article.id}
                        className={`${styles.card} ${canDelete || canEdit ? styles.cardWithSelect : ""}`}
                      >
                        {canDelete || canEdit ? (
                          <input
                            type="checkbox"
                            className={styles.cardCheck}
                            checked={selected.has(article.id)}
                            onChange={() => toggleSelected(article.id)}
                            aria-label={interpolate(copy.selectArticle, {
                              title: article.title || copy.untitled,
                            })}
                          />
                        ) : null}
                        <div
                          className={styles.cardBody}
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            !isTrashView &&
                            openArticle(article.id, "read", article.title || copy.untitled)
                          }
                          onKeyDown={(event) => {
                            if (isTrashView || (event.key !== "Enter" && event.key !== " ")) return;
                            event.preventDefault();
                            openArticle(article.id, "read", article.title || copy.untitled);
                          }}
                        >
                          <div className={styles.cardTitleRow}>
                            <h3 className={styles.cardTitle}>{article.title || copy.untitled}</h3>
                            {article.status === "draft" ? (
                              <span className={`${styles.badge} ${styles.badgeDraft}`}>
                                {copy.statusDraft}
                              </span>
                            ) : null}
                            {article.publicEnabled ? (
                              <span className={styles.badge}>
                                <Icon icon="mdi:link-variant" width={13} aria-hidden />
                                {copy.publicLinkTitle}
                              </span>
                            ) : null}
                          </div>
                          {articleExcerpt(article) ? (
                            <p className={styles.cardExcerpt}>{articleExcerpt(article)}</p>
                          ) : null}
                          <div className={styles.cardFacts}>
                            {article.folderName || article.category ? (
                              <span>
                                <Icon icon="mdi:folder-outline" aria-hidden />
                                {[article.folderName, article.category].filter(Boolean).join(" · ")}
                              </span>
                            ) : null}
                            <span title={audienceLabels(article, copy).join(" · ")}>
                              <Icon icon="mdi:account-eye-outline" aria-hidden />
                              {audienceLabels(article, copy).join(" · ")}
                            </span>
                            <span
                              title={interpolate(copy.updatedByAt, {
                                name:
                                  article.updatedByName || article.authorName || copy.unknownAuthor,
                                when: formatDate(article.updatedAt, locale) || "—",
                              })}
                            >
                              <Icon icon="mdi:clock-outline" aria-hidden />
                              {interpolate(copy.updatedByAt, {
                                name:
                                  article.updatedByName || article.authorName || copy.unknownAuthor,
                                when: formatRelative(article.updatedAt, locale) || "—",
                              })}
                            </span>
                            {article.ratingCount ? (
                              <span>
                                <Icon icon="mdi:star" aria-hidden />
                                {Number(article.ratingAverage || 0).toLocaleString(locale, {
                                  maximumFractionDigits: 1,
                                })}{" "}
                                ({article.ratingCount})
                              </span>
                            ) : null}
                            {article.commentCount ? (
                              <span>
                                <Icon icon="mdi:comment-outline" aria-hidden />
                                {article.commentCount}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className={styles.cardActions}>
                          {!isTrashView ? (
                            <>
                              <button
                                type="button"
                                className={styles.cardAction}
                                title={copy.read}
                                aria-label={copy.read}
                                onClick={() =>
                                  openArticle(article.id, "read", article.title || copy.untitled)
                                }
                              >
                                <Icon icon="mdi:eye-outline" width={18} />
                              </button>
                              {canEdit ? (
                                <button
                                  type="button"
                                  className={styles.cardAction}
                                  title={copy.edit}
                                  aria-label={copy.edit}
                                  onClick={() =>
                                    openArticle(article.id, "edit", article.title || copy.untitled)
                                  }
                                >
                                  <Icon icon="mdi:pencil-outline" width={18} />
                                </button>
                              ) : null}
                              {canDelete ? (
                                <button
                                  type="button"
                                  className={`${styles.cardAction} ${styles.cardActionDanger}`}
                                  title={copy.delete}
                                  aria-label={copy.delete}
                                  onClick={() =>
                                    setConfirmDelete({
                                      id: article.id,
                                      title: article.title || copy.untitled,
                                    })
                                  }
                                >
                                  <Icon icon="mdi:trash-can-outline" width={18} />
                                </button>
                              ) : null}
                            </>
                          ) : canDelete ? (
                            <>
                              <button
                                type="button"
                                className={styles.cardAction}
                                title={copy.restoreFromTrash}
                                aria-label={copy.restoreFromTrash}
                                onClick={() => restoreOne(article.id)}
                                disabled={deleting}
                              >
                                <Icon icon="mdi:restore" width={18} />
                              </button>
                              <button
                                type="button"
                                className={`${styles.cardAction} ${styles.cardActionDanger}`}
                                title={copy.permanentDelete}
                                aria-label={copy.permanentDelete}
                                onClick={() =>
                                  setConfirmPurge({
                                    id: article.id,
                                    title: article.title || copy.untitled,
                                  })
                                }
                              >
                                <Icon icon="mdi:delete-forever-outline" width={18} />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!loading && articles.length > 0 ? (
                  <div className={styles.paginationBar}>
                    <div className={layout.paginationLeft}>
                      <span className={layout.paginationLabel}>{common.perPage}</span>
                      <select
                        className={layout.paginationSelect}
                        value={pageSize}
                        onChange={(event) => setPageSize(Number(event.target.value))}
                        aria-label={common.perPage}
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                      </select>
                    </div>
                    <div className={layout.paginationRight}>
                      <SmartTooltip content={common.prevPage}>
                        <button
                          type="button"
                          className={layout.pageBtn}
                          onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                          disabled={currentPage <= 1}
                          aria-label={common.prevPage}
                        >
                          <Icon icon="mdi:chevron-left" width={16} />
                        </button>
                      </SmartTooltip>
                      <span className={layout.paginationInfo}>
                        {formatPageInfo(locale, currentPage, totalPages)} · {articles.length}
                      </span>
                      <SmartTooltip content={common.nextPage}>
                        <button
                          type="button"
                          className={layout.pageBtn}
                          onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                          disabled={currentPage >= totalPages}
                          aria-label={common.nextPage}
                        >
                          <Icon icon="mdi:chevron-right" width={16} />
                        </button>
                      </SmartTooltip>
                    </div>
                  </div>
                ) : null}
                {(canDelete || canEdit) && selectedCount > 0 ? (
                  <div className={styles.bulkBar}>
                    <span>{interpolate(copy.bulkSelected, { count: String(selectedCount) })}</span>
                    <div className={styles.bulkActions}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => setSelected(new Set())}
                      >
                        {copy.deselectAll}
                      </button>
                      {isTrashView ? (
                        <>
                          {canDelete ? (
                            <>
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                onClick={restoreSelected}
                                disabled={deleting}
                              >
                                <Icon icon="mdi:restore" /> {copy.bulkRestore}
                              </button>
                              <button
                                type="button"
                                className={styles.dangerBtn}
                                onClick={() => setConfirmPurge("bulk")}
                              >
                                <Icon icon="mdi:delete-forever-outline" />{" "}
                                {copy.bulkPermanentDelete}
                              </button>
                            </>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {canEdit ? (
                            <>
                              <select
                                className={styles.moveSelect}
                                value={moveTarget}
                                onChange={(event) => setMoveTarget(event.target.value)}
                              >
                                <option value="">{copy.noFolder}</option>
                                {folderOptions.map((folder) => (
                                  <option key={folder.id} value={folder.id}>
                                    {"— ".repeat(folder.depth)}
                                    {folder.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                onClick={moveSelected}
                              >
                                <Icon icon="mdi:folder-move-outline" /> {copy.moveTo}
                              </button>
                            </>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className={styles.dangerBtn}
                              onClick={() => setConfirmDelete("bulk")}
                            >
                              <Icon icon="mdi:trash-can-outline" /> {copy.bulkDelete}
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </main>
      <KnowledgeCategoryModal
        open={categoryModal}
        copy={copy}
        canManage={canEdit}
        onClose={() => {
          setCategoryModal(false);
          loadCategories();
          load();
        }}
      />
      <KnowledgeEmojiModal
        open={Boolean(emojiModal)}
        copy={copy}
        canManage={canEdit}
        pickMode={emojiModal?.mode === "pick"}
        onClose={() => setEmojiModal(null)}
        onChanged={() => loadNavEmojis()}
        onPick={async (value) => {
          if (emojiModal?.mode !== "pick" || !emojiModal.id) return;
          const icon = value || null;
          try {
            if (emojiModal.target === "folder") {
              await updateKnowledgeFolder(emojiModal.id, { icon });
              toast.success(copy.folderSaved);
              await loadFolders();
            } else if (emojiModal.target === "article") {
              await updateKnowledgeArticle(emojiModal.id, { icon });
              toast.success(copy.saved || copy.folderSaved);
              await loadNavArticles();
              await load();
            }
          } catch (err) {
            toast.error(err.message || copy.folderError);
          } finally {
            setEmojiModal(null);
          }
        }}
      />
      {templateOpen ? (
        <div
          className={styles.modalOverlay}
          onClick={() => {
            if (!creating) setTemplateOpen(false);
          }}
        >
          <div className={styles.modalShell} onClick={(event) => event.stopPropagation()}>
            <div className={styles.modalHead}>
              <h2>{copy.templatesTitle}</h2>
              <button
                type="button"
                className={styles.folderTool}
                onClick={() => setTemplateOpen(false)}
              >
                <Icon icon="mdi:close" />
              </button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.templateGrid}>
                <button
                  type="button"
                  className={styles.templateCard}
                  disabled={creating}
                  onClick={() => create(null)}
                >
                  <strong>{copy.templatesBlank}</strong>
                </button>
                {articleTemplates(copy).map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    className={styles.templateCard}
                    disabled={creating}
                    onClick={() => create(template)}
                  >
                    <strong>{template.title}</strong>
                    <span>{template.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <KnowledgeFolderModal
        open={Boolean(folderModal)}
        mode={folderModal?.mode || "create"}
        folder={folderModal?.folder || null}
        parentId={folderModal?.parentId || null}
        copy={copy}
        saving={folderBusy}
        onClose={() => {
          if (!folderBusy) setFolderModal(null);
        }}
        onCreate={(payload) => saveFolder(payload)}
        onRename={(id, payload) => saveFolder(payload)}
      />
      <ConfirmModal
        open={Boolean(confirmFolderDelete)}
        title={copy.folderDeleteTitle}
        message={interpolate(copy.folderDeleteMessage, { name: confirmFolderDelete?.name || "" })}
        confirmLabel={copy.deleteFolder}
        variant="danger"
        loading={folderBusy}
        onClose={() => {
          if (!folderBusy) setConfirmFolderDelete(null);
        }}
        onConfirm={removeFolder}
      />
      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={
          confirmDelete === "bulk"
            ? interpolate(copy.bulkDeleteTitle, { count: String(selectedCount) })
            : copy.deleteTitle
        }
        message={
          confirmDelete === "bulk"
            ? interpolate(copy.bulkDeleteMessage, { count: String(selectedCount) })
            : interpolate(copy.deleteMessage, { title: confirmDelete?.title || copy.untitled })
        }
        confirmLabel={copy.delete}
        variant="danger"
        loading={deleting}
        onClose={() => {
          if (!deleting) setConfirmDelete(null);
        }}
        onConfirm={confirmDelete === "bulk" ? confirmBulkDelete : confirmSingleDelete}
      />
      <ConfirmModal
        open={Boolean(confirmPurge)}
        title={
          confirmPurge === "bulk"
            ? interpolate(copy.bulkPermanentDeleteTitle, { count: String(selectedCount) })
            : copy.permanentDeleteTitle
        }
        message={
          confirmPurge === "bulk"
            ? interpolate(copy.bulkPermanentDeleteMessage, { count: String(selectedCount) })
            : interpolate(copy.permanentDeleteMessage, {
                title: confirmPurge?.title || copy.untitled,
              })
        }
        confirmLabel={copy.permanentDelete}
        variant="danger"
        loading={deleting}
        onClose={() => {
          if (!deleting) setConfirmPurge(null);
        }}
        onConfirm={confirmPurgeAction}
      />
      <PageGuideTour
        open={pageGuideOpen}
        steps={kbGuide.steps}
        title={kbGuide.tourTitle}
        locale={locale}
        onClose={() => setPageGuideOpen(false)}
      />
    </KnowledgeBaseShell>
  );
}
