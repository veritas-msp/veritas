import { useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { reorderKnowledgeFolders } from "../../api/knowledge/knowledgeBase";
import { moveKbDocument } from "../../api/knowledge/knowledgeWorkspace";
import { KbMenuItem, KbPopover } from "./KbDialogs";
import { KbIcon, collectionColor, displayTitle } from "./kbUtils";
import styles from "./kb.module.css";
import KbSlidingIndicator, { useKbSlidingIndicator } from "./KbSlidingIndicator";

const EXPANDED_KEY = "kb.expanded";

function useExpanded() {
  const [expanded, setExpanded] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) || "[]"));
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded].slice(-400)));
  }, [expanded]);
  const toggle = useCallback((id, force) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const open = force ?? !next.has(id);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  return [expanded, toggle];
}

/** Where a dragged item would land on a row: above it, inside it, or below it. */
function dropZone(event, allowInside) {
  const rect = event.currentTarget.getBoundingClientRect();
  const y = (event.clientY - rect.top) / rect.height;
  if (!allowInside) return y < 0.5 ? "before" : "after";
  if (y < 0.28) return "before";
  if (y > 0.72) return "after";
  return "inside";
}

export default function KbSidebar({
  tree,
  copy,
  emojiMap,
  perms,
  activeDocId,
  activeView,
  starred,
  templateCount,
  collapsed,
  onToggleCollapsed,
  onOpenDoc,
  onOpenView,
  onCreateDoc,
  onNewDocMenu,
  onNewCollection,
  onEditCollection,
  onDeleteCollection,
  onSearch,
  onImport,
  onEmojis,
  onTreeChanged,
}) {
  const { trackRef: navTrackRef, indicator: navIndicator } = useKbSlidingIndicator([
    activeDocId,
    activeView?.kind,
    activeView?.id,
  ]);
  const [expanded, toggle] = useExpanded();
  const [drag, setDrag] = useState(null);
  const [drop, setDrop] = useState(null);
  const [menu, setMenu] = useState(null);

  // Le document ouvert est toujours visible : on déplie ses ancêtres.
  useEffect(() => {
    if (!activeDocId) return;
    let doc = tree.docById.get(activeDocId);
    const seen = new Set();
    let folderId = doc?.folderId;
    while (doc?.parentId && !seen.has(doc.parentId)) {
      seen.add(doc.parentId);
      toggle(doc.parentId, true);
      doc = tree.docById.get(doc.parentId);
      folderId = doc?.folderId || folderId;
    }
    let col = folderId ? tree.colById.get(folderId) : null;
    while (col) {
      toggle(col.id, true);
      col = col.parentId ? tree.colById.get(col.parentId) : null;
    }
  }, [activeDocId, tree, toggle]);

  const canDrag = perms.canEdit;

  const endDrag = () => {
    setDrag(null);
    setDrop(null);
  };

  const performDrop = async (target) => {
    const source = drag;
    endDrag();
    if (!source || !target) return;
    try {
      if (source.kind === "col") {
        if (target.kind !== "col" || target.zone === "inside") return;
        const parentId = target.col.parentId || null;
        if ((source.col.parentId || null) !== parentId) return;
        const siblings = (parentId ? tree.colById.get(parentId)?.children : tree.collections) || [];
        const ids = siblings.map((c) => c.id).filter((id) => id !== source.col.id);
        const at = ids.indexOf(target.col.id) + (target.zone === "after" ? 1 : 0);
        ids.splice(at, 0, source.col.id);
        await reorderKnowledgeFolders(parentId, ids);
      } else if (target.kind === "col") {
        await moveKbDocument(source.doc.id, {
          collectionId: target.col.id,
          parentId: null,
          index: target.col.documents.length,
        });
      } else if (target.kind === "root") {
        await moveKbDocument(source.doc.id, { collectionId: null, parentId: null });
      } else {
        const over = target.doc;
        if (over.id === source.doc.id) return;
        if (target.zone === "inside") {
          await moveKbDocument(source.doc.id, {
            collectionId: over.folderId,
            parentId: over.id,
            index: over.children.length,
          });
          toggle(over.id, true);
        } else {
          const parent = over.parentId ? tree.docById.get(over.parentId) : null;
          const siblings = parent
            ? parent.children
            : over.folderId && tree.colById.get(over.folderId)
              ? tree.colById.get(over.folderId).documents
              : tree.rootDocs;
          const ids = siblings.map((d) => d.id).filter((id) => id !== source.doc.id);
          const index = ids.indexOf(over.id) + (target.zone === "after" ? 1 : 0);
          await moveKbDocument(source.doc.id, {
            collectionId: over.folderId,
            parentId: over.parentId,
            index,
          });
        }
      }
      onTreeChanged();
    } catch (err) {
      toast.error(err.message || copy.moveFailed);
    }
  };

  const dropProps = (target, allowInside) =>
    canDrag
      ? {
          onDragOver: (event) => {
            if (!drag) return;
            if (drag.kind === "col" && target.kind !== "col") return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const zone =
              target.kind === "root"
                ? "inside"
                : dropZone(event, allowInside && drag.kind === "doc");
            const key = `${target.kind}:${target.doc?.id || target.col?.id || "root"}:${zone}`;
            if (drop?.key !== key)
              setDrop({ key, zone, id: target.doc?.id || target.col?.id || "root" });
          },
          onDragLeave: (event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setDrop(null);
          },
          onDrop: (event) => {
            event.preventDefault();
            const zone =
              target.kind === "root"
                ? "inside"
                : dropZone(event, allowInside && drag?.kind === "doc");
            performDrop({ ...target, zone });
          },
        }
      : {};

  const dropClass = (id) => {
    if (!drop || drop.id !== id) return "";
    return drop.zone === "before"
      ? styles.dropBefore
      : drop.zone === "after"
        ? styles.dropAfter
        : styles.dropInside;
  };

  const renderDoc = (doc, depth) => {
    const open = expanded.has(doc.id);
    const hasChildren = doc.children.length > 0;
    const active = doc.id === activeDocId;
    return (
      <div key={doc.id}>
        <div
          className={`${styles.treeRow} ${active ? styles.treeRowActive : ""} ${dropClass(doc.id)} ${drag?.doc?.id === doc.id ? styles.treeRowDragging : ""}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          draggable={canDrag}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", doc.id);
            setDrag({ kind: "doc", doc });
          }}
          onDragEnd={endDrag}
          onClick={() => onOpenDoc(doc.id, doc.title)}
          {...dropProps({ kind: "doc", doc }, true)}
        >
          <button
            type="button"
            className={`${styles.treeChevron} ${hasChildren ? "" : styles.treeChevronHidden}`}
            onClick={(event) => {
              event.stopPropagation();
              toggle(doc.id);
            }}
            tabIndex={-1}
          >
            <Icon
              icon="mdi:chevron-right"
              width={16}
              className={`${styles.chevronIcon} ${open ? styles.chevronIconOpen : ""}`}
            />
          </button>
          <span className={styles.treeIcon}>
            <KbIcon icon={doc.icon} emojiMap={emojiMap} size={16} />
          </span>
          <span className={styles.treeLabel}>{displayTitle(doc.title, copy)}</span>
          {doc.status === "draft" ? <span className={styles.draftDot} title={copy.draft} /> : null}
          {perms.canCreate ? (
            <button
              type="button"
              className={styles.treeAction}
              title={copy.newChildDoc}
              onClick={(event) => {
                event.stopPropagation();
                toggle(doc.id, true);
                onCreateDoc({ parentId: doc.id });
              }}
            >
              <Icon icon="mdi:plus" width={15} />
            </button>
          ) : null}
        </div>
        {open && hasChildren ? (
          <div className={styles.treeChildren}>
            {doc.children.map((child) => renderDoc(child, depth + 1))}
          </div>
        ) : null}
      </div>
    );
  };

  const renderCollection = (col, depth) => {
    const open = expanded.has(col.id);
    const active = activeView?.kind === "collection" && activeView.id === col.id;
    const color = collectionColor(col);
    return (
      <div key={col.id} className={depth === 0 ? styles.treeCollection : undefined}>
        <div
          className={`${styles.treeRow} ${styles.treeRowCollection} ${active ? styles.treeRowActive : ""} ${dropClass(col.id)}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          draggable={canDrag}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", col.id);
            setDrag({ kind: "col", col });
          }}
          onDragEnd={endDrag}
          onClick={() => {
            toggle(col.id, true);
            onOpenView({ kind: "collection", id: col.id });
          }}
          {...dropProps({ kind: "col", col }, true)}
        >
          <button
            type="button"
            className={styles.treeChevron}
            onClick={(event) => {
              event.stopPropagation();
              toggle(col.id);
            }}
            tabIndex={-1}
          >
            <Icon
              icon="mdi:chevron-right"
              width={16}
              className={`${styles.chevronIcon} ${open ? styles.chevronIconOpen : ""}`}
            />
          </button>
          <span className={styles.treeIcon} style={{ color }}>
            <KbIcon
              icon={col.icon}
              emojiMap={emojiMap}
              fallback={open ? "mdi:folder-open" : "mdi:folder"}
              size={16}
              color={color}
            />
          </span>
          <span className={styles.treeLabel}>{col.name}</span>
          {col.shared ? (
            <Icon
              icon="mdi:account-multiple-outline"
              width={14}
              className={styles.treeMeta}
              title={copy.shared}
            />
          ) : null}
          {perms.canCreate ? (
            <button
              type="button"
              className={styles.treeAction}
              title={copy.newDoc}
              onClick={(event) => {
                event.stopPropagation();
                toggle(col.id, true);
                onCreateDoc({ collectionId: col.id });
              }}
            >
              <Icon icon="mdi:plus" width={15} />
            </button>
          ) : null}
          {perms.canEdit ? (
            <button
              type="button"
              className={styles.treeAction}
              title={copy.more}
              onClick={(event) => {
                event.stopPropagation();
                setMenu({ anchor: event.currentTarget, col });
              }}
            >
              <Icon icon="mdi:dots-horizontal" width={15} />
            </button>
          ) : null}
        </div>
        {open ? (
          <div className={styles.treeChildren}>
            {col.children.map((child) => renderCollection(child, depth + 1))}
            {col.documents.map((doc) => renderDoc(doc, depth + 1))}
            {!col.documents.length && !col.children.length ? (
              <div className={styles.treeEmpty} style={{ paddingLeft: 38 + depth * 14 }}>
                {copy.emptyCollection}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  if (collapsed) {
    return (
      <aside className={`${styles.sidebar} ${styles.sidebarCollapsed}`}>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleCollapsed}
          title={copy.expandSidebar}
        >
          <Icon icon="mdi:chevron-double-right" width={20} />
        </button>
        <button type="button" className={styles.iconBtn} onClick={onSearch} title={copy.search}>
          <Icon icon="mdi:magnify" width={20} />
        </button>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={() => onOpenView({ kind: "home" })}
          title={copy.home}
        >
          <Icon icon="mdi:home-outline" width={20} />
        </button>
        {perms.canCreate ? (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => onCreateDoc({})}
            title={copy.newDoc}
          >
            <Icon icon="mdi:file-plus-outline" width={20} />
          </button>
        ) : null}
      </aside>
    );
  }

  const navItem = (kind, icon, label, count) => {
    const active = !activeDocId && activeView?.kind === kind;
    return (
      <button
        type="button"
        className={`${styles.navItem} ${active ? styles.navItemActive : ""}`}
        aria-current={active ? "page" : undefined}
        onClick={() => onOpenView({ kind })}
      >
        <Icon icon={icon} width={18} />
        <span>{label}</span>
        {count ? <span className={styles.navCount}>{count}</span> : null}
      </button>
    );
  };

  return (
    <aside className={styles.sidebar}>
      <div className={styles.sidebarHead}>
        <span className={styles.sidebarTitle}>
          <Icon icon="mdi:book-open-page-variant-outline" width={20} />
          {copy.title}
        </span>
        <button
          type="button"
          className={styles.iconBtnSm}
          onClick={onToggleCollapsed}
          title={copy.collapseSidebar}
        >
          <Icon icon="mdi:chevron-double-left" width={18} />
        </button>
      </div>

      <button type="button" className={styles.searchTrigger} onClick={onSearch}>
        <Icon icon="mdi:magnify" width={18} />
        <span>{copy.search}</span>
        <kbd>Ctrl K</kbd>
      </button>

      {perms.canCreate ? (
        <div className={styles.newDocRow}>
          <button type="button" className={styles.newDocBtn} onClick={() => onCreateDoc({})}>
            <Icon icon="mdi:plus" width={18} />
            {copy.newDoc}
          </button>
          <button
            type="button"
            className={styles.newDocCaret}
            onClick={(e) => onNewDocMenu(e.currentTarget)}
            title={copy.templates}
          >
            <Icon icon="mdi:chevron-down" width={18} />
          </button>
        </div>
      ) : null}

      <nav className={`${styles.nav} ${styles.navSliding}`} ref={navTrackRef}>
        <KbSlidingIndicator
          indicator={navIndicator}
          className={styles.navIndicator}
          instantClassName={styles.indicatorInstant}
        />
        {navItem("home", "mdi:home-outline", copy.home)}
        {navItem("starred", "mdi:star-outline", copy.starred, starred.length)}
        {perms.canEdit ? navItem("drafts", "mdi:file-document-edit-outline", copy.drafts) : null}
        {navItem("templates", "mdi:file-star-outline", copy.templates, templateCount)}
      </nav>

      <div className={styles.sidebarScroll}>
        {starred.length ? (
          <section className={styles.sidebarSection}>
            <div className={styles.sectionTitle}>{copy.starred}</div>
            {starred.slice(0, 8).map((doc) => (
              <div
                key={doc.id}
                className={`${styles.treeRow} ${doc.id === activeDocId ? styles.treeRowActive : ""}`}
                style={{ paddingLeft: 10 }}
                onClick={() => onOpenDoc(doc.id, doc.title)}
              >
                <span className={styles.treeIcon}>
                  <KbIcon icon={doc.icon} emojiMap={emojiMap} size={16} />
                </span>
                <span className={styles.treeLabel}>{displayTitle(doc.title, copy)}</span>
              </div>
            ))}
          </section>
        ) : null}

        <section className={styles.sidebarSection}>
          <div className={styles.sectionTitle}>
            <span>{copy.collections}</span>
            {perms.canEdit ? (
              <button
                type="button"
                className={styles.iconBtnSm}
                title={copy.newCollection}
                onClick={() => onNewCollection(null)}
              >
                <Icon icon="mdi:plus" width={16} />
              </button>
            ) : null}
          </div>
          {!tree.collections.length && !tree.rootDocs.length ? (
            <p className={styles.treeEmpty}>{copy.emptyTree}</p>
          ) : null}
          {tree.collections.map((col) => renderCollection(col, 0))}
          {tree.rootDocs.length ? (
            <div className={styles.treeCollection}>
              <div
                className={`${styles.treeRow} ${styles.treeRowCollection} ${dropClass("root")}`}
                style={{ paddingLeft: 8 }}
                onClick={() => toggle("__root")}
                {...dropProps({ kind: "root" }, true)}
              >
                <span className={styles.treeChevron}>
                  <Icon
                    icon="mdi:chevron-right"
                    width={16}
                    className={`${styles.chevronIcon} ${expanded.has("__root") ? styles.chevronIconOpen : ""}`}
                  />
                </span>
                <span className={styles.treeIcon}>
                  <Icon icon="mdi:folder-outline" width={16} />
                </span>
                <span className={styles.treeLabel}>{copy.noCollection}</span>
              </div>
              {expanded.has("__root") ? (
                <div className={styles.treeChildren}>
                  {tree.rootDocs.map((doc) => renderDoc(doc, 1))}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      <div className={styles.sidebarFoot}>
        {perms.canDelete ? (
          <button
            type="button"
            className={`${styles.navItem} ${!activeDocId && activeView?.kind === "trash" ? styles.navItemActive : ""}`}
            onClick={() => onOpenView({ kind: "trash" })}
          >
            <Icon icon="mdi:trash-can-outline" width={18} />
            <span>{copy.trash}</span>
          </button>
        ) : null}
        {perms.canCreate ? (
          <button type="button" className={styles.navItem} onClick={onImport}>
            <Icon icon="mdi:language-markdown-outline" width={18} />
            <span>{copy.importMarkdown}</span>
          </button>
        ) : null}
        <button type="button" className={styles.navItem} onClick={onEmojis}>
          <Icon icon="mdi:emoticon-cool-outline" width={18} />
          <span>{copy.customEmojis}</span>
        </button>
      </div>

      {menu ? (
        <KbPopover anchor={menu.anchor} onClose={() => setMenu(null)} align="start" width={240}>
          <KbMenuItem
            icon="mdi:pencil-outline"
            label={copy.editCollection}
            onClick={() => (setMenu(null), onEditCollection(menu.col))}
          />
          <KbMenuItem
            icon="mdi:folder-plus-outline"
            label={copy.newSubCollection}
            onClick={() => (setMenu(null), onNewCollection(menu.col.id))}
          />
          {perms.canCreate ? (
            <KbMenuItem
              icon="mdi:file-plus-outline"
              label={copy.newDoc}
              onClick={() => (setMenu(null), onCreateDoc({ collectionId: menu.col.id }))}
            />
          ) : null}
          {perms.canDelete ? (
            <>
              <div className={styles.menuSep} />
              <KbMenuItem
                icon="mdi:trash-can-outline"
                label={copy.deleteCollection}
                danger
                onClick={() => (setMenu(null), onDeleteCollection(menu.col))}
              />
            </>
          ) : null}
        </KbPopover>
      ) : null}
    </aside>
  );
}
