import { createLocaleGetter, interpolate } from "../../i18n/translate";

const COPY = {
  fr: {
    search: "Rechercher",
    all: "Tous",
    close: "Fermer",
    results: "{count} sur {total}",
    sortBy: "Trier par {column}",
    noData: "Aucune donnée",
    noMatch: "Aucun élément ne correspond à ces critères.",
    refresh: "Actualiser",
    refreshing: "Actualisation…",
    lastSync: "Synchronisé {when}",
    neverSynced: "Jamais synchronisé",
    openClient: "Ouvrir l’entreprise",
    allClearTitle: "Rien à signaler",
    allClearText: "Aucun point d’attention n’a été détecté sur les dernières données.",
    see: "Voir",
    yes: "Oui",
    no: "Non",
    unknown: "Inconnu",
    today: "Aujourd’hui",
    yesterday: "Hier",
    moreEvents: "{count} événement(s) plus ancien(s)",
    showMore: "Afficher plus",
    never: "Jamais",
    daysAgo: "il y a {count} j",
    hoursAgo: "il y a {count} h",
    minutesAgo: "il y a {count} min",
    justNow: "à l’instant",
    inDays: "dans {count} j",
    daysLate: "dépassée de {count} j",
  },
  en: {
    search: "Search",
    all: "All",
    close: "Close",
    results: "{count} of {total}",
    sortBy: "Sort by {column}",
    noData: "No data",
    noMatch: "No item matches these filters.",
    refresh: "Refresh",
    refreshing: "Refreshing…",
    lastSync: "Synced {when}",
    neverSynced: "Never synced",
    openClient: "Open company",
    allClearTitle: "All clear",
    allClearText: "No issue was detected in the latest data.",
    see: "View",
    yes: "Yes",
    no: "No",
    unknown: "Unknown",
    today: "Today",
    yesterday: "Yesterday",
    moreEvents: "{count} older event(s)",
    showMore: "Show more",
    never: "Never",
    daysAgo: "{count}d ago",
    hoursAgo: "{count}h ago",
    minutesAgo: "{count} min ago",
    justNow: "just now",
    inDays: "in {count}d",
    daysLate: "{count}d overdue",
  },
};

export const getIntegrationDetailCopy = createLocaleGetter(COPY);
export { interpolate };

const DAY_MS = 24 * 60 * 60 * 1000;

export function toTime(value) {
  if (!value) return null;
  const ms = typeof value === "number" ? value : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function daysSince(value, now = Date.now()) {
  const ms = toTime(value);
  if (ms == null) return null;
  return Math.floor((now - ms) / DAY_MS);
}

export function daysUntil(value, now = Date.now()) {
  const ms = toTime(value);
  if (ms == null) return null;
  return Math.ceil((ms - now) / DAY_MS);
}

/** Durée relative courte : « il y a 3 j », « à l’instant ». */
export function formatRelative(value, copy, now = Date.now()) {
  const ms = toTime(value);
  if (ms == null) return copy.never;
  const diff = Math.max(0, now - ms);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return copy.justNow;
  if (minutes < 60) return interpolate(copy.minutesAgo, { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return interpolate(copy.hoursAgo, { count: hours });
  return interpolate(copy.daysAgo, { count: Math.floor(hours / 24) });
}

export function pct(part, total) {
  if (!total) return null;
  return Math.round((part / total) * 1000) / 10;
}

export function formatPct(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return "–";
  return `${Number(value).toFixed(digits).replace(/\.0+$/, "")} %`;
}

export function formatNumber(value, locale = "fr") {
  if (value == null || value === "") return "–";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString(locale === "en" ? "en-GB" : "fr-FR");
}

/** Ton (good/warn/danger) d'un taux selon deux seuils. */
export function rateTone(value, good = 95, warn = 80) {
  if (value == null) return "neutral";
  if (value >= good) return "good";
  if (value >= warn) return "warn";
  return "danger";
}
