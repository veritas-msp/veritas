/** Pure helpers for client projects (no DB access — unit tested). */

export const PROJECT_STATUSES = ["en_preparation", "en_cours", "en_pause", "termine", "annule"];
export const PROJECT_TICKET_ROLES = ["source", "linked"];
export const PROJECT_DEFAULT_STATUS = "en_preparation";

const DEFAULT_STEPS_BY_LOCALE = {
  fr: ["Cadrage", "Préparation", "Déploiement", "Recette", "Clôture"],
  en: ["Scoping", "Preparation", "Deployment", "Acceptance", "Closure"],
  de: ["Projektdefinition", "Vorbereitung", "Bereitstellung", "Abnahme", "Abschluss"],
  it: ["Definizione", "Preparazione", "Implementazione", "Collaudo", "Chiusura"],
  es: ["Definición", "Preparación", "Despliegue", "Validación", "Cierre"],
};

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return UUID_RE.test(String(value || ""));
}

export function normalizeLocale(locale) {
  const code = String(locale || "fr")
    .trim()
    .toLowerCase()
    .slice(0, 2);
  return DEFAULT_STEPS_BY_LOCALE[code] ? code : "fr";
}

export function getDefaultProjectSteps(locale) {
  return DEFAULT_STEPS_BY_LOCALE[normalizeLocale(locale)].map((name, index) => ({
    name,
    order_index: index + 1,
  }));
}

export function normalizeProjectStatus(value) {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return PROJECT_STATUSES.includes(status) ? status : null;
}

/** A positive integer id (projects use a serial primary key). */
export function parseProjectId(value) {
  const raw = String(value ?? "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function normalizeAssignedUserIds(raw) {
  let ids = [];
  if (Array.isArray(raw)) {
    ids = raw;
  } else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) ids = parsed;
      else if (raw.trim()) ids = [raw.trim()];
    } catch {
      if (raw.trim()) ids = [raw.trim()];
    }
  }
  return [...new Set(ids.map((id) => String(id || "").trim()).filter(isUuid))];
}

