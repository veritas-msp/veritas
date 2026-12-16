import { jsPDF } from "jspdf";
import { formatExportDateTime, toExportText } from "./cyberExportFormat";

/**
 * Rapport PDF vectoriel (texte sélectionnable, pas de capture d'écran), utilisé par les exports
 * Cyber & Cloud et par le rapport d'entreprise : A4 paysage, en-tête et pied de page sur chaque
 * page, chiffres clés en cartes (colorées selon leur état), commentaires, points de vigilance et
 * listes en tableaux dont l'en-tête se répète à chaque saut de page.
 */

const MM_PER_PT = 25.4 / 72;
const PAGE_MARGIN = 12;
const HEADER_SPACE = 13;
const FOOTER_SPACE = 9;
const TABLE_FONT_SIZE = 7.6;
const CELL_PAD_X = 1.6;
const CELL_PAD_Y = 1.25;
const MAX_CELL_LINES = 8;
const MIN_COL_WIDTH = 12;
const MAX_NATURAL_COL_WIDTH = 85;
const WIDTH_SAMPLE_ROWS = 400;
const KPI_PER_ROW = 5;
const KPI_HEIGHT = 17;
const KPI_GAP = 3;

const COLORS = {
  accent: [43, 95, 171],
  text: [15, 28, 46],
  muted: [92, 107, 130],
  border: [221, 227, 236],
  headFill: [236, 241, 248],
  zebra: [248, 250, 252],
  kpiFill: [246, 248, 251],
  noteFill: [255, 248, 230],
  noteText: [138, 90, 0],
};

/** Couleurs des états (points de vigilance, cartes, pastilles) : trait / texte et fond clair. */
const TONES = {
  critical: { strong: [190, 38, 38], soft: [253, 236, 236], label: "Critique" },
  warning: { strong: [176, 102, 0], soft: [255, 244, 222], label: "Attention" },
  info: { strong: [43, 95, 171], soft: [234, 241, 251], label: "Info" },
  ok: { strong: [27, 128, 72], soft: [231, 245, 236], label: "OK" },
};

function toneOf(name) {
  return TONES[name] || null;
}

/** Caractères que les polices standard du PDF (WinAnsi) affichent tels quels. */
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const PDF_REPLACEMENTS = {
  " ": " ",
  " ": " ",
  " ": " ",
  "​": "",
  "‑": "-",
  "−": "-",
  "←": "<-",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
  "✓": "v",
  "✕": "x",
};

export function sanitizePdfText(value) {
  let out = "";
  for (const ch of String(value ?? "")) {
    if (PDF_REPLACEMENTS[ch] !== undefined) {
      out += PDF_REPLACEMENTS[ch];
      continue;
    }
    const code = ch.codePointAt(0);
    if (code === 9 || code === 10 || code === 13) {
      out += " ";
      continue;
    }
    if (code < 32 || (code > 126 && code < 160)) continue;
    if (code <= 255 || WIN_ANSI_EXTRA.has(ch)) {
      out += ch;
      continue;
    }
    const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += base && [...base].every((c) => c.codePointAt(0) <= 255) ? base : "?";
  }
  return out;
}

function lineHeight(fontSize) {
  return fontSize * MM_PER_PT * 1.22;
}

function setText(doc, { size, bold = false, color = COLORS.text }) {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(size);
  doc.setTextColor(...color);
}

function createContext(doc) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  return {
    doc,
    left: PAGE_MARGIN,
    width: pageWidth - PAGE_MARGIN * 2,
    top: PAGE_MARGIN + HEADER_SPACE,
    bottom: pageHeight - PAGE_MARGIN - FOOTER_SPACE,
    y: PAGE_MARGIN + HEADER_SPACE,
  };
}

function addPage(ctx) {
  ctx.doc.addPage();
  ctx.y = ctx.top;
}

function ensureSpace(ctx, height) {
  if (ctx.y + height > ctx.bottom && ctx.y > ctx.top) addPage(ctx);
}

function wrap(doc, text, width) {
  const clean = sanitizePdfText(text);
  if (!clean) return [""];
  return doc.splitTextToSize(clean, Math.max(2, width));
}

