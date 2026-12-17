import { pool } from "../../database/db.js";
import { hasCoreSchema } from "../../utils/platform/setupState.js";
import { runWithoutAudit } from "../../utils/platform/auditContext.ts";

let ensured = false;

// Mirrors schema/patches/20261217_patch_management.sql (idempotent).
const STATEMENTS = [
  // Windows vulnerabilities fixed by a cumulative update (Microsoft monthly documents + CISA KEV).
  `CREATE TABLE IF NOT EXISTS v_b_cve_catalog (
    cve_id VARCHAR(32) PRIMARY KEY,
    title TEXT,
    impact TEXT,
    severity VARCHAR(16),
    cvss NUMERIC(3,1),
    exploited BOOLEAN NOT NULL DEFAULT FALSE,
    publicly_disclosed BOOLEAN NOT NULL DEFAULT FALSE,
    released_at TIMESTAMPTZ,
    source_doc VARCHAR(32) NOT NULL,
    kev BOOLEAN NOT NULL DEFAULT FALSE,
    kev_added DATE,
    kev_due DATE,
    kev_ransomware BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_cve_catalog_doc ON v_b_cve_catalog (source_doc)`,
  // First revision of each Windows build that fixes the CVE, per edition (client / server).
  `CREATE TABLE IF NOT EXISTS v_b_cve_windows_fixes (
    cve_id VARCHAR(32) NOT NULL REFERENCES v_b_cve_catalog(cve_id) ON DELETE CASCADE,
    os_build INTEGER NOT NULL,
    edition VARCHAR(8) NOT NULL,
    fixed_ubr INTEGER NOT NULL,
    kb VARCHAR(16),
    kbs TEXT[] NOT NULL DEFAULT '{}',
    products TEXT[] NOT NULL DEFAULT '{}',
    released_at TIMESTAMPTZ,
    PRIMARY KEY (cve_id, os_build, edition)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_cve_windows_fixes_build ON v_b_cve_windows_fixes (os_build, edition, fixed_ubr)`,
  `CREATE TABLE IF NOT EXISTS v_b_cve_feed_state (
    source VARCHAR(48) PRIMARY KEY,
    title TEXT,
    revision TEXT,
    released_at TIMESTAMPTZ,
    fetched_at TIMESTAMPTZ,
    checked_at TIMESTAMPTZ,
    item_count INTEGER,
    error TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS v_b_patch_deployments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'scheduled',
    content JSONB NOT NULL DEFAULT '{}'::jsonb,
    reboot VARCHAR(16) NOT NULL DEFAULT 'never',
    reboot_time VARCHAR(5),
    time_zone VARCHAR(64),
    start_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    waves JSONB NOT NULL DEFAULT '[]'::jsonb,
    halt_on_failure BOOLEAN NOT NULL DEFAULT TRUE,
    job_expiry_hours INTEGER NOT NULL DEFAULT 24,
    current_wave INTEGER NOT NULL DEFAULT 1,
    wave_started_at TIMESTAMPTZ,
    paused_reason TEXT,
    created_by TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    cancelled_by_name TEXT,
    CONSTRAINT v_b_patch_deployments_status_check
      CHECK (status IN ('scheduled', 'running', 'paused', 'completed', 'cancelled'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_patch_deployments_active ON v_b_patch_deployments (status) WHERE status IN ('scheduled', 'running')`,
  `CREATE TABLE IF NOT EXISTS v_b_patch_deployment_targets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deployment_id UUID NOT NULL REFERENCES v_b_patch_deployments(id) ON DELETE CASCADE,
    wave INTEGER NOT NULL DEFAULT 1,
    client_id INTEGER,
    equipment_family VARCHAR(16) NOT NULL,
    equipment_id UUID NOT NULL,
    equipment_name TEXT,
    agent_id UUID,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    job_id UUID,
    installed INTEGER,
    failed_count INTEGER,
    reboot_required BOOLEAN NOT NULL DEFAULT FALSE,
    reboot_due_at TIMESTAMPTZ,
    reboot_job_id UUID,
    detail TEXT,
    queued_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT v_b_patch_deployment_targets_status_check
      CHECK (status IN ('pending', 'queued', 'running', 'succeeded', 'partial', 'failed', 'offline', 'skipped', 'cancelled', 'not_needed'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_patch_targets_deployment ON v_b_patch_deployment_targets (deployment_id, wave)`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_patch_targets_equipment ON v_b_patch_deployment_targets (equipment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_patch_targets_job ON v_b_patch_deployment_targets (job_id) WHERE job_id IS NOT NULL`,
];

const TABLES = [
  "v_b_cve_catalog",
  "v_b_cve_windows_fixes",
  "v_b_cve_feed_state",
  "v_b_patch_deployments",
  "v_b_patch_deployment_targets",
];

async function grantToAppRole(client) {
  await client.query(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
        ${TABLES.map((t) => `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${t} TO veritas_user;`).join("\n        ")}
      END IF;
    END $$;
  `);
}

/** Cybersécurité › Correctifs: Windows CVE catalog and update deployments. */
export async function ensurePatchManagementSchema() {
  if (ensured) return true;
  if (!(await hasCoreSchema())) return false;
  return runWithoutAudit(async () => {
    const client = await pool.connect();
    try {
      for (const statement of STATEMENTS) {
        await client.query(statement);
      }
      try {
        await grantToAppRole(client);
      } catch (err) {
        console.warn("[patches] Grant skipped:", err.message);
      }
      ensured = true;
      return true;
    } catch (err) {
      console.error("[patches] Automatic migration failed:", err.message);
      return false;
    } finally {
      client.release();
    }
  });
}
