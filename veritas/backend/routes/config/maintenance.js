import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { decryptSetting, encryptSettingValue } from "../../utils/platform/settingsHelper.js";
import fs from "fs/promises";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import multer from "multer";
import {
  BACKUPS_DIR,
  DEFAULT_BACKUP_PLAN,
  createBackup,
  getDbConnectionParams,
  isValidSchedule,
  listBackups,
  readBackupPlan,
  readLastRun,
  saveBackupPlan,
} from "../../services/platform/databaseBackup.ts";
const execFileAsync = promisify(execFile);
const router = express.Router();
const DEFAULT_MAINTENANCE_STATUS = {
  enabled: false,
  maintenanceMode: false,
  message: "The application is currently under maintenance. Please try again later.",
  tickerSpeed: 22,
  tickerDirection: "left",
  tickerColor: "#d97706",
  tickerGap: 3,
};
function normalizeTickerGap(raw, fallback = 3) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(100, Math.max(1, parsed));
}
async function hasSystemTable() {
  if (!process.env.DATABASE_URL) return false;
  try {
    const result = await pool.query(`SELECT to_regclass('v_b_settings_system') AS table_ref`);
    return Boolean(result.rows[0]?.table_ref);
  } catch {
    return false;
  }
}
async function getSystemColumns() {
  const result = await pool.query(`SELECT a.attname AS column_name
     FROM pg_attribute a
     WHERE a.attrelid = to_regclass('v_b_settings_system')
       AND a.attnum > 0
       AND NOT a.attisdropped`);
  return new Set(result.rows.map((row) => row.column_name));
}
function resolveMaintenanceMessageColumn(systemColumns) {
  if (systemColumns.has("maintenance_message")) return "maintenance_message";
  if (systemColumns.has("maitnenance_message")) return "maitnenance_message";
  return null;
}
function buildPgEnv(dbParams) {
  return {
    ...process.env,
    PGPASSWORD: String(dbParams.password ?? ""),
    PGUSER: dbParams.user,
    PGHOST: dbParams.host,
    PGPORT: String(dbParams.port),
    PGDATABASE: dbParams.database,
  };
}
async function assertPgTool(command) {
  await execFileAsync(command, ["--version"], {
    windowsHide: true,
  });
}
async function runPgTool(command, args, dbParams, options = {}) {
  const { maxBuffer = 10 * 1024 * 1024 } = options;
  return execFileAsync(command, args, {
    env: buildPgEnv(dbParams),
    maxBuffer,
    windowsHide: true,
  });
}
async function upsertLegacyEncryptedSetting(key, plainValue) {
  const encrypted = encryptSettingValue(plainValue);
  const updated = await pool.query(
    `UPDATE v_b_settings_system
     SET value_encrypted = $1, value_iv = $2, value_auth_tag = $3
     WHERE key = $4`,
    [encrypted.value_encrypted, encrypted.value_iv, encrypted.value_auth_tag, key],
  );
  if (updated.rowCount === 0) {
    await pool.query(
      `INSERT INTO v_b_settings_system (key, value_encrypted, value_iv, value_auth_tag)
       VALUES ($1, $2, $3, $4)`,
      [key, encrypted.value_encrypted, encrypted.value_iv, encrypted.value_auth_tag],
    );
  }
}
const backupsDir = BACKUPS_DIR;
fs.mkdir(backupsDir, {
  recursive: true,
}).catch(() => {});
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, backupsDir);
  },
  filename: (req, file, cb) => {
    const originalName = file.originalname;
    const ext = path.extname(originalName);
    const name = path.basename(originalName, ext);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, -5);
    cb(null, `${name}-${timestamp}${ext}`);
  },
});
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 500 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (file.originalname.endsWith(".sql") || file.originalname.endsWith(".dump")) {
      cb(null, true);
    } else {
      cb(new Error("Only .sql and .dump files are allowed"));
    }
  },
});
const getDBConnectionParams = getDbConnectionParams;

