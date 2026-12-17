import { pool } from "../../database/db.js";
import { syncAuditTriggers } from "../schema/ensureAuditLogSchema.ts";
import { runWithoutAudit } from "../../utils/platform/auditContext.ts";

/**
 * Audit log (Administration › Journal des modifications): reading the entries written by the
 * audit triggers, retention, and the periodic upkeep (purge, triggers on new tables).
 */

export const AUDIT_RETENTION_SETTING_KEY = "AUDIT_LOG_RETENTION_DAYS";
export const DEFAULT_AUDIT_RETENTION_DAYS = 365;
/** 0 keeps everything. */
export const AUDIT_RETENTION_CHOICES = [30, 90, 180, 365, 730, 1825, 0] as const;

export const AUDIT_OPERATIONS = ["INSERT", "UPDATE", "DELETE"] as const;

/** "Origin" filter of the page → sources stored on the entries. */
export const AUDIT_ORIGINS: Record<string, readonly string[]> = {
  agents: ["user"],
  portal: ["portal"],
  system: ["system"],
  external: ["webhook", "public", "rmm_agent", "auth", "setup", "anonymous"],
};

const MAX_PAGE_SIZE = 200;
export const AUDIT_EXPORT_LIMIT = 50_000;

export interface AuditFilters {
  from?: string;
  to?: string;
  actor?: string;
  origin?: string;
  table?: string;
  operation?: string;
  clientId?: string;
  rowId?: string;
  requestId?: string;
  q?: string;
}

function firstString(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim() : "";
}

/** Filters from a query string, unknown values dropped. */
export function parseAuditFilters(query: Record<string, unknown>): AuditFilters {
  const filters: AuditFilters = {};
  const date = (key: string) => {
    const value = firstString(query[key]);
    return value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : "";
  };
  const from = date("from");
  const to = date("to");
  if (from) filters.from = from;
  if (to) filters.to = to;
  const actor = firstString(query.actor);
  if (actor) filters.actor = actor.slice(0, 64);
  const origin = firstString(query.origin);
  if (origin && AUDIT_ORIGINS[origin]) filters.origin = origin;
  const table = firstString(query.table);
  if (/^[a-z_][a-z0-9_]{0,62}$/.test(table)) filters.table = table;
  const operation = firstString(query.operation).toUpperCase();
  if ((AUDIT_OPERATIONS as readonly string[]).includes(operation)) filters.operation = operation;
  const clientId = firstString(query.clientId);
  if (clientId) filters.clientId = clientId.slice(0, 64);
  const rowId = firstString(query.rowId);
  if (rowId) filters.rowId = rowId.slice(0, 200);
  const requestId = firstString(query.requestId);
  if (requestId) filters.requestId = requestId.slice(0, 128);
  const q = firstString(query.q);
  if (q) filters.q = q.slice(0, 200);
  return filters;
}

