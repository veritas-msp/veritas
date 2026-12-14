const CLOSED_STATUSES = new Set(["termine", "annule"]);
const DAY_MS = 24 * 60 * 60 * 1000;

export function clampProgress(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
}

export function isProjectClosed(project) {
  return CLOSED_STATUSES.has(String(project?.status || ""));
}

function startOfDay(value) {
  const date = value instanceof Date ? new Date(value) : new Date(String(value).slice(0, 10));
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Whole days from today to the date (negative when past). Null without a valid date. */
export function daysUntil(dateValue, now = new Date()) {
  if (!dateValue) return null;
  const target = startOfDay(dateValue);
  const today = startOfDay(now);
  if (!target || !today) return null;
  return Math.round((target.getTime() - today.getTime()) / DAY_MS);
}

/** A project is late when its due date passed or a task is overdue, unless it is closed. */
export function isProjectOverdue(project, now = new Date()) {
  if (!project || isProjectClosed(project)) return false;
  if (Number(project.steps_overdue) > 0) return true;
  const days = daysUntil(project.end_date, now);
  return days != null && days < 0;
}

export function formatHours(value) {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function getProjectClientLabel(project) {
  const raw = project?.client_name || (project?.client_id ? `Client ${project.client_id}` : "");
  return String(raw || "").trim();
}

export function buildProjectNavigationData(project) {
  if (!project) return null;
  return {
    projectId: String(project.id),
    id: project.id,
    name: project.name,
    clientId: project.client_id,
    clientName: getProjectClientLabel(project),
  };
}

export function contactDisplayName(contact) {
  const name = [contact?.prenom, contact?.nom].filter(Boolean).join(" ").trim();
  return name || contact?.email || "";
}

export function userDisplayName(user) {
  return user?.username || user?.email || "";
}

/** Ticket descriptions may be rich HTML: keep readable plain text for the project description. */
export function htmlToPlainText(value) {
  const raw = String(value || "");
  if (!/<[a-z][\s\S]*>/i.test(raw)) return raw.trim();
  if (typeof DOMParser === "undefined") return raw.replace(/<[^>]+>/g, " ").trim();
  const withBreaks = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, "\n");
  const doc = new DOMParser().parseFromString(withBreaks, "text/html");
  return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
}
