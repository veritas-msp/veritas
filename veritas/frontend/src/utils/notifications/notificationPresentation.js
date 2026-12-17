import { interpolate } from "../../i18n/translate";
import { getLocaleTag } from "../../i18n/locales";
import { getInAppEventDef } from "./inAppNotificationSettings";

/**
 * Rédaction d'une notification dans la langue de l'utilisateur, à partir de son type et de son
 * payload. Le titre et le corps enregistrés (langue de l'application) ne servent que de repli,
 * pour un type inconnu ou une notification trop ancienne pour avoir les champs utiles.
 */

const FALLBACK_ICON = "mdi:bell-outline";

function clean(value) {
  return String(value ?? "").trim();
}

function actorLabel(payload, copy) {
  const name =
    clean(payload.actorName) || clean(payload.authorName) || clean(payload.validatorName);
  if (name) return name;
  if (payload.actorKind === "client") return copy.actor.client;
  if (payload.actorKind === "system") return copy.actor.system;
  return copy.actor.someone;
}

function hasActor(payload) {
  return Boolean(
    clean(payload.actorName) || clean(payload.authorName) || clean(payload.validatorName),
  );
}

function statusLabel(status, copy) {
  const key = clean(status).toLowerCase();
  return copy.statuses[key] || clean(status);
}

export function ticketReference(item) {
  const payload = item?.payload || {};
  const number = clean(payload.ticketNumber ?? payload.ticket_number).replace(/^#/, "");
  const title = clean(payload.ticketTitle);
  if (!number && !title) return "";
  if (!number) return title;
  return title ? `#${number} · ${title}` : `#${number}`;
}

function formatShortDateTime(value, locale) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(getLocaleTag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * { icon, tone, headline, subject, excerpt, meta } d'une notification.
 * `headline` dit ce qui s'est passé, `subject` sur quoi (ticket, intervention…).
 */
export function describeNotification(item, copy, locale = "fr") {
  const payload = item?.payload && typeof item.payload === "object" ? item.payload : {};
  const def = getInAppEventDef(item?.type);
  const k = copy.kinds;
  const actor = actorLabel(payload, copy);
  const vars = { actor };
  const preview =
    clean(payload.preview) || clean(payload.message) || clean(payload.responseMessage);
  const base = {
    icon: def?.icon || FALLBACK_ICON,
    tone: def?.tone || "slate",
    headline: clean(item?.title),
    subject: ticketReference(item),
    excerpt: clean(item?.body),
    meta: clean(payload.clientName),
  };

  if (payload.isTest) {
    return {
      ...base,
      icon: "mdi:bell-check-outline",
      tone: "teal",
      headline: k.test,
      subject: "",
      excerpt: copy.testBody,
      meta: "",
    };
  }

  switch (item?.type) {
    case "ticket_commented":
      return {
        ...base,
        icon: payload.isInternal ? "mdi:note-text-outline" : base.icon,
        headline: interpolate(
          payload.isInternal ? k.ticket_commented_internal : k.ticket_commented,
          vars,
        ),
        excerpt: preview || base.excerpt,
      };
    case "ticket_mentioned":
      return {
        ...base,
        headline: interpolate(k.ticket_mentioned, vars),
        excerpt: preview || base.excerpt,
      };
    case "ticket_assigned":
      return {
        ...base,
        headline: hasActor(payload) ? interpolate(k.ticket_assigned, vars) : k.ticket_assigned_auto,
        excerpt: "",
      };
    case "ticket_created":
      return {
        ...base,
        tone: payload.unassigned ? "amber" : base.tone,
        headline: payload.unassigned ? k.ticket_created_unassigned : k.ticket_created,
        excerpt: hasActor(payload) && payload.actorKind === "client" ? actor : "",
      };
    case "ticket_updated": {
      const status = statusLabel(payload.newStatus, copy);
      if (!status) return { ...base, excerpt: "" };
      return {
        ...base,
        headline: interpolate(hasActor(payload) ? k.ticket_updated : k.ticket_updated_auto, {
          ...vars,
          status,
        }),
        excerpt: "",
      };
    }
    case "ticket_resolved":
      return {
        ...base,
        headline: hasActor(payload) ? interpolate(k.ticket_resolved, vars) : k.ticket_resolved_auto,
        excerpt: "",
      };
    case "ticket_satisfaction": {
      const rating = payload.averageRating ?? payload.rating;
      return {
        ...base,
        headline: interpolate(k.ticket_satisfaction, {
          actor: hasActor(payload) ? actor : copy.actor.client,
          rating: rating != null ? Number(rating).toLocaleString(getLocaleTag(locale)) : "?",
        }),
        excerpt: preview,
      };
    }
    case "ticket_validation_requested":
      return {
        ...base,
        headline: interpolate(k.ticket_validation_requested, vars),
        excerpt: preview || "",
      };
    case "ticket_validation_responded": {
      const approved = payload.decision === "approved";
      return {
        ...base,
        tone: approved ? "green" : "red",
        icon: approved ? "mdi:clipboard-check-outline" : "mdi:clipboard-remove-outline",
        headline: interpolate(
          approved ? k.ticket_validation_approved : k.ticket_validation_rejected,
          vars,
        ),
        excerpt: preview || "",
      };
    }
    case "ticket_side_conversation":
      return {
        ...base,
        headline: interpolate(k.ticket_side_conversation, vars),
        excerpt: preview || clean(payload.subject) || base.excerpt,
      };
    case "planning_event_assigned":
      return {
        ...base,
        headline:
          hasActor(payload) && payload.actorKind === "agent"
            ? interpolate(k.planning_event_assigned, vars)
            : k.planning_event_assigned_auto,
        subject: clean(payload.eventTitle) || base.subject,
        excerpt: formatShortDateTime(payload.start, locale),
      };
    case "planning_tour_published":
      return {
        ...base,
        headline: k.planning_tour_published,
        subject: clean(payload.tourDateLabel) || formatShortDateTime(payload.tourDate, locale),
        excerpt: interpolate(copy.stopsCount, { count: Number(payload.stopsCount) || 0 }),
      };
    case "supervision_priority_alert":
      return {
        ...base,
        headline: k.supervision_priority_alert,
        subject: [clean(payload.clientName), clean(payload.reason)].filter(Boolean).join(" · "),
        excerpt: base.excerpt,
        meta: "",
      };
    default:
      return { ...base, subject: base.subject || "", headline: base.headline || copy.title };
  }
}

function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Sections Aujourd'hui / Hier / Cette semaine / Plus ancien, dans l'ordre reçu. */
export function groupNotificationsByDate(items = [], copy, now = new Date()) {
  const today = startOfDay(now);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const buckets = { today: [], yesterday: [], week: [], older: [] };
  for (const item of items) {
    const created = new Date(item?.createdAt);
    if (Number.isNaN(created.getTime())) buckets.older.push(item);
    else if (created >= today) buckets.today.push(item);
    else if (created >= yesterday) buckets.yesterday.push(item);
    else if (created >= weekAgo) buckets.week.push(item);
    else buckets.older.push(item);
  }
  return ["today", "yesterday", "week", "older"]
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, label: copy.groups[key], items: buckets[key] }));
}

