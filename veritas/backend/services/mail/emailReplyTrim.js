/**
 * Keeps only what the client wrote in a reply, without the quoted history below it.
 *
 * Replies quote the whole thread: added to the ticket as is, every message would repeat all the
 * previous ones. Cuts at the marker Veritas puts in its own emails, else at the usual quote
 * openers (Gmail, Outlook, Apple Mail, Thunderbird; French and English).
 */

/** Line Veritas puts at the top of the emails it sends; everything below it is quoted. */
export const REPLY_ABOVE_MARKER = "Répondez au-dessus de cette ligne";
const REPLY_ABOVE_MARKERS = [REPLY_ABOVE_MARKER, "Reply above this line"];

/** Lines that open a quoted message in plain text. */
const TEXT_QUOTE_OPENERS = [
  // "On Mon, 3 Jun 2024 at 10:00, Jane <jane@x.com> wrote:" (may wrap on two lines)
  /^\s*On\b.{0,200}\bwrote\s*:\s*$/im,
  // "Le lun. 3 juin 2024 à 10:00, Jane <jane@x.com> a écrit :"
  /^\s*Le\b.{0,200}\ba\s+écrit\s*:\s*$/im,
  /^\s*-{2,}\s*(Original Message|Message d'origine|Message original)\s*-{2,}\s*$/im,
  /^\s*_{10,}\s*$/m,
  // Outlook header block: "From: …" then "Sent: …" / "De : …" then "Envoyé : …"
  /^\s*(From|De)\s*:.*\n\s*(Sent|Envoyé|Date)\s*:/im,
];

function cutAtFirst(text, patterns) {
  let cut = text.length;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && match.index < cut) cut = match.index;
  }
  return text.slice(0, cut);
}

function markerIndex(text) {
  let best = -1;
  for (const marker of REPLY_ABOVE_MARKERS) {
    const index = text.indexOf(marker);
    if (index >= 0 && (best < 0 || index < best)) best = index;
  }
  return best;
}

/** Text the client typed, without the quoted thread (falls back to the full text). */
export function trimQuotedText(text) {
  const source = String(text || "").replace(/\r\n/g, "\n");
  if (!source.trim()) return "";
  let kept = source;
  const marker = markerIndex(kept);
  if (marker >= 0) {
    // The marker sits on a line of its own: drop that whole line too.
    const lineStart = kept.lastIndexOf("\n", marker);
    kept = kept.slice(0, lineStart < 0 ? 0 : lineStart);
  }
  kept = cutAtFirst(kept, TEXT_QUOTE_OPENERS);
  // Trailing "> quoted" lines.
  const lines = kept.split("\n");
  while (lines.length && (/^\s*>/.test(lines[lines.length - 1]) || !lines.at(-1).trim())) {
    lines.pop();
  }
  const result = lines.join("\n").trim();
  return result || source.trim();
}

/** Containers that hold the quoted thread in HTML replies. */
const HTML_QUOTE_STARTS = [
  /<div[^>]*class="[^"]*gmail_quote[^"]*"/i, // Gmail
  /<div[^>]*id="divRplyFwdMsg"/i, // Outlook web / new Outlook
  /<div[^>]*id="appendonsend"/i, // Outlook
  /<div[^>]*style="[^"]*border-top:\s*solid\s*#[0-9a-f]{3,6}\s*1\.0pt[^"]*"/i, // Outlook desktop
  /<hr[^>]*id="stopSpelling"/i, // Outlook.com
  /<div[^>]*class="[^"]*moz-cite-prefix[^"]*"/i, // Thunderbird
  /<blockquote[^>]*type="cite"/i, // Apple Mail, Thunderbird
  /<div[^>]*class="[^"]*yahoo_quoted[^"]*"/i, // Yahoo
];

function htmlToVisibleText(html) {
  return String(html || "")
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** HTML the client typed, without the quoted thread (falls back to the full HTML). */
export function trimQuotedHtml(html) {
  const source = String(html || "");
  if (!source.trim()) return "";
  let cut = source.length;
  for (const pattern of HTML_QUOTE_STARTS) {
    const match = pattern.exec(source);
    if (match && match.index < cut) cut = match.index;
  }
  const marker = markerIndex(source);
  if (marker >= 0 && marker < cut) {
    // Cut at the start of the element holding the marker.
    const tagStart = source.lastIndexOf("<", marker);
    cut = tagStart >= 0 ? tagStart : marker;
  }
  // Plain-text style openers rendered in HTML ("Le … a écrit :", "On … wrote:").
  const opener = /(?:<[^>]+>|\s)(On\s[^<]{0,200}wrote\s*:|Le\s[^<]{0,200}a\s+écrit\s*:)/i.exec(
    source,
  );
  if (opener && opener.index < cut) cut = opener.index;
  const kept = source.slice(0, cut);
  // Nothing readable left (the reply was only a quote): keep everything.
  return htmlToVisibleText(kept) ? kept : source;
}

/** Both bodies of a reply, trimmed of their quoted history. */
export function trimQuotedReply({ text = "", html = "" } = {}) {
  return {
    text: trimQuotedText(text),
    html: trimQuotedHtml(html),
  };
}
