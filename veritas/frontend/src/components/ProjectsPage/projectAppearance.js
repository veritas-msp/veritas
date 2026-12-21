import { getProjectClientLabel } from "./projectUtils";

/** Shown when a project has no icon of its own. */
export const DEFAULT_PROJECT_ICON = "mdi:briefcase-variant-outline";

/** Same keys and order as PROJECT_COLORS on the server; styles live in Projects.module.css. */
export const PROJECT_COLOR_KEYS = [
  "blue",
  "teal",
  "green",
  "lime",
  "amber",
  "orange",
  "red",
  "pink",
  "purple",
  "slate",
];

/** Icons offered in the project form (full names, so the build bundles them). */
export const PROJECT_ICONS = [
  "mdi:briefcase-variant-outline",
  "mdi:server-network",
  "mdi:server",
  "mdi:desktop-tower-monitor",
  "mdi:laptop",
  "mdi:cellphone-link",
  "mdi:printer-outline",
  "mdi:router-wireless",
  "mdi:lan",
  "mdi:wifi",
  "mdi:cloud-outline",
  "mdi:cloud-sync-outline",
  "mdi:microsoft-windows",
  "mdi:microsoft-office",
  "mdi:microsoft-azure",
  "mdi:email-outline",
  "mdi:shield-lock-outline",
  "mdi:backup-restore",
  "mdi:database-outline",
  "mdi:harddisk",
  "mdi:phone-voip",
  "mdi:video-outline",
  "mdi:cctv",
  "mdi:web",
  "mdi:account-group-outline",
  "mdi:account-hard-hat-outline",
  "mdi:school-outline",
  "mdi:office-building-outline",
  "mdi:home-city-outline",
  "mdi:truck-delivery-outline",
  "mdi:rocket-launch-outline",
  "mdi:tools",
  "mdi:cog-outline",
  "mdi:chart-line",
  "mdi:file-document-outline",
  "mdi:lightbulb-on-outline",
  "mdi:key-variant",
  "mdi:star-outline",
  "mdi:flag-outline",
  "mdi:calendar-check-outline",
];

export const PROJECT_GROUP_MODES = ["none", "category", "color", "client", "status"];
export const NO_CATEGORY = "__none__";

export function projectColorKey(project) {
  return PROJECT_COLOR_KEYS.includes(project?.color) ? project.color : "";
}

export function projectIcon(project) {
  const icon = String(project?.icon || "").trim();
  return icon || DEFAULT_PROJECT_ICON;
}

export function projectCategory(project) {
  return String(project?.category || "").trim();
}

/** CSS module class carrying the project colour (`--project-tone`), or "". */
export function projectToneClass(styles, project) {
  const key = projectColorKey(project);
  return key ? styles[`projectTone_${key}`] || "" : "";
}

/** Distinct categories of the given projects, case-insensitive, most used first then A→Z. */
export function collectProjectCategories(projects, locale = "fr") {
  const byKey = new Map();
  (Array.isArray(projects) ? projects : []).forEach((project) => {
    const name = projectCategory(project);
    if (!name) return;
    const key = name.toLocaleLowerCase(locale);
    const entry = byKey.get(key) || { name, count: 0 };
    entry.count += 1;
    byKey.set(key, entry);
  });
  return [...byKey.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, locale, { sensitivity: "base" }),
  );
}

/**
 * Group of a project for the list: `{ key, label, rank, color, icon }`. Projects without the
 * grouped value fall in a last « none » group.
 */
export function projectGroupOf(project, mode, copy, statusOrder = []) {
  const labels = copy.list.groups;
  if (mode === "category") {
    const name = projectCategory(project);
    return name
      ? { key: `c:${name.toLowerCase()}`, label: name, rank: 0, sort: name.toLowerCase() }
      : { key: "c:", label: labels.noCategory, rank: 1, sort: "" };
  }
  if (mode === "color") {
    const color = projectColorKey(project);
    return color
      ? {
          key: `k:${color}`,
          label: copy.colors[color],
          rank: 0,
          sort: String(PROJECT_COLOR_KEYS.indexOf(color)).padStart(2, "0"),
          color,
        }
      : { key: "k:", label: labels.noColor, rank: 1, sort: "" };
  }
  if (mode === "client") {
    const name = getProjectClientLabel(project);
    return name
      ? { key: `e:${project.client_id || name}`, label: name, rank: 0, sort: name.toLowerCase() }
      : { key: "e:", label: labels.noClient, rank: 1, sort: "" };
  }
  if (mode === "status") {
    const index = statusOrder.indexOf(project?.status);
    return {
      key: `s:${project?.status || ""}`,
      label: copy.statuses[project?.status] || project?.status || "",
      rank: index < 0 ? 1 : 0,
      sort: String(Math.max(index, 0)).padStart(2, "0"),
      status: project?.status,
    };
  }
  return null;
}

/** Orders two groups: named groups first (by `sort`), the « none » group last. */
export function compareProjectGroups(a, b, locale = "fr") {
  if (!a || !b) return 0;
  if (a.rank !== b.rank) return a.rank - b.rank;
  return String(a.sort).localeCompare(String(b.sort), locale, { sensitivity: "base" });
}

/** Keeps the projects matching the colour (`""` = any, NO_CATEGORY-like "none") and category. */
export function filterProjectsByAppearance(projects, { color = "", category = "" } = {}) {
  const categoryKey = category && category !== NO_CATEGORY ? category.toLowerCase() : "";
  return (Array.isArray(projects) ? projects : []).filter((project) => {
    if (color === "none" && projectColorKey(project)) return false;
    if (color && color !== "none" && projectColorKey(project) !== color) return false;
    if (category === NO_CATEGORY && projectCategory(project)) return false;
    if (categoryKey && projectCategory(project).toLowerCase() !== categoryKey) return false;
    return true;
  });
}
