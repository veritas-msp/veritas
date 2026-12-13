import { pool, isDatabaseConfigured } from "../database/db.js";
import { decryptSetting } from "./settingsHelper.js";

/**
 * Apparence commune de tous les e-mails envoyés par Veritas (Administration › E-mails ›
 * Apparence) : nom affiché, logo, couleurs, signature et pied de page.
 * Stockée dans v_b_settings, section « email ».
 */
export const EMAIL_APPEARANCE_SECTION = "email";

export const EMAIL_APPEARANCE_KEYS = {
  brandName: "email_brand_name",
  logoUrl: "email_logo_url",
  headerColor: "email_header_color",
  accentColor: "email_accent_color",
  signature: "email_signature_html",
  footer: "email_footer_text",
};

export const EMAIL_APPEARANCE_LABELS = {
  [EMAIL_APPEARANCE_KEYS.brandName]: "Nom affiché dans les e-mails",
  [EMAIL_APPEARANCE_KEYS.logoUrl]: "Logo des e-mails",
  [EMAIL_APPEARANCE_KEYS.headerColor]: "Couleur du bandeau des e-mails",
  [EMAIL_APPEARANCE_KEYS.accentColor]: "Couleur d'accent des e-mails",
  [EMAIL_APPEARANCE_KEYS.signature]: "Signature des e-mails",
  [EMAIL_APPEARANCE_KEYS.footer]: "Pied de page des e-mails",
};

export const DEFAULT_EMAIL_HEADER_COLOR = "#162641";
export const DEFAULT_EMAIL_ACCENT_COLOR = "#2b5fab";

/** Pied de page par défaut, dans la langue par défaut de l'application. */
const DEFAULT_FOOTERS = {
  fr: "Cet e-mail a été envoyé automatiquement par {{organisation}}. Merci de ne pas y répondre directement.",
  en: "This e-mail was sent automatically by {{organisation}}. Please do not reply directly to this message.",
  de: "Diese E-Mail wurde automatisch von {{organisation}} gesendet. Bitte antworten Sie nicht direkt darauf.",
  it: "Questa e-mail è stata inviata automaticamente da {{organisation}}. Si prega di non rispondere direttamente.",
  es: "Este correo fue enviado automáticamente por {{organisation}}. Por favor, no responda directamente.",
};

export function defaultEmailFooter(locale = "fr") {
  return DEFAULT_FOOTERS[String(locale || "fr").slice(0, 2)] || DEFAULT_FOOTERS.fr;
}

const HEX_RE = /^#[0-9a-f]{6}$/i;
const MAX_TEXT = 4000;

function cleanColor(value, fallback) {
  const raw = String(value || "").trim();
  return HEX_RE.test(raw) ? raw.toLowerCase() : fallback;
}

/** Logo : une adresse http(s) absolue (les clients mail ne chargent rien d'autre). */
function cleanUrl(value) {
  const raw = String(value || "").trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(raw) ? raw : "";
}

/** Retire scripts, iframes et gestionnaires d'événements d'un fragment HTML d'admin. */
export function sanitizeEmailHtmlFragment(value, maxLen = MAX_TEXT) {
  return String(value || "")
    .slice(0, maxLen)
    .replace(/<\s*(script|style|iframe|object|embed|form)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form)[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
}

/** Valeurs stockées (brutes) → apparence propre, sans valeur par défaut appliquée. */
export function normalizeEmailAppearance(input = {}) {
  const k = EMAIL_APPEARANCE_KEYS;
  return {
    [k.brandName]: String(input[k.brandName] || "")
      .trim()
      .slice(0, 120),
    [k.logoUrl]: cleanUrl(input[k.logoUrl]),
    [k.headerColor]: cleanColor(input[k.headerColor], DEFAULT_EMAIL_HEADER_COLOR),
    [k.accentColor]: cleanColor(input[k.accentColor], DEFAULT_EMAIL_ACCENT_COLOR),
    [k.signature]: sanitizeEmailHtmlFragment(input[k.signature]),
    [k.footer]: String(input[k.footer] || "")
      .trim()
      .slice(0, 1000),
  };
}

const CACHE_MS = 30_000;
let cache = null;
let cacheAt = 0;

export function invalidateEmailAppearanceCache() {
  cache = null;
  cacheAt = 0;
}

/** Réglages stockés + nom d'organisation et langue par défaut (repli du nom et du pied). */
export async function readEmailAppearanceSettings() {
  if (!isDatabaseConfigured()) {
    return { stored: normalizeEmailAppearance({}), organizationName: "Veritas", locale: "fr" };
  }
  const result = await pool.query(
    `SELECT key, value, value_encrypted, value_iv, value_auth_tag
       FROM v_b_settings
      WHERE section = $1 OR key = ANY($2)`,
    [EMAIL_APPEARANCE_SECTION, ["app_organization_name", "app_default_locale"]],
  );
  const raw = {};
  for (const row of result.rows) raw[row.key] = decryptSetting(row) ?? "";
  return {
    stored: normalizeEmailAppearance(raw),
    organizationName: String(raw.app_organization_name || "").trim() || "Veritas",
    locale: String(raw.app_default_locale || "fr").trim() || "fr",
  };
}

/** Apparence prête pour le gabarit (valeurs par défaut appliquées), mise en cache 30 s. */
export async function getEmailAppearance() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  try {
    cache = resolveEmailAppearance(await readEmailAppearanceSettings());
  } catch (err) {
    if (err?.code !== "42P01" && err?.code !== "DATABASE_NOT_CONFIGURED") {
      console.warn("[mail] apparence des e-mails illisible:", err?.message || err);
    }
    cache = resolveEmailAppearance({ stored: normalizeEmailAppearance({}) });
  }
  cacheAt = Date.now();
  return cache;
}

export function resolveEmailAppearance({ stored, organizationName = "Veritas", locale = "fr" }) {
  const k = EMAIL_APPEARANCE_KEYS;
  const brandName = stored[k.brandName] || organizationName || "Veritas";
  const footerTemplate = stored[k.footer] || defaultEmailFooter(locale);
  return {
    brandName,
    logoUrl: stored[k.logoUrl] || "",
    headerColor: stored[k.headerColor] || DEFAULT_EMAIL_HEADER_COLOR,
    accentColor: stored[k.accentColor] || DEFAULT_EMAIL_ACCENT_COLOR,
    signatureHtml: stored[k.signature] || "",
    footerText: footerTemplate.replace(/\{\{\s*organisation\s*\}\}/gi, brandName),
    locale: String(locale || "fr").slice(0, 2),
  };
}

export async function saveEmailAppearance(patch = {}) {
  const current = (await readEmailAppearanceSettings()).stored;
  const next = normalizeEmailAppearance({ ...current, ...patch });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [key, value] of Object.entries(next)) {
      await client.query(
        `INSERT INTO v_b_settings (key, value, label, section)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value,
           label = EXCLUDED.label,
           section = EXCLUDED.section`,
        [key, String(value ?? ""), EMAIL_APPEARANCE_LABELS[key] || key, EMAIL_APPEARANCE_SECTION],
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  invalidateEmailAppearanceCache();
  return next;
}
