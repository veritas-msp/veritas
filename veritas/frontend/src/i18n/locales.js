import { getLegacyTimezoneOptions } from "./timezoneOptions";
const LOCALE_FLAG_ICONS = {
  en: "circle-flags:gb",
  es: "circle-flags:es",
  fr: "circle-flags:fr",
  de: "circle-flags:de",
  it: "circle-flags:it",
};
export const APP_LOCALES = [
  {
    code: "en",
    flag: "🇬🇧",
    flagIcon: LOCALE_FLAG_ICONS.en,
    label: "English",
  },
  {
    code: "es",
    flag: "🇪🇸",
    flagIcon: LOCALE_FLAG_ICONS.es,
    label: "Español",
  },
  {
    code: "fr",
    flag: "🇫🇷",
    flagIcon: LOCALE_FLAG_ICONS.fr,
    label: "Français",
  },
  {
    code: "de",
    flag: "🇩🇪",
    flagIcon: LOCALE_FLAG_ICONS.de,
    label: "Deutsch",
  },
  {
    code: "it",
    flag: "🇮🇹",
    flagIcon: LOCALE_FLAG_ICONS.it,
    label: "Italiano",
  },
];
const TIMEZONE_OPTIONS = getLegacyTimezoneOptions();
export const PAGE_SIZE_OPTIONS = [
  {
    value: "25",
    label: "25",
  },
  {
    value: "50",
    label: "50",
  },
  {
    value: "100",
    label: "100",
  },
];
export const LOCALE_STORAGE_KEY = "veritas-app-locale";
export const LOCALE_USER_CHOICE_KEY = "veritas-app-locale-user-choice";
function hasUserLocaleChoice() {
  try {
    return localStorage.getItem(LOCALE_USER_CHOICE_KEY) === "1";
  } catch {
    return false;
  }
}
export function markUserLocaleChoice() {
  try {
    localStorage.setItem(LOCALE_USER_CHOICE_KEY, "1");
  } catch {}
}
export function resolveServerDefaultLocale(serverDefault = "en") {
  return APP_LOCALES.some((l) => l.code === serverDefault) ? serverDefault : "en";
}
export function resolveActiveLocale(serverDefault = "en") {
  const fallback = resolveServerDefaultLocale(serverDefault);
  if (!hasUserLocaleChoice()) {
    return fallback;
  }
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored && APP_LOCALES.some((l) => l.code === stored)) return stored;
  } catch {}
  return fallback;
}
export function getLocaleTag(locale) {
  const map = {
    fr: "fr-FR",
    en: "en-GB",
    de: "de-DE",
    it: "it-IT",
    es: "es-ES",
  };
  return map[locale] || map.fr;
}
export function syncLocaleToServerDefault(serverDefault = "fr") {
  const locale = resolveServerDefaultLocale(serverDefault);
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    localStorage.removeItem(LOCALE_USER_CHOICE_KEY);
  } catch {}
  return locale;
}
export function applyDocumentLocale(locale) {
  document.documentElement.lang = locale;
}
