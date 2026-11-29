/**
 * Database backups: pg_dump to plain SQL files in the backups directory.
 *
 * - Manual backups (`backup-<date>.sql`) are kept until someone deletes them.
 * - Scheduled backups (`veritas-auto-<date>.sql`) follow the plan saved in the settings
 *   (cron schedule in the server time zone, retention in days) and are pruned
 *   automatically.
 * The result of the last run is kept in the settings, so the administration page can show
 * whether backups are really happening.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { pool } from "../database/db.js";
import { decryptSetting } from "../utils/settingsHelper.js";
import { parseCron } from "../utils/cron.ts";

const execFileAsync = promisify(execFile);

export const BACKUPS_DIR = path.resolve(
  process.env.VERITAS_BACKUPS_DIR || path.join(import.meta.dirname, "..", "backups"),
);

export const AUTO_BACKUP_PREFIX = "veritas-auto-";
const MANUAL_BACKUP_PREFIX = "backup-";

export interface DbParams {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
}

export interface BackupFile {
  filename: string;
  size: number;
  created_at: Date;
  modified_at: Date;
  automatic: boolean;
}

export interface BackupPlan {
  enabled: boolean;
  /** Cron expression (minute hour day-of-month month day-of-week), server time zone. */
  schedule: string;
  retentionDays: number;
}

export interface BackupRun {
  at: string;
  trigger: "schedule" | "manual";
  status: "success" | "error";
  filename?: string;
  size?: number;
  error?: string;
}

export const DEFAULT_BACKUP_PLAN: BackupPlan = {
  enabled: true,
  schedule: "0 2 * * *",
  retentionDays: 14,
};

const SETTINGS = {
  enabled: "backup_enabled",
  schedule: "backup_schedule",
  retentionDays: "backup_retention_days",
  lastRun: "backup_last_run",
} as const;

/** Connection used by pg_dump / psql: DATABASE_URL first, then the settings saved by setup. */
export async function getDbConnectionParams(): Promise<DbParams> {
  if (process.env.DATABASE_URL) {
    try {
      const url = new URL(process.env.DATABASE_URL);
      return {
        host: url.hostname,
        port: url.port || "5432",
        database: decodeURIComponent(url.pathname.slice(1)),
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
      };
    } catch (err) {
      console.error("[backup] Invalid DATABASE_URL:", (err as Error).message);
    }
  }
  const { rows } = await pool.query(
    `SELECT key, value, value_encrypted, value_iv, value_auth_tag
       FROM v_b_settings WHERE section = 'database'`,
  );
  const settings: Record<string, string> = {};
  for (const row of rows) settings[row.key] = decryptSetting(row) ?? "";
  return {
    host: settings.db_host || "localhost",
    port: settings.db_port || "5432",
    database: settings.db_name || "",
    user: settings.db_user || "",
    password: settings.db_password || "",
  };
}

export function pgEnv(params: DbParams): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PGPASSWORD: params.password,
    PGUSER: params.user,
    PGHOST: params.host,
    PGPORT: params.port,
    PGDATABASE: params.database,
  };
}

export async function ensureBackupsDir(): Promise<void> {
  await fs.mkdir(BACKUPS_DIR, { recursive: true });
}

function timestamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, "-").slice(0, -5);
}

let running: Promise<BackupFile> | null = null;