function drawParagraph(ctx, text, { size = 9, bold = false, color = COLORS.text, gap = 1.5 } = {}) {
  const { doc } = ctx;
  setText(doc, { size, bold, color });
  const lines = wrap(doc, text, ctx.width);
  const lh = lineHeight(size);
  lines.forEach((line) => {
    ensureSpace(ctx, lh);
    doc.text(line, ctx.left, ctx.y + lh * 0.78);
    ctx.y += lh;
  });
  ctx.y += gap;
}

function drawNote(ctx, text) {
  const { doc } = ctx;
  setText(doc, { size: 8.4, color: COLORS.noteText });
  const lines = wrap(doc, text, ctx.width - 6);
  const lh = lineHeight(8.4);
  const height = lines.length * lh + 3.2;
  ensureSpace(ctx, height);
  doc.setFillColor(...COLORS.noteFill);
  doc.roundedRect(ctx.left, ctx.y, ctx.width, height, 1.5, 1.5, "F");
  lines.forEach((line, index) => {
    doc.text(line, ctx.left + 3, ctx.y + 1.6 + lh * (index + 0.78));
  });
  ctx.y += height + 2.5;
}

function drawKpis(ctx, kpis) {
  const { doc } = ctx;
  const perRow = Math.min(KPI_PER_ROW, kpis.length);
  const boxWidth = (ctx.width - KPI_GAP * (perRow - 1)) / perRow;
  for (let start = 0; start < kpis.length; start += perRow) {
    ensureSpace(ctx, KPI_HEIGHT);
    kpis.slice(start, start + perRow).forEach((kpi, index) => {
      const x = ctx.left + index * (boxWidth + KPI_GAP);
      const tone = toneOf(kpi.tone);
      doc.setFillColor(...(tone ? tone.soft : COLORS.kpiFill));
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.2);
      doc.roundedRect(x, ctx.y, boxWidth, KPI_HEIGHT, 1.6, 1.6, "FD");
      if (tone) {
        doc.setFillColor(...tone.strong);
        doc.rect(x, ctx.y + 1.6, 1.1, KPI_HEIGHT - 3.2, "F");
      }
      const inner = boxWidth - 6;
      setText(doc, { size: 7, color: COLORS.muted });
      doc.text(wrap(doc, String(kpi.label || "").toUpperCase(), inner)[0], x + 3, ctx.y + 4.6);
      setText(doc, { size: 12.5, bold: true, color: tone ? tone.strong : COLORS.text });
      const value = toExportText(kpi.value);
      doc.text(wrap(doc, value === "" ? "—" : value, inner)[0], x + 3, ctx.y + 10.4);
      if (kpi.hint) {
        setText(doc, { size: 6.8, color: COLORS.muted });
        doc.text(wrap(doc, kpi.hint, inner)[0], x + 3, ctx.y + 14.6);
      }
    });
    ctx.y += KPI_HEIGHT + KPI_GAP;
  }
  ctx.y += 1.5;
}

/** Commentaires (rédigés ou générés par l'IA) : libellé discret puis texte, trait d'accent. */
function drawComments(ctx, comments) {
  const { doc } = ctx;
  comments.forEach((comment) => {
    const text = toExportText(comment?.text);
    if (!text) return;
    setText(doc, { size: 8.8 });
    const lines = wrap(doc, text, ctx.width - 6);
    const lh = lineHeight(8.8);
    const labelHeight = comment.label ? 4.2 : 0;
    ensureSpace(ctx, Math.min(lines.length, 4) * lh + labelHeight + 2);
    const startY = ctx.y;
    if (comment.label) {
      setText(doc, { size: 7, bold: true, color: COLORS.accent });
      doc.text(sanitizePdfText(String(comment.label).toUpperCase()), ctx.left + 3, ctx.y + 3);
      ctx.y += labelHeight;
    }
    setText(doc, { size: 8.8 });
    let segmentStart = startY;
    lines.forEach((line) => {
      if (ctx.y + lh > ctx.bottom) {
        doc.setFillColor(...COLORS.accent);
        doc.rect(ctx.left, segmentStart, 0.8, ctx.y - segmentStart, "F");
        addPage(ctx);
        segmentStart = ctx.y;
        setText(doc, { size: 8.8 });
      }
      doc.text(line, ctx.left + 3, ctx.y + lh * 0.78);
      ctx.y += lh;
    });
    doc.setFillColor(...COLORS.accent);
    doc.rect(ctx.left, segmentStart, 0.8, ctx.y - segmentStart, "F");
    ctx.y += 3;
  });
}

