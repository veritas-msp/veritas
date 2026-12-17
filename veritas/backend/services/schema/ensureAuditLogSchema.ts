import { pool } from "../../database/db.js";

/**
 * Audit log (Administration › Journal des modifications): every insert, update and delete
 * on a business table is written to v_b_audit_log by a row trigger, with the fields that
 * changed (before / after) and who made the change (see utils/platform/auditContext.ts).
 *
 * Triggers are put on every v_b_* table, including tables added later: syncAuditTriggers()
 * runs at startup and again with the audit log maintenance (services/platform/auditLog.ts).
 *
 * What a table records depends on who writes (policy, first trigger argument):
 * - "request" (default): changes made by a person (agent, portal user) or an outside caller
 *   (webhook, public form). Background jobs and syncs rewrite equipment, backups, settings
 *   all day long: recording them would bury the changes people make.
 * - "all": every change, background jobs included (tickets created from e-mails, automatic
 *   closing…), for the tables listed in AUDIT_ALWAYS_TABLES.
 * - "user": signed-in users only, for tables that webhooks and agents rewrite constantly.
 */

export const AUDIT_TRIGGER_NAME = "veritas_audit";

/** Never traced: the log itself, other logs and histories, caches, counters, technical state. */
export const AUDIT_UNTRACKED_TABLES: ReadonlySet<string> = new Set([
  "v_b_audit_log",
  "v_b_schema_migrations",
  "v_b_reference_schema_progress",
  // Histories that repeat a change already traced on its own row.
  "v_b_ticket_activity",
  "v_b_ticket_status_history",
  "v_b_ticket_comment_revisions",
  "v_b_knowledge_article_revisions",
  "v_b_clients_logs",
  "v_b_clients_m_logs",
  "v_b_contacts_logs",
  "v_b_prestataires_logs",
  "v_b_notification_logs_config",
  "v_b_portal_login_events",
  "v_b_supervision_alert_events",
  "v_b_monitoring_events",
  "v_b_checkmk_sync_runs",
  // Per-user inbox, reading marks and usage counters.
  "v_b_user_notifications",
  "v_b_knowledge_doc_views",
  "v_b_knowledge_search_misses",
  "v_b_ai_usage",
  "v_b_ai_briefings",
  // Collaborative editing state (binary): the article itself is traced.
  "v_b_knowledge_doc_collab",
  // Ephemeral or computed data.
  "v_b_support_form_captcha_challenges",
  "v_b_whatsapp_processed_messages",
  "v_b_rmm_metric_daily",
  // Copy of public catalogs (Microsoft security updates, CISA KEV), refreshed every day.
  "v_b_cve_catalog",
  "v_b_cve_windows_fixes",
  "v_b_cve_feed_state",
  "v_b_clients_c_azure_stats",
  "v_b_supervision_park_snapshots",
  "v_b_clients_c_campaign_snapshot",
]);

/** Traced whoever writes, background jobs included: what they change there matters. */
export const AUDIT_ALWAYS_TABLES: ReadonlySet<string> = new Set([
  "v_b_tickets",
  "v_b_ticket_comments",
  "v_b_ticket_assignees",
  "v_b_ticket_assignee_teams",
  "v_b_ticket_attachments",
  "v_b_ticket_watchers",
  "v_b_ticket_tag_links",
  "v_b_ticket_validation_requests",
  "v_b_ticket_resolution_validations",
  "v_b_ticket_satisfaction",
  "v_b_ticket_side_conversations",
  "v_b_ticket_side_conversation_messages",
  "v_b_clients",
  "v_b_contacts",
  "v_b_contact_client_links",
  "v_b_contact_site_links",
  "v_b_users",
  "v_b_users_profiles",
  "v_b_user_profiles",
  "v_b_profile_permissions",
  "v_b_teams",
  "v_b_team_members",
  "v_b_client_vault_secrets",
  "v_b_client_support_credits",
  "v_b_client_support_credit_packs",
  "v_b_client_support_credit_ledger",
  "v_b_events",
  "v_b_clients_c_project",
  "v_b_clients_c_project_steps",
  "v_b_clients_c_project_tickets",
  "v_b_clients_c_project_messages",
]);

