// Rapport PDF d'un projet (pdfkit), à l'en-tête et au pied de page de la marque du MSP.
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { loadReportBranding } from "./reportBranding.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const HEADER_H = 78;
const FOOTER_H = 52;
const UPLOADS_ROOT = path.join(__dirname, "..", "..", "uploads");

function resolveUploadPath(publicPath) {
  const raw = String(publicPath || "")
    .trim()
    .replace(/\\/g, "/");
  if (!raw || raw.includes("..")) return null;
  const relative = raw.startsWith("/uploads/")
    ? raw.slice("/uploads/".length)
    : raw.replace(/^\/+/, "");
  const absolute = path.join(UPLOADS_ROOT, relative);
  return fs.existsSync(absolute) ? absolute : null;
}

function fmtDate(value, locale = "fr-FR") {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString(locale, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(value);
  }
}

function drawBrandedHeader(doc, branding, meta) {
  const style = branding?.style || {};
  const bg = style.headerBg || "#0b3d4a";
  const text = style.headerText || "#f8fafc";
  const brand = style.headerBrandColor || "#99f6e4";
  const accent = style.headerAccentBar || "#99f6e4";
  const accentEnd = style.headerAccentBarEnd || "#fbbf24";

  doc.save();
  doc.rect(0, 0, PAGE_WIDTH, HEADER_H).fill(bg);
  doc.rect(0, HEADER_H - 3, PAGE_WIDTH, 3).fill(accent);
  // thin accent end bar
  doc.rect(PAGE_WIDTH - 80, HEADER_H - 3, 80, 3).fill(accentEnd);

  let x = MARGIN;
  const logoPath = branding?.showHeaderLogo ? resolveUploadPath(branding.logoPath) : null;
  if (logoPath) {
    try {
      doc.image(logoPath, x, 16, { height: 36 });
      x += 52;
    } catch {
      // ignore broken logo
    }
  }

  let y = 16;
  if (branding?.showHeaderBrand !== false && branding?.brandLabel) {
    doc
      .fillColor(brand)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text(String(branding.brandLabel).toUpperCase(), x, y, {
        width: CONTENT_WIDTH - (x - MARGIN) - 120,
      });
    y += 12;
  }
  if (branding?.showHeaderCompany !== false) {
    doc
      .fillColor(text)
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(branding?.companyName || "Veritas", x, y, {
        width: CONTENT_WIDTH - (x - MARGIN) - 120,
      });
    y += 16;
  }
  if (branding?.showHeaderClient !== false) {
    doc
      .fillColor(text)
      .font("Helvetica")
      .fontSize(9)
      .text(meta.clientName || "—", x, y, {
        width: CONTENT_WIDTH - (x - MARGIN) - 120,
      });
  }

  if (branding?.showHeaderPill !== false) {
    const pill = "Campagne MFA";
    const pillW = 88;
    doc.roundedRect(PAGE_WIDTH - MARGIN - pillW, 18, pillW, 18, 9).fill(accent);
    doc
      .fillColor(bg)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text(pill, PAGE_WIDTH - MARGIN - pillW, 23, {
        width: pillW,
        align: "center",
      });
  }
  if (branding?.showHeaderPeriod !== false && meta.periodLabel) {
    doc
      .fillColor(text)
      .font("Helvetica")
      .fontSize(8)
      .text(meta.periodLabel, PAGE_WIDTH - MARGIN - 160, 42, {
        width: 160,
        align: "right",
      });
  }
  if (branding?.showHeaderGeneratedAt !== false && meta.generatedAt) {
    doc
      .fillColor(text)
      .font("Helvetica")
      .fontSize(7)
      .text(meta.generatedAt, PAGE_WIDTH - MARGIN - 160, 56, {
        width: 160,
        align: "right",
      });
  }
  doc.restore();
  doc.y = HEADER_H + 18;
  doc.x = MARGIN;
}