/** Points de vigilance : un encadré coloré par point, niveau en tête, détail en dessous. */
function drawFindings(ctx, findings, title) {
  const { doc } = ctx;
  if (!findings.length) return;
  if (title) {
    ensureSpace(ctx, 16);
    setText(doc, { size: 10, bold: true, color: COLORS.accent });
    doc.text(sanitizePdfText(`${title} (${findings.length})`), ctx.left, ctx.y + 3.6);
    ctx.y += 6;
  }
  const badgeWidth = 20;
  const textX = ctx.left + badgeWidth + 4;
  const textWidth = ctx.width - badgeWidth - 7;
  findings.forEach((finding) => {
    const tone = toneOf(finding.level) || TONES.info;
    setText(doc, { size: 8.6, bold: true });
    const titleLines = wrap(doc, finding.title, textWidth);
    setText(doc, { size: 7.8 });
    const detailLines = finding.detail ? wrap(doc, finding.detail, textWidth) : [];
    const height = titleLines.length * lineHeight(8.6) + detailLines.length * lineHeight(7.8) + 3.4;
    ensureSpace(ctx, height + 1.6);
    doc.setFillColor(...tone.soft);
    doc.roundedRect(ctx.left, ctx.y, ctx.width, height, 1.4, 1.4, "F");
    doc.setFillColor(...tone.strong);
    doc.rect(ctx.left, ctx.y, 1.1, height, "F");
    setText(doc, { size: 7, bold: true, color: tone.strong });
    const badge = finding.badge || tone.label;
    doc.text(
      sanitizePdfText(String(badge).toUpperCase()),
      ctx.left + 3.2,
      ctx.y + 1.7 + lineHeight(8.6) * 0.78,
    );
    let y = ctx.y + 1.7;
    setText(doc, { size: 8.6, bold: true });
    titleLines.forEach((line) => {
      doc.text(line, textX, y + lineHeight(8.6) * 0.78);
      y += lineHeight(8.6);
    });
    setText(doc, { size: 7.8, color: COLORS.muted });
    detailLines.forEach((line) => {
      doc.text(line, textX, y + lineHeight(7.8) * 0.78);
      y += lineHeight(7.8);
    });
    ctx.y += height + 1.6;
  });
  ctx.y += 3;
}

/**
 * Largeurs de colonnes : largeur naturelle (en-tête et contenu, bornée), puis les colonnes
 * étroites gardent la leur et les larges se partagent ce qui reste.
 */
function computeColumnWidths(doc, table, available) {
  const count = table.columns.length;
  const sample = table.rows.slice(0, WIDTH_SAMPLE_ROWS);
  const natural = table.columns.map((label, col) => {
    setText(doc, { size: TABLE_FONT_SIZE, bold: true });
    const words = sanitizePdfText(label).split(" ");
    const header = Math.max(...words.map((word) => doc.getTextWidth(word)), 0);
    setText(doc, { size: TABLE_FONT_SIZE });
    const cells = sample
      .map((row) => doc.getTextWidth(sanitizePdfText(row[col] ?? "")))
      .sort((a, b) => a - b);
    const typical = cells.length ? cells[Math.floor((cells.length - 1) * 0.9)] : 0;
    const width = Math.max(header, typical) + CELL_PAD_X * 2 + 0.5;
    return Math.min(MAX_NATURAL_COL_WIDTH, Math.max(MIN_COL_WIDTH, width));
  });
  const total = natural.reduce((sum, w) => sum + w, 0);
  if (total <= available) {
    return natural.map((w) => (w * available) / total);
  }
  const widths = new Array(count).fill(0);
  let remaining = available;
  const order = natural.map((w, i) => [w, i]).sort((a, b) => a[0] - b[0]);
  order.forEach(([w, i], position) => {
    const share = remaining / (count - position);
    widths[i] = Math.min(w, share);
    remaining -= widths[i];
  });
  return widths;
}