/** undefined = not provided, null = cleared, ISO string otherwise. */
export function parseOptionalTimestamp(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/** undefined = not provided, null = cleared, YYYY-MM-DD otherwise. */
export function parseOptionalDate(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const raw = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return null;
  const d = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** undefined = not provided, null = cleared, finite number ≥ 0 otherwise. */
export function parseOptionalAmount(value) {
  if (value === undefined) return undefined;
  if (value === null || (typeof value === "string" && value.trim() === "")) return null;
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

export function computeDurationHours(startAt, endAt) {
  if (!startAt || !endAt) return null;
  const ms = new Date(endAt).getTime() - new Date(startAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.round((ms / 36e5) * 100) / 100;
}

/** Percentage of completed steps, 0 when there is none. */
export function computeStepsProgress(steps) {
  const list = Array.isArray(steps) ? steps : [];
  if (list.length === 0) return 0;
  const done = list.filter((step) => step?.completed === true).length;
  return Math.round((done / list.length) * 100);
}

export function isStepOverdue(step, now = new Date()) {
  if (!step || step.completed) return false;
  if (!step.end_at) return false;
  const end = new Date(step.end_at).getTime();
  return Number.isFinite(end) && end < now.getTime();
}

export function normalizeProjectManagement(raw) {
  const base = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const timeEntries = (Array.isArray(base.timeEntries) ? base.timeEntries : [])
    .filter((entry) => entry && typeof entry === "object")
    .map((entry) => ({
      id: String(entry.id || "").slice(0, 64),
      date: parseOptionalDate(entry.date) || null,
      hours: Math.max(0, Math.round((Number(entry.hours) || 0) * 100) / 100),
      note: String(entry.note || "").slice(0, 500),
      userId: entry.userId ? String(entry.userId).slice(0, 64) : null,
      userName: String(entry.userName || "").slice(0, 160),
      createdAt: entry.createdAt ? String(entry.createdAt).slice(0, 40) : null,
    }))
    .filter((entry) => entry.id && entry.hours > 0);
  const checklist = (Array.isArray(base.checklist) ? base.checklist : [])
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      id: String(item.id || "").slice(0, 64),
      label: String(item.label || "").slice(0, 300),
      done: Boolean(item.done),
    }))
    .filter((item) => item.id && item.label.trim());
  return {
    notes: typeof base.notes === "string" ? base.notes.slice(0, 20000) : "",
    timeEntries,
    checklist,
  };
}

export function sumTimeEntriesHours(management) {
  const entries = Array.isArray(management?.timeEntries) ? management.timeEntries : [];
  const total = entries.reduce((sum, entry) => sum + (Number(entry?.hours) || 0), 0);
  return Math.round(total * 100) / 100;
}

export function sumPlannedHours(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const total = list.reduce((sum, step) => sum + (Number(step?.duration_hours) || 0), 0);
  return Math.round(total * 100) / 100;
}

export function normalizeEmailList(raw) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") list = raw.split(/[,;\s]+/);
  const emails = list
    .map((value) =>
      String(value || "")
        .trim()
        .toLowerCase(),
    )
    .filter((value) => value && value.length <= 320 && EMAIL_RE.test(value));
  return [...new Set(emails)];
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Plain text message (what the agent typed) → safe HTML for the e-mail body. */
export function plainTextToHtml(text) {
  return escapeHtml(String(text || "").trim()).replace(/\r?\n/g, "<br>");
}

/** Ways an exchange that happened outside Veritas can be logged on a project. */
export const PROJECT_LOGGED_CHANNELS = ["phone", "meeting", "video", "email", "message", "other"];
export const PROJECT_LOGGED_DIRECTIONS = ["outgoing", "incoming"];

/**
 * Validate an exchange logged by hand (phone call, meeting, e-mail sent outside Veritas…).
 * Returns { values, errors }. occurred_at defaults to now and may not be more than a day ahead.
 */
export function parseLoggedCommunicationPayload(body = {}, { now = new Date() } = {}) {
  const src = body && typeof body === "object" ? body : {};
  const errors = [];
  const values = {};
  const channel = String(src.channel || "").trim();
  if (PROJECT_LOGGED_CHANNELS.includes(channel)) values.channel = channel;
  else errors.push("channel");
  const direction = String(src.direction || "").trim();
  if (!direction) values.direction = null;
  else if (PROJECT_LOGGED_DIRECTIONS.includes(direction)) values.direction = direction;
  else errors.push("direction");
  const subject = String(src.subject ?? "")
    .trim()
    .slice(0, 300);
  if (!subject) errors.push("subject");
  else values.subject = subject;
  values.notes = String(src.notes ?? src.message ?? "").slice(0, 50000);
  values.participants = String(src.participants ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
  if (src.occurred_at === undefined || src.occurred_at === null || src.occurred_at === "") {
    values.occurred_at = now.toISOString();
  } else {
    const occurred = new Date(src.occurred_at);
    if (Number.isNaN(occurred.getTime()) || occurred.getTime() > now.getTime() + 86400000) {
      errors.push("occurred_at");
    } else {
      values.occurred_at = occurred.toISOString();
    }
  }
  if (src.step_id === undefined || src.step_id === null || src.step_id === "") {
    values.step_id = null;
  } else if (isUuid(src.step_id)) {
    values.step_id = String(src.step_id);
  } else {
    errors.push("step_id");
  }
  return { values, errors };
}

/**
 * Validate a piece of information posted in the project feed (kind « note »): a message,
 * optionally tied to a task of the action plan. Returns { values, errors }.
 */
export function parseProjectNotePayload(body = {}) {
  const src = body && typeof body === "object" ? body : {};
  const errors = [];
  const values = {};
  const message = String(src.message ?? src.notes ?? "")
    .trim()
    .slice(0, 20000);
  if (!message) errors.push("message");
  else values.message = message;
  if (src.step_id === undefined || src.step_id === null || src.step_id === "") {
    values.step_id = null;
  } else if (isUuid(src.step_id)) {
    values.step_id = String(src.step_id);
  } else {
    errors.push("step_id");
  }
  return { values, errors };
}

/** Vault folder names are limited to 160 characters and must not be blank. */
export function projectFolderName(name, projectId) {
  const clean = String(name || "")
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
  return clean || `Projet ${projectId || ""}`.trim();
}

/**
 * Validate a create/update payload. Returns { values, errors }: values only holds the
 * keys that were provided (for partial updates), already normalized.
 */
/** Colour keys a project can carry; the interface maps each one to a light and a dark shade. */
export const PROJECT_COLORS = [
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
const PROJECT_ICON_PATTERN = /^mdi:[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A free category label: trimmed, inner spaces collapsed, at most 80 characters ("" → null). */
export function normalizeProjectCategory(value) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return text || null;
}

export function parseProjectPayload(body = {}, { partial = false } = {}) {
  const values = {};
  const errors = [];
  const src = body && typeof body === "object" ? body : {};

  if (src.name !== undefined || !partial) {
    const name = String(src.name ?? "")
      .trim()
      .slice(0, 255);
    if (!name) errors.push("name");
    else values.name = name;
  }
  if (src.client_id !== undefined || !partial) {
    const clientId = Number(src.client_id);
    if (!Number.isSafeInteger(clientId) || clientId <= 0) errors.push("client_id");
    else values.client_id = clientId;
  }
  if (src.description !== undefined) {
    values.description = String(src.description ?? "").slice(0, 20000);
  }
  if (src.status !== undefined) {
    const status = normalizeProjectStatus(src.status);
    if (!status) errors.push("status");
    else values.status = status;
  }
  for (const key of ["start_date", "end_date"]) {
    if (src[key] === undefined) continue;
    const parsed = parseOptionalDate(src[key]);
    if (parsed === null && src[key] !== null && src[key] !== "") errors.push(key);
    else values[key] = parsed;
  }
  if (values.start_date && values.end_date && values.end_date < values.start_date) {
    errors.push("end_date");
  }
  if (src.referent_id !== undefined) {
    if (src.referent_id === null || src.referent_id === "") values.referent_id = null;
    else if (isUuid(src.referent_id)) values.referent_id = String(src.referent_id);
    else errors.push("referent_id");
  }
  for (const key of ["budget_hours", "budget_amount"]) {
    if (src[key] === undefined) continue;
    const parsed = parseOptionalAmount(src[key]);
    if (parsed === null && src[key] !== null && String(src[key]).trim() !== "") errors.push(key);
    else values[key] = parsed;
  }
  if (src.visible_to_client !== undefined) {
    values.visible_to_client =
      src.visible_to_client === true ||
      src.visible_to_client === "true" ||
      src.visible_to_client === 1 ||
      src.visible_to_client === "1";
  }
  if (src.management !== undefined) {
    values.management = normalizeProjectManagement(src.management);
  }
  if (src.icon !== undefined) {
    const icon = String(src.icon ?? "").trim();
    if (!icon) values.icon = null;
    else if (icon.length <= 60 && PROJECT_ICON_PATTERN.test(icon)) values.icon = icon;
    else errors.push("icon");
  }
  if (src.color !== undefined) {
    const color = String(src.color ?? "").trim();
    if (!color) values.color = null;
    else if (PROJECT_COLORS.includes(color)) values.color = color;
    else errors.push("color");
  }
  if (src.category !== undefined) {
    values.category = normalizeProjectCategory(src.category);
  }
  return { values, errors };
}

/**
 * Validate a step payload. Returns { values, errors } with only the provided keys.
 */
export function parseStepPayload(body = {}, { partial = false } = {}) {
  const values = {};
  const errors = [];
  const src = body && typeof body === "object" ? body : {};
  if (src.name !== undefined || !partial) {
    const name = String(src.name ?? "")
      .trim()
      .slice(0, 255);
    if (!name) errors.push("name");
    else values.name = name;
  }
  if (src.description !== undefined) {
    values.description = String(src.description ?? "").slice(0, 5000);
  }
  if (src.assigned_user_ids !== undefined || src.assigned_user_id !== undefined) {
    const raw =
      src.assigned_user_ids !== undefined
        ? src.assigned_user_ids
        : src.assigned_user_id
          ? [src.assigned_user_id]
          : [];
    values.assigned_user_ids = normalizeAssignedUserIds(raw);
  }
  for (const key of ["start_at", "end_at"]) {
    if (src[key] === undefined) continue;
    values[key] = parseOptionalTimestamp(src[key]);
  }
  if (values.start_at && values.end_at && values.end_at < values.start_at) {
    errors.push("end_at");
  }
  if (src.duration_hours !== undefined) {
    const parsed = parseOptionalAmount(src.duration_hours);
    values.duration_hours = parsed;
  } else if (values.start_at && values.end_at) {
    values.duration_hours = computeDurationHours(values.start_at, values.end_at);
  }
  if (src.completed !== undefined) {
    values.completed = src.completed === true || src.completed === "true";
  }
  if (src.order_index !== undefined) {
    const n = Number(src.order_index);
    if (Number.isInteger(n)) values.order_index = n;
  }
  return { values, errors };
}

/** Validate { id, order_index }[] for reordering; ids must be UUIDs. */
export function parseStepOrders(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const orders = [];
  for (const item of raw) {
    if (!item || !isUuid(item.id) || !Number.isInteger(Number(item.order_index))) return null;
    orders.push({ id: String(item.id), order_index: Number(item.order_index) });
  }
  return orders;
}
