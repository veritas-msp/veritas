import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BubbleMenu, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import Underline from "@tiptap/extension-underline";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import { Markdown } from "tiptap-markdown";
import { ySyncPluginKey } from "y-prosemirror";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { interpolate } from "../../i18n/translate";
import { resolveKnowledgeAssetUrl, uploadKnowledgeAsset } from "../../api/knowledgeBase";
import { KNOWLEDGE_EDITOR_NODES, toVideoEmbedSrc } from "../KnowledgeBasePage/knowledgeEditorNodes";
import { CommentMark, KbImage, KbShortcuts } from "./kbEditorExtensions";
import { KbIcon, displayTitle } from "./kbUtils";
import styles from "./kb.module.css";

function slashItems(copy) {
  const s = copy.slash;
  return [
    {
      id: "text",
      group: "basic",
      label: s.text,
      icon: "mdi:format-text",
      md: "",
      run: (e) => e.chain().focus().setParagraph().run(),
    },
    {
      id: "h1",
      group: "basic",
      label: s.h1,
      icon: "mdi:format-header-1",
      md: "#",
      run: (e) => e.chain().focus().setHeading({ level: 1 }).run(),
    },
    {
      id: "h2",
      group: "basic",
      label: s.h2,
      icon: "mdi:format-header-2",
      md: "##",
      run: (e) => e.chain().focus().setHeading({ level: 2 }).run(),
    },
    {
      id: "h3",
      group: "basic",
      label: s.h3,
      icon: "mdi:format-header-3",
      md: "###",
      run: (e) => e.chain().focus().setHeading({ level: 3 }).run(),
    },
    {
      id: "bullet",
      group: "lists",
      label: s.bullet,
      icon: "mdi:format-list-bulleted",
      md: "-",
      run: (e) => e.chain().focus().toggleBulletList().run(),
    },
    {
      id: "ordered",
      group: "lists",
      label: s.ordered,
      icon: "mdi:format-list-numbered",
      md: "1.",
      run: (e) => e.chain().focus().toggleOrderedList().run(),
    },
    {
      id: "todo",
      group: "lists",
      label: s.todo,
      icon: "mdi:checkbox-marked-outline",
      md: "[ ]",
      run: (e) => e.chain().focus().toggleTaskList().run(),
    },
    {
      id: "quote",
      group: "blocks",
      label: s.quote,
      icon: "mdi:format-quote-close",
      md: ">",
      run: (e) => e.chain().focus().toggleBlockquote().run(),
    },
    {
      id: "code",
      group: "blocks",
      label: s.code,
      icon: "mdi:code-braces",
      md: "```",
      run: (e) => e.chain().focus().toggleCodeBlock().run(),
    },
    {
      id: "divider",
      group: "blocks",
      label: s.divider,
      icon: "mdi:minus",
      md: "---",
      run: (e) => e.chain().focus().setHorizontalRule().run(),
    },
    {
      id: "table",
      group: "blocks",
      label: s.table,
      icon: "mdi:table",
      run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: "info",
      group: "blocks",
      label: s.info,
      icon: "mdi:information-outline",
      run: (e) => e.chain().focus().setCallout("info").run(),
    },
    {
      id: "success",
      group: "blocks",
      label: s.success,
      icon: "mdi:check-circle-outline",
      run: (e) => e.chain().focus().setCallout("success").run(),
    },
    {
      id: "warning",
      group: "blocks",
      label: s.warning,
      icon: "mdi:alert-outline",
      run: (e) => e.chain().focus().setCallout("warning").run(),
    },
    {
      id: "danger",
      group: "blocks",
      label: s.danger,
      icon: "mdi:alert-octagon-outline",
      run: (e) => e.chain().focus().setCallout("danger").run(),
    },
    {
      id: "toggle",
      group: "blocks",
      label: s.toggle,
      icon: "mdi:chevron-right-box-outline",
      run: (e) => e.chain().focus().setToggleBlock("").run(),
    },
    { id: "image", group: "media", label: s.image, icon: "mdi:image-outline", action: "image" },
    { id: "file", group: "media", label: s.file, icon: "mdi:paperclip", action: "file" },
    { id: "video", group: "media", label: s.video, icon: "mdi:youtube", action: "video" },
    { id: "doc", group: "media", label: s.docLink, icon: "mdi:file-link-outline", action: "doc" },
    { id: "math", group: "media", label: s.math, icon: "mdi:function-variant", action: "math" },
  ];
}