router.get("/status", async (req, res) => {
  try {
    const tableExists = await hasSystemTable();
    if (!tableExists) {
      return res.json(DEFAULT_MAINTENANCE_STATUS);
    }
    const systemColumns = await getSystemColumns();
    const messageColumn = resolveMaintenanceMessageColumn(systemColumns);
    const hasLegacySchema = systemColumns.has("key") || systemColumns.has("value_encrypted");
    const hasMonoLineSchema = !hasLegacySchema;
    let isEnabled = false;
    let message = "The application is currently under maintenance. Please try again later.";
    let tickerSpeed = 22;
    let tickerDirection = "left";
    let tickerColor = "#d97706";
    let tickerGap = 3;
    const hasTickerGap = systemColumns.has("ticker_gap");
    if (hasMonoLineSchema) {
      if (!messageColumn) {
        throw new Error("Maintenance message column not found (maintenance_message).");
      }
      const gapSelect = hasTickerGap ? ", ticker_gap" : "";
      const result =
        await pool.query(`SELECT maintenance_mode, ${messageColumn} AS maintenance_message, ticker_color, ticker_speed, ticker_direction${gapSelect}
         FROM v_b_settings_system
         WHERE id = 1
         LIMIT 1`);
      const row = result.rows[0];
      isEnabled = Boolean(row?.maintenance_mode);
      message = (row?.maintenance_message || "").trim() || message;
      tickerSpeed = Number.isFinite(Number(row?.ticker_speed))
        ? Math.max(5, Math.min(60, Number(row.ticker_speed)))
        : 22;
      tickerDirection = row?.ticker_direction === "right" ? "right" : "left";
      tickerColor = /^#([0-9A-Fa-f]{6})$/.test(row?.ticker_color || "")
        ? row.ticker_color
        : "#d97706";
      if (hasTickerGap) {
        tickerGap = normalizeTickerGap(row?.ticker_gap, 3);
      }
    } else {
      const modeResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_MODE'
         LIMIT 1`);
      if (modeResult.rows[0]) {
        isEnabled = decryptSetting(modeResult.rows[0]) === "true";
      }
      const msgResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_MESSAGE'
         LIMIT 1`);
      if (msgResult.rows[0]) {
        message = (decryptSetting(msgResult.rows[0]) || "").trim() || message;
      }
      const speedResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_TICKER_SPEED'
         LIMIT 1`);
      if (speedResult.rows[0]) {
        const parsed = Number.parseInt(decryptSetting(speedResult.rows[0]), 10);
        if (Number.isFinite(parsed)) tickerSpeed = Math.max(5, Math.min(60, parsed));
      }
      const directionResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_TICKER_DIRECTION'
         LIMIT 1`);
      if (directionResult.rows[0]) {
        tickerDirection =
          String(decryptSetting(directionResult.rows[0]) || "").toLowerCase() === "right"
            ? "right"
            : "left";
      }
      const colorResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_TICKER_COLOR'
         LIMIT 1`);
      if (colorResult.rows[0]) {
        const savedColor = String(decryptSetting(colorResult.rows[0]) || "").trim();
        if (/^#([0-9A-Fa-f]{6})$/.test(savedColor)) tickerColor = savedColor;
      }
      const gapResult = await pool.query(`SELECT *
         FROM v_b_settings_system
         WHERE key = 'MAINTENANCE_TICKER_GAP'
         LIMIT 1`);
      if (gapResult.rows[0]) {
        tickerGap = normalizeTickerGap(decryptSetting(gapResult.rows[0]), 3);
      }
    }
    res.json({
      enabled: isEnabled,
      maintenanceMode: isEnabled,
      message: message,
      tickerSpeed,
      tickerDirection,
      tickerColor,
      tickerGap,
    });
  } catch (err) {
    console.error("GET /maintenance/status error:", err);
    res.json(DEFAULT_MAINTENANCE_STATUS);
  }
});
router.post(
  "/toggle",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const enable = req.body.enable !== undefined ? req.body.enable : req.body.enabled;
      const maintenanceMessage = req.body.maintenanceMessage || req.body.message;
      const rawTickerSpeed = req.body.tickerSpeed;
      const rawTickerDirection = req.body.tickerDirection;
      const rawTickerColor = req.body.tickerColor;
      const rawTickerGap = req.body.tickerGap;
      const systemColumns = await getSystemColumns();
      const messageColumn = resolveMaintenanceMessageColumn(systemColumns);
      const hasLegacySchema = systemColumns.has("key") || systemColumns.has("value_encrypted");
      const hasMonoLineSchema = !hasLegacySchema;
      const hasTickerGap = systemColumns.has("ticker_gap");
      const parsedSpeed = Number.parseInt(rawTickerSpeed, 10);
      const normalizedSpeed = Number.isFinite(parsedSpeed)
        ? Math.min(60, Math.max(5, parsedSpeed))
        : 22;
      const normalizedDirection =
        String(rawTickerDirection).toLowerCase() === "right" ? "right" : "left";
      const normalizedColor = /^#([0-9A-Fa-f]{6})$/.test(String(rawTickerColor || "").trim())
        ? String(rawTickerColor).trim()
        : "#d97706";
      const normalizedGap = normalizeTickerGap(rawTickerGap, 3);
      if (hasMonoLineSchema) {
        if (!messageColumn) {
          throw new Error("Maintenance message column not found (maintenance_message).");
        }
        const hasCreatedAt = systemColumns.has("created_at");
        const hasUpdatedAt = systemColumns.has("updated_at");
        const gapSelect = hasTickerGap ? ", ticker_gap" : "";
        const currentResult =
          await pool.query(`SELECT maintenance_mode, ${messageColumn} AS maintenance_message, ticker_speed, ticker_direction, ticker_color${gapSelect}
         FROM v_b_settings_system
         WHERE id = 1
         LIMIT 1`);
        const current = currentResult.rows[0] || {};
        const nextMode = Boolean(enable);
        const nextMessage =
          maintenanceMessage !== undefined
            ? String(maintenanceMessage)
            : current.maintenance_message ||
              "The application is currently under maintenance. Please try again later.";
        const nextSpeed =
          rawTickerSpeed !== undefined
            ? normalizedSpeed
            : Number.isFinite(Number(current.ticker_speed))
              ? Math.min(60, Math.max(5, Number(current.ticker_speed)))
              : 22;
        const nextDirection =
          rawTickerDirection !== undefined
            ? normalizedDirection
            : current.ticker_direction === "right"
              ? "right"
              : "left";
        const nextColor =
          rawTickerColor !== undefined
            ? normalizedColor
            : /^#([0-9A-Fa-f]{6})$/.test(current.ticker_color || "")
              ? current.ticker_color
              : "#d97706";
        const nextGap =
          rawTickerGap !== undefined
            ? normalizedGap
            : hasTickerGap
              ? normalizeTickerGap(current.ticker_gap, 3)
              : 3;
        const updateClauses = [
          "maintenance_mode = $1",
          `${messageColumn} = $2`,
          "ticker_color = $3",
          "ticker_speed = $4",
          "ticker_direction = $5",
        ];
        const updateParams = [nextMode, nextMessage, nextColor, nextSpeed, nextDirection];
        if (hasTickerGap) {
          updateClauses.push(`ticker_gap = $${updateParams.length + 1}`);
          updateParams.push(nextGap);
        }
        if (hasUpdatedAt) {
          updateClauses.push("updated_at = NOW()");
        }
        const updatedMono = await pool.query(
          `UPDATE v_b_settings_system
         SET ${updateClauses.join(", ")}
         WHERE id = 1`,
          updateParams,
        );
        if (updatedMono.rowCount === 0) {
          const insertColumns = [
            "id",
            "maintenance_mode",
            messageColumn,
            "ticker_color",
            "ticker_speed",
            "ticker_direction",
          ];
          const insertValues = ["1", "$1", "$2", "$3", "$4", "$5"];
          const insertParams = [nextMode, nextMessage, nextColor, nextSpeed, nextDirection];
          if (hasTickerGap) {
            insertColumns.push("ticker_gap");
            insertValues.push(`$${insertParams.length + 1}`);
            insertParams.push(nextGap);
          }
          if (hasCreatedAt) {
            insertColumns.push("created_at");
            insertValues.push("NOW()");
          }
          if (hasUpdatedAt) {
            insertColumns.push("updated_at");
            insertValues.push("NOW()");
          }
          await pool.query(
            `INSERT INTO v_b_settings_system (${insertColumns.join(", ")})
           VALUES (${insertValues.join(", ")})`,
            insertParams,
          );
        }
      } else {
        await upsertLegacyEncryptedSetting("MAINTENANCE_MODE", enable ? "true" : "false");
        if (maintenanceMessage !== undefined) {
          await upsertLegacyEncryptedSetting("MAINTENANCE_MESSAGE", String(maintenanceMessage));
        }
        if (rawTickerSpeed !== undefined) {
          await upsertLegacyEncryptedSetting("MAINTENANCE_TICKER_SPEED", String(normalizedSpeed));
        }
        if (rawTickerDirection !== undefined) {
          await upsertLegacyEncryptedSetting("MAINTENANCE_TICKER_DIRECTION", normalizedDirection);
        }
        if (rawTickerColor !== undefined) {
          await upsertLegacyEncryptedSetting("MAINTENANCE_TICKER_COLOR", normalizedColor);
        }
        if (rawTickerGap !== undefined) {
          await upsertLegacyEncryptedSetting("MAINTENANCE_TICKER_GAP", String(normalizedGap));
        }
      }
      res.json({
        success: true,
        enabled: enable,
        maintenanceMode: enable,
      });
    } catch (err) {
      let currentDb = null;
      try {
        const dbRes = await pool.query("SELECT current_database() AS name");
        currentDb = dbRes.rows[0]?.name || null;
      } catch {
        currentDb = null;
      }
      console.error("POST /maintenance/toggle error:", {
        message: err?.message,
        code: err?.code,
        detail: err?.detail,
        hint: err?.hint,
        where: err?.where,
        constraint: err?.constraint,
        currentDb,
        stack: err?.stack,
      });
      res.status(500).json({
        error: "Server error: " + err.message,
        code: err?.code || null,
        detail: err?.detail || null,
        hint: err?.hint || null,
        constraint: err?.constraint || null,
        currentDb,
      });
    }
  },
);
router.get(
  "/backups",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      res.json(await listBackups());
    } catch (err) {
      console.error("[backup] List failed:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
router.get(
  "/backup/:filename/download",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    const { filename } = req.params;
    if (!/^[\w.-]+\.(sql|dump)$/.test(filename) || filename.includes("..")) {
      return res.status(400).json({ error: "Invalid filename" });
    }
    const filepath = path.join(backupsDir, filename);
    try {
      await fs.access(filepath);
    } catch {
      return res.status(404).json({ error: "Backup file not found" });
    }
    res.download(filepath, filename);
  },
);
router.post(
  "/backup/upload",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  upload.single("backup"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "No file provided",
        });
      }
      const stats = await fs.stat(req.file.path);
      res.json({
        success: true,
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: stats.size,
        created_at: stats.birthtime,
      });
    } catch (err) {
      if (req.file) {
        try {
          await fs.unlink(req.file.path);
        } catch {}
      }
      res.status(500).json({
        error: "Error during upload: " + err.message,
      });
    }
  },
);
router.post(
  "/backup",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const file = await createBackup("manual");
      res.json({
        success: true,
        ...file,
      });
    } catch (err) {
      console.error("Error creating backup:", err.message);
      res.status(500).json({
        error: "Error creating backup: " + err.message,
      });
    }
  },
);
router.delete(
  "/backup/:filename",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const { filename } = req.params;
      if (!filename) {
        return res.status(400).json({
          error: "Filename required",
        });
      }
      if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
        return res.status(400).json({
          error: "Invalid filename",
        });
      }
      const filepath = path.join(backupsDir, filename);
      try {
        await fs.access(filepath);
      } catch {
        return res.status(404).json({
          error: "Backup file not found",
        });
      }
      if (!filename.endsWith(".sql") && !filename.endsWith(".dump")) {
        return res.status(400).json({
          error: "File type not allowed",
        });
      }
      await fs.unlink(filepath);
      res.json({
        success: true,
        message: "Backup deleted successfully",
      });
    } catch (err) {
      console.error("Error deleting backup:", err);
      res.status(500).json({
        error: "Error during deletion: " + err.message,
      });
    }
  },
);
router.post(
  "/restore",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const { filename } = req.body;
      if (!filename) {
        return res.status(400).json({
          error: "Filename required",
        });
      }
      if (filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
        return res.status(400).json({
          error: "Invalid filename",
        });
      }
      const filepath = path.join(backupsDir, filename);
      try {
        await fs.access(filepath);
      } catch {
        return res.status(404).json({
          error: "Backup file not found",
        });
      }
      if (!filename.endsWith(".sql") && !filename.endsWith(".dump")) {
        return res.status(400).json({
          error: "File type not allowed",
        });
      }
      const dbParams = await getDBConnectionParams();
      if (!dbParams.database || !dbParams.user) {
        return res.status(400).json({
          error: "Missing database settings",
        });
      }
      try {
        await pool.query(
          `
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = $1 AND pid <> pg_backend_pid()
      `,
          [dbParams.database],
        );
        console.log("Active connections terminated");
      } catch (err) {
        console.warn("Warning stopping connections:", err.message);
        console.warn("Restore will continue, but some connections may remain active");
      }
      const isDump = filename.endsWith(".dump");
      try {
        if (isDump) {
          await assertPgTool("pg_restore");
        } else {
          await assertPgTool("psql");
        }
      } catch {
        const toolName = isDump ? "pg_restore" : "psql";
        return res.status(500).json({
          error: `${toolName} is not installed or not in PATH. Please install PostgreSQL client tools.`,
        });
      }
      let restoreCommand;
      let restoreArgs;
      if (isDump) {
        restoreCommand = "pg_restore";
        restoreArgs = [
          "-h",
          dbParams.host,
          "-p",
          String(dbParams.port),
          "-U",
          dbParams.user,
          "-d",
          dbParams.database,
          "--clean",
          "--if-exists",
          "--no-owner",
          "--no-acl",
          filepath,
        ];
      } else {
        restoreCommand = "psql";
        restoreArgs = [
          "-h",
          dbParams.host,
          "-p",
          String(dbParams.port),
          "-U",
          dbParams.user,
          "-d",
          dbParams.database,
          "-f",
          filepath,
        ];
      }
      console.log(`Restore started: ${filename}`);
      const { stdout, stderr } = await runPgTool(restoreCommand, restoreArgs, dbParams, {
        maxBuffer: 50 * 1024 * 1024,
      });
      if (stdout) {
        console.log("Restore stdout:", stdout);
      }
      if (stderr && !stderr.includes("NOTICE")) {
        console.warn("Restore warnings:", stderr);
      }
      console.log(`Restore completed: ${filename}`);
      res.json({
        success: true,
        message: "Backup restored successfully",
      });
    } catch (err) {
      console.error("Error restore:", err);
      const errorMessage = err.stderr || err.message || "Unknown error";
      res.status(500).json({
        error: "Error during restore: " + errorMessage,
        details: process.env.NODE_ENV === "development" ? err.stack : undefined,
      });
    }
  },
);
router.get(
  "/backup/plan",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const plan = await readBackupPlan();
      res.json({
        enabled: plan.enabled,
        schedule: plan.schedule,
        retention_days: plan.retentionDays,
        last_run: await readLastRun(),
        backups_dir: backupsDir,
      });
    } catch (err) {
      console.error("[backup] Read plan failed:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
router.post(
  "/backup/plan",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    const current = await readBackupPlan().catch(() => DEFAULT_BACKUP_PLAN);
    const { enabled, schedule, retention_days } = req.body || {};
    const plan = {
      enabled: enabled === undefined ? current.enabled : Boolean(enabled),
      schedule: schedule === undefined ? current.schedule : String(schedule).trim(),
      retentionDays:
        retention_days === undefined ? current.retentionDays : Number.parseInt(retention_days, 10),
    };
    if (!isValidSchedule(plan.schedule)) {
      return res.status(400).json({ error: "Invalid schedule (cron expression expected)." });
    }
    if (
      !Number.isInteger(plan.retentionDays) ||
      plan.retentionDays < 1 ||
      plan.retentionDays > 365
    ) {
      return res.status(400).json({ error: "Retention must be between 1 and 365 days." });
    }
    try {
      await saveBackupPlan(plan);
      res.json({
        success: true,
      });
    } catch (err) {
      console.error("[backup] Save plan failed:", err.message);
      res.status(500).json({
        error: "Server error",
      });
    }
  },
);
router.post(
  "/deploy",
  verifyJWT,
  requirePermission("admin_panel.maintenance"),
  async (req, res) => {
    try {
      const deployScript = String(process.env.DEPLOY_SCRIPT_PATH || "").trim();
      if (!deployScript) {
        return res.status(501).json({
          error: "Deployment not configured. Set DEPLOY_SCRIPT_PATH (absolute path to the script).",
        });
      }
      console.log("Running deploy script...");
      const { stdout, stderr } = await execFileAsync(deployScript, [], {
        timeout: 300000,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
      });
      if (stderr && !stderr.includes("WARNING")) {
        console.error("Deployment error:", stderr);
        return res.status(500).json({
          error: "Error during deployment",
          details: stderr,
          output: stdout,
        });
      }
      console.log("Deploy completed");
      res.json({
        success: true,
        message: "Deployment completed successfully",
        output: stdout,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error("Error running deploy script:", err);
      res.status(500).json({
        error: "Error during deployment",
        details: err.message,
        code: err.code,
      });
    }
  },
);
export default router;
