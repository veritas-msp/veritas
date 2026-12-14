import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import { fetchTicketCommentRevisions } from "../../../api/tickets/tickets";
import { interpolate } from "../../../i18n/translate";
import { toRichPreviewHtml } from "../../../utils/sanitizeHtml";
import { CloseIcon } from "../../Misc/Icons/AppIcons";
import UiKitSlidingIndicator from "../../UiKit/components/UiKitSlidingIndicator";
import styles from "./TicketCommentHistoryModal.module.css";

const BLOCK_TAGS = new Set(["P", "DIV", "LI", "BR", "TR", "H1", "H2", "H3", "H4", "BLOCKQUOTE"]);

/** Texte brut lisible (sauts de ligne conservés) pour comparer deux versions. */
function toComparableText(raw) {
  const value = String(raw || "");
  if (!/[<>]/.test(value) || typeof DOMParser === "undefined") return value.trim();
  const doc = new DOMParser().parseFromString(value, "text/html");
  const parts = [];
  const walk = (node) => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        parts.push(child.nodeValue);
        return;
      }
      if (child.nodeType !== 1) return;
      if (child.tagName === "BR") {
        parts.push("\n");
        return;
      }
      if (child.tagName === "IMG") {
        parts.push(` [${child.getAttribute("alt") || "image"}] `);
        return;
      }
      walk(child);
      if (BLOCK_TAGS.has(child.tagName)) parts.push("\n");
    });
  };
  walk(doc.body);
  return parts
    .join("")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function tokenize(text) {
  return text.match(/\s+|[^\s]+/g) || [];
}

/** Diff mot à mot (LCS). Retourne des segments { type: "same" | "added" | "removed", text }. */
function diffWords(before, after) {
  const a = tokenize(before);
  const b = tokenize(after);
  // Garde-fou : au-delà, on affiche simplement ancien → nouveau.
  if (a.length * b.length > 400000) {
    return [
      { type: "removed", text: before },
      { type: "added", text: after },
    ];
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const lcs = new Uint32Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i * cols + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * cols + j + 1] + 1
          : Math.max(lcs[(i + 1) * cols + j], lcs[i * cols + j + 1]);
    }
  }
  const segments = [];
  const push = (type, text) => {
    const last = segments[segments.length - 1];
    if (last && last.type === type) last.text += text;
    else segments.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i += 1;
      j += 1;
    } else if (lcs[(i + 1) * cols + j] >= lcs[i * cols + j + 1]) {
      push("removed", a[i]);
      i += 1;
    } else {
      push("added", b[j]);
      j += 1;
    }
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return segments;
}

/** Libellé « modifié à 10:35 » (même jour) ou « modifié le 01/09/2026 08:12 ». */
export function getCommentEditedLabel(comment, copy) {
  const createdAt = new Date(comment?.created_at || 0);
  const updatedAt = new Date(comment?.updated_at || 0);
  if (Number.isNaN(updatedAt.getTime())) return "";
  const sameDay =
    !Number.isNaN(createdAt.getTime()) && createdAt.toDateString() === updatedAt.toDateString();
  return sameDay
    ? interpolate(copy.comment.editedAt, { time: copy.formatTime(comment.updated_at) })
    : interpolate(copy.comment.editedOn, { date: copy.formatDateTime(comment.updated_at) });
}

