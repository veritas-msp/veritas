export const PROJECTS_PAGE_CACHE_KEY = "projects_page_cache_v1";
export const PROJECTS_PAGE_CACHE_TTL_MS = 3 * 60 * 1000;

export function readProjectsPageCache(ttlMs = PROJECTS_PAGE_CACHE_TTL_MS) {
  try {
    const raw = sessionStorage.getItem(PROJECTS_PAGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const isFresh = parsed?.savedAt && Date.now() - parsed.savedAt < ttlMs;
    return isFresh && Array.isArray(parsed.data) ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeProjectsPageCache(data) {
  try {
    sessionStorage.setItem(PROJECTS_PAGE_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {}
}

export function invalidateProjectsPageCache() {
  try {
    sessionStorage.removeItem(PROJECTS_PAGE_CACHE_KEY);
  } catch {}
}
