import { resolveLoginAssetUrl } from "../../utils/loginBrandingUtils";
import { resolveSocialChipColors } from "./reportSocialColors";
import { buildExportContentStyles } from "./exportRapportContentStyles";

export const REPORT_META = {
  supervision: {
    label: "Rapport de supervision",
    shortLabel: "Supervision",
  },
  intervention: {
    label: "Rapport d'intervention",
    shortLabel: "Intervention",
  },
  audit: {
    label: "Rapport d'audit",
    shortLabel: "Audit",
  },
  infrastructure: {
    label: "Rapport infrastructure",
    shortLabel: "Infrastructure",
  },
  cybersecurite: {
    label: "Rapport sauvegardes",
    shortLabel: "Sauvegardes",
  },
  services: {
    label: "Rapport services",
    shortLabel: "Services",
  },
  support: {
    label: "Rapport support",
    shortLabel: "Support",
  },
};
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function resolveReportLogoSrc(path) {
  return resolveLoginAssetUrl(path) || "";
}
export function formatReportDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("fr-FR");
}
export function buildReportPeriodLabel(client) {
  const startLabel = formatReportDate(client?.reportStartDate);
  const endLabel = formatReportDate(client?.reportEndDate);
  if (startLabel && endLabel) {
    return `Période du ${startLabel} au ${endLabel}`;
  }
  return "";
}
export function buildExportPrintStyles(branding = null) {
  const style = branding?.style || {};
  const fontSans =
    style.fontSans || '"Source Sans 3", "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const fontSerif = style.fontSerif || '"Source Serif 4", Georgia, "Times New Roman", serif';
  const accent = style.accent || "#0f766e";
  const accentDark = style.accentDark || "#115e59";
  const accentSoft = style.accentSoft || "#ecfdf5";
  const navy = style.navy || "#1e3a5f";
  const headerBg = style.headerBg || "#0b3d4a";
  const headerBgEnd = style.headerBgEnd || "#0f766e";
  const headerText = style.headerText || "#f8fafc";
  const headerBrandColor = style.headerBrandColor || "#99f6e4";
  const headerAccentBar = style.headerAccentBar || "#99f6e4";
  const headerAccentBarEnd = style.headerAccentBarEnd || "#fbbf24";
  const footerBg = style.footerBg || "#ffffff";
  const footerText = style.footerText || "#1e3a5f";
  const footerMuted = style.footerMuted || "#64748b";
  const footerLink = style.footerLink || "#115e59";
  const socialChip = resolveSocialChipColors(style);
  const brandSize = style.brandSize || "0.72rem";
  const companySize = style.companySize || "1.05rem";
  const clientSize = style.clientSize || "2.1rem";
  const footerBrandSize = style.footerBrandSize || "0.95rem";
  const footerNoteSize = style.footerNoteSize || "0.78rem";

  return `
    :root {
      --vex-bg: #f1f5f9;
      --vex-surface: #ffffff;
      --vex-bg-muted: #f8fafc;
      --vex-border: #e2e8f0;
      --vex-border-strong: #cbd5e1;
      --vex-text: #0f172a;
      --vex-text-muted: #64748b;
      --vex-accent: ${accent};
      --vex-accent-dark: ${accentDark};
      --vex-accent-soft: ${accentSoft};
      --vex-navy: ${navy};
      --vex-ok: #15803d;
      --vex-ok-soft: #dcfce7;
      --vex-warn: #b45309;
      --vex-warn-soft: #fef3c7;
      --vex-crit: #b91c1c;
      --vex-crit-soft: #fee2e2;
      --vex-max: 1120px;
      --vex-radius: 14px;
      --vex-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.06);
      --vex-font-sans: ${fontSans};
      --vex-font-serif: ${fontSerif};
      --vex-header-bg: ${headerBg};
      --vex-header-bg-end: ${headerBgEnd};
      --vex-header-text: ${headerText};
      --vex-header-brand: ${headerBrandColor};
      --vex-header-bar: ${headerAccentBar};
      --vex-header-bar-end: ${headerAccentBarEnd};
      --vex-footer-bg: ${footerBg};
      --vex-footer-text: ${footerText};
      --vex-footer-muted: ${footerMuted};
      --vex-footer-link: ${footerLink};
      --vex-footer-social-bg: ${socialChip.bg};
      --vex-footer-social-fg: ${socialChip.fg};
      --vex-brand-size: ${brandSize};
      --vex-company-size: ${companySize};
      --vex-client-size: ${clientSize};
      --vex-footer-brand-size: ${footerBrandSize};
      --vex-footer-note-size: ${footerNoteSize};
    }

    * { box-sizing: border-box !important; }

    html {
      scroll-behavior: smooth;
    }

    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background:
        radial-gradient(1200px 480px at 8% -10%, color-mix(in srgb, var(--vex-accent) 12%, transparent), transparent 55%),
        radial-gradient(900px 420px at 100% 0%, color-mix(in srgb, var(--vex-navy) 10%, transparent), transparent 50%),
        var(--vex-bg) !important;
      color: var(--vex-text) !important;
      font-family: var(--vex-font-sans) !important;
      font-size: 15px !important;
      line-height: 1.55 !important;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }

    img {
      max-width: 100%;
      height: auto;
    }

    /* Ne pas étirer les SVG Iconify (sinon cercles vides / icônes invisibles). */
    svg, iconify-icon {
      max-width: none;
      flex-shrink: 0;
      overflow: hidden;
    }

    .vex-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      line-height: 0;
      flex-shrink: 0;
      overflow: hidden;
      vertical-align: middle;
      color: inherit;
    }

    .vex-icon svg {
      display: block;
      margin: 0;
      max-width: none;
    }

    a {
      color: var(--vex-accent-dark);
    }

    /* ── Shell document ── */
    .vex-shell {
      max-width: calc(var(--vex-max) + 4rem);
      margin: 1.5rem auto 2.5rem;
      padding: 0 1rem;
    }

    .vex-doc {
      background: var(--vex-surface);
      border: 1px solid var(--vex-border);
      border-radius: 18px;
      box-shadow: var(--vex-shadow);
      overflow: hidden;
    }

    /* ── En-tête export ── */
    .vex-header {
      position: relative;
      background: var(--vex-header-bg);
      color: var(--vex-header-text);
      border-bottom: none;
    }
    .vex-header::after {
      content: "";
      position: absolute;
      inset: auto 0 0 0;
      height: 4px;
      background: var(--vex-header-bar);
    }
    .vex-header-inner {
      max-width: var(--vex-max);
      margin: 0 auto;
      padding: 1.85rem 2rem 1.65rem;
    }
    .vex-brand-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem 1rem;
      margin-bottom: 1.15rem;
    }
    .vex-brand-identity {
      display: flex;
      align-items: flex-start;
      gap: 0.85rem;
      min-width: 0;
    }
    .vex-logo {
      display: block;
      max-width: 110px;
      max-height: 56px;
      width: auto;
      height: auto;
      object-fit: contain;
      flex-shrink: 0;
      background: transparent;
    }
    .vex-footer-logo {
      display: block;
      max-width: 120px;
      max-height: 48px;
      width: auto;
      height: auto;
      object-fit: contain;
      margin: 0 auto 0.75rem;
    }
    .vex-brand {
      font-size: var(--vex-brand-size);
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--vex-header-brand);
      margin: 0;
      font-family: var(--vex-font-sans);
    }
    .vex-company {
      margin: 0.35rem 0 0;
      font-size: var(--vex-company-size);
      font-weight: 600;
      letter-spacing: -0.01em;
      color: var(--vex-header-text);
      font-family: var(--vex-font-serif);
    }
    .vex-generated {
      margin: 0;
      font-size: 0.78rem;
      color: color-mix(in srgb, var(--vex-header-text) 72%, transparent);
    }
    .vex-client {
      margin: 0;
      font-size: var(--vex-client-size);
      font-weight: 700;
      letter-spacing: -0.025em;
      line-height: 1.15;
      color: var(--vex-header-text);
      font-family: var(--vex-font-serif);
    }
    .vex-period {
      margin: 0.45rem 0 0;
      font-size: 0.98rem;
      color: color-mix(in srgb, var(--vex-header-text) 82%, transparent);
    }
    .vex-report-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      margin-top: 1.05rem;
      padding: 0.38rem 0.9rem;
      border-radius: 999px;
      background: color-mix(in srgb, var(--vex-header-text) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--vex-header-text) 22%, transparent);
      color: var(--vex-header-text);
      font-size: 0.8rem;
      font-weight: 650;
      letter-spacing: 0.03em;
      backdrop-filter: blur(6px);
    }
    .vex-report-pill::before {
      content: "";
      width: 0.45rem;
      height: 0.45rem;
      border-radius: 999px;
      background: var(--vex-header-brand);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--vex-header-brand) 25%, transparent);
    }

    ${buildExportContentStyles()}

    /* ── Pied de page ── */
    .vex-footer {
      border-top: 1px solid var(--vex-border);
      background: var(--vex-footer-bg);
      margin-top: 0;
    }
    .vex-footer-inner {
      max-width: var(--vex-max);
      margin: 0 auto;
      padding: 1.45rem 2rem 1.6rem;
      text-align: center;
      font-family: var(--vex-font-sans);
    }
    .vex-footer-brand {
      font-size: var(--vex-footer-brand-size);
      font-weight: 750;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--vex-footer-text);
      font-family: var(--vex-font-sans);
    }
    .vex-footer-contacts {
      margin-top: 0.7rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.85rem 1.35rem;
      font-size: 0.86rem;
      color: var(--vex-footer-muted);
    }
    .vex-footer-contacts a {
      color: var(--vex-footer-link);
      text-decoration: none;
      font-weight: 600;
    }
    .vex-footer-contacts a:hover {
      text-decoration: underline;
    }
    .vex-footer-social {
      margin-top: 0.85rem;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.55rem 0.9rem;
    }
    .vex-footer-social a {
      color: var(--vex-footer-link);
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      font-size: 0.82rem;
      font-weight: 600;
    }
    .vex-footer-social--icons a {
      width: 2rem;
      height: 2rem;
      border-radius: 999px;
      background: var(--vex-footer-social-bg);
      color: var(--vex-footer-social-fg);
    }
    .vex-footer-social--both a {
      padding: 0.3rem 0.65rem;
      border-radius: 999px;
      background: var(--vex-footer-social-bg);
      color: var(--vex-footer-social-fg);
    }
    .vex-footer-note {
      margin: 0.95rem 0 0;
      font-size: var(--vex-footer-note-size);
      color: var(--vex-footer-muted);
    }

    .vex-back-top {
      position: fixed;
      right: 1.25rem;
      bottom: 1.25rem;
      width: 44px;
      height: 44px;
      border-radius: 12px;
      border: 1px solid var(--vex-border);
      background: #ffffff;
      box-shadow: var(--vex-shadow);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--vex-navy);
      font-size: 1.05rem;
      text-decoration: none;
      z-index: 20;
    }
    .vex-back-top:hover {
      border-color: var(--vex-accent);
      color: var(--vex-accent-dark);
    }

    @media (max-width: 720px) {
      .vex-shell { margin: 0; padding: 0; }
      .vex-doc { border-radius: 0; border-left: none; border-right: none; }
      .vex-header-inner,
      .vex-main,
      .vex-footer-inner { padding-left: 1.1rem; padding-right: 1.1rem; }
      .vex-report [class*="kpiStrip"],
      .vex-report [class*="metricGrid4"] {
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
      }
    }

    @media print {
      html, body {
        background: #fff !important;
        color: #000 !important;
      }
      .vex-shell { margin: 0; padding: 0; max-width: none; }
      .vex-doc {
        border: none !important;
        box-shadow: none !important;
        border-radius: 0 !important;
      }
      .vex-back-top { display: none !important; }
      .vex-header {
        background: #115e59 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
        break-after: avoid;
      }
      .vex-report [class*="kpiItem"],
      .vex-report thead th,
      .vex-report tbody tr:nth-child(even) td {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      section, article, table {
        break-inside: avoid;
      }
    }
  `;
}
export function buildExportHeaderHtml({ clientName, periodLabel, reportType, branding = null }) {
  const meta = REPORT_META[reportType] || {
    label: "Rapport",
  };
  const brandLabel = String(branding?.brandLabel || "").trim();
  const companyName = String(branding?.companyName || "").trim();
  const showHeaderLogo = branding?.showHeaderLogo !== false;
  const showHeaderBrand = branding?.showHeaderBrand !== false;
  const showHeaderCompany = branding?.showHeaderCompany !== false;
  const showHeaderClient = branding?.showHeaderClient !== false;
  const showHeaderPeriod = branding?.showHeaderPeriod !== false;
  const showHeaderPill = branding?.showHeaderPill !== false;
  const showHeaderGeneratedAt = branding?.showHeaderGeneratedAt !== false;
  const generatedAt = new Date().toLocaleString("fr-FR");
  const companyHtml =
    showHeaderCompany &&
    companyName &&
    (!showHeaderBrand || !brandLabel || companyName.toLowerCase() !== brandLabel.toLowerCase())
      ? `<p class="vex-company">${escapeHtml(companyName)}</p>`
      : "";
  const brandHtml =
    showHeaderBrand && brandLabel ? `<p class="vex-brand">${escapeHtml(brandLabel)}</p>` : "";
  const logoSrc = showHeaderLogo ? resolveReportLogoSrc(branding?.logoPath) : "";
  const logoHtml = logoSrc ? `<img class="vex-logo" src="${escapeHtml(logoSrc)}" alt="" />` : "";
  return `
  <header class="vex-header">
    <div class="vex-header-inner">
      <div class="vex-brand-row">
        <div class="vex-brand-identity">
          ${logoHtml}
          <div>
            ${brandHtml}
            ${companyHtml}
          </div>
        </div>
        ${showHeaderGeneratedAt ? `<p class="vex-generated">Généré le ${escapeHtml(generatedAt)}</p>` : ""}
      </div>
      ${showHeaderClient ? `<h1 class="vex-client">${escapeHtml(clientName)}</h1>` : ""}
      ${showHeaderPeriod && periodLabel ? `<p class="vex-period">${escapeHtml(periodLabel)}</p>` : ""}
      ${showHeaderPill ? `<span class="vex-report-pill">${escapeHtml(meta.label)}</span>` : ""}
    </div>
  </header>`;
}
export function buildExportFooterHtml(branding = null) {
  const brandLabel = String(branding?.brandLabel || "").trim();
  const companyName = String(branding?.companyName || "").trim();
  const supportEmail = String(branding?.supportEmail || "").trim();
  const supportPhone = String(branding?.supportPhone || "").trim();
  const website = String(branding?.website || "").trim();
  const address = String(branding?.address || "").trim();
  const footerNote = String(branding?.footerNote || "").trim();
  const showGeneratedAt = branding?.showGeneratedAt !== false;
  const showFooterLogo = branding?.showFooterLogo !== false;
  const showFooterCompany = branding?.showFooterCompany !== false;
  const showFooterBrand = branding?.showFooterBrand !== false;
  const showFooterEmail = branding?.showFooterEmail !== false;
  const showFooterPhone = branding?.showFooterPhone !== false;
  const showFooterWebsite = branding?.showFooterWebsite !== false;
  const showFooterAddress = branding?.showFooterAddress !== false;
  const showFooterSocials = branding?.showFooterSocials !== false;
  const showFooterNote = branding?.showFooterNote !== false;
  const socials = Array.isArray(branding?.socials) ? branding.socials : [];
  const generatedAt = new Date().toLocaleString("fr-FR");
  const footerLogoSrc =
    resolveReportLogoSrc(branding?.footerLogoPath) || resolveReportLogoSrc(branding?.logoPath);
  const footerLogoHtml =
    showFooterLogo && footerLogoSrc
      ? `<img class="vex-footer-logo" src="${escapeHtml(footerLogoSrc)}" alt="" />`
      : "";

  const contactParts = [];
  if (showFooterEmail && supportEmail) {
    contactParts.push(
      `<a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>`,
    );
  }
  if (showFooterPhone && supportPhone) {
    const telHref = supportPhone.replace(/[^\d+]/g, "");
    contactParts.push(`<a href="tel:${escapeHtml(telHref)}">${escapeHtml(supportPhone)}</a>`);
  }
  if (showFooterWebsite && website) {
    contactParts.push(
      `<a href="${escapeHtml(website)}" target="_blank" rel="noreferrer">${escapeHtml(website.replace(/^https?:\/\//i, ""))}</a>`,
    );
  }
  if (showFooterAddress && address) {
    contactParts.push(`<span>${escapeHtml(address)}</span>`);
  }

  const socialDisplay = ["icons", "links", "both"].includes(branding?.socialDisplay)
    ? branding.socialDisplay
    : "icons";
  const socialModeClass =
    socialDisplay === "links"
      ? "vex-footer-social--links"
      : socialDisplay === "both"
        ? "vex-footer-social--both"
        : "vex-footer-social--icons";
  const socialHtml =
    showFooterSocials && socials.length
      ? `<div class="vex-footer-social ${socialModeClass}">${socials
          .map((item) => {
            const iconHtml =
              socialDisplay !== "links"
                ? `<iconify-icon icon="${escapeHtml(item.icon || "mdi:link")}" width="18" height="18"></iconify-icon>`
                : "";
            const labelHtml =
              socialDisplay !== "icons" ? `<span>${escapeHtml(item.title || item.url)}</span>` : "";
            return `
        <a href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer" title="${escapeHtml(item.title || "")}" aria-label="${escapeHtml(item.title || "Social")}">
          ${iconHtml}${labelHtml}
        </a>`;
          })
          .join("")}
      </div>`
      : "";

  const noteParts = [];
  if (showGeneratedAt) noteParts.push(`Document généré le ${escapeHtml(generatedAt)}`);
  if (showFooterNote && footerNote) noteParts.push(escapeHtml(footerNote));
  const footerMain =
    showFooterCompany && companyName
      ? companyName
      : showFooterBrand && brandLabel
        ? brandLabel
        : "";
  const footerBrandAlt =
    showFooterCompany &&
    companyName &&
    showFooterBrand &&
    brandLabel &&
    brandLabel.toLowerCase() !== companyName.toLowerCase()
      ? brandLabel
      : "";

  return `
  <footer class="vex-footer">
    <div class="vex-footer-inner">
      ${footerLogoHtml}
      ${footerMain ? `<div class="vex-footer-brand">${escapeHtml(footerMain)}</div>` : ""}
      ${
        footerBrandAlt
          ? `<div class="vex-footer-brand" style="margin-top:0.35rem;font-size:0.7rem;letter-spacing:0.12em;opacity:0.75">${escapeHtml(footerBrandAlt)}</div>`
          : ""
      }
      ${contactParts.length ? `<div class="vex-footer-contacts">${contactParts.join("")}</div>` : ""}
      ${socialHtml}
      ${noteParts.length ? `<p class="vex-footer-note">${noteParts.join(" · ")}</p>` : ""}
    </div>
  </footer>`;
}
export function buildExportCommentsEmptyHtml() {
  return `
  <section class="vex-comments" data-export-comments="true">
    <div class="vex-comments-head">
      <iconify-icon icon="mdi:comment-text-multiple-outline" width="20" height="20"></iconify-icon>
      <h2 class="vex-comments-title">Notes du rapport</h2>
    </div>
    <div class="vex-comments-empty">Aucune note ajoutée pour cette période.</div>
  </section>`;
}
export function buildReportDocumentHtml({
  documentTitle,
  collectedCss = "",
  bodyContent,
  commentsHtml = "",
  branding = null,
}) {
  const fontsHref =
    branding?.style?.googleFontsHref ||
    "https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,600;8..60,700&display=swap";
  const fontsLink = fontsHref ? `<link href="${escapeHtml(fontsHref)}" rel="stylesheet" />` : "";
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(documentTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  ${fontsLink}
  <script src="https://code.iconify.design/iconify-icon/2.1.0/iconify-icon.min.js"></script>
  <style>
    ${collectedCss}
    ${buildExportPrintStyles(branding)}
  </style>
</head>
<body id="top">
  <div class="vex-shell">
    <div class="vex-doc">
      ${bodyContent}
      ${commentsHtml || ""}
      ${buildExportFooterHtml(branding)}
    </div>
  </div>
  <a href="#top" class="vex-back-top" aria-label="Remonter en haut de page">↑</a>
</body>
</html>`;
}
