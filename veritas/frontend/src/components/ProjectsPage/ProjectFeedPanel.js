import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  deleteProjectCommunication,
  getProjectCommunications,
  postProjectNote,
  updateProjectCommunication,
} from "../../api/projects";
import { useAuthContext } from "../../contexts/AuthContext";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { sanitizeHtml } from "../../utils/sanitizeHtml";
import ConfirmModal from "../Misc/ConfirmModal/ConfirmModal";
import enterpriseStyles from "../EnterprisesPage/EnterpriseDetailPage.module.css";
import ProjectCommunicationModal, {
  CHANNEL_ICONS,
  htmlToPlainText,
} from "./ProjectCommunicationModal";
import styles from "./Projects.module.css";
import { formatProjects } from "./projectsI18n";

const FEED_TYPES = [
  { id: "all", icon: "mdi:forum-outline" },
  { id: "note", icon: "mdi:message-text-outline" },
  { id: "logged", icon: "mdi:notebook-edit-outline" },
  { id: "email", icon: "mdi:email-outline" },
];
const NO_TASK = "__none__";
const LEGACY_NOTES_CHANNEL = "notepad";
const DAY_MS = 24 * 60 * 60 * 1000;

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function entryKind(item) {
  if (item?.kind === "note" || item?.kind === "logged") return item.kind;
  return "email";
}

function initialsOf(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] || "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] || "" : "";
  return `${first}${last}`.toUpperCase();
}

function timeOf(item) {
  const value = new Date(item?.sent_at || 0).getTime();
  return Number.isNaN(value) ? 0 : value;
}

/** Entries oldest first, as in a chat. Ties keep the server order (newest first) reversed. */
export function sortFeedEntries(items) {
  return asList(items)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => timeOf(a.item) - timeOf(b.item) || b.index - a.index)
    .map(({ item }) => item);
}

/** Keeps the entries matching the type (`all`, `note`, `logged`, `email`) and task filters. */
export function filterFeedEntries(items, { type = "all", task = "" } = {}) {
  return asList(items).filter((item) => {
    if (type !== "all" && entryKind(item) !== type) return false;
    if (!task) return true;
    if (task === NO_TASK) return !item.step_id;
    return String(item.step_id || "") === String(task);
  });
}

/**
 * Project feed: information posted by the team (optionally tied to a task), exchanges logged by
 * hand and e-mails sent to the client, in one timeline. E-mails and logged exchanges are written
 * in ProjectCommunicationModal.
 */