function cellLines(doc, text, width) {
  const lines = wrap(doc, text, width - CELL_PAD_X * 2);
  if (lines.length <= MAX_CELL_LINES) return lines;
  const kept = lines.slice(0, MAX_CELL_LINES);
  kept[MAX_CELL_LINES - 1] = `${kept[MAX_CELL_LINES - 1].replace(/\s*\S{0,3}$/, "")}…`;
  return kept;
}

function drawTableHeader(ctx, table, widths) {
  const { doc } = ctx;
  setText(doc, { size: TABLE_FONT_SIZE, bold: true, color: COLORS.text });
  const lh = lineHeight(TABLE_FONT_SIZE);
  const lines = table.columns.map((label, i) => cellLines(doc, label, widths[i]));
  const height = Math.max(...lines.map((l) => l.length)) * lh + CELL_PAD_Y * 2;
  doc.setFillColor(...COLORS.headFill);
  doc.rect(ctx.left, ctx.y, ctx.width, height, "F");
  let x = ctx.left;
  lines.forEach((cell, i) => {
    cell.forEach((line, index) => {
      doc.text(line, x + CELL_PAD_X, ctx.y + CELL_PAD_Y + lh * (index + 0.78));
    });
    x += widths[i];
  });
  ctx.y += height;
  return height;
}

function drawTable(ctx, table) {
  const { doc } = ctx;
  const lh = lineHeight(TABLE_FONT_SIZE);
  ensureSpace(ctx, 22);
  setText(doc, { size: 10, bold: true, color: COLORS.accent });
  const title = `${table.title}${table.rows.length ? ` (${table.rows.length})` : ""}`;
  doc.text(sanitizePdfText(title), ctx.left, ctx.y + 3.6);
  ctx.y += 6;
  if (!table.rows.length) {
    drawParagraph(ctx, table.emptyLabel || "Aucune donnée", { size: 8.4, color: COLORS.muted });
    ctx.y += 2;
    return;
  }
  const widths = computeColumnWidths(doc, table, ctx.width);
  drawTableHeader(ctx, table, widths);
  table.rows.forEach((row, rowIndex) => {
    setText(doc, { size: TABLE_FONT_SIZE });
    const lines = table.columns.map((_, i) => cellLines(doc, row[i] ?? "", widths[i]));
    const height = Math.max(...lines.map((l) => l.length)) * lh + CELL_PAD_Y * 2;
    if (ctx.y + height > ctx.bottom) {
      addPage(ctx);
      drawTableHeader(ctx, table, widths);
      setText(doc, { size: TABLE_FONT_SIZE });
    }
    if (rowIndex % 2 === 1) {
      doc.setFillColor(...COLORS.zebra);
      doc.rect(ctx.left, ctx.y, ctx.width, height, "F");
    }
    let x = ctx.left;
    lines.forEach((cell, i) => {
      cell.forEach((line, index) => {
        doc.text(line, x + CELL_PAD_X, ctx.y + CELL_PAD_Y + lh * (index + 0.78));
      });
      x += widths[i];
    });
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.15);
    doc.line(ctx.left, ctx.y + height, ctx.left + ctx.width, ctx.y + height);
    ctx.y += height;
  });
  ctx.y += 5;
}

function drawSection(ctx, section) {
  const { doc } = ctx;
  setText(doc, { size: 15, bold: true, color: COLORS.accent });
  ensureSpace(ctx, 12);
  const titleText = sanitizePdfText(section.title);
  doc.text(titleText, ctx.left, ctx.y + 5.4);
  const statusTone = toneOf(section.status?.tone);
  if (statusTone && section.status?.label) {
    const pillX = ctx.left + doc.getTextWidth(titleText) + 4;
    setText(doc, { size: 7.4, bold: true, color: statusTone.strong });
    const pillLabel = sanitizePdfText(section.status.label);
    const pillWidth = doc.getTextWidth(pillLabel) + 5;
    doc.setFillColor(...statusTone.soft);
    doc.roundedRect(pillX, ctx.y + 1, pillWidth, 5.6, 2.8, 2.8, "F");
    doc.text(pillLabel, pillX + 2.5, ctx.y + 4.9);
  }
  ctx.y += 8;
  if (section.subtitle) drawParagraph(ctx, section.subtitle, { size: 9.2, color: COLORS.muted });
  const meta = (section.meta || []).filter((entry) => toExportText(entry.value));
  if (meta.length) {
    drawParagraph(
      ctx,
      meta.map((entry) => `${entry.label} : ${toExportText(entry.value)}`).join("   ·   "),
      { size: 8.4, color: COLORS.muted, gap: 3 },
    );
  }
  (section.notes || []).forEach((note) => drawNote(ctx, note));
  if (section.kpis?.length) drawKpis(ctx, section.kpis);
  if (section.comments?.length) drawComments(ctx, section.comments);
  if (section.findings?.length) drawFindings(ctx, section.findings, section.findingsTitle);
  (section.tables || []).forEach((table) => drawTable(ctx, table));
}