export default function TicketCommentHistoryModal({ open, ticketId, commentId, copy, onClose }) {
  const [state, setState] = useState({ loading: false, error: "", data: null });
  const [view, setView] = useState("diff");

  useEffect(() => {
    if (!open || !ticketId || !commentId) return undefined;
    let cancelled = false;
    setState({ loading: true, error: "", data: null });
    fetchTicketCommentRevisions(ticketId, commentId)
      .then((data) => {
        if (!cancelled) setState({ loading: false, error: "", data });
      })
      .catch((err) => {
        if (!cancelled) {
          setState({ loading: false, error: err?.message || copy.historyError, data: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, ticketId, commentId, copy.historyError]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  const versions = useMemo(() => {
    const list = Array.isArray(state.data?.versions) ? state.data.versions : [];
    return list
      .map((version, index) => {
        const text = toComparableText(version.content);
        const previous = index > 0 ? list[index - 1] : null;
        return {
          ...version,
          diff: previous ? diffWords(toComparableText(previous.content), text) : null,
          visibilityChanged: previous ? previous.is_internal !== version.is_internal : false,
        };
      })
      .reverse();
  }, [state.data]);

  if (!open) return null;

  const formatDate = copy.formatDateTime || ((value) => String(value || ""));
  const hasEdits = versions.length > 1;

  return createPortal(
    <div className={styles.overlay} onClick={onClose} role="presentation">
      <div
        className={styles.shell}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-comment-history-title"
      >
        <div className={styles.header}>
          <div className={styles.headerMain}>
            <span className={styles.iconWrap} aria-hidden>
              <Icon icon="mdi:history" />
            </span>
            <div className={styles.headerText}>
              <h2 id="ticket-comment-history-title" className={styles.title}>
                {copy.comment.historyTitle}
              </h2>
              {state.data ? (
                <p className={styles.subtitle}>
                  {interpolate(
                    versions.length === 1
                      ? copy.comment.historySubtitleSingle
                      : copy.comment.historySubtitle,
                    {
                      count: versions.length,
                      date: formatDate(state.data.created_at),
                    },
                  )}
                </p>
              ) : null}
            </div>
          </div>
          {hasEdits ? (
            <div className={styles.viewToggle} role="tablist">
              <UiKitSlidingIndicator variant="none" className={styles.viewToggleIndicator} />
              <button
                type="button"
                role="tab"
                aria-selected={view === "diff"}
                className={`${styles.viewToggleBtn} ${view === "diff" ? styles.viewToggleBtnActive : ""}`.trim()}
                onClick={() => setView("diff")}
              >
                {copy.comment.historyViewDiff}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "content"}
                className={`${styles.viewToggleBtn} ${view === "content" ? styles.viewToggleBtnActive : ""}`.trim()}
                onClick={() => setView("content")}
              >
                {copy.comment.historyViewContent}
              </button>
            </div>
          ) : null}
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label={copy.comment.historyClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className={styles.body}>
          {state.loading ? (
            <p className={styles.status}>
              <Icon icon="mdi:loading" className={styles.spin} /> {copy.comment.historyLoading}
            </p>
          ) : state.error ? (
            <p className={`${styles.status} ${styles.statusError}`.trim()}>{state.error}</p>
          ) : (
            <>
              {state.data?.history_incomplete ? (
                <p className={styles.notice}>
                  <Icon icon="mdi:information-outline" aria-hidden />
                  {copy.comment.historyIncomplete}
                </p>
              ) : null}
              <ol className={styles.timeline}>
                {versions.map((version) => {
                  const isOriginal = version.version === 1 && !state.data?.history_incomplete;
                  const showDiff = view === "diff" && version.diff;
                  return (
                    <li
                      key={version.id}
                      className={`${styles.version} ${version.is_current ? styles.versionCurrent : ""}`.trim()}
                    >
                      <span className={styles.dot} aria-hidden />
                      <div className={styles.versionCard}>
                        <div className={styles.versionHead}>
                          <span className={styles.versionLabel}>
                            {interpolate(copy.comment.historyVersion, { n: version.version })}
                          </span>
                          {version.is_current ? (
                            <span className={`${styles.badge} ${styles.badgeCurrent}`.trim()}>
                              {copy.comment.historyCurrent}
                            </span>
                          ) : null}
                          {isOriginal ? (
                            <span className={styles.badge}>{copy.comment.historyOriginal}</span>
                          ) : null}
                          {version.is_internal ? (
                            <span className={`${styles.badge} ${styles.badgePrivate}`.trim()}>
                              <Icon icon="mdi:lock-outline" aria-hidden />
                              {copy.comment.historyVisibilityPrivate}
                            </span>
                          ) : null}
                          <span className={styles.versionMeta}>
                            {version.author_name ? (
                              <strong className={styles.versionAuthor}>
                                {version.author_name}
                              </strong>
                            ) : null}
                            <time dateTime={version.published_at || undefined}>
                              {formatDate(version.published_at)}
                            </time>
                          </span>
                        </div>
                        {version.visibilityChanged ? (
                          <p className={styles.visibilityChange}>
                            <Icon
                              icon={version.is_internal ? "mdi:lock-outline" : "mdi:earth"}
                              aria-hidden
                            />
                            {version.is_internal
                              ? copy.comment.historyMadePrivate
                              : copy.comment.historyMadePublic}
                          </p>
                        ) : null}
                        {showDiff ? (
                          <div className={styles.diff}>
                            {version.diff.map((segment, index) =>
                              segment.type === "same" ? (
                                <span key={index}>{segment.text}</span>
                              ) : segment.type === "added" ? (
                                <ins key={index} className={styles.diffAdded}>
                                  {segment.text}
                                </ins>
                              ) : (
                                <del key={index} className={styles.diffRemoved}>
                                  {segment.text}
                                </del>
                              ),
                            )}
                          </div>
                        ) : String(version.content || "").trim() ? (
                          <div
                            className={styles.content}
                            dangerouslySetInnerHTML={{ __html: toRichPreviewHtml(version.content) }}
                          />
                        ) : (
                          <p className={styles.empty}>{copy.comment.historyEmpty}</p>
                        )}
                        {version.replaced_at ? (
                          <p className={styles.replacedAt}>
                            {interpolate(copy.comment.historyReplacedAt, {
                              date: formatDate(version.replaced_at),
                            })}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