export default function ProjectFeedPanel({ project, steps = [], copy, canEdit }) {
  const { formatDate, formatTime, formatLongDate } = useAppFormatters();
  const { user: currentUser } = useAuthContext() || {};
  const t = copy.detail.communication;
  const f = copy.detail.feed;
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("all");
  const [taskFilter, setTaskFilter] = useState("");
  const [draft, setDraft] = useState("");
  const [draftStepId, setDraftStepId] = useState("");
  const [posting, setPosting] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [modal, setModal] = useState({ open: false, mode: "email", editing: null });
  const scrollRef = useRef(null);
  const stickToBottomRef = useRef(true);

  const loadMessages = useCallback(async () => {
    if (!project?.id) return;
    try {
      setMessages(await getProjectCommunications(project.id));
    } catch {
      setMessages([]);
    } finally {
      setLoading(false);
    }
  }, [project?.id]);

  useEffect(() => {
    setLoading(true);
    stickToBottomRef.current = true;
    void loadMessages();
  }, [loadMessages]);

  const savedSteps = useMemo(
    () => steps.filter((step) => step?.id && !String(step.id).startsWith("tmp_")),
    [steps],
  );
  const stepNames = useMemo(
    () => new Map(savedSteps.map((step) => [String(step.id), step.name])),
    [savedSteps],
  );

  // A task filter pointing to a deleted task falls back to the whole feed.
  useEffect(() => {
    if (taskFilter && taskFilter !== NO_TASK && !stepNames.has(taskFilter)) setTaskFilter("");
    if (draftStepId && !stepNames.has(draftStepId)) setDraftStepId("");
  }, [stepNames, taskFilter, draftStepId]);

  const ordered = useMemo(() => sortFeedEntries(messages), [messages]);
  const byTask = useMemo(
    () => filterFeedEntries(ordered, { task: taskFilter }),
    [ordered, taskFilter],
  );
  const typeCounts = useMemo(() => {
    const counts = { all: byTask.length, note: 0, logged: 0, email: 0 };
    byTask.forEach((item) => {
      counts[entryKind(item)] += 1;
    });
    return counts;
  }, [byTask]);
  const visible = useMemo(
    () => filterFeedEntries(byTask, { type: typeFilter }),
    [byTask, typeFilter],
  );

  useLayoutEffect(() => {
    if (!stickToBottomRef.current || loading) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
    stickToBottomRef.current = false;
  }, [visible, loading]);

  const scrollToBottomNext = () => {
    stickToBottomRef.current = true;
  };

  const chooseTask = (value) => {
    setTaskFilter(value);
    if (value && value !== NO_TASK) setDraftStepId(value);
    scrollToBottomNext();
  };

  const handlePost = async () => {
    const text = draft.trim();
    if (!text || posting || !project?.id) return;
    setPosting(true);
    try {
      const created = await postProjectNote(project.id, {
        message: text,
        step_id: draftStepId || null,
      });
      setDraft("");
      if (typeFilter !== "all" && typeFilter !== "note") setTypeFilter("all");
      if (taskFilter && String(created?.step_id || "") !== taskFilter) {
        if (!(taskFilter === NO_TASK && !created?.step_id)) setTaskFilter("");
      }
      scrollToBottomNext();
      if (created?.id) setMessages((current) => [created, ...current]);
      else void loadMessages();
    } catch (error) {
      toast.error(error?.message || f.postFailed);
    } finally {
      setPosting(false);
    }
  };

  const startNoteEdit = (item) => {
    setEditingNote({
      id: item.id,
      text: htmlToPlainText(item.body_html),
      stepId: item.step_id && stepNames.has(String(item.step_id)) ? String(item.step_id) : "",
    });
  };

  const saveNoteEdit = async () => {
    if (!editingNote || savingEdit) return;
    const text = editingNote.text.trim();
    if (!text) return;
    setSavingEdit(true);
    try {
      const saved = await updateProjectCommunication(project.id, editingNote.id, {
        message: text,
        step_id: editingNote.stepId || null,
      });
      toast.success(f.updated);
      setEditingNote(null);
      if (saved?.id) {
        setMessages((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      } else void loadMessages();
    } catch (error) {
      toast.error(error?.message || f.postFailed);
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteProjectCommunication(project.id, pendingDelete.id);
      toast.success(pendingDelete.kind === "note" ? f.deleted : t.deleted);
      if (editingNote?.id === pendingDelete.id) setEditingNote(null);
      setMessages((current) => current.filter((item) => item.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch {
      toast.error(t.deleteFailed);
    } finally {
      setDeleting(false);
    }
  };

  const openModal = (mode, editing = null) => setModal({ open: true, mode, editing });

  const dayLabel = (value) => {
    const key = formatDate(value);
    if (key === formatDate(new Date())) return f.today;
    if (key === formatDate(new Date(Date.now() - DAY_MS))) return f.yesterday;
    return formatLongDate ? formatLongDate(value) : key;
  };

  const renderStepOptions = () =>
    savedSteps.map((step) => (
      <option key={step.id} value={step.id}>
        {step.name}
      </option>
    ));

  const renderStepChip = (item) => {
    const name = item.step_id ? stepNames.get(String(item.step_id)) : "";
    if (!name) return null;
    const active = taskFilter === String(item.step_id);
    return (
      <button
        type="button"
        className={`${styles.feedStepChip} ${active ? styles.feedStepChipOn : ""}`.trim()}
        onClick={() => chooseTask(active ? "" : String(item.step_id))}
        title={active ? f.showAllTasks : f.filterByTask}
      >
        <Icon icon="mdi:format-list-checks" aria-hidden />
        <span>{name}</span>
      </button>
    );
  };

  const renderEntryActions = (item, onEdit) =>
    canEdit ? (
      <span className={styles.feedEntryActions}>
        <button
          type="button"
          className={styles.feedIconBtn}
          onClick={onEdit}
          title={t.editEntry}
          aria-label={t.editEntry}
        >
          <Icon icon="mdi:pencil-outline" aria-hidden />
        </button>
        <button
          type="button"
          className={`${styles.feedIconBtn} ${styles.feedIconBtnDanger}`}
          onClick={() => setPendingDelete(item)}
          title={t.deleteEntry}
          aria-label={t.deleteEntry}
        >
          <Icon icon="mdi:trash-can-outline" aria-hidden />
        </button>
      </span>
    ) : null;

  const renderNote = (item) => {
    const mine = currentUser?.id && String(item.sent_by || "") === String(currentUser.id);
    const editing = editingNote?.id === item.id;
    const legacy = item.channel === LEGACY_NOTES_CHANNEL;
    return (
      <li
        key={item.id}
        className={`${styles.feedNote} ${mine ? styles.feedNoteMine : ""}`.trim()}
        data-kind="note"
      >
        <span className={styles.feedAvatar} aria-hidden>
          {legacy ? <Icon icon="mdi:note-text-outline" /> : initialsOf(item.sent_by_name)}
        </span>
        <div className={styles.feedNoteMain}>
          <div className={styles.feedNoteHead}>
            <strong className={styles.feedAuthor}>{item.sent_by_name || f.unknownAuthor}</strong>
            <span className={styles.feedTime}>{formatTime(item.sent_at)}</span>
            {item.updated_at ? <span className={styles.feedTime}>({t.edited})</span> : null}
            {legacy ? <span className={styles.feedLegacy}>{f.legacyNotes}</span> : null}
            {renderStepChip(item)}
            {editing ? null : renderEntryActions(item, () => startNoteEdit(item))}
          </div>
          {editing ? (
            <div className={styles.feedEditBox}>
              <textarea
                className={styles.feedEditArea}
                value={editingNote.text}
                maxLength={20000}
                aria-label={f.composerAria}
                autoFocus
                onChange={(event) =>
                  setEditingNote((current) => ({ ...current, text: event.target.value }))
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void saveNoteEdit();
                  } else if (event.key === "Escape") setEditingNote(null);
                }}
                disabled={savingEdit}
              />
              <div className={styles.feedEditActions}>
                <select
                  className={styles.feedSelect}
                  value={editingNote.stepId}
                  aria-label={f.composerStep}
                  onChange={(event) =>
                    setEditingNote((current) => ({ ...current, stepId: event.target.value }))
                  }
                  disabled={savingEdit}
                >
                  <option value="">{f.noTask}</option>
                  {renderStepOptions()}
                </select>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setEditingNote(null)}
                  disabled={savingEdit}
                >
                  {t.cancelEdit}
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => void saveNoteEdit()}
                  disabled={savingEdit || !editingNote.text.trim()}
                >
                  {savingEdit ? t.saving : t.save}
                </button>
              </div>
            </div>
          ) : (
            /* body_html is escaped plain text from the server; sanitized again here. */
            <div
              className={styles.feedNoteBody}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.body_html) }}
            />
          )}
        </div>
      </li>
    );
  };

  const renderExchange = (item) => {
    const logged = item.kind === "logged";
    const failed = !logged && item.status === "failed";
    const toList = asList(item.to_emails);
    const ccList = asList(item.cc_emails);
    const channelLabel = logged ? t.channels[item.channel] || t.channels.other : t.emailLabel;
    const directionLabel = logged && item.direction ? t.directionsShort[item.direction] : "";
    const details = [];
    if (logged && item.participants) {
      details.push(
        <span key="with">{formatProjects(t.withLabel, { names: item.participants })}</span>,
      );
    }
    if (!logged) {
      details.push(<span key="to">{formatProjects(t.recipients, { to: toList.join(", ") })}</span>);
      if (ccList.length) {
        details.push(<span key="cc">{formatProjects(t.ccLabel, { cc: ccList.join(", ") })}</span>);
      }
    }
    return (
      <li
        key={item.id}
        className={`${styles.messageItem} ${styles.feedExchange} ${logged ? styles.messageItemLogged : ""}`.trim()}
        data-kind={logged ? "logged" : "email"}
      >
        <span
          className={`${styles.messageIcon} ${failed ? styles.messageIconFailed : ""}`.trim()}
          aria-hidden
        >
          <Icon
            icon={
              logged
                ? CHANNEL_ICONS[item.channel] || CHANNEL_ICONS.other
                : "mdi:email-arrow-right-outline"
            }
          />
        </span>
        <div className={styles.messageMain}>
          <div className={styles.feedNoteHead}>
            <span className={styles.messageChannel}>
              {directionLabel ? `${channelLabel} · ${directionLabel}` : channelLabel}
            </span>
            <span className={styles.feedTime}>{formatTime(item.sent_at)}</span>
            {item.sent_by_name ? (
              <span className={styles.feedTime}>
                {formatProjects(t.sentBy, { name: item.sent_by_name })}
              </span>
            ) : null}
            {logged && item.updated_at ? (
              <span className={styles.feedTime}>({t.edited})</span>
            ) : null}
            {logged ? null : (
              <span
                className={`${styles.messageStatus} ${failed ? styles.messageStatusFailed : ""}`.trim()}
                title={failed ? item.error || "" : undefined}
              >
                <Icon
                  icon={failed ? "mdi:alert-circle-outline" : "mdi:check-circle-outline"}
                  aria-hidden
                />
                {failed ? t.statusFailed : t.statusSent}
              </span>
            )}
            {renderStepChip(item)}
            {logged ? renderEntryActions(item, () => openModal("log", item)) : null}
          </div>
          <strong className={styles.messageSubject}>{item.subject}</strong>
          {details.length ? <div className={styles.messageMeta}>{details}</div> : null}
          {item.body_html ? (
            <div
              className={styles.messageBody}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.body_html) }}
            />
          ) : null}
        </div>
      </li>
    );
  };

  const rows = [];
  let lastDay = "";
  visible.forEach((item) => {
    const day = formatDate(item.sent_at);
    if (day !== lastDay) {
      lastDay = day;
      rows.push(
        <li key={`day-${day}-${item.id}`} className={styles.feedDay}>
          <span>{dayLabel(item.sent_at)}</span>
        </li>,
      );
    }
    rows.push(item.kind === "note" ? renderNote(item) : renderExchange(item));
  });

  const filtered = typeFilter !== "all" || Boolean(taskFilter);

  return (
    <section className={`${enterpriseStyles.panel} ${styles.fillPanel} ${styles.feedPanel}`.trim()}>
      <div className={`${enterpriseStyles.panelHeader} ${styles.feedHeader}`.trim()}>
        <div className={`${enterpriseStyles.panelHeaderMain} ${styles.commHeaderMain}`.trim()}>
          <h2 className={enterpriseStyles.panelTitle}>
            <Icon
              icon="mdi:forum-outline"
              className={enterpriseStyles.panelTitleIcon}
              aria-hidden
            />
            {f.title}
          </h2>
          <p className={styles.sectionHint}>{f.hint}</p>
        </div>
        {canEdit ? (
          <div className={styles.feedHeaderActions}>
            <button type="button" className={styles.secondaryBtn} onClick={() => openModal("log")}>
              <Icon icon="mdi:notebook-edit-outline" aria-hidden />
              {t.modeLog}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => openModal("email")}
            >
              <Icon icon="mdi:email-edit-outline" aria-hidden />
              {f.writeClient}
            </button>
          </div>
        ) : null}
      </div>

      <div className={styles.feedFilters} role="toolbar" aria-label={f.filtersAria}>
        <div className={styles.feedTypeChips}>
          {FEED_TYPES.map((type) => {
            const selected = typeFilter === type.id;
            return (
              <button
                key={type.id}
                type="button"
                aria-pressed={selected}
                className={`${styles.feedTypeChip} ${selected ? styles.feedTypeChipOn : ""}`.trim()}
                onClick={() => {
                  setTypeFilter(type.id);
                  scrollToBottomNext();
                }}
              >
                <Icon icon={type.icon} aria-hidden />
                {f.types[type.id]}
                <span className={styles.feedTypeCount}>{typeCounts[type.id]}</span>
              </button>
            );
          })}
        </div>
        <select
          className={styles.feedSelect}
          value={taskFilter}
          aria-label={f.taskFilterAria}
          onChange={(event) => chooseTask(event.target.value)}
        >
          <option value="">{f.taskAll}</option>
          <option value={NO_TASK}>{f.taskNone}</option>
          {renderStepOptions()}
        </select>
      </div>

      <div
        ref={scrollRef}
        className={`${enterpriseStyles.panelBody} ${styles.fillPanelBody} ${styles.feedScroll}`.trim()}
      >
        {loading ? null : visible.length === 0 ? (
          <div className={styles.feedEmpty}>
            <Icon icon="mdi:forum-outline" aria-hidden />
            <p>{filtered ? f.emptyFiltered : canEdit ? f.empty : f.emptyReadOnly}</p>
            {filtered ? (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  setTypeFilter("all");
                  setTaskFilter("");
                  scrollToBottomNext();
                }}
              >
                {f.clearFilters}
              </button>
            ) : null}
          </div>
        ) : (
          <ul className={styles.feedList}>{rows}</ul>
        )}
      </div>

      {canEdit ? (
        <form
          className={styles.feedComposer}
          onSubmit={(event) => {
            event.preventDefault();
            void handlePost();
          }}
        >
          <textarea
            className={styles.feedComposerInput}
            value={draft}
            maxLength={20000}
            rows={2}
            placeholder={f.composerPlaceholder}
            aria-label={f.composerAria}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void handlePost();
              }
            }}
            disabled={posting}
          />
          <div className={styles.feedComposerBar}>
            <label className={styles.feedComposerStep}>
              <Icon icon="mdi:format-list-checks" aria-hidden />
              <select
                className={styles.feedSelect}
                value={draftStepId}
                aria-label={f.composerStep}
                onChange={(event) => setDraftStepId(event.target.value)}
                disabled={posting}
              >
                <option value="">{f.noTask}</option>
                {renderStepOptions()}
              </select>
            </label>
            <span className={styles.feedComposerHint}>{f.composerHint}</span>
            <button type="submit" className={styles.primaryBtn} disabled={posting || !draft.trim()}>
              <Icon icon={posting ? "mdi:loading" : "mdi:send"} aria-hidden />
              {posting ? f.publishing : f.publish}
            </button>
          </div>
        </form>
      ) : null}

      <ProjectCommunicationModal
        open={modal.open}
        mode={modal.mode}
        editing={modal.editing}
        project={project}
        steps={steps}
        copy={copy}
        canEdit={canEdit}
        onClose={() => setModal((current) => ({ ...current, open: false, editing: null }))}
        onSaved={() => {
          scrollToBottomNext();
          void loadMessages();
        }}
      />
      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === "note" ? f.deleteTitle : t.deleteTitle}
        message={
          pendingDelete?.kind === "note"
            ? f.deleteConfirm
            : formatProjects(t.deleteConfirm, { subject: pendingDelete?.subject || "" })
        }
        confirmLabel={t.deleteEntry}
        variant="danger"
        icon="mdi:trash-can-outline"
        loading={deleting}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />
    </section>
  );
}