/** WHERE clause and parameters of a filter set (alias l = v_b_audit_log). */
export function buildAuditWhere(filters: AuditFilters): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const add = (sql: (n: string) => string, value: unknown) => {
    params.push(value);
    clauses.push(sql(`$${params.length}`));
  };
  if (filters.from) add((n) => `l.occurred_at >= ${n}`, filters.from);
  if (filters.to) add((n) => `l.occurred_at <= ${n}`, filters.to);
  if (filters.actor) add((n) => `l.actor_user_id = ${n}`, filters.actor);
  if (filters.origin) add((n) => `l.source = ANY(${n})`, AUDIT_ORIGINS[filters.origin]);
  if (filters.table) add((n) => `l.table_name = ${n}`, filters.table);
  if (filters.operation) add((n) => `l.operation = ${n}`, filters.operation);
  if (filters.clientId) add((n) => `l.client_id = ${n}`, filters.clientId);
  if (filters.rowId) add((n) => `l.row_id = ${n}`, filters.rowId);
  if (filters.requestId) add((n) => `l.request_id = ${n}`, filters.requestId);
  if (filters.q) {
    const pattern = `%${filters.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    add(
      (n) =>
        `(l.row_label ILIKE ${n} OR l.row_id ILIKE ${n} OR l.table_name ILIKE ${n}
          OR l.actor_email ILIKE ${n} OR l.http_path ILIKE ${n} OR l.task ILIKE ${n}
          OR l.changes::text ILIKE ${n})`,
      pattern,
    );
  }
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

const ENTRY_COLUMNS = `
  l.id, l.occurred_at, l.operation, l.table_name, l.row_id, l.row_label, l.client_id,
  l.source, l.task, l.actor_user_id, l.actor_email, l.actor_role, l.impersonator_id,
  l.impersonator_email, l.request_id, l.http_method, l.http_path, l.ip`;

const ENTRY_JOINS = `
  LEFT JOIN v_b_users au ON au.id::text = l.actor_user_id
  LEFT JOIN v_b_users iu ON iu.id::text = l.impersonator_id
  LEFT JOIN v_b_clients c ON c.id::text = l.client_id`;

const ENTRY_NAMES = `au.username AS actor_name, iu.username AS impersonator_name, c.name AS client_name`;

export interface AuditEntry {
  id: string;
  occurredAt: string;
  operation: string;
  table: string;
  rowId: string | null;
  rowLabel: string | null;
  clientId: string | null;
  clientName: string | null;
  source: string;
  task: string | null;
  actor: { id: string; email: string | null; name: string | null; role: string | null } | null;
  impersonator: { id: string; email: string | null; name: string | null } | null;
  method: string | null;
  path: string | null;
  ip: string | null;
  requestId: string | null;
  fields?: string[];
  fieldCount?: number;
  changes?: Record<string, [unknown, unknown]>;
}

function str(value: unknown): string | null {
  return value === null || value === undefined || value === "" ? null : String(value);
}

export function mapAuditRow(row: Record<string, unknown>): AuditEntry {
  const actorId = str(row.actor_user_id);
  const impersonatorId = str(row.impersonator_id);
  const entry: AuditEntry = {
    id: String(row.id),
    occurredAt: new Date(row.occurred_at as string).toISOString(),
    operation: String(row.operation),
    table: String(row.table_name),
    rowId: str(row.row_id),
    rowLabel: str(row.row_label),
    clientId: str(row.client_id),
    clientName: str(row.client_name),
    source: String(row.source || "system"),
    task: str(row.task),
    actor: actorId
      ? {
          id: actorId,
          email: str(row.actor_email),
          name: str(row.actor_name),
          role: str(row.actor_role),
        }
      : null,
    impersonator: impersonatorId
      ? { id: impersonatorId, email: str(row.impersonator_email), name: str(row.impersonator_name) }
      : null,
    method: str(row.http_method),
    path: str(row.http_path),
    ip: str(row.ip),
    requestId: str(row.request_id),
  };
  if (Array.isArray(row.fields)) entry.fields = row.fields.map(String);
  if (row.field_count !== undefined) entry.fieldCount = Number(row.field_count) || 0;
  if (row.changes && typeof row.changes === "object") {
    entry.changes = row.changes as Record<string, [unknown, unknown]>;
  }
  return entry;
}

export async function listAuditEntries(
  filters: AuditFilters,
  { page = 1, pageSize = 50 }: { page?: number; pageSize?: number } = {},
) {
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(pageSize) || 50)));
  const current = Math.max(1, Math.floor(Number(page) || 1));
  const { where, params } = buildAuditWhere(filters);
  const [{ rows }, { rows: countRows }] = await Promise.all([
    pool.query(
      `WITH page AS (
         SELECT ${ENTRY_COLUMNS},
                ARRAY(SELECT k FROM jsonb_object_keys(l.changes) AS k LIMIT 8) AS fields,
                (SELECT count(*) FROM jsonb_object_keys(l.changes)) AS field_count
           FROM v_b_audit_log l
           ${where}
          ORDER BY l.occurred_at DESC, l.id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}
       )
       SELECT l.*, ${ENTRY_NAMES}
         FROM page l
         ${ENTRY_JOINS}
        ORDER BY l.occurred_at DESC, l.id DESC`,
      [...params, size, (current - 1) * size],
    ),
    pool.query(`SELECT count(*)::bigint AS total FROM v_b_audit_log l ${where}`, params),
  ]);
  return {
    items: rows.map(mapAuditRow),
    total: Number(countRows[0]?.total) || 0,
    page: current,
    pageSize: size,
  };
}

/** One entry with its changes, and the other changes made by the same request. */
export async function getAuditEntry(id: string) {
  if (!/^\d{1,19}$/.test(id)) return null;
  const { rows } = await pool.query(
    `SELECT ${ENTRY_COLUMNS}, l.changes, ${ENTRY_NAMES}
       FROM v_b_audit_log l
       ${ENTRY_JOINS}
      WHERE l.id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  const entry = mapAuditRow(rows[0]);
  let related: AuditEntry[] = [];
  if (entry.requestId) {
    const { rows: others } = await pool.query(
      `SELECT ${ENTRY_COLUMNS},
              ARRAY(SELECT k FROM jsonb_object_keys(l.changes) AS k LIMIT 8) AS fields,
              (SELECT count(*) FROM jsonb_object_keys(l.changes)) AS field_count,
              ${ENTRY_NAMES}
         FROM v_b_audit_log l
         ${ENTRY_JOINS}
        WHERE l.request_id = $1 AND l.id <> $2
        ORDER BY l.id
        LIMIT 100`,
      [entry.requestId, id],
    );
    related = others.map(mapAuditRow);
  }
  return { entry, related };
}

