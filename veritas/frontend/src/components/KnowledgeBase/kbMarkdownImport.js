import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import Underline from "@tiptap/extension-underline";
import { Markdown } from "tiptap-markdown";
import { Callout } from "../KnowledgeBasePage/knowledgeEditorNodes";

/**
 * Converts a Markdown file into a document: title from the first "# " heading
 * (or the file name), body as ProseMirror JSON + HTML.
 */
export function markdownToDocument(markdown, fileName = "") {
  let source = String(markdown || "").replace(/^﻿/, "");
  // Front matter YAML éventuel (export Outline, Obsidian…).
  source = source.replace(/^---\n[\s\S]*?\n---\n/, "");
  let title = String(fileName || "")
    .replace(/\.(md|markdown|txt)$/i, "")
    .trim();
  const heading = source.match(/^\s*#\s+(.+?)\s*#*\s*(?:\n|$)/);
  if (heading) {
    title = heading[1].trim();
    source = source.slice(heading.index + heading[0].length);
  }
  const editor = new Editor({
    extensions: [
      StarterKit,
      Link,
      Image,
      Table,
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      Underline,
      Callout,
      Markdown.configure({ html: true, tightLists: true, linkify: true }),
    ],
    content: source,
  });
  try {
    return {
      title,
      contentJson: editor.getJSON(),
      contentHtml: editor.getHTML(),
      contentMarkdown: editor.storage.markdown.getMarkdown(),
    };
  } finally {
    editor.destroy();
  }
}
