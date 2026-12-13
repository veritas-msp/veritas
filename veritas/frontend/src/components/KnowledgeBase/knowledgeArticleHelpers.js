export function extractHeadings(html) {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  return [...doc.querySelectorAll("h1, h2, h3, h4")]
    .map((el, index) => ({
      id: el.getAttribute("id") || `kb-h-${index}`,
      level: Number(el.tagName.slice(1)) || 2,
      text: (el.textContent || "").replace(/\s+/g, " ").trim(),
    }))
    .filter((item) => item.text);
}

export function withHeadingIds(html) {
  if (typeof DOMParser === "undefined") return String(html || "");
  const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
  [...doc.querySelectorAll("h1, h2, h3, h4")].forEach((el, index) => {
    if (!el.getAttribute("id")) el.setAttribute("id", `kb-h-${index}`);
  });
  return doc.body.innerHTML;
}

export function highlightHtml(html, query) {
  const source = String(html || "");
  const q = String(query || "").trim();
  if (!q) return source;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return source.replace(new RegExp(`(${escaped})(?![^<]*>)`, "ig"), "<mark>$1</mark>");
}

export function highlightPlain(text, query) {
  const escaped = String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return highlightHtml(escaped, query);
}