function drawPageFrames(doc, { headerLeft, headerRight }) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    setText(doc, { size: 8, bold: true, color: COLORS.text });
    doc.text(sanitizePdfText(headerLeft), PAGE_MARGIN, PAGE_MARGIN + 3);
    setText(doc, { size: 8, color: COLORS.muted });
    doc.text(sanitizePdfText(headerRight), pageWidth - PAGE_MARGIN, PAGE_MARGIN + 3, {
      align: "right",
    });
    doc.setDrawColor(...COLORS.accent);
    doc.setLineWidth(0.5);
    doc.line(PAGE_MARGIN, PAGE_MARGIN + 5.5, pageWidth - PAGE_MARGIN, PAGE_MARGIN + 5.5);
    setText(doc, { size: 7.5, color: COLORS.muted });
    doc.text(`Page ${page} / ${pageCount}`, pageWidth - PAGE_MARGIN, pageHeight - PAGE_MARGIN, {
      align: "right",
    });
  }
}

/** Section sans aucune ligne de tableau : elle peut suivre la précédente sur la même page. */
function isCompactSection(section) {
  if (section.pageBreak) return false;
  return !(section.tables || []).some((table) => table.rows?.length);
}

/** Hauteur libre minimale pour poser une section courte à la suite de la précédente. */
const COMPACT_SECTION_MIN_SPACE = 45;

/**
 * Construit le document : une page de garde courte (titre, entreprise, périmètre) suivie des
 * sections. Une section avec des lignes commence une nouvelle page ; une section vide (simple
 * remarque, tableaux sans ligne) suit la précédente tant qu'il reste de la place.
 */
export function buildCyberExportPdf({
  title,
  clientName = "",
  scopeLabel = "",
  sections = [],
  generatedAt = new Date(),
  stampLabel = "Export du",
  coverLines = [],
}) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const ctx = createContext(doc);
  const stamp = formatExportDateTime(generatedAt);
  const multi = sections.length > 1;
  if (multi) {
    setText(doc, { size: 20, bold: true, color: COLORS.accent });
    doc.text(sanitizePdfText(title), ctx.left, ctx.y + 8);
    ctx.y += 14;
    if (clientName) drawParagraph(ctx, clientName, { size: 12, bold: true });
    drawParagraph(ctx, `${stampLabel} ${stamp}`, { size: 9, color: COLORS.muted });
    if (scopeLabel) drawParagraph(ctx, scopeLabel, { size: 9, color: COLORS.muted });
    coverLines.filter(Boolean).forEach((line) => {
      drawParagraph(ctx, line, { size: 9, color: COLORS.muted });
    });
    ctx.y += 4;
    drawParagraph(ctx, "Sommaire", { size: 11, bold: true, gap: 1 });
    sections.forEach((section, index) => {
      drawParagraph(ctx, `${index + 1}. ${section.title}`, { size: 9.5, gap: 0.6 });
    });
  }
  sections.forEach((section, index) => {
    const followsPrevious =
      index > 0 && isCompactSection(section) && ctx.bottom - ctx.y >= COMPACT_SECTION_MIN_SPACE;
    if (followsPrevious) ctx.y += 6;
    else if (multi || index > 0) addPage(ctx);
    drawSection(ctx, section);
  });
  drawPageFrames(doc, {
    headerLeft: clientName ? `${title} · ${clientName}` : title,
    headerRight: `${stampLabel} ${stamp}`,
  });
  return doc;
}