function drawBrandedFooter(doc, branding, pageNumber, pageCount) {
  const style = branding?.style || {};
  const bg = style.footerBg || "#ffffff";
  const text = style.footerText || "#1e3a5f";
  const muted = style.footerMuted || "#64748b";
  const y0 = PAGE_HEIGHT - FOOTER_H;

  doc.save();
  doc.rect(0, y0, PAGE_WIDTH, FOOTER_H).fill(bg);
  doc
    .moveTo(MARGIN, y0)
    .lineTo(PAGE_WIDTH - MARGIN, y0)
    .strokeColor("#e2e8f0")
    .lineWidth(0.8)
    .stroke();

  let x = MARGIN;
  const footerLogo = branding?.showFooterLogo
    ? resolveUploadPath(branding.footerLogoPath || branding.logoPath)
    : null;
  if (footerLogo) {
    try {
      doc.image(footerLogo, x, y0 + 10, { height: 22 });
      x += 36;
    } catch {
      // ignore
    }
  }

  const leftParts = [];
  if (branding?.showFooterCompany !== false && branding?.companyName)
    leftParts.push(branding.companyName);
  if (branding?.showFooterBrand !== false && branding?.brandLabel)
    leftParts.push(branding.brandLabel);
  doc
    .fillColor(text)
    .font("Helvetica-Bold")
    .fontSize(8)
    .text(leftParts.join(" · ") || "Veritas", x, y0 + 12, {
      width: 220,
    });

  const contact = [];
  if (branding?.showFooterEmail !== false && branding?.supportEmail)
    contact.push(branding.supportEmail);
  if (branding?.showFooterPhone !== false && branding?.supportPhone)
    contact.push(branding.supportPhone);
  if (branding?.showFooterWebsite !== false && branding?.website) contact.push(branding.website);
  doc
    .fillColor(muted)
    .font("Helvetica")
    .fontSize(7)
    .text(contact.join("  ·  "), x, y0 + 26, {
      width: 280,
    });

  if (branding?.showFooterNote !== false && branding?.footerNote) {
    doc
      .fillColor(muted)
      .font("Helvetica-Oblique")
      .fontSize(7)
      .text(branding.footerNote, MARGIN, y0 + 38, {
        width: CONTENT_WIDTH - 80,
      });
  }

  doc
    .fillColor(muted)
    .font("Helvetica")
    .fontSize(8)
    .text(`${pageNumber} / ${pageCount}`, PAGE_WIDTH - MARGIN - 50, y0 + 20, {
      width: 50,
      align: "right",
    });
  doc.restore();
}

function ensureSpace(doc, branding, meta, needed = 80) {
  if (doc.y + needed < PAGE_HEIGHT - FOOTER_H - 8) return;
  doc.addPage();
  drawBrandedHeader(doc, branding, meta);
}

function sectionTitle(doc, branding, meta, title) {
  ensureSpace(doc, branding, meta, 36);
  const navy = branding?.style?.navy || "#1e3a5f";
  const accent = branding?.style?.accent || "#0f766e";
  doc.fillColor(navy).font("Helvetica-Bold").fontSize(12).text(title, MARGIN, doc.y);
  doc.moveDown(0.15);
  doc.rect(MARGIN, doc.y, 36, 2).fill(accent);
  doc.moveDown(0.55);
  doc.fillColor("#111827");
}

function writeKvGrid(doc, rows, branding, meta) {
  const colW = CONTENT_WIDTH / 2;
  let y = doc.y;
  rows.forEach((row, index) => {
    ensureSpace(doc, branding, meta, 16);
    if (index % 2 === 0) y = doc.y;
    const col = index % 2;
    const x = MARGIN + col * colW;
    doc
      .fillColor("#64748b")
      .font("Helvetica")
      .fontSize(8)
      .text(row[0], x, y, { width: colW * 0.55 });
    doc
      .fillColor("#0f172a")
      .font("Helvetica-Bold")
      .fontSize(9)
      .text(row[1], x + colW * 0.55, y, { width: colW * 0.4 });
    if (col === 1 || index === rows.length - 1) {
      doc.y = y + 14;
    }
  });
  doc.moveDown(0.4);
}

const PROJECT_STATUS_LABELS_FR = {
  en_preparation: "En préparation",
  en_cours: "En cours",
  en_pause: "En pause",
  termine: "Terminé",
  annule: "Annulé",
};

const TICKET_STATUS_LABELS_FR = {
  new: "Nouveau",
  open: "Ouvert",
  pending: "En attente",
  in_progress: "En cours",
  resolved: "Résolu",
  closed: "Fermé",
};

function fmtDay(value, locale = "fr-FR") {
  if (!value) return "—";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return String(value);
  }
}

