import { pool } from "../../database/db.js";
import { hasCoreSchema } from "../../utils/platform/setupState.js";

let ensured = false;

// Mirrors schema/patches/20261204_report_templates.sql (idempotent).
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS v_b_report_templates (
    id TEXT PRIMARY KEY,
    label VARCHAR(160) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon VARCHAR(64) NOT NULL DEFAULT 'mdi:file-document-edit-outline',
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INT NOT NULL DEFAULT 0,
    sections JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_report_templates_order
    ON v_b_report_templates (display_order, label)`,
];

/** Custom report templates (Administration > Reports > Templates). */
export async function ensureReportTemplatesSchema() {
  if (ensured) return true;
  if (!(await hasCoreSchema())) return false;
  const client = await pool.connect();
  try {
    for (const statement of STATEMENTS) {
      await client.query(statement);
    }
    try {
      await client.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_report_templates TO veritas_user;
          END IF;
        END $$;
      `);
    } catch (err) {
      console.warn("[report-templates] Grant skipped:", err.message);
    }
    ensured = true;
    return true;
  } catch (err) {
    console.error("[report-templates] Automatic migration failed:", err.message);
    return false;
  } finally {
    client.release();
  }
}