/** Values offered by the filters: traced tables and the people found in the log. */
export async function getAuditFacets() {
  const [{ rows: tables }, { rows: actors }] = await Promise.all([
    pool.query(
      `SELECT c.relname AS table_name
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE t.tgname = 'veritas_audit' AND NOT t.tgisinternal AND n.nspname = current_schema()
        ORDER BY c.relname`,
    ),
    pool.query(
      `SELECT a.actor_user_id, a.actor_email, u.username AS actor_name, u.role
         FROM (SELECT DISTINCT ON (actor_user_id) actor_user_id, actor_email
                 FROM v_b_audit_log
                WHERE actor_user_id IS NOT NULL
                ORDER BY actor_user_id, occurred_at DESC) a
         LEFT JOIN v_b_users u ON u.id::text = a.actor_user_id
        ORDER BY lower(COALESCE(u.username, a.actor_email, a.actor_user_id))`,
    ),
  ]);
  return {
    tables: tables.map((row) => String(row.table_name)),
    actors: actors.map((row) => ({
      id: String(row.actor_user_id),
      email: str(row.actor_email),
      name: str(row.actor_name),
      role: str(row.role),
    })),
  };
}

/** Entries of a filter set for the CSV export, newest first, with their changes. */
export async function exportAuditEntries(filters: AuditFilters) {
  const { where, params } = buildAuditWhere(filters);
  const { rows } = await pool.query(
    `SELECT ${ENTRY_COLUMNS}, l.changes, ${ENTRY_NAMES}
       FROM (SELECT * FROM v_b_audit_log l ${where}
              ORDER BY l.occurred_at DESC, l.id DESC
              LIMIT ${AUDIT_EXPORT_LIMIT}) l
       ${ENTRY_JOINS}
      ORDER BY l.occurred_at DESC, l.id DESC`,
    params,
  );
  return rows.map(mapAuditRow);
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  // A cell starting with = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** CSV (semicolon, UTF-8 with BOM for Excel): one line per entry, changes as field: before → after. */
export function auditEntriesToCsv(entries: AuditEntry[]): string {
  const header = [
    "date",
    "operation",
    "table",
    "row_id",
    "row_label",
    "company",
    "source",
    "user",
    "user_email",
    "impersonated_by",
    "method",
    "path",
    "ip",
    "request_id",
    "changes",
  ];
  const lines = entries.map((entry) => {
    const changes = Object.entries(entry.changes || {})
      .map(([field, pair]) => {
        const [before, after] = Array.isArray(pair) ? pair : [null, pair];
        if (entry.operation === "INSERT") return `${field}: ${csvValue(after)}`;
        if (entry.operation === "DELETE") return `${field}: ${csvValue(before)}`;
        return `${field}: ${csvValue(before)} → ${csvValue(after)}`;
      })
      .join(" | ");
    return [
      entry.occurredAt,
      entry.operation,
      entry.table,
      entry.rowId,
      entry.rowLabel,
      entry.clientName || entry.clientId,
      entry.task ? `${entry.source} (${entry.task})` : entry.source,
      entry.actor?.name,
      entry.actor?.email,
      entry.impersonator ? entry.impersonator.name || entry.impersonator.email : "",
      entry.method,
      entry.path,
      entry.ip,
      entry.requestId,
      changes,
    ]
      .map(csvCell)
      .join(";");
  });
  return `\uFEFF${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

export function normalizeRetentionDays(value: unknown): number | null {
  const days = Number(value);
  return (AUDIT_RETENTION_CHOICES as readonly number[]).includes(days) ? days : null;
}

export async function getAuditRetentionDays(): Promise<number> {
  try {
    const { rows } = await pool.query("SELECT value FROM v_b_settings WHERE key = $1", [
      AUDIT_RETENTION_SETTING_KEY,
    ]);
    const days = rows[0] ? Number(rows[0].value) : NaN;
    return Number.isInteger(days) && days >= 0 ? days : DEFAULT_AUDIT_RETENTION_DAYS;
  } catch {
    return DEFAULT_AUDIT_RETENTION_DAYS;
  }
}

export async function setAuditRetentionDays(days: number): Promise<void> {
  await pool.query(
    `INSERT INTO v_b_settings (key, value, label, section)
     VALUES ($1, $2, $3, 'audit')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, label = EXCLUDED.label`,
    [AUDIT_RETENTION_SETTING_KEY, String(days), "Audit log retention (days, 0 = keep everything)"],
  );
}

export async function getAuditLogStats() {
  const { rows } = await pool.query(
    `SELECT count(*)::bigint AS total, min(occurred_at) AS oldest FROM v_b_audit_log`,
  );
  return {
    total: Number(rows[0]?.total) || 0,
    oldest: rows[0]?.oldest ? new Date(rows[0].oldest as string).toISOString() : null,
  };
}

/** Deletes the entries older than the retention, a batch at a time. Returns how many. */
export async function purgeExpiredAuditEntries(): Promise<number> {
  const days = await getAuditRetentionDays();
  if (!days) return 0;
  let removed = 0;
  for (let batch = 0; batch < 200; batch += 1) {
    const { rowCount } = await pool.query(
      `DELETE FROM v_b_audit_log
        WHERE id IN (SELECT id FROM v_b_audit_log
                      WHERE occurred_at < now() - make_interval(days => $1::int)
                      LIMIT 5000)`,
      [days],
    );
    removed += rowCount || 0;
    if (!rowCount || rowCount < 5000) break;
  }
  return removed;
}

const MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 2 * 60 * 1000;
let maintenanceTimer: NodeJS.Timeout | null = null;
let firstRunTimer: NodeJS.Timeout | null = null;

export async function runAuditLogMaintenance(): Promise<void> {
  await runWithoutAudit(async () => {
    // Tables created since startup (lazy schema upgrades) get their trigger.
    const touched = await syncAuditTriggers();
    if (touched) console.log(`[audit-log] Trigger set on ${touched} table(s).`);
    const removed = await purgeExpiredAuditEntries();
    if (removed) console.log(`[audit-log] ${removed} entrie(s) past the retention deleted.`);
  });
}

export function startAuditLogMaintenance(): void {
  if (maintenanceTimer || firstRunTimer) return;
  const run = () => {
    runAuditLogMaintenance().catch((err) => {
      if (err?.code === "42P01" || err?.code === "DATABASE_NOT_CONFIGURED") return;
      console.error("[audit-log] Maintenance failed:", err?.message || err);
    });
  };
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    run();
  }, FIRST_RUN_DELAY_MS);
  firstRunTimer.unref?.();
  maintenanceTimer = setInterval(run, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref?.();
}

export function stopAuditLogMaintenance(): void {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  firstRunTimer = null;
  maintenanceTimer = null;
}