/** Runs pg_dump. One backup at a time: a second call waits for the running one. */
export async function createBackup(trigger: BackupRun["trigger"]): Promise<BackupFile> {
  if (running) return running;
  running = (async () => {
    await ensureBackupsDir();
    const params = await getDbConnectionParams();
    if (!params.database || !params.user) throw new Error("Missing database settings");
    const prefix = trigger === "schedule" ? AUTO_BACKUP_PREFIX : MANUAL_BACKUP_PREFIX;
    const filename = `${prefix}${timestamp()}.sql`;
    const filepath = path.join(BACKUPS_DIR, filename);
    try {
      await execFileAsync(
        "pg_dump",
        ["--format=plain", "--clean", "--if-exists", "--no-owner", "--file", filepath],
        { env: pgEnv(params), maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      );
    } catch (err) {
      await fs.rm(filepath, { force: true });
      const e = err as NodeJS.ErrnoException & { stderr?: string };
      if (e.code === "ENOENT") {
        throw new Error("pg_dump is not installed or not in PATH (PostgreSQL client tools).");
      }
      throw new Error(String(e.stderr || e.message).trim());
    }
    const stats = await fs.stat(filepath);
    if (stats.size === 0) {
      await fs.rm(filepath, { force: true });
      throw new Error("pg_dump produced an empty file.");
    }
    return {
      filename,
      size: stats.size,
      created_at: stats.birthtime,
      modified_at: stats.mtime,
      automatic: trigger === "schedule",
    };
  })();
  try {
    const file = await running;
    await recordRun({
      at: new Date().toISOString(),
      trigger,
      status: "success",
      filename: file.filename,
      size: file.size,
    });
    return file;
  } catch (err) {
    await recordRun({
      at: new Date().toISOString(),
      trigger,
      status: "error",
      error: (err as Error).message.slice(0, 500),
    });
    throw err;
  } finally {
    running = null;
  }
}

export async function listBackups(): Promise<BackupFile[]> {
  await ensureBackupsDir();
  const backups: BackupFile[] = [];
  for (const filename of await fs.readdir(BACKUPS_DIR)) {
    if (!filename.endsWith(".sql") && !filename.endsWith(".dump")) continue;
    const stats = await fs.stat(path.join(BACKUPS_DIR, filename));
    backups.push({
      filename,
      size: stats.size,
      created_at: stats.birthtime,
      modified_at: stats.mtime,
      automatic: filename.startsWith(AUTO_BACKUP_PREFIX),
    });
  }
  return backups.sort((a, b) => b.modified_at.getTime() - a.modified_at.getTime());
}

/** Deletes scheduled backups older than the retention; manual ones are never pruned. */
export async function pruneAutomaticBackups(retentionDays: number, now = new Date()) {
  const limit = now.getTime() - retentionDays * 86_400_000;
  const removed: string[] = [];
  for (const file of await listBackups()) {
    if (file.automatic && file.modified_at.getTime() < limit) {
      await fs.rm(path.join(BACKUPS_DIR, file.filename), { force: true });
      removed.push(file.filename);
    }
  }
  return removed;
}

async function readSettings(keys: string[]): Promise<Record<string, string | null>> {
  const { rows } = await pool.query(
    `SELECT key, value, value_encrypted, value_iv, value_auth_tag
       FROM v_b_settings WHERE key = ANY($1)`,
    [keys],
  );
  const out: Record<string, string | null> = {};
  for (const row of rows) out[row.key] = decryptSetting(row) ?? null;
  return out;
}

async function writeSetting(key: string, value: string): Promise<void> {
  await pool.query(
    `INSERT INTO v_b_settings (section, key, value) VALUES ('maintenance', $1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, section = EXCLUDED.section`,
    [key, value],
  );
}

export async function readBackupPlan(): Promise<BackupPlan> {
  const s = await readSettings([SETTINGS.enabled, SETTINGS.schedule, SETTINGS.retentionDays]);
  const retention = Number.parseInt(s[SETTINGS.retentionDays] ?? "", 10);
  const schedule = s[SETTINGS.schedule]?.trim();
  return {
    enabled:
      s[SETTINGS.enabled] == null ? DEFAULT_BACKUP_PLAN.enabled : s[SETTINGS.enabled] === "true",
    schedule: schedule && isValidSchedule(schedule) ? schedule : DEFAULT_BACKUP_PLAN.schedule,
    retentionDays:
      Number.isFinite(retention) && retention > 0 ? retention : DEFAULT_BACKUP_PLAN.retentionDays,
  };
}

export function isValidSchedule(schedule: string): boolean {
  try {
    parseCron(schedule);
    return true;
  } catch {
    return false;
  }
}

export async function saveBackupPlan(plan: BackupPlan): Promise<void> {
  await writeSetting(SETTINGS.enabled, plan.enabled ? "true" : "false");
  await writeSetting(SETTINGS.schedule, plan.schedule);
  await writeSetting(SETTINGS.retentionDays, String(plan.retentionDays));
}

export async function readLastRun(): Promise<BackupRun | null> {
  const s = await readSettings([SETTINGS.lastRun]);
  try {
    return s[SETTINGS.lastRun] ? (JSON.parse(s[SETTINGS.lastRun]!) as BackupRun) : null;
  } catch {
    return null;
  }
}

async function recordRun(run: BackupRun): Promise<void> {
  try {
    await writeSetting(SETTINGS.lastRun, JSON.stringify(run));
  } catch (err) {
    console.error("[backup] Could not record the last run:", (err as Error).message);
  }
}
