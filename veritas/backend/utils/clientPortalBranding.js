/**
 * Portail client personnalisé par entreprise : logo, couleur d'accent, message d'accueil et
 * communication importante. Stocké sur v_b_clients (colonnes portal_*).
 */

export const PORTAL_BRANDING_COLUMNS = [
  "portal_logo",
  "portal_accent_color",
  "portal_welcome_title",
  "portal_welcome_message",
  "portal_announcement_text",
  "portal_announcement_level",
  "portal_announcement_until",
];

export const ANNOUNCEMENT_LEVELS = ["info", "success", "warning", "critical"];
/** Logo embarqué en data URL : petite image uniquement (≈ 200 Ko une fois décodée). */
export const PORTAL_LOGO_MAX_CHARS = 280_000;
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class PortalBrandingError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
    this.status = 400;
  }
}

const cleanText = (value, max) => {
  const text = String(value ?? "")
    .replace(/\r\n/g, "\n")
    .trim();
  return text ? text.slice(0, max) : null;
};

function toIsoDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const text = String(value).slice(0, 10);
  return DATE_RE.test(text) ? text : null;
}

function todayIso(now = new Date()) {
  return toIsoDate(now);
}

/** Valide la saisie de l'agent ; renvoie les valeurs prêtes pour la base. */
export function normalizePortalBrandingInput(input = {}) {
  const logo = input.logo ? String(input.logo).trim() : null;
  if (logo && (logo.length > PORTAL_LOGO_MAX_CHARS || !LOGO_RE.test(logo))) {
    throw new PortalBrandingError(
      logo.length > PORTAL_LOGO_MAX_CHARS ? "LOGO_TOO_LARGE" : "INVALID_LOGO",
    );
  }
  const accent = input.accentColor ? String(input.accentColor).trim() : null;
  if (accent && !COLOR_RE.test(accent)) throw new PortalBrandingError("INVALID_COLOR");
  const announcement = input.announcement || {};
  const level = ANNOUNCEMENT_LEVELS.includes(announcement.level) ? announcement.level : "info";
  const until = announcement.until ? toIsoDate(announcement.until) : null;
  if (announcement.until && !until) throw new PortalBrandingError("INVALID_DATE");
  const text = cleanText(announcement.text, 600);
  return {
    portal_logo: logo,
    portal_accent_color: accent ? accent.toLowerCase() : null,
    portal_welcome_title: cleanText(input.welcomeTitle, 120),
    portal_welcome_message: cleanText(input.welcomeMessage, 2000),
    portal_announcement_text: text,
    portal_announcement_level: text ? level : null,
    portal_announcement_until: text ? until : null,
  };
}

/** Réglages complets, pour l'écran de l'agent. */
export function mapPortalBrandingRow(row = {}) {
  return {
    logo: row.portal_logo || null,
    accentColor: row.portal_accent_color || null,
    welcomeTitle: row.portal_welcome_title || "",
    welcomeMessage: row.portal_welcome_message || "",
    announcement: {
      text: row.portal_announcement_text || "",
      level: row.portal_announcement_level || "info",
      until: toIsoDate(row.portal_announcement_until),
    },
    updatedAt: row.portal_branding_updated_at || null,
  };
}

/**
 * Ce que voit le contact : la communication disparaît d'elle-même après sa date de fin
 * (incluse), et rien n'est renvoyé quand l'entreprise n'a rien personnalisé.
 */
export function mapPortalBrandingForPortal(row = {}, now = new Date()) {
  const full = mapPortalBrandingRow(row);
  const until = full.announcement.until;
  const announcementActive = Boolean(full.announcement.text) && (!until || until >= todayIso(now));
  return {
    logo: full.logo,
    accentColor: full.accentColor,
    welcomeTitle: full.welcomeTitle || null,
    welcomeMessage: full.welcomeMessage || null,
    announcement: announcementActive ? full.announcement : null,
  };
}