/**
 * Traced only when a signed-in user makes the change: the integrations and agents rewrite
 * these rows all day long (alerts, agent inventory, synced tenants…).
 */
export const AUDIT_USER_ONLY_TABLES: ReadonlySet<string> = new Set([
  "v_b_supervision_alerts",
  "v_b_equipment_monitoring_alerts",
  "v_b_monitoring_incident_groups",
  "v_b_equipment_checkmk_monitoring",
  "v_b_rmm_agents",
  "v_b_rmm_jobs",
  "v_b_patch_deployment_targets",
  "v_b_mail_quarantine",
  "v_b_mail_auto_ack",
  "v_b_ticket_email_messages",
  "v_b_whatsapp_conversations",
  "v_b_clients_c_azure",
  "v_b_clients_c_azure_mfa",
  "v_b_s_ms_partner",
  "v_b_proxmox_clusters",
]);

/** Person names in two columns: shown together ("first+last" in the trigger arguments). */
const AUDIT_NAME_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["prenom", "nom"],
  ["first_name", "last_name"],
];

/** Columns that name a row, best first: the log shows the first one filled in. */
export const AUDIT_LABEL_COLUMNS = [
  "title",
  "subject",
  "name",
  "label",
  "display_name",
  "full_name",
  "username",
  "company_name",
  "raison_sociale",
  "nom",
  "hostname",
  "host_name",
  "setting_key",
  "key",
  "filename",
  "file_name",
  "original_name",
  "email",
  "code",
  "reference",
  "ticket_number",
  "slug",
] as const;

/** Column holding the company a row belongs to (to filter the log by company). */
export const AUDIT_CLIENT_COLUMNS = ["client_id", "enterprise_id", "company_id", "entreprise_id"];

export type AuditPolicy = "all" | "request" | "user";

export interface AuditTriggerPlan {
  table: string;
  policy: AuditPolicy;
  primaryKey: string[];
  labelColumns: string[];
  clientColumn: string;
}

const SAFE_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** Which tables get a trigger, and with which arguments. */
export function planAuditTriggers(
  columnsByTable: ReadonlyMap<string, readonly string[]>,
  primaryKeyByTable: ReadonlyMap<string, readonly string[]>,
): AuditTriggerPlan[] {
  const plans: AuditTriggerPlan[] = [];
  for (const [table, columns] of [...columnsByTable].sort(([a], [b]) => a.localeCompare(b))) {
    if (!table.startsWith("v_b_") || AUDIT_UNTRACKED_TABLES.has(table)) continue;
    if (!SAFE_IDENTIFIER.test(table)) continue;
    const has = new Set(columns.filter((column) => SAFE_IDENTIFIER.test(column)));
    const declaredKey = (primaryKeyByTable.get(table) || []).filter((column) => has.has(column));
    const primaryKey = declaredKey.length ? declaredKey : has.has("id") ? ["id"] : [];
    const namePair = AUDIT_NAME_PAIRS.find(([first, last]) => has.has(first) && has.has(last));
    const labelColumns = [
      ...(namePair ? [`${namePair[0]}+${namePair[1]}`] : []),
      ...AUDIT_LABEL_COLUMNS.filter((column) => has.has(column) && !namePair?.includes(column)),
    ].slice(0, 3);
    const clientColumn =
      table === "v_b_clients" ? "id" : AUDIT_CLIENT_COLUMNS.find((column) => has.has(column)) || "";
    plans.push({
      table,
      policy: AUDIT_USER_ONLY_TABLES.has(table)
        ? "user"
        : AUDIT_ALWAYS_TABLES.has(table)
          ? "all"
          : "request",
      primaryKey,
      labelColumns,
      clientColumn,
    });
  }
  return plans;
}

