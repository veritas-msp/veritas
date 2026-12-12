/**
 * Recently opened records (fiche entreprise, contact, ticket, équipement, article…),
 * kept in localStorage so the « Ouvrir un onglet » page can reopen them, even after
 * their tab was closed. Only detail tabs are tracked; list pages are not.
 */
const STORAGE_KEY = "veritas_recentItems";
const MAX_ITEMS = 12;
const MAX_ENTRY_BYTES = 12000;
export const RECENT_ITEMS_EVENT = "veritas:recent-items";

export const RECENT_TRACKED_TYPES = new Set([
  "ContratDetail",
  "ContactDetail",
  "PrestataireDetail",
  "TicketDetail",
  "TicketSalesDetail",
  "EquipmentDetail",
  "JobDetail",
  "InstanceDetail",
  "CampaignDetail",
  "AntivirusDetail",
  "AntispamDetail",
  "TenantDetail",
  "KnowledgeBaseArticle",
]);

function safeParse(raw) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function readRecentItems() {
  if (typeof window === "undefined") return [];
  try {
    return safeParse(window.localStorage.getItem(STORAGE_KEY)).filter(
      (item) => item && item.key && RECENT_TRACKED_TYPES.has(item.type),
    );
  } catch {
    return [];
  }
}

function write(items) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(RECENT_ITEMS_EVENT));
  } catch {
    // Quota or private mode: the history is a convenience, never block navigation.
  }
}

/** Records (or refreshes) a tab in the history. Returns true when storage changed. */
export function recordRecentItem(tab) {
  if (!tab?.id || !RECENT_TRACKED_TYPES.has(tab.type) || !tab.data) return false;
  const title = String(tab.title || "").trim();
  if (!title) return false;
  const entry = { key: tab.id, type: tab.type, title, data: tab.data, at: Date.now() };
  let serialized;
  try {
    serialized = JSON.stringify(entry);
  } catch {
    return false;
  }
  if (serialized.length > MAX_ENTRY_BYTES) return false;
  const current = readRecentItems();
  const previous = current.find((item) => item.key === entry.key);
  // Same record and title seen in the last minute: skip the write (tab re-renders).
  if (previous && previous.title === title && Date.now() - (previous.at || 0) < 60000) {
    return false;
  }
  const next = [entry, ...current.filter((item) => item.key !== entry.key)].slice(0, MAX_ITEMS);
  write(next);
  return true;
}

export function removeRecentItem(key) {
  const current = readRecentItems();
  const next = current.filter((item) => item.key !== key);
  if (next.length !== current.length) write(next);
}

export function clearRecentItems() {
  write([]);
}
