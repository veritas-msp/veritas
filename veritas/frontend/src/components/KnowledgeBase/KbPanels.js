import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { interpolate } from "../../i18n/translate";
import {
  deleteKnowledgeArticleComment,
  fetchKnowledgeArticleRevisions,
} from "../../api/knowledge/knowledgeBase";
import {
  createKbThread,
  deleteKbThread,
  updateKbThread,
} from "../../api/knowledge/knowledgeWorkspace";
import {
  KbIcon,
  displayTitle,
  formatDateTime,
  formatRelative,
  initials,
  userColor,
  wordCount,
} from "./kbUtils";
import styles from "./kb.module.css";

export function KbAvatar({ name, avatar, color, size = 26, title }) {
  return (
    <span
      className={styles.avatar}
      title={title || name}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: avatar ? undefined : color || userColor(name),
      }}
    >
      {avatar ? <img src={avatar} alt="" /> : initials(name)}
    </span>
  );
}

function Composer({ placeholder, onSubmit, autoFocus, initial = "", submitLabel, onCancel }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  const submit = async () => {
    const text = value.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await onSubmit(text);
      setValue("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={styles.composer}>
      <textarea
        ref={ref}
        rows={Math.min(8, Math.max(1, value.split("\n").length))}
        value={value}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") onCancel?.();
        }}
      />
      {value.trim() || onCancel ? (
        <div className={styles.composerActions}>
          {onCancel ? (
            <button type="button" className={styles.btnGhostSm} onClick={onCancel}>
              ✕
            </button>
          ) : null}
          <button
            type="button"
            className={styles.btnPrimarySm}
            onClick={submit}
            disabled={busy || !value.trim()}
          >
            {submitLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function CommentItem({ comment, copy, locale, canEdit, onEdit, onDelete }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className={styles.comment}>
      <KbAvatar name={comment.authorName} avatar={comment.authorAvatar} size={24} />
      <div className={styles.commentMain}>
        <div className={styles.commentHead}>
          <strong>{comment.authorName}</strong>
          <span title={formatDateTime(comment.createdAt, locale)}>
            {formatRelative(comment.createdAt, locale)}
            {comment.updatedAt ? ` · ${copy.edited}` : ""}
          </span>
          {canEdit && !editing ? (
            <span className={styles.commentTools}>
              <button
                type="button"
                className={styles.iconBtnSm}
                title={copy.edit}
                onClick={() => setEditing(true)}
              >
                <Icon icon="mdi:pencil-outline" width={14} />
              </button>
              <button
                type="button"
                className={styles.iconBtnSm}
                title={copy.deleteComment}
                onClick={onDelete}
              >
                <Icon icon="mdi:trash-can-outline" width={14} />
              </button>
            </span>
          ) : null}
        </div>
        {editing ? (
          <Composer
            autoFocus
            initial={comment.body}
            submitLabel={copy.save}
            onCancel={() => setEditing(false)}
            onSubmit={async (text) => {
              await onEdit(text);
              setEditing(false);
            }}
          />
        ) : (
          <div className={styles.commentBody}>{comment.body}</div>
        )}
      </div>
    </div>
  );
}

/** Agent discussions: threads anchored in the text or about the whole document. */
export function KbCommentsPanel({
  articleId,
  threads,
  setThreads,
  draft,
  onDraftDone,
  focusThreadId,
  copy,
  locale,
  userId,
  canModerate,
  editor,
}) {
  const [showResolved, setShowResolved] = useState(false);
  const listRef = useRef(null);
  const roots = useMemo(() => threads.filter((t) => !t.parentId), [threads]);
  const replies = useMemo(() => {
    const map = new Map();
    for (const t of threads)
      if (t.parentId) map.set(t.parentId, [...(map.get(t.parentId) || []), t]);
    return map;
  }, [threads]);
  const open = roots.filter((t) => !t.resolvedAt);
  const resolved = roots.filter((t) => t.resolvedAt);

  useEffect(() => {
    if (!focusThreadId) return;
    const target = resolved.some((t) => t.id === focusThreadId);
    if (target) setShowResolved(true);
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector(`[data-thread="${focusThreadId}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusThreadId]);

  const removeAnchor = (threadId) => {
    if (editor?.isEditable) editor.commands.removeKbComment(threadId);
  };

  const post = async (body, extra = {}) => {
    try {
      const thread = await createKbThread(articleId, { body, ...extra });
      setThreads((prev) => [...prev.filter((t) => t.id !== thread.id), thread]);
      return thread;
    } catch (err) {
      toast.error(err.message);
      throw err;
    }
  };

  const patch = async (threadId, payload) => {
    try {
      const thread = await updateKbThread(articleId, threadId, payload);
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? thread : t)));
      if (payload.resolved === true) removeAnchor(thread.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async (comment) => {
    try {
      await deleteKbThread(articleId, comment.id);
      setThreads((prev) => prev.filter((t) => t.id !== comment.id && t.parentId !== comment.id));
      if (!comment.parentId) removeAnchor(comment.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const scrollToAnchor = (threadId) => {
    const el = editor?.view?.dom?.querySelector(`[data-comment-id="${threadId}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("kb-comment-flash");
    setTimeout(() => el.classList.remove("kb-comment-flash"), 1200);
  };

  const renderThread = (thread) => (
    <article
      key={thread.id}
      data-thread={thread.id}
      className={`${styles.thread} ${thread.id === focusThreadId ? styles.threadFocus : ""} ${thread.resolvedAt ? styles.threadResolved : ""}`}
    >
      {thread.anchorText ? (
        <button
          type="button"
          className={styles.threadAnchor}
          onClick={() => scrollToAnchor(thread.id)}
        >
          {thread.anchorText}
        </button>
      ) : null}
      <CommentItem
        comment={thread}
        copy={copy}
        locale={locale}
        canEdit={thread.authorUserId === userId || canModerate}
        onEdit={(body) => patch(thread.id, { body })}
        onDelete={() => remove(thread)}
      />
      {(replies.get(thread.id) || []).map((reply) => (
        <CommentItem
          key={reply.id}
          comment={reply}
          copy={copy}
          locale={locale}
          canEdit={reply.authorUserId === userId || canModerate}
          onEdit={(body) => patch(reply.id, { body })}
          onDelete={() => remove(reply)}
        />
      ))}
      {thread.resolvedAt ? (
        <div className={styles.threadFooter}>
          <span className={styles.muted}>
            <Icon icon="mdi:check-circle" width={14} />{" "}
            {interpolate(copy.resolvedBy, { name: thread.resolvedByName || "—" })}
          </span>
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => patch(thread.id, { resolved: false })}
          >
            {copy.reopen}
          </button>
        </div>
      ) : (
        <div className={styles.threadFooter}>
          <Composer
            placeholder={copy.replyPlaceholder}
            submitLabel={copy.reply}
            onSubmit={(body) => post(body, { parentId: thread.id })}
          />
          <button
            type="button"
            className={styles.resolveBtn}
            title={copy.resolve}
            onClick={() => patch(thread.id, { resolved: true })}
          >
            <Icon icon="mdi:check" width={16} />
          </button>
        </div>
      )}
    </article>
  );

  return (
    <div className={styles.panelScroll} ref={listRef}>
      {draft ? (
        <article className={`${styles.thread} ${styles.threadFocus}`}>
          {draft.anchorText ? <div className={styles.threadAnchor}>{draft.anchorText}</div> : null}
          <Composer
            autoFocus
            placeholder={copy.commentPlaceholder}
            submitLabel={copy.comment}
            onCancel={() => {
              removeAnchor(draft.threadId);
              onDraftDone(null);
            }}
            onSubmit={async (body) => {
              const thread = await post(body, { id: draft.threadId, anchorText: draft.anchorText });
              onDraftDone(thread);
            }}
          />
        </article>
      ) : null}
      {!open.length && !draft ? <p className={styles.panelEmpty}>{copy.noComments}</p> : null}
      {open.map(renderThread)}
      {resolved.length ? (
        <button type="button" className={styles.linkBtn} onClick={() => setShowResolved((v) => !v)}>
          {showResolved
            ? copy.hideResolved
            : interpolate(copy.showResolved, { count: resolved.length })}
        </button>
      ) : null}
      {showResolved ? resolved.map(renderThread) : null}
      {!draft ? (
        <div className={styles.newThread}>
          <Composer
            placeholder={copy.commentPlaceholder}
            submitLabel={copy.comment}
            onSubmit={(body) => post(body)}
          />
        </div>
      ) : null}
    </div>
  );
}

export function KbHistoryPanel({ articleId, copy, locale, previewId, onPreview, refreshKey }) {
  const [revisions, setRevisions] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchKnowledgeArticleRevisions(articleId)
      .then((list) => !cancelled && setRevisions(list))
      .catch(() => !cancelled && setRevisions([]));
    return () => {
      cancelled = true;
    };
  }, [articleId, refreshKey]);
  if (!revisions) return <p className={styles.panelEmpty}>{copy.loading}</p>;
  if (!revisions.length) return <p className={styles.panelEmpty}>{copy.historyEmpty}</p>;
  return (
    <div className={styles.panelScroll}>
      <ol className={styles.timeline}>
        {revisions.map((rev, index) => (
          <li key={rev.id}>
            <button
              type="button"
              className={`${styles.timelineItem} ${previewId === rev.id ? styles.timelineItemActive : ""}`}
              onClick={() => onPreview(index === 0 ? null : rev)}
            >
              <KbAvatar name={rev.editorName || "?"} size={22} />
              <span className={styles.timelineText}>
                <strong>{copy.revisionKinds[rev.changeKind] || rev.changeKind}</strong>
                <span>
                  {rev.editorName || "—"} · {formatRelative(rev.createdAt, locale)}
                </span>
              </span>
              {index === 0 ? (
                <span className={styles.pill}>{copy.current}</span>
              ) : (
                <span className={styles.revNum}>#{rev.revision}</span>
              )}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function KbInfoPanel({
  article,
  meta,
  copy,
  locale,
  emojiMap,
  onOpenDoc,
  plainText,
  canEdit,
  onArticleChange,
}) {
  const words = wordCount(plainText);
  const removePortalComment = async (commentId) => {
    try {
      const next = await deleteKnowledgeArticleComment(article.id, commentId);
      onArticleChange?.(next);
    } catch (err) {
      toast.error(err.message);
    }
  };
  return (
    <div className={styles.panelScroll}>
      <dl className={styles.infoList}>
        <div>
          <dt>{copy.lastUpdate}</dt>
          <dd>
            {formatDateTime(article.updatedAt, locale)}
            {article.updatedByName ? ` · ${article.updatedByName}` : ""}
          </dd>
        </div>
        <div>
          <dt>{interpolate(copy.createdBy, { name: article.authorName || "—" })}</dt>
          <dd>{formatDateTime(article.createdAt, locale)}</dd>
        </div>
        <div>
          <dt>{interpolate(copy.words, { count: words })}</dt>
          <dd>{interpolate(copy.readingTime, { count: Math.max(1, Math.round(words / 220)) })}</dd>
        </div>
        <div>
          <dt>{interpolate(copy.viewsCount, { count: article.viewCount || 0 })}</dt>
          <dd>
            {article.ratingCount
              ? interpolate(copy.portalRatings, {
                  avg: Number(article.ratingAverage || 0).toFixed(1),
                  count: article.ratingCount,
                })
              : "—"}
          </dd>
        </div>
        {article.helpfulYes || article.helpfulNo ? (
          <div>
            <dt>
              {interpolate(copy.helpful, {
                yes: article.helpfulYes || 0,
                no: article.helpfulNo || 0,
              })}
            </dt>
          </div>
        ) : null}
      </dl>
      {meta?.viewers?.length ? (
        <section className={styles.infoSection}>
          <h4>{copy.readers}</h4>
          <ul className={styles.viewerList}>
            {meta.viewers.map((v) => (
              <li key={v.userId}>
                <KbAvatar name={v.name} avatar={v.avatar} size={22} />
                <span>{v.name}</span>
                <span className={styles.muted}>{formatRelative(v.lastViewedAt, locale)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {meta?.backlinks?.length ? (
        <section className={styles.infoSection}>
          <h4>{copy.backlinks}</h4>
          {meta.backlinks.map((doc) => (
            <button
              key={doc.id}
              type="button"
              className={styles.docLinkRow}
              onClick={() => onOpenDoc(doc.id)}
            >
              <KbIcon icon={doc.icon} emojiMap={emojiMap} size={16} />
              <span>{displayTitle(doc.title, copy)}</span>
            </button>
          ))}
        </section>
      ) : null}
      <section className={styles.infoSection}>
        <h4>{copy.portalComments}</h4>
        {article.comments?.length ? (
          article.comments.map((c) => (
            <div key={c.id} className={styles.comment}>
              <KbAvatar name={c.authorName || c.contactName || "?"} size={22} />
              <div className={styles.commentMain}>
                <div className={styles.commentHead}>
                  <strong>{c.authorName || c.contactName || "—"}</strong>
                  <span>{formatRelative(c.createdAt, locale)}</span>
                  {canEdit ? (
                    <span className={styles.commentTools}>
                      <button
                        type="button"
                        className={styles.iconBtnSm}
                        onClick={() => removePortalComment(c.id)}
                      >
                        <Icon icon="mdi:trash-can-outline" width={14} />
                      </button>
                    </span>
                  ) : null}
                </div>
                <div className={styles.commentBody}>{c.body}</div>
              </div>
            </div>
          ))
        ) : (
          <p className={styles.muted}>{copy.noPortalComments}</p>
        )}
      </section>
    </div>
  );
}