/** Function call of the trigger, as pg_get_triggerdef() prints it. */
export function auditTriggerCall(plan: AuditTriggerPlan): string {
  const args = [
    plan.policy,
    plan.primaryKey.join(","),
    plan.labelColumns.join(","),
    plan.clientColumn,
  ];
  return `veritas_audit_row_change(${args.map((arg) => `'${arg}'`).join(", ")})`;
}

export const AUDIT_LOG_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS v_b_audit_log (
  id BIGSERIAL PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  operation TEXT NOT NULL,
  table_name TEXT NOT NULL,
  row_id TEXT,
  row_label TEXT,
  client_id TEXT,
  changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  source TEXT NOT NULL DEFAULT 'system',
  task TEXT,
  actor_user_id TEXT,
  actor_email TEXT,
  actor_role TEXT,
  impersonator_id TEXT,
  impersonator_email TEXT,
  request_id TEXT,
  http_method TEXT,
  http_path TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS v_b_audit_log_occurred_idx ON v_b_audit_log (occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS v_b_audit_log_actor_idx
  ON v_b_audit_log (actor_user_id, occurred_at DESC) WHERE actor_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS v_b_audit_log_row_idx ON v_b_audit_log (table_name, row_id);
CREATE INDEX IF NOT EXISTS v_b_audit_log_request_idx
  ON v_b_audit_log (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS v_b_audit_log_client_idx
  ON v_b_audit_log (client_id, occurred_at DESC) WHERE client_id IS NOT NULL;
`;

/**
 * Secret columns (password hashes, encrypted values, tokens, API keys…) and, in key / value
 * stores such as v_b_settings, the value of a secret key: the log notes that they changed,
 * never what they hold. Same detection as utils/auth/settingsSecrets.js, plus column names.
 */
export const AUDIT_FUNCTIONS_SQL = String.raw`
CREATE OR REPLACE FUNCTION veritas_audit_is_secret(p_name text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $fn$
  SELECT p_name ~* '(pass|secret|token|api_?key|consumer_key|private_key|access_key|credential|webhook_url|_encrypted|(^|_)iv$|auth_tag|hash|salt|cookie|(^|_)t?otp(_|$))'
$fn$;

CREATE OR REPLACE FUNCTION veritas_audit_is_noise(p_name text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $fn$
  SELECT p_name ~* '^(updated_at|modified_at|last_modified(_at)?|last_seen(_at)?|last_activity(_at)?|last_login(_at)?|last_sync(ed)?(_at)?|synced_at|last_checked(_at)?|last_heartbeat(_at)?|heartbeat_at|search_vector|tsv|.+_tsv)$'
$fn$;

CREATE OR REPLACE FUNCTION veritas_audit_redact(p_value jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  v_result jsonb;
BEGIN
  IF p_value IS NULL THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_value) = 'object' THEN
    SELECT COALESCE(jsonb_object_agg(e.key,
             CASE
               WHEN veritas_audit_is_secret(e.key) AND jsonb_typeof(e.value) IN ('string', 'number')
                    AND e.value <> '""'::jsonb THEN '"[redacted]"'::jsonb
               ELSE veritas_audit_redact(e.value)
             END), '{}'::jsonb)
      INTO v_result
      FROM jsonb_each(p_value) e;
    RETURN v_result;
  END IF;
  IF jsonb_typeof(p_value) = 'array' THEN
    SELECT COALESCE(jsonb_agg(veritas_audit_redact(e.value) ORDER BY e.ord), '[]'::jsonb)
      INTO v_result
      FROM jsonb_array_elements(p_value) WITH ORDINALITY AS e(value, ord);
    RETURN v_result;
  END IF;
  RETURN p_value;
END
$fn$;

CREATE OR REPLACE FUNCTION veritas_audit_value(p_key text, p_value jsonb, p_row jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  v_text text;
BEGIN
  IF p_value IS NULL OR p_value = 'null'::jsonb THEN
    RETURN p_value;
  END IF;
  IF jsonb_typeof(p_value) <> 'boolean' AND (
       veritas_audit_is_secret(p_key)
       OR (p_key IN ('value', 'setting_value')
           AND veritas_audit_is_secret(COALESCE(p_row->>'key', p_row->>'setting_key', '')))
     ) THEN
    RETURN '"[redacted]"'::jsonb;
  END IF;
  IF jsonb_typeof(p_value) = 'string' THEN
    v_text := p_value #>> '{}';
    IF length(v_text) > 4000 THEN
      RETURN to_jsonb(left(v_text, 4000) || '…');
    END IF;
    RETURN p_value;
  END IF;
  IF jsonb_typeof(p_value) IN ('object', 'array') THEN
    p_value := veritas_audit_redact(p_value);
    v_text := p_value::text;
    IF length(v_text) > 20000 THEN
      RETURN to_jsonb(left(v_text, 20000) || '…');
    END IF;
  END IF;
  RETURN p_value;
END
$fn$;

-- Arguments: policy ('all', 'request' or 'user'), primary key columns, label columns, company
-- column. 'request' skips background jobs (source system) and RMM agents reporting in.
CREATE OR REPLACE FUNCTION veritas_audit_row_change() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  v_raw text := current_setting('veritas.audit', true);
  v_ctx jsonb;
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_changes jsonb;
  v_row_id text;
  v_label text;
  v_client text;
BEGIN
  IF v_raw = 'off' THEN
    RETURN NULL;
  END IF;
  IF v_raw IS NOT NULL AND v_raw <> '' THEN
    v_ctx := v_raw::jsonb;
  END IF;
  IF TG_ARGV[0] = 'user' AND COALESCE(v_ctx->>'u', '') = '' THEN
    RETURN NULL;
  END IF;
  IF TG_ARGV[0] = 'request' AND COALESCE(v_ctx->>'src', 'system') IN ('system', 'rmm_agent') THEN
    RETURN NULL;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    v_old := to_jsonb(OLD);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_new := to_jsonb(NEW);
  END IF;
  v_row := COALESCE(v_new, v_old);

  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(n.key, jsonb_build_array(
             veritas_audit_value(n.key, o.value, v_old),
             veritas_audit_value(n.key, n.value, v_new)))
      INTO v_changes
      FROM jsonb_each(v_new) n
      LEFT JOIN jsonb_each(v_old) o ON o.key = n.key
     WHERE n.value IS DISTINCT FROM o.value
       AND NOT veritas_audit_is_noise(n.key);
    -- Nothing but timestamps changed (or the same values were written again).
    IF v_changes IS NULL THEN
      RETURN NULL;
    END IF;
  ELSE
    SELECT COALESCE(jsonb_object_agg(e.key,
             CASE WHEN TG_OP = 'INSERT'
                  THEN jsonb_build_array(NULL, veritas_audit_value(e.key, e.value, v_row))
                  ELSE jsonb_build_array(veritas_audit_value(e.key, e.value, v_row), NULL)
             END), '{}'::jsonb)
      INTO v_changes
      FROM jsonb_each(v_row) e
     WHERE e.value <> 'null'::jsonb
       AND NOT veritas_audit_is_noise(e.key);
  END IF;

  IF COALESCE(TG_ARGV[1], '') <> '' THEN
    SELECT string_agg(v_row->>t.col, ':' ORDER BY t.ord)
      INTO v_row_id
      FROM unnest(string_to_array(TG_ARGV[1], ',')) WITH ORDINALITY AS t(col, ord);
  END IF;
  IF COALESCE(TG_ARGV[2], '') <> '' THEN
    -- "a+b" joins two columns (first and last name).
    SELECT l.label
      INTO v_label
      FROM unnest(string_to_array(TG_ARGV[2], ',')) WITH ORDINALITY AS t(col, ord)
     CROSS JOIN LATERAL (
       SELECT btrim(concat_ws(' ', v_row->>split_part(t.col, '+', 1),
                                   v_row->>NULLIF(split_part(t.col, '+', 2), ''))) AS label
     ) l
     WHERE l.label <> ''
     ORDER BY t.ord
     LIMIT 1;
  END IF;
  IF COALESCE(TG_ARGV[3], '') <> '' THEN
    v_client := v_row->>TG_ARGV[3];
  END IF;

  INSERT INTO v_b_audit_log (
    operation, table_name, row_id, row_label, client_id, changes, source, task,
    actor_user_id, actor_email, actor_role, impersonator_id, impersonator_email,
    request_id, http_method, http_path, ip
  ) VALUES (
    TG_OP, TG_TABLE_NAME, left(v_row_id, 200), left(v_label, 300), left(v_client, 64), v_changes,
    COALESCE(v_ctx->>'src', 'system'), v_ctx->>'task',
    v_ctx->>'u', v_ctx->>'e', v_ctx->>'r', v_ctx->>'imp', v_ctx->>'impe',
    v_ctx->>'rid', v_ctx->>'m', v_ctx->>'p', v_ctx->>'ip'
  );
  RETURN NULL;
END
$fn$;
`;

interface Queryable {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
}

async function readTables(db: Queryable) {
  const { rows: columnRows } = await db.query(
    `SELECT c.relname AS table_name, array_agg(a.attname::text ORDER BY a.attnum) AS columns
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE n.nspname = current_schema()
        AND c.relkind IN ('r', 'p')
        AND NOT c.relispartition
        AND c.relname LIKE 'v\\_b\\_%'
      GROUP BY c.relname`,
  );
  const { rows: keyRows } = await db.query(
    `SELECT c.relname AS table_name,
            array_agg(a.attname::text ORDER BY array_position(i.indkey::int2[], a.attnum)) AS columns
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
      WHERE i.indisprimary AND n.nspname = current_schema()
      GROUP BY c.relname`,
  );
  const { rows: triggerRows } = await db.query(
    `SELECT c.relname AS table_name, pg_get_triggerdef(t.oid) AS definition
       FROM pg_trigger t
       JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE t.tgname = $1 AND NOT t.tgisinternal AND n.nspname = current_schema()`,
    [AUDIT_TRIGGER_NAME],
  );
  const toMap = (rows: Record<string, unknown>[]) =>
    new Map(rows.map((row) => [String(row.table_name), (row.columns as string[]) || []]));
  return {
    columns: toMap(columnRows),
    primaryKeys: toMap(keyRows),
    triggers: new Map(triggerRows.map((row) => [String(row.table_name), String(row.definition)])),
  };
}

/**
 * Puts the audit trigger on every traced table (and updates its arguments when the table
 * changed), removes it from tables no longer traced. Returns how many tables were touched.
 */
export async function syncAuditTriggers(db: Queryable = pool): Promise<number> {
  const { columns, primaryKeys, triggers } = await readTables(db);
  const plans = planAuditTriggers(columns, primaryKeys);
  let touched = 0;
  for (const plan of plans) {
    const call = auditTriggerCall(plan);
    if (triggers.get(plan.table)?.includes(call)) continue;
    await db.query(
      `CREATE OR REPLACE TRIGGER ${AUDIT_TRIGGER_NAME}
         AFTER INSERT OR UPDATE OR DELETE ON "${plan.table}"
         FOR EACH ROW EXECUTE FUNCTION ${call}`,
    );
    touched += 1;
  }
  const planned = new Set(plans.map((plan) => plan.table));
  for (const table of triggers.keys()) {
    if (planned.has(table) || !SAFE_IDENTIFIER.test(table)) continue;
    await db.query(`DROP TRIGGER IF EXISTS ${AUDIT_TRIGGER_NAME} ON "${table}"`);
    touched += 1;
  }
  return touched;
}

export async function ensureAuditLogSchema(): Promise<void> {
  await pool.query(AUDIT_LOG_TABLE_SQL);
  await pool.query(AUDIT_FUNCTIONS_SQL);
  const touched = await syncAuditTriggers();
  if (touched) console.log(`[audit-log] Trigger set on ${touched} table(s).`);
}