function fmtHours(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${Number.isInteger(n) ? n : n.toFixed(1)} h`;
}

/**
 * Project report: summary, action plan, optional time/budget, linked tickets.
 * @param {object} data { project, steps, tickets, plannedHours, spentHours, includeTime }
 */
export async function generateProjectReportPDF(data, outputPath) {
  const { project = {}, steps = [], tickets = [], includeTime = false } = data || {};
  const branding = await loadReportBranding().catch(() => null);
  const locale = "fr-FR";
  const meta = {
    clientName: project.client_name || `Client ${project.client_id}`,
    periodLabel: `${fmtDay(project.start_date, locale)} – ${fmtDay(project.end_date, locale)}`,
    generatedAt: `Généré le ${fmtDate(new Date(), locale)}`,
  };
  const doneCount = steps.filter((s) => s.completed).length;

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: MARGIN,
        autoFirstPage: true,
        bufferPages: true,
      });
      const stream = fs.createWriteStream(outputPath);
      doc.pipe(stream);
      drawBrandedHeader(doc, branding, meta);

      const navy = branding?.style?.navy || "#1e3a5f";
      const accent = branding?.style?.accent || "#0f766e";
      doc.fillColor(navy).font("Helvetica-Bold").fontSize(18).text("Rapport de projet", MARGIN);
      doc.moveDown(0.25);
      doc
        .fillColor("#334155")
        .font("Helvetica")
        .fontSize(11)
        .text(project.name || "Projet", MARGIN, doc.y, { width: CONTENT_WIDTH });
      doc.moveDown(0.7);

      // Progress card
      ensureSpace(doc, branding, meta, 80);
      const cardY = doc.y;
      const progress = Math.min(100, Math.max(0, Number(project.global_progress) || 0));
      doc.roundedRect(MARGIN, cardY, CONTENT_WIDTH, 64, 6).strokeColor("#cbd5e1").lineWidth(1);
      doc.stroke();
      doc
        .fillColor("#0f172a")
        .font("Helvetica-Bold")
        .fontSize(9)
        .text("Avancement", MARGIN + 12, cardY + 10);
      doc
        .font("Helvetica-Bold")
        .fontSize(16)
        .text(`${progress} %`, MARGIN + 12, cardY + 24);
      doc
        .fillColor("#64748b")
        .font("Helvetica")
        .fontSize(8)
        .text(`${doneCount} / ${steps.length} tâche(s) terminée(s)`, MARGIN + 12, cardY + 46);
      const barX = MARGIN + 150;
      const barW = CONTENT_WIDTH - 170;
      doc.roundedRect(barX, cardY + 30, barW, 8, 4).fill("#e2e8f0");
      if (progress > 0) {
        doc.roundedRect(barX, cardY + 30, Math.max(8, (barW * progress) / 100), 8, 4).fill(accent);
      }
      doc
        .fillColor("#334155")
        .font("Helvetica")
        .fontSize(8)
        .text(
          `Statut : ${PROJECT_STATUS_LABELS_FR[project.status] || project.status || "—"}`,
          barX,
          cardY + 12,
          { width: barW },
        );
      doc.y = cardY + 76;

      sectionTitle(doc, branding, meta, "1. Synthèse");
      writeKvGrid(
        doc,
        [
          ["Client", meta.clientName],
          ["Chef de projet", project.referent_name || "—"],
          ["Début", fmtDay(project.start_date, locale)],
          ["Échéance", fmtDay(project.end_date, locale)],
          [
            "Ticket d'origine",
            project.source_ticket_number ? `#${project.source_ticket_number}` : "—",
          ],
          ["Tickets liés", String(tickets.length)],
        ],
        branding,
        meta,
      );
      const description = String(project.description || "").trim();
      if (description) {
        doc.fillColor("#334155").font("Helvetica").fontSize(9.5);
        doc.text(description.slice(0, 4000), MARGIN, doc.y, { width: CONTENT_WIDTH });
        doc.moveDown(0.8);
      }

      sectionTitle(doc, branding, meta, "2. Plan d'action");
      if (!steps.length) {
        doc.fillColor("#64748b").font("Helvetica-Oblique").fontSize(9);
        doc.text("Aucune tâche dans le plan d'action.", MARGIN, doc.y);
        doc.moveDown(0.6);
      } else {
        const cw = [24, 210, 120, 145];
        let ty = doc.y;
        doc.rect(MARGIN, ty, CONTENT_WIDTH, 18).fill("#f1f5f9");
        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(8);
        doc.text("#", MARGIN + 6, ty + 5);
        doc.text("Tâche", MARGIN + cw[0] + 6, ty + 5);
        doc.text("Assigné(s)", MARGIN + cw[0] + cw[1] + 6, ty + 5);
        doc.text("Période / état", MARGIN + cw[0] + cw[1] + cw[2] + 6, ty + 5);
        ty += 18;
        doc.y = ty;
        doc.font("Helvetica").fontSize(8);
        steps.forEach((step, i) => {
          const nameHeight = doc.heightOfString(String(step.name || "—"), { width: cw[1] - 8 });
          const rowH = Math.max(16, nameHeight + 8);
          ensureSpace(doc, branding, meta, rowH + 2);
          ty = doc.y;
          if (i % 2 === 0) doc.rect(MARGIN, ty, CONTENT_WIDTH, rowH).fill("#fafafa");
          const assignees = (step.assignees || []).map((a) => a.label).filter(Boolean);
          const period =
            step.start_at || step.end_at
              ? `${fmtDay(step.start_at, locale)} – ${fmtDay(step.end_at, locale)}`
              : "—";
          doc.fillColor(step.completed ? "#15803d" : "#334155");
          doc.text(step.completed ? "OK" : String(i + 1), MARGIN + 6, ty + 4, { width: cw[0] - 8 });
          doc.fillColor("#0f172a").text(String(step.name || "—"), MARGIN + cw[0] + 6, ty + 4, {
            width: cw[1] - 8,
          });
          doc
            .fillColor("#334155")
            .text(assignees.join(", ") || "—", MARGIN + cw[0] + cw[1] + 6, ty + 4, {
              width: cw[2] - 8,
              height: rowH - 4,
              ellipsis: true,
            });
          doc.text(
            `${period}${step.completed ? " · Terminée" : ""}`,
            MARGIN + cw[0] + cw[1] + cw[2] + 6,
            ty + 4,
            { width: cw[3] - 8 },
          );
          doc.y = ty + rowH;
        });
        doc.moveDown(0.8);
      }

      let sectionIndex = 3;
      if (includeTime) {
        sectionTitle(doc, branding, meta, `${sectionIndex}. Temps & budget`);
        sectionIndex += 1;
        const budgetHours = Number(project.budget_hours);
        const spent = Number(data.spentHours) || 0;
        const rows = [
          ["Heures planifiées", fmtHours(data.plannedHours)],
          ["Heures passées", fmtHours(spent)],
          [
            "Forfait vendu",
            Number.isFinite(budgetHours) && budgetHours > 0 ? fmtHours(budgetHours) : "—",
          ],
          [
            "Reste au forfait",
            Number.isFinite(budgetHours) && budgetHours > 0 ? fmtHours(budgetHours - spent) : "—",
          ],
        ];
        if (project.budget_amount != null && project.budget_amount !== "") {
          rows.push(["Budget", `${Number(project.budget_amount).toLocaleString(locale)} €`]);
        }
        writeKvGrid(doc, rows, branding, meta);
      }

      if (tickets.length) {
        sectionTitle(doc, branding, meta, `${sectionIndex}. Tickets liés`);
        tickets.forEach((ticket) => {
          ensureSpace(doc, branding, meta, 14);
          doc
            .fillColor("#0f172a")
            .font("Helvetica")
            .fontSize(8.5)
            .text(
              `• #${ticket.ticket_number} — ${ticket.title || "—"} (${TICKET_STATUS_LABELS_FR[ticket.status] || ticket.status || "—"})`,
              MARGIN,
              doc.y,
              { width: CONTENT_WIDTH },
            );
          doc.moveDown(0.15);
        });
      }

      const pages = doc.bufferedPageRange();
      for (let i = 0; i < pages.count; i += 1) {
        doc.switchToPage(pages.start + i);
        drawBrandedFooter(doc, branding, i + 1, pages.count);
      }
      stream.on("finish", () => resolve(outputPath));
      stream.on("error", (err) => reject(err));
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
