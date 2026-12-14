import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { interpolate } from "../../i18n/translate";
import { permanentlyDeleteKnowledgeArticle } from "../../api/knowledge/knowledgeBase";
import { fetchKbTrash, restoreKbDocument, searchKb } from "../../api/knowledge/knowledgeWorkspace";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import { KbModal } from "./KbDialogs";
import { KbIcon, collectionColor, displayTitle, formatRelative } from "./kbUtils";
import styles from "./kb.module.css";
import { KbTabBar } from "./KbSlidingIndicator";

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Wraps the searched words in <mark>, without any HTML injection. */
function Highlighted({ text, query }) {
  const terms = String(query || "")
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .map(escapeRegExp);
  if (!terms.length) return text;
  const parts = String(text || "").split(new RegExp(`(${terms.join("|")})`, "gi"));
  return parts.map((part, i) =>
    i % 2 === 1 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>,
  );
}

function KbDocRow({ doc, copy, locale, emojiMap, onOpen, meta, actions }) {
  return (
    <div
      className={styles.docRow}
      onClick={() => onOpen(doc.id, doc.title)}
      role="button"
      tabIndex={0}
    >
      <span className={styles.docRowIcon}>
        <KbIcon icon={doc.icon} emojiMap={emojiMap} size={20} />
      </span>
      <span className={styles.docRowMain}>
        <span className={styles.docRowTitle}>
          {displayTitle(doc.title, copy)}
          {doc.status === "draft" ? (
            <span className={styles.badgeDraftSm}>{copy.draft}</span>
          ) : null}
          {doc.isTemplate ? <span className={styles.badgeTemplateSm}>{copy.template}</span> : null}
        </span>
        {doc.excerpt ? <span className={styles.docRowExcerpt}>{doc.excerpt}</span> : null}
      </span>
      <span className={styles.docRowMeta}>
        {meta ??
          (doc.updatedByName
            ? `${doc.updatedByName} · ${formatRelative(doc.updatedAt, locale)}`
            : formatRelative(doc.updatedAt, locale))}
      </span>
      {actions ? (
        <span className={styles.docRowActions} onClick={(e) => e.stopPropagation()}>
          {actions}
        </span>
      ) : null}
    </div>
  );
}

