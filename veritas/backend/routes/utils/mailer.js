import nodemailer from "nodemailer";
import { getSettingsMap } from "../../utils/platform/settingsHelper.js";
const isProduction = () => process.env.NODE_ENV === "production";
async function getSMTPSettings() {
  try {
    const settings = await getSettingsMap(["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"]);
    return {
      host: settings.SMTP_HOST || "",
      port: Number(settings.SMTP_PORT) || 587,
      user: settings.SMTP_USER || "",
      pass: settings.SMTP_PASS || "",
    };
  } catch (error) {
    return null;
  }
}
export async function isSmtpConfigured() {
  const smtpSettings = await getSMTPSettings();
  return Boolean(smtpSettings?.host);
}
function createLogTransporter() {
  return nodemailer.createTransport({
    jsonTransport: true,
  });
}
export async function getTransporter() {
  const smtpSettings = await getSMTPSettings();
  if (!smtpSettings || !smtpSettings.host) {
    if (isProduction()) {
      throw new Error("Configuration SMTP manquante");
    }
    console.warn(
      "[mail] SMTP not configured — journal mode (emails not sent). Configure Settings → Email.",
    );
    return createLogTransporter();
  }
  const port = smtpSettings.port;
  return nodemailer.createTransport({
    host: smtpSettings.host,
    port,
    secure: port === 465,
    auth: smtpSettings.user
      ? {
          user: smtpSettings.user,
          pass: smtpSettings.pass,
        }
      : undefined,
    tls: {
      // Verify the SMTP server certificate unless explicitly disabled (self-signed relays).
      rejectUnauthorized: process.env.SMTP_ALLOW_INVALID_CERTS !== "true",
    },
  });
}
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

/** Apparence par défaut, quand l'appelant n'en fournit pas (aperçus, tests). */
const FALLBACK_APPEARANCE = {
  brandName: "Veritas",
  logoUrl: "",
  headerColor: "#162641",
  accentColor: "#2b5fab",
  signatureHtml: "",
  footerText:
    "Cet e-mail a été envoyé automatiquement par Veritas. Merci de ne pas y répondre directement.",
  locale: "fr",
};

/**
 * Gabarit commun de tous les e-mails : bandeau (logo ou initiale + nom), titre, contenu,
 * signature et pied de page, d'après Administration › E-mails › Apparence.
 *
 * @param {{ title: string, content: string, appearance?: Record<string, any> | null }} options
 */
export const veritasTemplate = ({ title, content, appearance = null }) => {
  const a = { ...FALLBACK_APPEARANCE, ...(appearance || {}) };
  const brand = escapeHtml(a.brandName || "Veritas");
  const initial = escapeHtml((a.brandName || "V").trim().charAt(0).toUpperCase() || "V");
  const mark = a.logoUrl
    ? `<img src="${escapeHtml(a.logoUrl)}" alt="${brand}" style="display: block; max-height: 48px; max-width: 220px; border: 0;" />`
    : `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="width: 38px; height: 38px; background-color: ${a.accentColor}; border-radius: 8px; font-size: 18px; font-weight: 800; color: #ffffff; font-family: ${FONT};">${initial}</td></tr></table>`;
  const nameRow = a.logoUrl
    ? ""
    : `<tr><td align="center" style="padding-top: 12px; font-size: 17px; font-weight: 700; letter-spacing: 0.04em; color: #ffffff; font-family: ${FONT};">${brand}</td></tr>`;
  const signature = a.signatureHtml
    ? `<div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e3e8f0; font-size: 14px; color: #4a5b70; line-height: 1.55;">${a.signatureHtml}</div>`
    : "";
  const footer = escapeHtml(a.footerText || "").replace(/\n/g, "<br />");
  return `
<!DOCTYPE html>
<html lang="${escapeHtml(a.locale || "fr")}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>a { color: ${a.accentColor}; }</style>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f6fa;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f6fa;">
    <tr>
      <td align="center" style="padding: 32px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width: 560px;">
          <tr>
            <td align="center" style="background-color: ${a.headerColor}; border-radius: 12px 12px 0 0; padding: 28px 32px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr><td align="center">${mark}</td></tr>
                ${nameRow}
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color: #ffffff; border: 1px solid #dde3ed; border-top: none; border-radius: 0 0 12px 12px; padding: 32px 28px; font-family: ${FONT};">
              ${title ? `<h1 style="margin: 0 0 20px; font-size: 18px; font-weight: 700; color: #10233c; line-height: 1.35;">${title}</h1>` : ""}
              <div style="font-size: 15px; color: #374a5e; line-height: 1.6;">
                ${content}
              </div>
              ${signature}
            </td>
          </tr>
          ${footer ? `<tr><td align="center" style="padding: 20px 12px 0; font-size: 12px; color: #6b7a90; line-height: 1.5; font-family: ${FONT};">${footer}</td></tr>` : ""}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
};
