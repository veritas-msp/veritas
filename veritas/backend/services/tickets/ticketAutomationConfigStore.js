import { pool } from "../../database/db.js";
import {
  collectorsHavePlainSecrets,
  decryptCollectorSecrets,
  encryptCollectorSecrets,
} from "../mail/mailCollectorSecrets.js";
const SINGLETON_ID = 1;
const TABLES = {
  commentTemplates: "v_b_ticket_comment_templates_config",
  macros: "v_b_ticket_macros_config",
  emailInboxes: "v_b_ticket_email_inboxes_config",
  exclusionRules: "v_b_ticket_exclusion_rules_config",
  autoReplyRules: "v_b_ticket_auto_reply_rules_config",
  autoReplyTemplate: "v_b_ticket_auto_reply_template_config",
  chatUiSettings: "v_b_ticket_chat_ui_settings_config",
  mailCollectors: "v_b_ticket_mail_collectors_config",
  mailCollectSettings: "v_b_ticket_mail_collect_settings_config",
  notificationEvents: "v_b_notification_events_config",
  notificationWebhooks: "v_b_notification_webhooks_config",
  notificationTemplates: "v_b_notification_templates_config",
  notificationLogs: "v_b_notification_logs_config",
};
const LEGACY_AUTOMATION_TABLE = "v_b_ticket_automation_config";
const LEGACY_COLUMN_BY_TABLE = {
  [TABLES.commentTemplates]: "comment_templates",
  [TABLES.macros]: "macros",
  [TABLES.emailInboxes]: "email_inboxes",
  [TABLES.exclusionRules]: "exclusion_rules",
  [TABLES.autoReplyRules]: "auto_reply_rules",
  [TABLES.autoReplyTemplate]: "auto_reply_template",
  [TABLES.chatUiSettings]: "chat_ui_settings",
  [TABLES.mailCollectors]: "mail_collectors",
};
const tableColumnsCache = new Map();
async function hasLegacyAutomationColumn(columnName) {
  const cacheKey = `${LEGACY_AUTOMATION_TABLE}.${columnName}`;
  if (tableColumnsCache.has(cacheKey)) return tableColumnsCache.get(cacheKey);
  try {
    const result = await pool.query(
      `SELECT EXISTS (
         SELECT 1
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = $1
           AND column_name = $2
       ) AS has_column`,
      [LEGACY_AUTOMATION_TABLE, columnName],
    );
    const exists = Boolean(result.rows?.[0]?.has_column);
    tableColumnsCache.set(cacheKey, exists);
    return exists;
  } catch (_err) {
    tableColumnsCache.set(cacheKey, false);
    return false;
  }
}
async function writeLegacyAutomationColumn(tableName, value) {
  const columnName = LEGACY_COLUMN_BY_TABLE[tableName];
  if (!columnName) return false;
  const hasColumn = await hasLegacyAutomationColumn(columnName);
  if (!hasColumn) return false;
  const isTemplateText = tableName === TABLES.autoReplyTemplate;
  const payload = isTemplateText ? String(value || "") : JSON.stringify(value);
  const cast = isTemplateText ? "" : "::jsonb";
  const update = await pool.query(
    `UPDATE ${LEGACY_AUTOMATION_TABLE}
     SET ${columnName} = $1${cast},
         updated_at = NOW()
     WHERE id = $2`,
    [payload, SINGLETON_ID],
  );
  if (update.rowCount === 0) {
    await pool.query(
      `INSERT INTO ${LEGACY_AUTOMATION_TABLE} (id, ${columnName}, created_at, updated_at)
       VALUES ($1, $2${cast}, NOW(), NOW())`,
      [SINGLETON_ID, payload],
    );
  }
  return true;
}
async function getTableColumns(tableName) {
  if (tableColumnsCache.has(tableName)) return tableColumnsCache.get(tableName);
  try {
    const result = await pool.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = $1`,
      [tableName],
    );
    const columns = new Set(
      (Array.isArray(result.rows) ? result.rows : []).map((row) => String(row?.column_name || "")),
    );
    tableColumnsCache.set(tableName, columns);
    return columns;
  } catch (_err) {
    return new Set();
  }
}
async function readJsonTable(tableName, defaultValue) {
  try {
    const result = await pool.query(
      `SELECT data
       FROM ${tableName}
       WHERE id = $1
       LIMIT 1`,
      [SINGLETON_ID],
    );
    if (!result.rows.length) return defaultValue;
    const value = result.rows[0]?.data;
    if (Array.isArray(defaultValue)) return Array.isArray(value) ? value : defaultValue;
    if (defaultValue && typeof defaultValue === "object" && !Array.isArray(defaultValue)) {
      return value && typeof value === "object" && !Array.isArray(value) ? value : defaultValue;
    }
    if (typeof defaultValue === "string") return typeof value === "string" ? value : defaultValue;
    return value ?? defaultValue;
  } catch (err) {
    if (err?.code === "42703") return defaultValue;
    if (err?.code === "42P01") return defaultValue;
    throw err;
  }
}
async function writeJsonTable(tableName, value) {
  const payload = JSON.stringify(value);
  try {
    const update = await pool.query(
      `UPDATE ${tableName}
       SET data = $1::jsonb,
           updated_at = NOW()
       WHERE id = $2`,
      [payload, SINGLETON_ID],
    );
    if (update.rowCount === 0) {
      await pool.query(
        `INSERT INTO ${tableName} (id, data, created_at, updated_at)
         VALUES ($1, $2::jsonb, NOW(), NOW())`,
        [SINGLETON_ID, payload],
      );
    }
  } catch (err) {
    if (err?.code === "42703" || err?.code === "42P01" || err?.code === "42501") {
      const fallbackDone = await writeLegacyAutomationColumn(tableName, value).catch(() => false);
      if (fallbackDone) return;
    }
    throw err;
  }
}
function normalizeNotificationLogRow(row = {}) {
  return {
    id: String(row?.id || ""),
    source: String(row?.source || ""),
    status: String(row?.status || ""),
    channel: String(row?.channel || ""),
    element: String(row?.element || ""),
    message: String(row?.message || ""),
    createdAt: String(row?.created_at || row?.createdAt || new Date().toISOString()),
    enterpriseId: String(row?.enterprise_id || row?.enterpriseId || ""),
  };
}
function normalizeTimestampForSql(value) {
  const raw = String(value || "").trim();
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();
  return parsed.toISOString();
}
async function readNotificationLogsRows(defaultValue = []) {
  const columns = await getTableColumns(TABLES.notificationLogs);
  if (columns.has("data")) {
    return readJsonTable(TABLES.notificationLogs, defaultValue);
  }
  if (!columns.has("id")) return defaultValue;
  const hasEnterpriseId = columns.has("enterprise_id");
  const result =
    await pool.query(`SELECT id, source, status, channel, element, message, created_at${hasEnterpriseId ? ", enterprise_id" : ""}
     FROM ${TABLES.notificationLogs}
     ORDER BY created_at DESC
     LIMIT 500`);
  return (Array.isArray(result.rows) ? result.rows : []).map((row) =>
    normalizeNotificationLogRow({
      ...row,
      enterprise_id: hasEnterpriseId ? row?.enterprise_id : "",
    }),
  );
}
function buildUniqueLogs(logs = []) {
  const seen = new Set();
  return (Array.isArray(logs) ? logs : [])
    .map((log, idx) => ({
      ...log,
      id: String(
        log?.id || `notif-log-${Date.now()}-${idx}-${Math.random().toString(16).slice(2, 8)}`,
      ),
    }))
    .map((log, idx) => {
      if (!seen.has(log.id)) {
        seen.add(log.id);
        return log;
      }
      const nextId = `${log.id}-${idx}-${Math.random().toString(16).slice(2, 6)}`;
      seen.add(nextId);
      return {
        ...log,
        id: nextId,
      };
    });
}
async function writeNotificationLogsRows(logs = []) {
  const safeLogs = buildUniqueLogs(logs).slice(0, 500);
  const columns = await getTableColumns(TABLES.notificationLogs);
  if (columns.has("data")) {
    await writeJsonTable(TABLES.notificationLogs, safeLogs);
    return;
  }
  if (!columns.has("id")) {
    await writeJsonTable(TABLES.notificationLogs, safeLogs);
    return;
  }
  const hasEnterpriseId = columns.has("enterprise_id");
  await pool.query(`DELETE FROM ${TABLES.notificationLogs}`);
  for (const log of safeLogs) {
    if (hasEnterpriseId) {
      await pool.query(
        `INSERT INTO ${TABLES.notificationLogs}
          (id, source, status, channel, element, message, created_at, enterprise_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          String(log?.id || `notif-log-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`),
          String(log?.source || ""),
          String(log?.status || ""),
          String(log?.channel || ""),
          String(log?.element || ""),
          String(log?.message || ""),
          normalizeTimestampForSql(log?.createdAt),
          String(log?.enterpriseId || ""),
        ],
      );
    } else {
      await pool.query(
        `INSERT INTO ${TABLES.notificationLogs}
          (id, source, status, channel, element, message, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          String(log?.id || `notif-log-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`),
          String(log?.source || ""),
          String(log?.status || ""),
          String(log?.channel || ""),
          String(log?.element || ""),
          String(log?.message || ""),
          normalizeTimestampForSql(log?.createdAt),
        ],
      );
    }
  }
}
export async function loadTicketAutomationRawConfig() {
  const [
    commentTemplates,
    macros,
    emailInboxes,
    exclusionRules,
    autoReplyRules,
    autoReplyTemplateValue,
    mailCollectors,
    mailCollectSettings,
    notificationEvents,
    notificationWebhooks,
    notificationTemplates,
    notificationLogs,
  ] = await Promise.all([
    readJsonTable(TABLES.commentTemplates, []),
    readJsonTable(TABLES.macros, []),
    readJsonTable(TABLES.emailInboxes, []),
    readJsonTable(TABLES.exclusionRules, []),
    readJsonTable(TABLES.autoReplyRules, []),
    readJsonTable(TABLES.autoReplyTemplate, ""),
    readJsonTable(TABLES.mailCollectors, []),
    readJsonTable(TABLES.mailCollectSettings, {}),
    readJsonTable(TABLES.notificationEvents, {}),
    readJsonTable(TABLES.notificationWebhooks, []),
    readJsonTable(TABLES.notificationTemplates, []),
    readNotificationLogsRows([]),
  ]);
  const eventConfig =
    notificationEvents &&
    typeof notificationEvents === "object" &&
    !Array.isArray(notificationEvents)
      ? notificationEvents
      : {};
  return {
    commentTemplates,
    macros,
    emailInboxes,
    exclusionRules,
    autoReplyRules,
    autoReplyTemplate: String(autoReplyTemplateValue || ""),
    mailCollectors: decryptCollectorSecrets(mailCollectors),
    mailCollectSettings,
    notificationSettings: {
      ...eventConfig,
      webhooks: notificationWebhooks,
      templates: notificationTemplates,
      logs: notificationLogs,
    },
  };
}
export async function saveTicketAutomationRawConfig(config = {}) {
  const settings =
    config?.notificationSettings && typeof config.notificationSettings === "object"
      ? config.notificationSettings
      : {};
  const { webhooks = [], templates = [], logs = [], ...eventConfig } = settings;
  await Promise.all([
    writeJsonTable(
      TABLES.commentTemplates,
      Array.isArray(config?.commentTemplates) ? config.commentTemplates : [],
    ),
    writeJsonTable(TABLES.macros, Array.isArray(config?.macros) ? config.macros : []),
    writeJsonTable(
      TABLES.emailInboxes,
      Array.isArray(config?.emailInboxes) ? config.emailInboxes : [],
    ),
    writeJsonTable(
      TABLES.exclusionRules,
      Array.isArray(config?.exclusionRules) ? config.exclusionRules : [],
    ),
    writeJsonTable(
      TABLES.autoReplyRules,
      Array.isArray(config?.autoReplyRules) ? config.autoReplyRules : [],
    ),
    writeJsonTable(TABLES.autoReplyTemplate, String(config?.autoReplyTemplate || "")),
    // Collectors are left alone when absent: they are saved with updateMailCollectorsLocked.
    config?.mailCollectors === undefined
      ? null
      : writeJsonTable(
          TABLES.mailCollectors,
          encryptCollectorSecrets(
            Array.isArray(config.mailCollectors) ? config.mailCollectors : [],
          ),
        ),
    writeJsonTable(
      TABLES.mailCollectSettings,
      config?.mailCollectSettings &&
        typeof config.mailCollectSettings === "object" &&
        !Array.isArray(config.mailCollectSettings)
        ? config.mailCollectSettings
        : {},
    ),
  ]);
  await writeJsonTable(
    TABLES.notificationEvents,
    eventConfig && typeof eventConfig === "object" ? eventConfig : {},
  );
  await writeJsonTable(TABLES.notificationWebhooks, Array.isArray(webhooks) ? webhooks : []);
  await writeJsonTable(TABLES.notificationTemplates, Array.isArray(templates) ? templates : []);
  try {
    await writeNotificationLogsRows(Array.isArray(logs) ? logs : []);
  } catch (err) {
    console.warn(
      "[ticketAutomationConfigStore] Notification logs save skipped:",
      err?.message || err,
    );
  }
}
export async function loadExclusionRulesRaw() {
  return readJsonTable(TABLES.exclusionRules, []);
}
/** Collectors with their secrets decrypted (legacy plain-text secrets are returned as is). */
export async function loadMailCollectorsRaw() {
  return decryptCollectorSecrets(await readJsonTable(TABLES.mailCollectors, []));
}
async function saveMailCollectorsRaw(collectors = []) {
  await writeJsonTable(
    TABLES.mailCollectors,
    encryptCollectorSecrets(Array.isArray(collectors) ? collectors : []),
  );
}
/**
 * Read-modify-write of the collectors under a row lock, so an admin save and the poller's
 * status writes (logs, last check, counters) cannot overwrite each other.
 * `mutator(rows)` returns the new array, or null/undefined to leave the row untouched.
 * With `withSecrets: false` the mutator gets the stored rows (secrets still encrypted), which
 * is all status updates need. Secrets are always encrypted on the way out.
 * Returns the array as the mutator saw it (or produced it).
 */
export async function updateMailCollectorsLocked(mutator, { withSecrets = true } = {}) {
  const table = TABLES.mailCollectors;
  const client = await pool.connect();
  let started = false;
  try {
    await client.query("BEGIN");
    started = true;
    let current;
    try {
      const result = await client.query(`SELECT data FROM ${table} WHERE id = $1 FOR UPDATE`, [
        SINGLETON_ID,
      ]);
      current = Array.isArray(result.rows?.[0]?.data) ? result.rows[0].data : [];
    } catch (err) {
      if (err?.code !== "42P01" && err?.code !== "42703") throw err;
      // Split table missing (very old schema): fall back to the unlocked path.
      await client.query("ROLLBACK").catch(() => {});
      started = false;
      const rows = withSecrets ? await loadMailCollectorsRaw() : await readJsonTable(table, []);
      const next = await mutator(rows);
      if (next == null) return rows;
      await saveMailCollectorsRaw(next);
      return next;
    }
    const input = withSecrets ? decryptCollectorSecrets(current) : current;
    const next = await mutator(input);
    if (next == null) {
      await client.query("ROLLBACK");
      started = false;
      return input;
    }
    await client.query(
      `INSERT INTO ${table} (id, data, created_at, updated_at)
       VALUES ($1, $2::jsonb, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [SINGLETON_ID, JSON.stringify(encryptCollectorSecrets(Array.isArray(next) ? next : []))],
    );
    await client.query("COMMIT");
    started = false;
    return next;
  } catch (err) {
    if (started) await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
/**
 * Encrypts collector secrets still stored in plain text (data saved before encryption at
 * rest). Idempotent: writes nothing when every secret is already encrypted.
 * Returns true when a migration was written.
 */
export async function migrateMailCollectorSecretsAtRest() {
  let migrated = false;
  await updateMailCollectorsLocked(
    (rows) => {
      if (!collectorsHavePlainSecrets(rows)) return null;
      migrated = true;
      return rows;
    },
    { withSecrets: false },
  );
  return migrated;
}
export async function loadMailCollectSettingsRaw() {
  return readJsonTable(TABLES.mailCollectSettings, {});
}
export async function loadNotificationSettingsRaw() {
  const [eventConfig, webhooks, templates, logs, commentTemplates] = await Promise.all([
    readJsonTable(TABLES.notificationEvents, {}),
    readJsonTable(TABLES.notificationWebhooks, []),
    readJsonTable(TABLES.notificationTemplates, []),
    readNotificationLogsRows([]),
    readJsonTable(TABLES.commentTemplates, []),
  ]);
  return {
    ...(eventConfig && typeof eventConfig === "object" && !Array.isArray(eventConfig)
      ? eventConfig
      : {}),
    webhooks,
    templates,
    commentTemplates,
    logs,
  };
}
/** Réglages des événements seuls (sans relire journaux, webhooks ni modèles). */
export async function loadNotificationEventsConfigRaw() {
  return readJsonTable(TABLES.notificationEvents, {});
}
/**
 * Réglages de la cloche (Administration › Notifications › Centre de notifications), écrits
 * seuls : l'enregistrement d'un modèle d'e-mail ou d'une règle ne les écrase jamais.
 */
export async function saveInAppSettingsRaw(inAppSettings = {}) {
  const payload = JSON.stringify(
    inAppSettings && typeof inAppSettings === "object" ? inAppSettings : {},
  );
  const update = await pool.query(
    `UPDATE ${TABLES.notificationEvents}
        SET data = jsonb_set(
              CASE WHEN jsonb_typeof(data) = 'object' THEN data ELSE '{}'::jsonb END,
              '{inAppSettings}', $1::jsonb, true),
            updated_at = NOW()
      WHERE id = $2`,
    [payload, SINGLETON_ID],
  );
  if (update.rowCount === 0) {
    await pool.query(
      `INSERT INTO ${TABLES.notificationEvents} (id, data, created_at, updated_at)
       VALUES ($1, jsonb_build_object('inAppSettings', $2::jsonb), NOW(), NOW())`,
      [SINGLETON_ID, payload],
    );
  }
}
export async function saveNotificationLogsRaw(logs = []) {
  await writeNotificationLogsRows(Array.isArray(logs) ? logs : []);
}
