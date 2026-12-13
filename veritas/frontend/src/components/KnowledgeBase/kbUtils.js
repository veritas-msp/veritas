import { createElement } from "react";
import { Icon } from "@iconify/react";
import { resolveKnowledgeIcon } from "../KnowledgeBasePage/knowledgeStandardEmojis";

export const COLLECTION_COLORS = [
  "#4e5bf2",
  "#0ea5e9",
  "#10b981",
  "#84cc16",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#64748b",
];

const LOCALE_TAGS = { en: "en-GB", de: "de-DE", it: "it-IT", es: "es-ES", fr: "fr-FR" };
export const localeTag = (locale) => LOCALE_TAGS[locale] || "fr-FR";

export function formatRelative(value, locale) {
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
    const rtf = new Intl.RelativeTimeFormat(localeTag(locale), { numeric: "auto" });
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
    }
    return rtf.format(0, "minute");
  } catch {
    return date.toLocaleString();
  }
}

export function formatDateTime(value, locale) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(localeTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const DEFAULT_TITLES = new Set([
  "sans titre",
  "untitled",
  "ohne titel",
  "senza titolo",
  "sin título",
]);
export const isDefaultTitle = (title) =>
  DEFAULT_TITLES.has(
    String(title || "")
      .trim()
      .toLowerCase(),
  );
export const displayTitle = (title, copy) =>
  !String(title || "").trim() || isDefaultTitle(title) ? copy.untitled : title;

/** Nests the flat collections and documents of /api/knowledge/tree. */
export function buildKbTree(collections = [], documents = []) {
  const docById = new Map(documents.map((doc) => [doc.id, { ...doc, children: [] }]));
  const colById = new Map(
    collections.map((col) => [col.id, { ...col, children: [], documents: [] }]),
  );
  const rootDocs = [];
  for (const doc of docById.values()) {
    const parent = doc.parentId ? docById.get(doc.parentId) : null;
    if (parent) parent.children.push(doc);
    else if (doc.folderId && colById.has(doc.folderId))
      colById.get(doc.folderId).documents.push(doc);
    else rootDocs.push(doc);
  }
  const byOrder = (a, b) =>
    (a.sortOrder || 0) - (b.sortOrder || 0) ||
    String(a.title || a.name || "").localeCompare(String(b.title || b.name || ""));
  for (const doc of docById.values()) doc.children.sort(byOrder);
  const rootCols = [];
  for (const col of colById.values()) {
    col.documents.sort(byOrder);
    const parent = col.parentId ? colById.get(col.parentId) : null;
    if (parent) parent.children.push(col);
    else rootCols.push(col);
  }
  for (const col of colById.values()) col.children.sort(byOrder);
  rootCols.sort(byOrder);
  rootDocs.sort(byOrder);
  return { collections: rootCols, rootDocs, docById, colById };
}

/** Breadcrumb: collection chain then parent documents. */
export function docAncestry(docId, tree) {
  const docs = [];
  const cols = [];
  let doc = tree.docById.get(docId);
  const seen = new Set();
  let folderId = doc?.folderId || null;
  while (doc?.parentId && !seen.has(doc.parentId)) {
    seen.add(doc.parentId);
    doc = tree.docById.get(doc.parentId);
    if (!doc) break;
    docs.unshift(doc);
    folderId = doc.folderId || folderId;
  }
  let col = folderId ? tree.colById.get(folderId) : null;
  while (col) {
    cols.unshift(col);
    col = col.parentId ? tree.colById.get(col.parentId) : null;
  }
  return { collections: cols, documents: docs };
}

export function collectionColor(col) {
  return col?.color || "var(--msp-accent, #4e5bf2)";
}

/** Document or collection icon: Unicode emoji, custom emoji, or a default glyph. */
export function KbIcon({
  icon,
  emojiMap,
  fallback = "mdi:file-document-outline",
  size = 18,
  color,
}) {
  const resolved = resolveKnowledgeIcon(icon, emojiMap);
  if (resolved.type === "unicode") {
    return createElement(
      "span",
      {
        className: "kb-icon-emoji",
        style: { fontSize: size * 0.95, lineHeight: 1 },
        "aria-hidden": true,
      },
      resolved.char,
    );
  }
  if (resolved.type === "custom") {
    return createElement("img", {
      className: "kb-icon-img",
      src: resolved.emoji.src,
      alt: "",
      width: size,
      height: size,
      draggable: false,
    });
  }
  return createElement(Icon, {
    icon: fallback,
    width: size,
    height: size,
    style: color ? { color } : undefined,
  });
}

export function wordCount(text) {
  const words = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length;
}

export function downloadText(fileName, text, mime = "text/markdown") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(title) {
  return (
    String(title || "document")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9-_ ]/gi, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 80) || "document"
  );
}

/** A stable colour per user, for cursors and avatars. */
export function userColor(seed) {
  const palette = [
    "#e5484d",
    "#f76b15",
    "#ffb224",
    "#30a46c",
    "#12a594",
    "#0090ff",
    "#3e63dd",
    "#8e4ec6",
    "#d6409f",
    "#7c66dc",
  ];
  let hash = 0;
  for (const ch of String(seed || "")) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

export function initials(name) {
  const parts = String(name || "?")
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || "")).toUpperCase();
}