/** « À l'instant », « 5 min », « 3 h », puis l'heure (hier, cette semaine) ou la date. */
export function formatNotificationTime(value, copy, locale = "fr", now = new Date()) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const tag = getLocaleTag(locale);
  const diffMin = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (diffMin < 1) return copy.relative.justNow;
  if (diffMin < 60) return interpolate(copy.relative.minutes, { count: diffMin });
  if (date >= startOfDay(now))
    return interpolate(copy.relative.hours, { count: Math.floor(diffMin / 60) });
  const weekAgo = startOfDay(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  if (date >= weekAgo) {
    return date.toLocaleString(tag, { weekday: "short", hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString(tag, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/**
 * Où mène une notification : { page, params } pour onNavigate, ou null (rien à ouvrir).
 * La famille du ticket (support / prestation) vient du payload ; `resolveTicketFamily`
 * peut la relire quand une ancienne notification ne l'a pas.
 */
export async function resolveNotificationTarget(item, { resolveTicketFamily } = {}) {
  const payload = item?.payload || {};
  if (payload.isTest) return null;
  if (item?.type === "supervision_priority_alert") return { page: "Hardware", params: {} };
  if (item?.type === "planning_event_assigned" || item?.type === "planning_tour_published") {
    const focusDate = payload.start || payload.tourDate || null;
    return { page: "Planning", params: focusDate ? { focusDate } : {} };
  }
  if (!item?.ticketId) return null;
  let family = clean(payload.ticketFamily).toLowerCase();
  let ticketNumber = clean(payload.ticketNumber ?? payload.ticket_number).replace(/^#/, "");
  let title = clean(payload.ticketTitle);
  // D'anciennes notifications portent « support » pour une prestation : on vérifie (une
  // prestation ouverte dans la fiche support donnait un écran blanc).
  if (family !== "sales" && resolveTicketFamily) {
    const resolved = await resolveTicketFamily(item.ticketId).catch(() => null);
    family = resolved?.family || "support";
    ticketNumber = ticketNumber || clean(resolved?.ticketNumber);
    title = title || clean(resolved?.title);
  }
  const isSales = family === "sales";
  return {
    page: isSales ? "TicketSalesDetail" : "TicketDetail",
    params: {
      ticketId: item.ticketId,
      id: item.ticketId,
      ticketNumber: ticketNumber || undefined,
      title: title || undefined,
      ticketFamily: isSales ? "sales" : "support",
      fromPage: isSales ? "TicketSales" : "Ticket",
    },
  };
}
