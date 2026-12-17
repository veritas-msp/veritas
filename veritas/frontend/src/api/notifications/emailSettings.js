import { useEffect, useState } from "react";
import API_BASE_URL from "../../config";

async function parseJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || data?.message || `HTTP ${response.status}`);
  }
  return data;
}

function jsonRequest(path, method, body) {
  return fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).then(parseJson);
}

/** Modèles d'e-mails par défaut, thèmes et variables (source unique : le serveur). */
function fetchSystemNotificationCatalog() {
  return jsonRequest("/notifications/system-catalog", "GET");
}

let catalogPromise = null;

/** Catalogue chargé une fois par session d'administration ; `null` pendant le chargement. */
export function useSystemNotificationCatalog() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!catalogPromise) {
      catalogPromise = fetchSystemNotificationCatalog().catch((err) => {
        catalogPromise = null;
        throw err;
      });
    }
    catalogPromise.then(
      (data) => !cancelled && setCatalog(data),
      (err) => !cancelled && setError(err),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return { catalog, error };
}

/**
 * Réglages enregistrés → état complet de chaque modèle, avec les valeurs par défaut du
 * catalogue. Même règle que le serveur : un e-mail essentiel reste toujours actif.
 */
export function normalizeSystemNotificationsWithCatalog(catalog, raw = {}) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const pick = (value, fallback) => (typeof value === "boolean" ? value : fallback === true);
  const text = (value, fallback) => String(value || "").trim() || fallback || "";
  return Object.fromEntries(
    (catalog?.items || []).map((item) => {
      const saved =
        source[item.key] && typeof source[item.key] === "object" ? source[item.key] : {};
      const d = item.defaults;
      const hasEmail = item.channels.includes("email");
      const hasInApp = item.channels.includes("inapp");
      return [
        item.key,
        {
          key: item.key,
          enabled: item.essential ? true : pick(saved.enabled, d.enabled),
          emailEnabled: hasEmail
            ? item.essential || pick(saved.emailEnabled, d.emailEnabled)
            : false,
          inAppEnabled: hasInApp ? pick(saved.inAppEnabled, d.inAppEnabled) : false,
          subject: text(saved.subject, d.subject),
          title: text(saved.title, d.title),
          body: text(saved.body || saved.content, d.body),
          inAppTitle: text(saved.inAppTitle, d.inAppTitle),
          inAppBody: text(saved.inAppBody, d.inAppBody),
          // Destinataires de l'e-mail (tickets) : null tant que l'admin ne les a pas choisis.
          ...Object.fromEntries(
            (item.audienceFields || []).map((field) => [
              field,
              typeof saved[field] === "boolean" ? saved[field] : null,
            ]),
          ),
        },
      ];
    }),
  );
}

export function fetchEmailAppearance() {
  return jsonRequest("/notifications/email-appearance", "GET");
}

export function saveEmailAppearance(settings) {
  return jsonRequest("/notifications/email-appearance", "PUT", { settings });
}

/**
 * Rendu complet d'un e-mail tel qu'il partira (gabarit + données d'exemple).
 * `appearance` : brouillon d'apparence non enregistré, pour l'aperçu en direct.
 */
export function renderEmailPreview({
  subject = "",
  title = "",
  htmlContent = "",
  appearance,
} = {}) {
  return jsonRequest("/notifications/email-render-preview", "POST", {
    subject,
    title,
    htmlContent,
    ...(appearance ? { appearance } : {}),
  });
}
