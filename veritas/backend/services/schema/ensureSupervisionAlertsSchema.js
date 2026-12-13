import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../../database/db.js";
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { adaptMigrationSql } from "../../utils/schema/migrationSql.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..", "..");
const MIGRATION_FILE = "schema/patches/20260801_supervision_alerts.sql";
const TRASH_MIGRATION_FILE = "schema/patches/20261001_supervision_alerts_trash.sql";
const MERGE_MIGRATION_FILE = "schema/patches/20261123_supervision_alerts_merge.sql";
const INTERVENTIONS_MIGRATION_FILE = "schema/patches/20261212_supervision_interventions.sql";
const HISTORY_INDEXES_MIGRATION_FILE =
  "schema/patches/20261213_supervision_alerts_history_indexes.sql";
let ensured = false;

async function tableExists(client, tableName) {
  const result = await client.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [tableName],
  );
  return result.rows.length > 0;
}

async function runPatch(client, relativePath) {
  const filePath = path.join(root, relativePath);
  if (!fs.existsSync(filePath)) {
    console.warn("[supervision-alerts] Migration file not found:", relativePath);
    return;
  }
  const userResult = await client.query("SELECT current_user");
  const dbUser = userResult.rows[0]?.current_user || "postgres";
  await client.query(adaptMigrationSql(fs.readFileSync(filePath, "utf8"), dbUser));
}

/**
 * Reprise de l'existant (une seule fois, idempotent) : chaque alerte « prise » ou « liée à un
 * ticket » devient une intervention ; le ticket lié devient une suite « ticket client ».
 */
async function migrateHandledAlertsToInterventions(client) {
  const pending = await client.query(
    `SELECT id, client_id, equipment_id, title, label, status, acked_at, acked_by,
            linked_ticket_id, meta
       FROM v_b_supervision_alerts
      WHERE status IN ('acked', 'linked')
        AND intervention_id IS NULL
        AND deleted_at IS NULL`,
  );
  for (const row of pending.rows) {
    await client.query("BEGIN");
    try {
      const created = await client.query(
        `INSERT INTO v_b_supervision_interventions
           (client_id, equipment_id, title, status, assignee_user_id, created_by, created_at, updated_at, meta)
         VALUES ($1, $2, $3, 'open', $4, $4, COALESCE($5, NOW()), NOW(), '{"migrated":true}'::jsonb)
         RETURNING id`,
        [
          row.client_id,
          row.equipment_id,
          String(row.title || row.label || "Intervention").slice(0, 255),
          row.acked_by,
          row.acked_at,
        ],
      );
      const interventionId = created.rows[0].id;
      await client.query(
        `UPDATE v_b_supervision_alerts
            SET intervention_id = $2, status = 'acked', updated_at = NOW()
          WHERE id = $1`,
        [row.id, interventionId],
      );
      await client.query(
        `INSERT INTO v_b_supervision_intervention_entries (intervention_id, kind, body, author_user_id)
         VALUES ($1, 'system', 'Prise en charge reprise de l''ancien centre de supervision.', $2)`,
        [interventionId, row.acked_by],
      );
      if (row.linked_ticket_id) {
        const meta = row.meta && typeof row.meta === "object" ? row.meta : {};
        await client.query(
          `INSERT INTO v_b_supervision_followups
             (intervention_id, alert_id, client_id, equipment_id, kind, title, status,
              linked_ticket_id, linked_ticket_number, created_by)
           VALUES ($1, $2, $3, $4, 'client_ticket', $5, 'open', $6, $7, $8)`,
          [
            interventionId,
            row.id,
            row.client_id,
            row.equipment_id,
            String(row.title || "Ticket").slice(0, 255),
            String(row.linked_ticket_id),
            meta.linkedTicketNumber != null ? String(meta.linkedTicketNumber) : null,
            row.acked_by,
          ],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
}

export async function ensureSupervisionAlertsSchema() {
  if (ensured) return;
  if (!(await canRunAutoSchemaMigrations())) return;
  const client = await pool.connect();
  try {
    const exists = await tableExists(client, "v_b_supervision_alerts");
    if (!exists) {
      await runPatch(client, MIGRATION_FILE);
    }
    if (await tableExists(client, "v_b_supervision_alerts")) {
      await runPatch(client, TRASH_MIGRATION_FILE);
      await runPatch(client, MERGE_MIGRATION_FILE);
      await runPatch(client, INTERVENTIONS_MIGRATION_FILE);
      await runPatch(client, HISTORY_INDEXES_MIGRATION_FILE);
      await migrateHandledAlertsToInterventions(client);
    }
    ensured = true;
  } catch (err) {
    console.error("[supervision-alerts] Migration failed:", err.message);
  } finally {
    client.release();
  }
}
