import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { fetchClientsList, fetchContactsList } from "../../api/clients";
import {
  fetchKnowledgeTagCatalog,
  publishKnowledgeArticle,
  unpublishKnowledgeArticle,
  updateKnowledgeArticle,
  updateKnowledgeArticlePublicLink,
  updateKnowledgeFolder,
  createKnowledgeFolder,
  fetchKnowledgeFolder,
} from "../../api/knowledgeBase";
import KnowledgeShareForm from "../KnowledgeBasePage/KnowledgeShareForm";
import { STANDARD_EMOJI_SECTIONS } from "../KnowledgeBasePage/knowledgeStandardEmojis";
import { COLLECTION_COLORS, KbIcon, displayTitle } from "./kbUtils";
import styles from "./kb.module.css";

export function KbModal({ title, onClose, children, footer, width = 560 }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      className={styles.modalBackdrop}
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div className={styles.modal} style={{ maxWidth: width }} role="dialog" aria-modal="true">
        <header className={styles.modalHeader}>
          <h2>{title}</h2>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="×">
            <Icon icon="mdi:close" width={20} />
          </button>
        </header>
        <div className={styles.modalBody}>{children}</div>
        {footer ? <footer className={styles.modalFooter}>{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Small floating menu anchored to a button. */
export function KbPopover({ anchor, onClose, children, align = "end", width = 260 }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    let left = align === "end" ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    const maxHeight = window.innerHeight - top - 12;
    if (maxHeight < 220) top = Math.max(8, rect.top - 6 - Math.min(420, rect.top - 16));
    setPos({ left, top });
  }, [anchor, align, width]);
  useEffect(() => {
    const onDown = (event) => {
      if (ref.current?.contains(event.target) || anchor?.contains(event.target)) return;
      onClose?.();
    };
    const onKey = (event) => event.key === "Escape" && onClose?.();
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [anchor, onClose]);
  if (!pos) return null;
  return createPortal(
    <div ref={ref} className={styles.popover} style={{ left: pos.left, top: pos.top, width }}>
      {children}
    </div>,
    document.body,
  );
}

export function KbMenuItem({ icon, label, onClick, danger, disabled, hint, checked }) {
  return (
    <button
      type="button"
      className={`${styles.menuItem} ${danger ? styles.menuItemDanger : ""}`}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon icon={icon} width={17} />
      <span className={styles.menuItemLabel}>{label}</span>
      {checked ? <Icon icon="mdi:check" width={16} className={styles.menuItemCheck} /> : null}
      {hint ? <kbd className={styles.menuKbd}>{hint}</kbd> : null}
    </button>
  );
}

export function KbIconPicker({ anchor, emojis = [], emojiMap, onPick, onClose, copy }) {
  const [section, setSection] = useState(STANDARD_EMOJI_SECTIONS[0]?.id);
  const current =
    STANDARD_EMOJI_SECTIONS.find((s) => s.id === section) || STANDARD_EMOJI_SECTIONS[0];
  return (
    <KbPopover anchor={anchor} onClose={onClose} align="start" width={320}>
      <div className={styles.iconPicker}>
        <div className={styles.iconPickerTabs}>
          {STANDARD_EMOJI_SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`${styles.iconBtn} ${s.id === section ? styles.iconBtnActive : ""}`}
              onClick={() => setSection(s.id)}
            >
              <Icon icon={s.icon} width={17} />
            </button>
          ))}
          {emojis.length ? (
            <button
              type="button"
              className={`${styles.iconBtn} ${section === "custom" ? styles.iconBtnActive : ""}`}
              onClick={() => setSection("custom")}
            >
              <Icon icon="mdi:star-face" width={17} />
            </button>
          ) : null}
        </div>
        <div className={styles.iconGrid}>
          {section === "custom"
            ? emojis.map((emoji) => (
                <button
                  key={emoji.id}
                  type="button"
                  title={`:${emoji.name}:`}
                  onClick={() => onPick(emoji.name)}
                >
                  <KbIcon icon={emoji.name} emojiMap={emojiMap} size={22} />
                </button>
              ))
            : current.emojis.map((char) => (
                <button key={char} type="button" onClick={() => onPick(char)}>
                  {char}
                </button>
              ))}
        </div>
        <button type="button" className={styles.linkBtn} onClick={() => onPick(null)}>
          {copy.removeIcon}
        </button>
      </div>
    </KbPopover>
  );
}