export function KbHome({ home, user, copy, locale, emojiMap, onOpenDoc, onCreateDoc, perms }) {
  const [tab, setTab] = useState("updated");
  if (!home)
    return (
      <div className={styles.docSkeleton}>
        <div />
        <div />
        <div />
      </div>
    );
  const name = String(user?.username || user?.email || "").replace(/@.*/, "");
  const lists = {
    updated: home.recentUpdated,
    drafts: home.drafts,
    starred: home.starred,
  };
  const empties = { updated: copy.nothingYet, drafts: copy.noDrafts, starred: copy.noStarred };
  const list = lists[tab] || [];
  return (
    <div className={styles.viewPage}>
      <header className={styles.homeHero}>
        <div>
          <h1>
            {copy.greeting}
            {name ? `, ${name}` : ""} 👋
          </h1>
          <p>{copy.homeIntro}</p>
        </div>
        <div className={styles.statRow}>
          <div className={styles.stat}>
            <strong>{home.stats?.published ?? 0}</strong>
            <span>{copy.statPublished}</span>
          </div>
          {perms.canEdit ? (
            <div className={styles.stat}>
              <strong>{home.stats?.drafts ?? 0}</strong>
              <span>{copy.statDrafts}</span>
            </div>
          ) : null}
          <div className={styles.stat}>
            <strong>{home.stats?.updated_week ?? 0}</strong>
            <span>{copy.statWeek}</span>
          </div>
        </div>
      </header>

      {home.recentViewed?.length ? (
        <section className={styles.viewSection}>
          <h2>{copy.recentViewed}</h2>
          <div className={styles.cardGrid}>
            {home.recentViewed.slice(0, 8).map((doc) => (
              <button
                key={doc.id}
                type="button"
                className={styles.docCard}
                onClick={() => onOpenDoc(doc.id, doc.title)}
              >
                <span className={styles.docCardIcon}>
                  <KbIcon icon={doc.icon} emojiMap={emojiMap} size={22} />
                </span>
                <strong>{displayTitle(doc.title, copy)}</strong>
                <span className={styles.docCardExcerpt}>{doc.excerpt}</span>
                <span className={styles.docCardMeta}>
                  {interpolate(copy.viewedAgo, { when: formatRelative(doc.lastViewedAt, locale) })}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className={styles.viewSection}>
        <KbTabBar
          activeKey={tab}
          className={`${styles.tabs} ${styles.tabsSliding}`}
          indicatorClassName={styles.tabIndicator}
          instantClassName={styles.indicatorInstant}
        >
          {[
            ["updated", copy.recentUpdated],
            ...(perms.canEdit ? [["drafts", copy.myDrafts]] : []),
            ["starred", copy.starred],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${styles.tab} ${tab === id ? styles.tabActive : ""}`}
              aria-current={tab === id ? "true" : undefined}
              onClick={() => setTab(id)}
            >
              {label}
              {lists[id]?.length ? (
                <span className={styles.tabCount}>{lists[id].length}</span>
              ) : null}
            </button>
          ))}
          <span className={styles.flexSpacer} />
          {perms.canCreate ? (
            <button type="button" className={styles.btnPrimary} onClick={() => onCreateDoc({})}>
              <Icon icon="mdi:plus" width={17} />
              {copy.newDoc}
            </button>
          ) : null}
        </KbTabBar>
        {list.length ? (
          <div className={styles.docList}>
            {list.map((doc) => (
              <KbDocRow
                key={doc.id}
                doc={doc}
                copy={copy}
                locale={locale}
                emojiMap={emojiMap}
                onOpen={onOpenDoc}
              />
            ))}
          </div>
        ) : (
          <p className={styles.viewEmpty}>{empties[tab]}</p>
        )}
      </section>
    </div>
  );
}

export function KbCollectionView({
  collection,
  tree,
  copy,
  locale,
  emojiMap,
  perms,
  onOpenDoc,
  onCreateDoc,
  onEdit,
  onOpenCollection,
}) {
  const [sort, setSort] = useState("manual");
  const docs = useMemo(() => {
    const list = [...(collection?.documents || [])];
    if (sort === "recent") list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    if (sort === "alpha")
      list.sort((a, b) => displayTitle(a.title, copy).localeCompare(displayTitle(b.title, copy)));
    return list;
  }, [collection, sort, copy]);

  if (!collection) return <p className={styles.viewEmpty}>{copy.docNotFound}</p>;
  const color = collectionColor(collection);
  const countAll = (doc) => doc.children.reduce((sum, child) => sum + 1 + countAll(child), 0);
  const parent = collection.parentId ? tree.colById.get(collection.parentId) : null;

  return (
    <div className={styles.viewPage}>
      {parent ? (
        <nav className={styles.breadcrumb}>
          <button type="button" onClick={() => onOpenCollection(parent.id)}>
            <KbIcon
              icon={parent.icon}
              emojiMap={emojiMap}
              fallback="mdi:folder"
              size={15}
              color={parent.color}
            />
            <span>{parent.name}</span>
          </button>
          <span className={styles.breadcrumbCurrent}>{collection.name}</span>
        </nav>
      ) : null}
      <header className={styles.collectionHero} style={{ "--kb-col": color }}>
        <span className={styles.collectionHeroIcon}>
          <KbIcon
            icon={collection.icon}
            emojiMap={emojiMap}
            fallback="mdi:folder"
            size={34}
            color={color}
          />
        </span>
        <div className={styles.collectionHeroText}>
          <h1>{collection.name}</h1>
          {collection.description ? <p>{collection.description}</p> : null}
          {collection.shared ? (
            <span className={styles.sharedPill}>
              <Icon icon="mdi:account-multiple-outline" width={14} /> {copy.shared}
            </span>
          ) : null}
        </div>
        <div className={styles.collectionHeroActions}>
          {perms.canEdit ? (
            <button type="button" className={styles.btnGhost} onClick={() => onEdit(collection)}>
              <Icon icon="mdi:cog-outline" width={17} />
              {copy.editCollection}
            </button>
          ) : null}
          {perms.canCreate ? (
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => onCreateDoc({ collectionId: collection.id })}
            >
              <Icon icon="mdi:plus" width={17} />
              {copy.newDoc}
            </button>
          ) : null}
        </div>
      </header>

      {collection.children.length ? (
        <section className={styles.viewSection}>
          <div className={styles.cardGrid}>
            {collection.children.map((child) => (
              <button
                key={child.id}
                type="button"
                className={styles.colCard}
                onClick={() => onOpenCollection(child.id)}
                style={{ "--kb-col": collectionColor(child) }}
              >
                <KbIcon
                  icon={child.icon}
                  emojiMap={emojiMap}
                  fallback="mdi:folder"
                  size={22}
                  color={collectionColor(child)}
                />
                <strong>{child.name}</strong>
                <span className={styles.muted}>{child.documents.length}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className={styles.viewSection}>
        <KbTabBar
          activeKey={sort}
          className={`${styles.tabs} ${styles.tabsSliding}`}
          indicatorClassName={styles.tabIndicator}
          instantClassName={styles.indicatorInstant}
        >
          {[
            ["manual", copy.collectionDocs],
            ["recent", copy.collectionRecent],
            ["alpha", "A → Z"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${styles.tab} ${sort === id ? styles.tabActive : ""}`}
              aria-current={sort === id ? "true" : undefined}
              onClick={() => setSort(id)}
            >
              {label}
            </button>
          ))}
        </KbTabBar>
        {docs.length ? (
          <div className={styles.docList}>
            {docs.map((doc) => {
              const nested = countAll(doc);
              return (
                <KbDocRow
                  key={doc.id}
                  doc={doc}
                  copy={copy}
                  locale={locale}
                  emojiMap={emojiMap}
                  onOpen={onOpenDoc}
                  meta={
                    <>
                      {nested ? (
                        <span className={styles.nestedCount}>
                          <Icon icon="mdi:file-tree-outline" width={14} /> {nested}
                        </span>
                      ) : null}
                      {formatRelative(doc.updatedAt, locale)}
                    </>
                  }
                />
              );
            })}
          </div>
        ) : (
          <div className={styles.emptyCard}>
            <Icon icon="mdi:file-document-plus-outline" width={36} />
            <p>{copy.emptyCollection}</p>
            {perms.canCreate ? (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => onCreateDoc({ collectionId: collection.id })}
              >
                {copy.newDoc}
              </button>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

export function KbListView({ title, icon, docs, empty, copy, locale, emojiMap, onOpenDoc }) {
  return (
    <div className={styles.viewPage}>
      <header className={styles.viewHeader}>
        <Icon icon={icon} width={26} />
        <h1>{title}</h1>
      </header>
      {docs?.length ? (
        <div className={styles.docList}>
          {docs.map((doc) => (
            <KbDocRow
              key={doc.id}
              doc={doc}
              copy={copy}
              locale={locale}
              emojiMap={emojiMap}
              onOpen={onOpenDoc}
            />
          ))}
        </div>
      ) : (
        <p className={styles.viewEmpty}>{empty}</p>
      )}
    </div>
  );
}

export function KbTrashView({ copy, locale, emojiMap, onOpenDoc, onChanged }) {
  const [docs, setDocs] = useState(null);
  const [purging, setPurging] = useState(null);
  const load = () =>
    fetchKbTrash()
      .then(setDocs)
      .catch((err) => {
        toast.error(err.message);
        setDocs([]);
      });
  useEffect(() => {
    load();
  }, []);

  const restore = async (doc) => {
    try {
      await restoreKbDocument(doc.id);
      toast.success(copy.restored);
      load();
      onChanged();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const purge = async () => {
    const doc = purging;
    setPurging(null);
    try {
      await permanentlyDeleteKnowledgeArticle(doc.id);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className={styles.viewPage}>
      <header className={styles.viewHeader}>
        <Icon icon="mdi:trash-can-outline" width={26} />
        <h1>{copy.trash}</h1>
      </header>
      <p className={styles.muted}>{copy.trashIntro}</p>
      {docs === null ? (
        <p className={styles.viewEmpty}>{copy.loading}</p>
      ) : docs.length ? (
        <div className={styles.docList}>
          {docs.map((doc) => (
            <KbDocRow
              key={doc.id}
              doc={doc}
              copy={copy}
              locale={locale}
              emojiMap={emojiMap}
              onOpen={onOpenDoc}
              meta={interpolate(copy.deletedBy, {
                when: formatRelative(doc.deletedAt, locale),
                name: doc.deletedByName || "—",
              })}
              actions={
                <>
                  <button type="button" className={styles.btnGhostSm} onClick={() => restore(doc)}>
                    <Icon icon="mdi:restore" width={15} />
                    {copy.restore}
                  </button>
                  <button
                    type="button"
                    className={`${styles.btnGhostSm} ${styles.dangerText}`}
                    onClick={() => setPurging(doc)}
                  >
                    <Icon icon="mdi:delete-forever-outline" width={15} />
                    {copy.purge}
                  </button>
                </>
              }
            />
          ))}
        </div>
      ) : (
        <p className={styles.viewEmpty}>{copy.trashEmpty}</p>
      )}
      <ConfirmModal
        open={Boolean(purging)}
        title={copy.purge}
        message={interpolate(copy.purgeConfirm, { title: displayTitle(purging?.title, copy) })}
        confirmLabel={copy.purge}
        cancelLabel={copy.cancel}
        variant="danger"
        icon="mdi:delete-forever-outline"
        onClose={() => setPurging(null)}
        onConfirm={purge}
      />
    </div>
  );
}

export function KbSearchDialog({ tree, copy, locale, emojiMap, onOpenDoc, onClose }) {
  const [q, setQ] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      searchKb(query, collectionId || undefined)
        .then((list) => !cancelled && (setResults(list), setIndex(0)))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setLoading(false));
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, collectionId]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const open = (doc) => {
    onClose();
    onOpenDoc(doc.id, doc.title);
  };

  const flatCollections = useMemo(() => {
    const out = [];
    const walk = (cols, depth) =>
      cols.forEach((col) => {
        out.push({ id: col.id, label: `${"— ".repeat(depth)}${col.name}` });
        walk(col.children, depth + 1);
      });
    walk(tree.collections, 0);
    return out;
  }, [tree]);

  return (
    <KbModal title={copy.search} onClose={onClose} width={720}>
      <div className={styles.searchBar}>
        <Icon icon="mdi:magnify" width={20} />
        <input
          autoFocus
          value={q}
          placeholder={copy.searchPlaceholder}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && results[index]) {
              open(results[index]);
            }
          }}
        />
        {loading ? <Icon icon="mdi:loading" width={18} className={styles.spin} /> : null}
        <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
          <option value="">{copy.searchAllCollections}</option>
          {flatCollections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.searchResults} ref={listRef}>
        {q.trim().length < 2 ? (
          <p className={styles.muted}>{copy.searchHint}</p>
        ) : !results.length && !loading ? (
          <p className={styles.muted}>{interpolate(copy.searchEmpty, { q: q.trim() })}</p>
        ) : (
          results.map((doc, i) => (
            <button
              key={doc.id}
              type="button"
              data-index={i}
              className={`${styles.searchResult} ${i === index ? styles.searchResultActive : ""}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => open(doc)}
            >
              <span className={styles.docRowIcon}>
                <KbIcon icon={doc.icon} emojiMap={emojiMap} size={20} />
              </span>
              <span className={styles.docRowMain}>
                <span className={styles.docRowTitle}>
                  <span>
                    <Highlighted text={displayTitle(doc.title, copy)} query={q} />
                  </span>
                  {doc.status === "draft" ? (
                    <span className={styles.badgeDraftSm}>{copy.draft}</span>
                  ) : null}
                </span>
                <span className={styles.searchSnippet}>
                  <Highlighted text={doc.snippet} query={q} />
                </span>
                <span className={styles.searchMeta}>
                  {doc.folderName ? `${doc.folderName} · ` : ""}
                  {formatRelative(doc.updatedAt, locale)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </KbModal>
  );
}
