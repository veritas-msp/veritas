import { useEffect, useMemo, useState } from "react";
import { fetchGlobalSearch } from "../../../api/globalSearch";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import { COMMUNITY_ADMIN_KEYS, isProOnlyDocType } from "../../../config/edition";
import { TAB_LAUNCHER_SECTIONS, getTabLauncherCopy } from "../../TabLauncher/tabLauncherI18n";
import { buildAdminNavSections, flattenNavItems } from "../../AdminPage/adminPanelI18n";
import { usePermissions } from "../../../contexts/PermissionsContext";
import {
  canAccessAdminNavKey,
  canAccessAdminPanel,
} from "../../../utils/auth/adminPanelPermissions";
import { RESULT_TYPE_ICONS, RESULT_TYPE_ORDER } from "./globalSearchI18n";

export const GLOBAL_SEARCH_MIN_QUERY = 2;

/** Server search runs from 2 characters, or from 1 when it is a ticket number (« 9 »). */
export function isGlobalSearchQueryReady(query) {
  const trimmed = String(query || "").trim();
  return trimmed.length >= GLOBAL_SEARCH_MIN_QUERY || /^[1-9]$/.test(trimmed);
}

function normalizeSearch(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function matchesQuery(haystack, query) {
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

/**
 * Groups results by type in RESULT_TYPE_ORDER. A group holding an exact match (the ticket
 * whose number was typed) comes first, with that match at its top.
 */
export function groupSearchResults(items) {
  const buckets = new Map();
  for (const item of items) {
    const type = item.type || "page";
    if (!buckets.has(type)) buckets.set(type, []);
    buckets.get(type).push(item);
  }
  const groups = RESULT_TYPE_ORDER.filter((type) => buckets.has(type)).map((type) => {
    const list = buckets.get(type);
    const exact = list.filter((item) => item.exactMatch);
    return {
      type,
      exact: exact.length > 0,
      items: exact.length ? [...exact, ...list.filter((item) => !item.exactMatch)] : list,
    };
  });
  return [...groups.filter((g) => g.exact), ...groups.filter((g) => !g.exact)].map(
    ({ type, items: groupItems }) => ({ type, items: groupItems }),
  );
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
          // Community: Pro administration sections are left out, like the Pro pages above.
          .filter((item) => !isCommunity || COMMUNITY_ADMIN_KEYS.has(item.key))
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
  }, [can, canAccessAdmin, isAdmin, isCommunity, locale, trimmed]);

  useEffect(() => {
    if (!enabled || !isGlobalSearchQueryReady(trimmed)) {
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
    // Same order as the grouped list, so the keyboard index points at the row shown.
    return groupSearchResults([...local, ...remote]).flatMap((group) => group.items);
  }, [adminResults, pageResults, remoteResults, trimmed]);

  return { results, remoteResults, loading };
}
