/**
 * « Créer un ticket » depuis le centre de supervision : ce que le ticket (support, prestation)
 * ou le projet reprend des alertes, et les alertes à relier ensuite au ticket créé.
 */
import { resolveQueueClientName } from "./supervisionQueueUtils";

/** Les trois blocs de la fenêtre « Créer un ticket », dans l'ordre affiché. */
export const TICKET_TARGETS = ["support", "prestation", "project"];

const COPY = {
  fr: {
    alert: "Alerte de supervision",
    device: "Périphérique",
    company: "Entreprise",
    service: "Service",
    output: "Message de la supervision",
    raisedAt: "Levée le",
    footer: "Créé depuis le centre de supervision de Veritas.",
  },
  en: {
    alert: "Monitoring alert",
    device: "Device",
    company: "Company",
    service: "Service",
    output: "Monitoring message",
    raisedAt: "Raised on",
    footer: "Created from the Veritas supervision centre.",
  },
};

function metaOf(item) {
  return item?.alertState?.meta || item?.meta || {};
}

function deviceOf(item) {
  const meta = metaOf(item);
  return item?.equipment?.name || meta.equipmentName || item?.hostName || meta.hostName || null;
}

function serviceOf(item) {
  return item?.serviceName || metaOf(item).serviceName || null;
}

function outputOf(item) {
  const meta = metaOf(item);
  return item?.pluginOutput || meta.pluginOutput || meta.output || null;
}

function raisedAtOf(item) {
  const meta = metaOf(item);
  return meta.checkmkAlertAt || item?.createdAt || item?.alertState?.createdAt || null;
}

export function queueItemIdOf(item) {
  return String(item?.queueItemId || item?.alertState?.queueItemId || item?.id || "");
}

function formatDate(value, localeTag) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(localeTag || undefined, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Préremplissage commun aux trois blocs : entreprise et périphérique de la première alerte,
 * un titre « périphérique — service », et une description qui reprend chaque alerte.
 * @param {any[]} items alertes de la file (ou alertes brutes d'un suivi)
 * @param {{ locale?: string, localeTag?: string, title?: string | null }} [options]
 */
export function buildAlertTicketPrefill(items, { locale = "fr", localeTag, title = null } = {}) {
  const t = COPY[locale] || (String(locale).startsWith("fr") ? COPY.fr : COPY.en);
  const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
  const first = list[0] || {};
  const clientId =
    first.clientId ?? first.equipment?.clientId ?? first.alertState?.clientId ?? null;
  const equipmentId =
    first.equipmentId || first.equipment?.id || first.alertState?.equipmentId || null;
  const device = deviceOf(first);
  const service = serviceOf(first) || first.title || null;
  const resolvedTitle =
    String(title || "").trim() ||
    [device, service].filter(Boolean).join(" — ") ||
    String(first.title || t.alert);

  const blocks = list.map((item) => {
    const lines = [`${t.alert} : ${item.title || serviceOf(item) || "-"}`];
    const company = resolveQueueClientName(item, item?.equipment, item?.alertState);
    const raisedAt = formatDate(raisedAtOf(item), localeTag);
    if (deviceOf(item)) lines.push(`${t.device} : ${deviceOf(item)}`);
    if (company) lines.push(`${t.company} : ${company}`);
    if (serviceOf(item)) lines.push(`${t.service} : ${serviceOf(item)}`);
    if (outputOf(item)) lines.push(`${t.output} : ${outputOf(item)}`);
    if (raisedAt) lines.push(`${t.raisedAt} : ${raisedAt}`);
    return lines.join("\n");
  });

  return {
    clientId: clientId != null && clientId !== "" ? String(clientId) : null,
    clientName: resolveQueueClientName(first, first?.equipment, first?.alertState) || null,
    equipmentId: equipmentId ? String(equipmentId) : null,
    equipmentName: device,
    title: resolvedTitle.slice(0, 200),
    description: [...blocks, t.footer].join("\n\n").slice(0, 5000),
    queueItemIds: [...new Set(list.map(queueItemIdOf).filter(Boolean))],
  };
}
