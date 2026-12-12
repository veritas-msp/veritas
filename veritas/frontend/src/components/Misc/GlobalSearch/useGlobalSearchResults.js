import { useEffect, useMemo, useState } from "react";
import { fetchGlobalSearch } from "../../../api/globalSearch";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import { isProOnlyDocType } from "../../../config/edition";
import { TAB_LAUNCHER_SECTIONS, getTabLauncherCopy } from "../../TabLauncher/tabLauncherI18n";
import { buildAdminNavSections, flattenNavItems } from "../../AdminPage/adminPanelI18n";
import { usePermissions } from "../../../contexts/PermissionsContext";
import { canAccessAdminNavKey, canAccessAdminPanel } from "../../../utils/adminPanelPermissions";
import { RESULT_TYPE_ICONS, RESULT_TYPE_ORDER } from "./globalSearchI18n";

export const GLOBAL_SEARCH_MIN_QUERY = 2;

export function normalizeSearch(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesQuery(haystack, query) {
  const q = normalizeSearch(query);
  if (!q) return true;
  const hay = normalizeSearch(haystack);
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => hay.includes(token));
}

function isPageVisible(item, { access, isCommunity, canAccessAdmin }) {
  if (item.devOnly && import.meta.env.MODE === "production") return false;
  if (item.adminOnly && !canAccessAdmin) return false;
  if (item.accessKey && access?.[item.accessKey] === false) return false;
  if (item.proOnly && isCommunity && isProOnlyDocType(item.docType)) return false;
  return true;
}

export function mapEquipmentNavigate(navigate) {
  if (!navigate || navigate.docType !== "EquipmentDetail") return navigate;
  const type = navigate.payload?.type;
  const mapped =
    type === "Serveurs"
      ? "Servers"
      : type === "Stockage"
        ? "Storage"
        : type === "Videosurveillance"
          ? "Security camera"
          : type;
  return {
    ...navigate,
    payload: {
      ...navigate.payload,
      type: mapped,
    },
  };
}

export function groupSearchResults(items) {
  const buckets = new Map();
  for (const item of items) {
    const type = item.type || "page";
    if (!buckets.has(type)) buckets.set(type, []);
    buckets.get(type).push(item);
  }
  return RESULT_TYPE_ORDER.filter((type) => buckets.has(type)).map((type) => ({
    type,
    items: buckets.get(type),
  }));
}

/**
 * Shared search engine for the Ctrl+K palette and the « Ouvrir un onglet » page:
 * local pages + admin sections filtered by permissions, then server results
 * (entreprises, contacts, tickets, équipements, articles…) after a short debounce.
 */
export function useGlobalSearchResults(
  query,
  { enabled = true, access = {}, includeEmptyPages = true } = {},
) {
  const locale = useAppLocale();
  const { isCommunity } = useVeritasEdition();
  const { can, canAny, isAdmin } = usePermissions();
  const canAccessAdmin = canAccessAdminPanel(canAny, isAdmin);
  const launcherCopy = useMemo(() => getTabLauncherCopy(locale), [locale]);
  const [remoteResults, setRemoteResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const trimmed = String(query || "").trim();

  const pageResults = useMemo(() => {
    if (!trimmed && !includeEmptyPages) return [];
    const items = TAB_LAUNCHER_SECTIONS.flatMap((section) =>
      section.items
        .filter((item) => isPageVisible(item, { access, isCommunity, canAccessAdmin }))
        .map((item) => ({
          id: `page:${item.docType}`,
          type: "page",
          title: launcherCopy.items[item.labelKey],
          subtitle: launcherCopy.items[item.descKey],
          icon: item.icon,
          navigate: { docType: item.docType, payload: null },
        })),
    );
    return items.filter((item) =>
      matchesQuery(`${item.title} ${item.subtitle} ${item.navigate.docType}`, trimmed),
    );
  }, [access, isCommunity, canAccessAdmin, launcherCopy, trimmed, includeEmptyPages]);

  const adminResults = useMemo(() => {
    if (!canAccessAdmin || !trimmed) return [];
    return buildAdminNavSections(locale)
      .flatMap((section) =>
        flattenNavItems(section.items)
          .filter((item) => canAccessAdminNavKey(can, item.key, isAdmin))
          .map((item) => ({
            id: `admin:${item.key}`,
            type: "admin",
            title: item.label,
            subtitle: [section.title, item.description].filter(Boolean).join(" · "),
            icon: item.icon || RESULT_TYPE_ICONS.admin,
            navigate: {
              docType: "Admin",
              payload: { tab: item.key },
              options: { adminTab: item.key },
            },
          })),
      )
      .filter((item) => matchesQuery(`${item.title} ${item.subtitle} ${item.id}`, trimmed));
  }, [can, canAccessAdmin, isAdmin, locale, trimmed]);

  useEffect(() => {
    if (!enabled || trimmed.length < GLOBAL_SEARCH_MIN_QUERY) {
      setRemoteResults([]);
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const payload = await fetchGlobalSearch(trimmed, { signal: controller.signal });
        setRemoteResults(payload.results || []);
      } catch (err) {
        if (err?.name !== "AbortError") setRemoteResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 220);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, trimmed]);

  const results = useMemo(() => {
    const local = [
      ...pageResults.slice(0, trimmed ? 8 : 12),
      ...adminResults.slice(0, trimmed ? 8 : 0),
    ];
    const seen = new Set(local.map((item) => item.id));
    const remote = remoteResults.filter((item) => {
      if (!item?.id || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    return [...local, ...remote];
  }, [adminResults, pageResults, remoteResults, trimmed]);

  return { results, remoteResults, loading };
}
