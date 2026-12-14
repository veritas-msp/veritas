import DOMPurify from "dompurify";
import API_BASE_URL from "../config";
const BASE_ALLOWED_TAGS = [
  "p",
  "br",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "ul",
  "ol",
  "li",
  "a",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "code",
  "pre",
  "span",
  "div",
];
const BASE_ALLOWED_ATTR = ["href", "target", "rel", "alt", "title", "class"];
const DEFAULT_CONFIG = {
  ALLOWED_TAGS: BASE_ALLOWED_TAGS,
  ALLOWED_ATTR: BASE_ALLOWED_ATTR,
};
export const TICKET_COMMENT_CONFIG = {
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS, "img"],
  ALLOWED_ATTR: [
    ...BASE_ALLOWED_ATTR,
    "src",
    "width",
    "height",
    "style",
    "data-inline-upload",
    "data-mention-type",
    "data-mention-id",
    "contenteditable",
  ],
  // Allow pasted data:image previews in optimistic / draft comment HTML.
  ADD_DATA_URI_TAGS: ["img"],
};
function convertLegacyFontTags(html) {
  return String(html || "")
    .replace(/<font\b([^>]*)>/gi, (_match, attrs) => {
      const colorMatch = String(attrs || "").match(/\bcolor\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/i);
      const color = String(colorMatch?.[1] || colorMatch?.[2] || "").trim();
      if (
        color &&
        /^(#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]+\)|hsla?\([^)]+\)|[a-z]{3,20})$/i.test(
          color,
        )
      ) {
        return `<span style="color: ${color}">`;
      }
      return "<span>";
    })
    .replace(/<\/font>/gi, "</span>");
}

function postProcessLinks(html) {
  if (typeof document === "undefined") return html;
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  tmp.querySelectorAll("a[href]").forEach((anchor) => {
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  });
  tmp.querySelectorAll("img:not([alt])").forEach((img) => {
    img.setAttribute("alt", "Image");
  });
  tmp.querySelectorAll("iframe").forEach(restrictIframe);
  tmp.querySelectorAll("[style]").forEach(neutralizeOverlayStyle);
  return tmp.innerHTML;
}

/**
 * Inline styles stay (mail layouts need them), but nothing taken from a message may float
 * above the page: a transparent full-screen link would capture every click (phishing).
 */
function neutralizeOverlayStyle(element) {
  const style = element.style;
  if (!style) return;
  if (/^(fixed|absolute|sticky)$/i.test(String(style.position || "").trim())) {
    style.removeProperty("position");
  }
  style.removeProperty("z-index");
  if (!element.getAttribute("style")?.trim()) element.removeAttribute("style");
}

/** Origins of the application itself (page and API), whose files are isolated server-side. */
function ownOrigins() {
  const origins = new Set();
  if (typeof window !== "undefined") origins.add(window.location.origin);
  try {
    origins.add(new URL(API_BASE_URL, window.location.origin).origin);
  } catch {
    // relative or empty API base: same origin as the page
  }
  return origins;
}

/**
 * Embedded frames (knowledge base: videos, maps, documents, PDF files) must point to the
 * application's own files or to an https page; a third-party page is sandboxed so it can
 * neither navigate the application away nor reach it.
 */
function restrictIframe(frame) {
  const raw = String(frame.getAttribute("src") || "").trim();
  let url;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    frame.remove();
    return;
  }
  if (ownOrigins().has(url.origin)) return;
  if (url.protocol !== "https:") {
    frame.remove();
    return;
  }
  frame.setAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms",
  );
  frame.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
}
export function sanitizeHtml(raw, config = DEFAULT_CONFIG) {
  const source = convertLegacyFontTags(String(raw ?? ""));
  if (typeof window === "undefined") {
    return source;
  }
  const clean = DOMPurify.sanitize(source, config);
  return postProcessLinks(clean);
}
export function sanitizeTicketCommentHtml(raw) {
  return sanitizeHtml(raw, TICKET_COMMENT_CONFIG);
}
/** Detect real HTML markup without treating <user@domain.com> as HTML. */
function contentLooksLikeHtml(content) {
  const raw = String(content || "");
  if (!raw.trim()) return false;
  const withoutEmails = raw.replace(/<[^>\s<>]+@[^>\s<>]+>/g, "");
  return /<\/?(?:p|div|br|span|table|tr|td|th|ul|ol|li|a|b|i|em|strong|u|s|h[1-6]|blockquote|pre|code|img|html|body|head|style|font|center|hr)\b[^>]*>/i.test(
    withoutEmails,
  );
}

/**
 * Decode common HTML entities produced by contentEditable.innerHTML (e.g. "->" → "-&gt;").
 * Safe for plain-text comments rendered as React text nodes.
 */
export function decodeHtmlEntities(value) {
  const source = String(value ?? "");
  if (!source || !/&(?:#x?[0-9a-f]+|[a-z]+);/i.test(source)) return source;
  if (typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.innerHTML = source;
    return textarea.value;
  }
  return source
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/**
 * contentEditable serializes ">" as "&gt;" even without real markup.
 * Decode those entities for plain drafts so posted messages show "->" correctly.
 */
export function normalizeTicketCommentContent(raw) {
  const source = String(raw ?? "");
  if (!source) return source;
  if (contentLooksLikeHtml(source)) return source;
  return decodeHtmlEntities(source);
}

/** Render template/comment HTML for preview: keep rich markup, convert plain text newlines. */
export function toRichPreviewHtml(raw) {
  const content = String(raw ?? "");
  if (!content.trim()) return "";
  const normalized = normalizeTicketCommentContent(content);
  const asHtml = contentLooksLikeHtml(normalized) ? normalized : normalized.replace(/\n/g, "<br>");
  return sanitizeTicketCommentHtml(asHtml);
}
const REMEDIATION_HTML_CONFIG = {
  ALLOWED_TAGS: ["b", "strong", "i", "em", "u", "br", "p", "a", "ul", "ol", "li", "span", "div"],
  ALLOWED_ATTR: ["href", "target", "rel", "class"],
};
export function sanitizeRemediationHtml(raw) {
  return sanitizeHtml(raw, REMEDIATION_HTML_CONFIG);
}

/** Login branding HTML blocks (download buttons, links, light markup). */
const LOGIN_BRANDING_HTML_CONFIG = {
  ALLOWED_TAGS: [
    "p",
    "br",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "s",
    "ul",
    "ol",
    "li",
    "a",
    "span",
    "div",
    "h3",
    "h4",
    "hr",
    "img",
    "button",
  ],
  ALLOWED_ATTR: [
    "href",
    "target",
    "rel",
    "download",
    "class",
    "title",
    "alt",
    "src",
    "width",
    "height",
    "style",
    "type",
  ],
};

export function sanitizeLoginBrandingHtml(raw) {
  return sanitizeHtml(raw, LOGIN_BRANDING_HTML_CONFIG);
}

/** Escapes text for insertion into HTML (template values, plain-text replies…). */
export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain text (line breaks kept) as safe HTML. */
export function plainTextToHtml(value) {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}