function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** What the user is typing right before the caret: "/cmd", "@doc" or "[[doc". */
function detectTrigger(state) {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
  let match = before.match(/(?:^|\s)\/([\p{L}\d-]{0,24})$/u);
  if (match)
    return { kind: "slash", query: match[1], from: $from.pos - match[1].length - 1, to: $from.pos };
  match = before.match(/(?:^|\s)@([^@\n￼]{0,40})$/u);
  if (match && !/\s{2}/.test(match[1])) {
    return {
      kind: "mention",
      query: match[1],
      from: $from.pos - match[1].length - 1,
      to: $from.pos,
    };
  }
  match = before.match(/\[\[([^\]\n￼]{0,40})$/u);
  if (match)
    return {
      kind: "mention",
      query: match[1],
      from: $from.pos - match[1].length - 2,
      to: $from.pos,
    };
  return null;
}

function placeMenu(editor, pos) {
  try {
    const coords = editor.view.coordsAtPos(pos);
    const width = 320;
    const height = 360;
    let left = coords.left;
    let top = coords.bottom + 6;
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
    if (top + height > window.innerHeight - 12) top = Math.max(12, coords.top - height - 6);
    return { left: Math.max(12, left), top };
  } catch {
    return { left: 0, top: 0 };
  }
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (accept) input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

export default function KbEditor({
  articleId,
  ydoc,
  provider,
  user,
  editable,
  canComment = true,
  copy,
  emojiMap,
  searchDocs,
  onCreateLinkedDoc,
  onReady,
  onLocalChange,
  onAnyChange,
  onOpenDoc,
  onCommentClick,
  onCreateComment,
  fullWidth,
}) {
  const [menu, setMenu] = useState(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [mentionResults, setMentionResults] = useState([]);
  const [ask, setAsk] = useState(null);
  const menuRef = useRef(null);
  const dismissedAt = useRef(null);
  const callbacks = useRef({});
  callbacks.current = {
    onLocalChange,
    onAnyChange,
    onOpenDoc,
    onCommentClick,
    onCreateComment,
    editable,
  };
  const emojiRef = useRef(emojiMap);
  emojiRef.current = emojiMap;

  const uploadFiles = useCallback(
    async (editor, files, pos) => {
      for (const file of files) {
        const toastId = toast.loading(interpolate(copy.uploading, { name: file.name }));
        try {
          const asset = await uploadKnowledgeAsset(articleId, file);
          const src = resolveKnowledgeAssetUrl(asset?.url);
          if (!src) throw new Error("upload");
          const chain = editor.chain().focus();
          if (pos != null) chain.setTextSelection(pos);
          if (file.type.startsWith("image/")) chain.setImage({ src, alt: file.name });
          else if (file.type === "application/pdf") chain.setPdfEmbed({ src, title: file.name });
          else if (file.type.startsWith("video/")) chain.setVideoEmbed({ src, provider: "file" });
          else chain.setAttachment({ href: src, name: file.name, mime: file.type });
          chain.run();
          toast.dismiss(toastId);
        } catch {
          toast.update(toastId, {
            render: copy.uploadFailed,
            type: "error",
            isLoading: false,
            autoClose: 4000,
          });
        }
      }
    },
    [articleId, copy],
  );

  const extensions = useMemo(
    () => [
      StarterKit.configure({ history: false, heading: { levels: [1, 2, 3, 4] } }),
      Collaboration.configure({ document: ydoc, field: "default" }),
      CollaborationCursor.configure({
        provider,
        user,
        render: (u) => {
          const cursor = document.createElement("span");
          cursor.className = "kb-collab-caret";
          cursor.style.borderColor = u.color;
          const label = document.createElement("span");
          label.className = "kb-collab-label";
          label.style.backgroundColor = u.color;
          label.textContent = u.name;
          cursor.appendChild(label);
          return cursor;
        },
      }),
      Placeholder.configure({
        placeholder: ({ node, editor }) =>
          node.type.name === "heading"
            ? `${copy.slash.h1.replace(/\d/, "")} ${node.attrs.level}`
            : editor.isEmpty
              ? copy.bodyPlaceholder
              : "",
        showOnlyCurrent: true,
      }),
      Link.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
      KbImage,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: false }),
      Underline,
      ...KNOWLEDGE_EDITOR_NODES.map((ext) =>
        ext.name === "customEmoji"
          ? ext.configure({ getEmoji: (name) => emojiRef.current?.get(String(name).toLowerCase()) })
          : ext,
      ),
      CommentMark,
      KbShortcuts.configure({ onComment: () => callbacks.current.startComment?.() }),
      Markdown.configure({
        html: true,
        tightLists: true,
        linkify: true,
        breaks: false,
        transformPastedText: true,
        transformCopiedText: false,
      }),
    ],
    // L'éditeur est recréé seulement si le document Yjs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ydoc, provider],
  );

  const editor = useEditor(
    {
      extensions,
      editable,
      editorProps: {
        attributes: { class: "kb-prose", spellcheck: "true" },
        handleKeyDown: (_view, event) => callbacks.current.menuKeyDown?.(event) === true,
        handlePaste: (view, event) => {
          const files = [...(event.clipboardData?.files || [])];
          if (!files.length || !callbacks.current.editable) return false;
          event.preventDefault();
          uploadFiles(callbacks.current.editor, files);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved || !callbacks.current.editable) return false;
          const files = [...(event.dataTransfer?.files || [])];
          if (!files.length) return false;
          event.preventDefault();
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          uploadFiles(callbacks.current.editor, files, pos);
          return true;
        },
        handleClick: (view, _pos, event) => {
          const target = event.target;
          const commentEl = target?.closest?.("[data-comment-id]");
          if (commentEl)
            callbacks.current.onCommentClick?.(commentEl.getAttribute("data-comment-id"));
          const link = target?.closest?.("a[href]");
          if (!link || link.getAttribute("data-type") === "attachment") return false;
          const href = link.getAttribute("href") || "";
          const internal = href.match(/\/knowledge-base\/([0-9a-f-]{36})/i);
          if (!view.editable || event.metaKey || event.ctrlKey) {
            event.preventDefault();
            if (internal) callbacks.current.onOpenDoc?.(internal[1]);
            else window.open(href, "_blank", "noopener,noreferrer");
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed, transaction }) => {
        const remote = transaction.getMeta(ySyncPluginKey)?.isChangeOrigin;
        if (!remote) callbacks.current.onLocalChange?.(ed);
        callbacks.current.onAnyChange?.(ed);
      },
    },
    [extensions],
  );
  callbacks.current.editor = editor;

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (editor) onReady?.(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    if (!editor || !user) return;
    editor.commands.updateUser?.(user);
  }, [editor, user]);

  /* ─── Menus « / » et « @ » ─── */

  useEffect(() => {
    if (!editor) return undefined;
    const evaluate = ({ transaction }) => {
      if (transaction?.getMeta(ySyncPluginKey)?.isChangeOrigin) return;
      if (!editor.isEditable) {
        setMenu(null);
        return;
      }
      const trigger = detectTrigger(editor.state);
      if (!trigger || dismissedAt.current === trigger.from) {
        if (!trigger) dismissedAt.current = null;
        setMenu(null);
        return;
      }
      setMenu((prev) => {
        if (
          prev &&
          prev.kind === trigger.kind &&
          prev.from === trigger.from &&
          prev.query === trigger.query
        )
          return prev;
        return { ...trigger, ...placeMenu(editor, trigger.from) };
      });
    };
    editor.on("transaction", evaluate);
    return () => editor.off("transaction", evaluate);
  }, [editor]);

  useEffect(() => setMenuIndex(0), [menu?.kind, menu?.query]);

  useEffect(() => {
    if (menu?.kind !== "mention") return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const results = await searchDocs?.(menu.query).catch(() => []);
      if (!cancelled)
        setMentionResults((results || []).filter((doc) => doc.id !== articleId).slice(0, 8));
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [menu?.kind, menu?.query, searchDocs, articleId]);

  const allSlash = useMemo(() => slashItems(copy), [copy]);
  const items = useMemo(() => {
    if (!menu) return [];
    if (menu.kind === "slash") {
      const q = normalize(menu.query);
      return allSlash.filter(
        (item) => !q || normalize(item.label).includes(q) || item.id.includes(q),
      );
    }
    const list = mentionResults.map((doc) => ({ id: doc.id, doc }));
    if (menu.query.trim() && onCreateLinkedDoc)
      list.push({ id: "__create", create: menu.query.trim() });
    return list;
  }, [menu, allSlash, mentionResults, onCreateLinkedDoc]);

  const insertDocLink = useCallback(
    (doc, range) => {
      if (!editor) return;
      const title = displayTitle(doc.title, copy);
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertContent([
          {
            type: "text",
            text: title,
            marks: [{ type: "link", attrs: { href: `/knowledge-base/${doc.id}` } }],
          },
          { type: "text", text: " " },
        ])
        .run();
    },
    [editor, copy],
  );

  /** Small inline input near the caret (link, video, formula). */
  function askAtCaret(label, initial, onSubmit, allowEmpty = false) {
    if (!editor) return;
    const pos = editor.state.selection.from;
    setAsk({ label, value: initial || "", onSubmit, allowEmpty, ...placeMenu(editor, pos) });
  }

  const runItem = useCallback(
    async (item) => {
      if (!editor || !menu) return;
      const range = { from: menu.from, to: menu.to };
      setMenu(null);
      if (menu.kind === "mention") {
        if (item.create) {
          const doc = await onCreateLinkedDoc?.(item.create);
          if (doc) insertDocLink(doc, range);
          return;
        }
        insertDocLink(item.doc, range);
        return;
      }
      editor.chain().focus().deleteRange(range).run();
      if (item.run) {
        item.run(editor);
        return;
      }
      if (item.action === "image" || item.action === "file") {
        const file = await pickFile(item.action === "image" ? "image/*" : undefined);
        if (file) uploadFiles(editor, [file]);
      } else if (item.action === "video") {
        askAtCaret(copy.videoPrompt, "", (url) => {
          const src = toVideoEmbedSrc(url);
          if (src) editor.chain().focus().setVideoEmbed({ src, provider: "embed" }).run();
        });
      } else if (item.action === "math") {
        askAtCaret(copy.mathPrompt, "", (latex) =>
          editor.chain().focus().setMathBlock(latex).run(),
        );
      } else if (item.action === "doc") {
        editor.chain().focus().insertContent("@").run();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, menu, copy, uploadFiles, insertDocLink, onCreateLinkedDoc],
  );

  callbacks.current.menuKeyDown = (event) => {
    if (!menu) return false;
    if (event.key === "Escape") {
      dismissedAt.current = menu.from;
      setMenu(null);
      return true;
    }
    if (!items.length) return false;
    if (event.key === "ArrowDown") {
      setMenuIndex((i) => (i + 1) % items.length);
      return true;
    }
    if (event.key === "ArrowUp") {
      setMenuIndex((i) => (i - 1 + items.length) % items.length);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      runItem(items[Math.min(menuIndex, items.length - 1)]);
      return true;
    }
    return false;
  };

  useEffect(() => {
    menuRef.current
      ?.querySelector(`[data-index="${menuIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [menuIndex]);

  /* ─── Commentaires ─── */

  const startComment = useCallback(() => {
    if (!editor || !canComment) return;
    const { from, to, empty } = editor.state.selection;
    if (empty) return;
    const anchorText = editor.state.doc.textBetween(from, to, " ").slice(0, 500);
    const threadId = crypto.randomUUID();
    // Selection collapsed afterwards so the formatting bubble closes while the comment is written.
    if (editor.isEditable) editor.chain().focus().setKbComment(threadId).setTextSelection(to).run();
    callbacks.current.onCreateComment?.(threadId, anchorText);
  }, [editor, canComment]);
  callbacks.current.startComment = startComment;

  const setLink = useCallback(() => {
    if (!editor) return;
    const previous = editor.getAttributes("link").href || "";
    askAtCaret(
      copy.linkPrompt,
      previous,
      (url) => {
        if (!url) {
          editor.chain().focus().extendMarkRange("link").unsetLink().run();
          return;
        }
        editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
      },
      true,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, copy]);

  if (!editor) return <div className={styles.editorLoading} />;

  const t = copy.toolbar;
  const fmt = [
    {
      id: "bold",
      icon: "mdi:format-bold",
      label: t.bold,
      active: "bold",
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      id: "italic",
      icon: "mdi:format-italic",
      label: t.italic,
      active: "italic",
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      id: "underline",
      icon: "mdi:format-underline",
      label: t.underline,
      active: "underline",
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      id: "strike",
      icon: "mdi:format-strikethrough",
      label: t.strike,
      active: "strike",
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      id: "code",
      icon: "mdi:code-tags",
      label: t.code,
      active: "code",
      run: () => editor.chain().focus().toggleCode().run(),
    },
    {
      id: "highlight",
      icon: "mdi:marker",
      label: t.highlight,
      active: "highlight",
      run: () => editor.chain().focus().toggleHighlight().run(),
    },
    { sep: true, id: "s1" },
    {
      id: "h1",
      icon: "mdi:format-header-1",
      label: t.h1,
      active: ["heading", { level: 1 }],
      run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      id: "h2",
      icon: "mdi:format-header-2",
      label: t.h2,
      active: ["heading", { level: 2 }],
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      id: "quote",
      icon: "mdi:format-quote-close",
      label: t.quote,
      active: "blockquote",
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    { id: "link", icon: "mdi:link-variant", label: t.link, active: "link", run: setLink },
  ];

  const isActive = (spec) =>
    Array.isArray(spec) ? editor.isActive(...spec) : editor.isActive(spec);
  const groups = copy.slash.groups;

  return (
    <div className={`${styles.editorWrap} ${fullWidth ? styles.editorWide : ""}`}>
      <BubbleMenu
        editor={editor}
        pluginKey="kbFormatMenu"
        tippyOptions={{ duration: 120, maxWidth: "none", placement: "top" }}
        shouldShow={({ state, from, to }) => {
          if (from === to || state.selection.node) return false;
          if (editor.isActive("codeBlock")) return false;
          return editor.isEditable || canComment;
        }}
      >
        <div className={styles.bubble}>
          {editor.isEditable
            ? fmt.map((item) =>
                item.sep ? (
                  <span key={item.id} className={styles.bubbleSep} />
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    className={`${styles.bubbleBtn} ${isActive(item.active) ? styles.bubbleBtnActive : ""}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={item.run}
                  >
                    <Icon icon={item.icon} width={17} />
                  </button>
                ),
              )
            : null}
          {canComment ? (
            <>
              {editor.isEditable ? <span className={styles.bubbleSep} /> : null}
              <button
                type="button"
                className={`${styles.bubbleBtn} ${styles.bubbleBtnLabel}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={startComment}
                title={`${t.comment} (Ctrl+Alt+M)`}
              >
                <Icon icon="mdi:comment-plus-outline" width={17} />
                <span>{t.comment}</span>
              </button>
            </>
          ) : null}
        </div>
      </BubbleMenu>

      <BubbleMenu
        editor={editor}
        pluginKey="kbTableMenu"
        tippyOptions={{ duration: 100, placement: "top-start", maxWidth: "none" }}
        shouldShow={() =>
          editor.isEditable && editor.isActive("table") && editor.state.selection.empty
        }
      >
        <div className={styles.bubble}>
          {[
            [
              "mdi:table-row-plus-after",
              copy.table.addRowAfter,
              () => editor.chain().focus().addRowAfter().run(),
            ],
            [
              "mdi:table-column-plus-after",
              copy.table.addColumnAfter,
              () => editor.chain().focus().addColumnAfter().run(),
            ],
            [
              "mdi:table-row-remove",
              copy.table.deleteRow,
              () => editor.chain().focus().deleteRow().run(),
            ],
            [
              "mdi:table-column-remove",
              copy.table.deleteColumn,
              () => editor.chain().focus().deleteColumn().run(),
            ],
            [
              "mdi:table-remove",
              copy.table.deleteTable,
              () => editor.chain().focus().deleteTable().run(),
            ],
          ].map(([icon, label, run]) => (
            <button
              key={icon}
              type="button"
              title={label}
              className={styles.bubbleBtn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
            >
              <Icon icon={icon} width={17} />
            </button>
          ))}
        </div>
      </BubbleMenu>

      <EditorContent editor={editor} className={styles.editorContent} />

      {menu
        ? createPortal(
            <div
              ref={menuRef}
              className={styles.triggerMenu}
              style={{ left: menu.left, top: menu.top }}
              onMouseDown={(e) => e.preventDefault()}
            >
              {!items.length ? (
                <div className={styles.triggerEmpty}>
                  {menu.kind === "slash" ? copy.slash.empty : copy.mentionEmpty}
                </div>
              ) : (
                items.map((item, index) => {
                  const prevGroup = index > 0 ? items[index - 1].group : null;
                  const header =
                    menu.kind === "slash" && item.group !== prevGroup ? groups[item.group] : null;
                  return (
                    <div key={item.id}>
                      {header ? <div className={styles.triggerGroup}>{header}</div> : null}
                      <button
                        type="button"
                        data-index={index}
                        className={`${styles.triggerItem} ${index === menuIndex ? styles.triggerItemActive : ""}`}
                        onMouseEnter={() => setMenuIndex(index)}
                        onClick={() => runItem(item)}
                      >
                        <span className={styles.triggerIcon}>
                          {item.create ? (
                            <Icon icon="mdi:plus" width={18} />
                          ) : item.doc ? (
                            <KbIcon icon={item.doc.icon} emojiMap={emojiMap} size={18} />
                          ) : (
                            <Icon icon={item.icon} width={18} />
                          )}
                        </span>
                        <span className={styles.triggerLabel}>
                          {item.create
                            ? interpolate(copy.mentionCreate, { title: item.create })
                            : item.doc
                              ? displayTitle(item.doc.title, copy)
                              : item.label}
                        </span>
                        {item.md ? <kbd className={styles.triggerKbd}>{item.md}</kbd> : null}
                        {item.doc?.folderName ? (
                          <span className={styles.triggerMeta}>{item.doc.folderName}</span>
                        ) : null}
                      </button>
                    </div>
                  );
                })
              )}
            </div>,
            document.body,
          )
        : null}

      {ask
        ? createPortal(
            <form
              className={styles.askBox}
              style={{ left: ask.left, top: ask.top }}
              onSubmit={(event) => {
                event.preventDefault();
                const value = ask.value.trim();
                const done = ask.onSubmit;
                setAsk(null);
                if (value || ask.allowEmpty) done(value);
                else editor.commands.focus();
              }}
            >
              <label>{ask.label}</label>
              <input
                autoFocus
                value={ask.value}
                onChange={(event) => setAsk((prev) => ({ ...prev, value: event.target.value }))}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setAsk(null);
                    editor.commands.focus();
                  }
                }}
                onBlur={() => setTimeout(() => setAsk(null), 150)}
              />
            </form>,
            document.body,
          )
        : null}
    </div>
  );
}