function useAudienceSources(enabled) {
  const [state, setState] = useState({ clients: [], contacts: [], tags: [], loading: true });
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    Promise.all([
      fetchClientsList().catch(() => []),
      fetchContactsList().catch(() => []),
      fetchKnowledgeTagCatalog().catch(() => []),
    ]).then(([clients, contacts, tags]) => {
      if (cancelled) return;
      setState({
        clients: Array.isArray(clients) ? clients : clients?.clients || [],
        contacts: Array.isArray(contacts) ? contacts : contacts?.contacts || [],
        tags,
        loading: false,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return state;
}

function audienceFrom(source) {
  return {
    visibleToAgents: source?.visibleToAgents !== false,
    visibleToAllClients: source?.visibleToAllClients === true,
    visibleToAllContacts: source?.visibleToAllContacts === true,
    clientIds: source?.clientIds || [],
    contactIds: source?.contactIds || [],
    clientTagIds: source?.clientTagIds || [],
    contactTagIds: source?.contactTagIds || [],
    inheritSharing: source?.inheritSharing !== false,
  };
}

function AudienceForm({ value, onChange, sources, shareCopy, inheritedFromText, showInherit }) {
  const set = (key) => (next) => onChange({ ...value, [key]: next });
  return (
    <KnowledgeShareForm
      copy={shareCopy}
      inheritedFromText={inheritedFromText}
      showInherit={showInherit}
      inheritSharing={value.inheritSharing}
      onInheritSharingChange={set("inheritSharing")}
      visibleToAgents={value.visibleToAgents}
      onVisibleToAgentsChange={set("visibleToAgents")}
      visibleToAllClients={value.visibleToAllClients}
      onVisibleToAllClientsChange={set("visibleToAllClients")}
      visibleToAllContacts={value.visibleToAllContacts}
      onVisibleToAllContactsChange={set("visibleToAllContacts")}
      clients={sources.clients}
      contacts={sources.contacts}
      clientIds={value.clientIds}
      contactIds={value.contactIds}
      onClientIdsChange={set("clientIds")}
      onContactIdsChange={set("contactIds")}
      clientTagIds={value.clientTagIds}
      contactTagIds={value.contactTagIds}
      onClientTagIdsChange={set("clientTagIds")}
      onContactTagIdsChange={set("contactTagIds")}
      tagCatalog={sources.tags}
      tagCatalogLoading={sources.loading}
    />
  );
}

/** Publication, portal audience, portal feedback and public link of a document. */
export function KbShareDialog({ article, copy, shareCopy, canEdit, onClose, onSaved }) {
  const sources = useAudienceSources(true);
  const [audience, setAudience] = useState(() => audienceFrom(article));
  const [feedback, setFeedback] = useState({
    ratingsEnabled: article.ratingsEnabled === true,
    commentsEnabled: article.commentsEnabled === true,
    commentsCompany: article.commentsCompany === true,
  });
  const [publicState, setPublicState] = useState({
    enabled: article.publicEnabled === true,
    token: article.publicToken || null,
  });
  const [busy, setBusy] = useState(false);
  const isDraft = article.status !== "published";
  const inherited = article.inheritedSharing;
  const publicUrl = publicState.token ? `${window.location.origin}/kb/${publicState.token}` : "";

  const payload = () => ({
    visibleToAgents: audience.visibleToAgents,
    visibleToAllClients: audience.visibleToAllClients,
    visibleToAllContacts: audience.visibleToAllContacts,
    clientIds: audience.clientIds,
    contactIds: audience.contactIds,
    clientTagIds: audience.clientTagIds,
    contactTagIds: audience.contactTagIds,
  });

  const save = async (publish) => {
    setBusy(true);
    try {
      let next = await updateKnowledgeArticle(article.id, {
        ...payload(),
        ...feedback,
        skipRevision: true,
      });
      if (publish) next = await publishKnowledgeArticle(article.id, payload());
      onSaved?.(next);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const unpublish = async () => {
    setBusy(true);
    try {
      const next = await unpublishKnowledgeArticle(article.id);
      onSaved?.(next);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePublic = async (patch) => {
    try {
      const next = await updateKnowledgeArticlePublicLink(article.id, patch);
      setPublicState({ enabled: next.publicEnabled === true, token: next.publicToken || null });
      onSaved?.(next);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <KbModal
      title={isDraft ? copy.publishTitle : copy.shareTitle}
      onClose={onClose}
      width={640}
      footer={
        canEdit ? (
          <>
            {!isDraft ? (
              <button type="button" className={styles.btnGhost} onClick={unpublish} disabled={busy}>
                <Icon icon="mdi:file-undo-outline" width={17} />
                {copy.unpublish}
              </button>
            ) : null}
            <span className={styles.flexSpacer} />
            <button type="button" className={styles.btnGhost} onClick={onClose}>
              {copy.cancel}
            </button>
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => save(isDraft)}
              disabled={busy}
            >
              {isDraft ? copy.publish : copy.save}
            </button>
          </>
        ) : null
      }
    >
      {isDraft ? <p className={styles.modalIntro}>{copy.publishIntro}</p> : null}
      <fieldset className={styles.fieldset} disabled={!canEdit}>
        <AudienceForm
          value={audience}
          onChange={setAudience}
          sources={sources}
          shareCopy={shareCopy}
          inheritedFromText={
            inherited?.folders?.length
              ? `${shareCopy.inheritedFrom}: ${inherited.folders.map((f) => f.name).join(" → ")}`
              : undefined
          }
        />
      </fieldset>
      <section className={styles.shareSection}>
        <h3>{copy.portalFeedback}</h3>
        {[
          ["ratingsEnabled", copy.ratingsEnabled],
          ["commentsEnabled", copy.commentsEnabled],
          ["commentsCompany", copy.commentsCompany],
        ].map(([key, label]) => (
          <label key={key} className={styles.checkRow}>
            <input
              type="checkbox"
              checked={feedback[key]}
              disabled={!canEdit || (key === "commentsCompany" && !feedback.commentsEnabled)}
              onChange={(e) => setFeedback((prev) => ({ ...prev, [key]: e.target.checked }))}
            />
            <span>{label}</span>
          </label>
        ))}
      </section>
      <section className={styles.shareSection}>
        <h3>{copy.publicLink}</h3>
        <p className={styles.muted}>{copy.publicLinkHint}</p>
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={publicState.enabled}
            disabled={!canEdit || isDraft}
            onChange={(e) => togglePublic({ enabled: e.target.checked })}
          />
          <span>{copy.publicLinkEnable}</span>
        </label>
        {publicState.enabled && publicUrl ? (
          <div className={styles.publicLinkRow}>
            <input readOnly value={publicUrl} onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() =>
                navigator.clipboard?.writeText(publicUrl).then(() => toast.success(copy.linkCopied))
              }
            >
              <Icon icon="mdi:content-copy" width={16} />
              {copy.copyLink}
            </button>
            {canEdit ? (
              <button
                type="button"
                className={styles.iconBtn}
                title={copy.publicLinkRotate}
                onClick={() => togglePublic({ enabled: true, rotate: true })}
              >
                <Icon icon="mdi:refresh" width={18} />
              </button>
            ) : null}
          </div>
        ) : null}
      </section>
    </KbModal>
  );
}

/** Create or edit a collection: name, icon, colour, description and portal audience. */
export function KbCollectionDialog({
  collection,
  parentId,
  copy,
  shareCopy,
  emojis,
  emojiMap,
  onClose,
  onSaved,
}) {
  const editing = Boolean(collection?.id);
  const [name, setName] = useState(collection?.name || "");
  const [description, setDescription] = useState(collection?.description || "");
  const [color, setColor] = useState(collection?.color || COLLECTION_COLORS[0]);
  const [icon, setIcon] = useState(collection?.icon || null);
  const [audience, setAudience] = useState(() => audienceFrom(collection));
  const [showSharing, setShowSharing] = useState(false);
  const [iconAnchor, setIconAnchor] = useState(null);
  const [busy, setBusy] = useState(false);
  const sources = useAudienceSources(showSharing);
  const [audienceLoaded, setAudienceLoaded] = useState(!editing);

  useEffect(() => {
    if (!showSharing || audienceLoaded || !collection?.id) return undefined;
    let cancelled = false;
    fetchKnowledgeFolder(collection.id)
      .then((data) => {
        if (cancelled) return;
        setAudience(audienceFrom(data?.folder || data));
        setAudienceLoaded(true);
      })
      .catch((err) => toast.error(err.message));
    return () => {
      cancelled = true;
    };
  }, [showSharing, audienceLoaded, collection?.id]);

  const submit = async (event) => {
    event?.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      let saved;
      if (editing) {
        saved = await updateKnowledgeFolder(collection.id, {
          name: name.trim(),
          description,
          color,
          icon,
          ...(showSharing && audienceLoaded ? audience : {}),
        });
      } else {
        saved = await createKnowledgeFolder({
          name: name.trim(),
          parentId: parentId || null,
          icon,
          color,
          description,
        });
        if (showSharing) saved = await updateKnowledgeFolder(saved.id, audience);
      }
      onSaved?.(saved?.folder || saved);
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KbModal
      title={editing ? copy.editCollection : parentId ? copy.newSubCollection : copy.newCollection}
      onClose={onClose}
      width={showSharing ? 640 : 480}
      footer={
        <>
          <span className={styles.flexSpacer} />
          <button type="button" className={styles.btnGhost} onClick={onClose}>
            {copy.cancel}
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={submit}
            disabled={busy || !name.trim()}
          >
            {editing ? copy.save : copy.create}
          </button>
        </>
      }
    >
      <form onSubmit={submit} className={styles.form}>
        <label className={styles.field}>
          <span>{copy.collectionName}</span>
          <div className={styles.nameRow}>
            <button
              type="button"
              className={styles.iconSwatch}
              style={{ color }}
              onClick={(e) => setIconAnchor(e.currentTarget)}
              title={copy.pickIcon}
            >
              <KbIcon
                icon={icon}
                emojiMap={emojiMap}
                fallback="mdi:folder"
                size={22}
                color={color}
              />
            </button>
            <input
              autoFocus
              value={name}
              maxLength={120}
              placeholder={copy.collectionNamePlaceholder}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        </label>
        <div className={styles.field}>
          <span>{copy.collectionColor}</span>
          <div className={styles.colorRow}>
            {COLLECTION_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`${styles.colorDot} ${c === color ? styles.colorDotActive : ""}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={c}
              />
            ))}
          </div>
        </div>
        <label className={styles.field}>
          <span>{copy.collectionDescription}</span>
          <textarea
            rows={3}
            value={description}
            placeholder={copy.collectionDescriptionPlaceholder}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <button type="button" className={styles.linkBtn} onClick={() => setShowSharing((v) => !v)}>
          <Icon icon={showSharing ? "mdi:chevron-down" : "mdi:chevron-right"} width={16} />
          {copy.collectionSharing}
        </button>
        {showSharing ? (
          <AudienceForm
            value={audience}
            onChange={setAudience}
            sources={sources}
            shareCopy={shareCopy}
            showInherit={Boolean(collection?.parentId || parentId)}
          />
        ) : null}
      </form>
      {iconAnchor ? (
        <KbIconPicker
          anchor={iconAnchor}
          emojis={emojis}
          emojiMap={emojiMap}
          copy={copy}
          onClose={() => setIconAnchor(null)}
          onPick={(value) => {
            setIcon(value);
            setIconAnchor(null);
          }}
        />
      ) : null}
    </KbModal>
  );
}

/** Pick a new place for a document: a collection, or under another document. */
export function KbMoveDialog({ docId, tree, copy, emojiMap, onClose, onMove }) {
  const [filter, setFilter] = useState("");
  const blocked = useMemo(() => {
    const out = new Set([docId]);
    const walk = (doc) => doc.children.forEach((child) => (out.add(child.id), walk(child)));
    const self = tree.docById.get(docId);
    if (self) walk(self);
    return out;
  }, [docId, tree]);

  const rows = useMemo(() => {
    const out = [];
    const q = filter.trim().toLowerCase();
    const pushDocs = (docs, depth, collectionId) => {
      for (const doc of docs) {
        if (blocked.has(doc.id)) continue;
        out.push({ kind: "doc", doc, depth, collectionId });
        pushDocs(doc.children, depth + 1, collectionId);
      }
    };
    const pushCols = (cols, depth) => {
      for (const col of cols) {
        out.push({ kind: "col", col, depth });
        pushDocs(col.documents, depth + 1, col.id);
        pushCols(col.children, depth + 1);
      }
    };
    pushCols(tree.collections, 0);
    out.push({ kind: "col", col: { id: null, name: copy.noCollection }, depth: 0 });
    pushDocs(tree.rootDocs, 1, null);
    if (!q) return out;
    return out.filter((row) =>
      String(row.kind === "doc" ? row.doc.title : row.col.name)
        .toLowerCase()
        .includes(q),
    );
  }, [tree, blocked, filter, copy]);

  return (
    <KbModal title={copy.moveTo} onClose={onClose} width={480}>
      <input
        autoFocus
        className={styles.searchInput}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={copy.search}
      />
      <div className={styles.moveList}>
        {rows.map((row) => (
          <button
            key={row.kind === "doc" ? row.doc.id : `c-${row.col.id}`}
            type="button"
            className={styles.moveRow}
            style={{ paddingLeft: 10 + row.depth * 18 }}
            onClick={() =>
              onMove(
                row.kind === "doc"
                  ? { collectionId: row.collectionId, parentId: row.doc.id }
                  : { collectionId: row.col.id, parentId: null },
              )
            }
          >
            {row.kind === "doc" ? (
              <KbIcon icon={row.doc.icon} emojiMap={emojiMap} size={16} />
            ) : (
              <KbIcon
                icon={row.col.icon}
                emojiMap={emojiMap}
                fallback="mdi:folder"
                size={16}
                color={row.col.color}
              />
            )}
            <span>{row.kind === "doc" ? displayTitle(row.doc.title, copy) : row.col.name}</span>
          </button>
        ))}
      </div>
    </KbModal>
  );
}
