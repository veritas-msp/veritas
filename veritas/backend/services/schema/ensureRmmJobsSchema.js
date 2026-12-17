import { pool } from "../../database/db.js";
import { hasCoreSchema } from "../../utils/platform/setupState.js";
import { seedRmmScriptPresetsOnce } from "../../utils/rmm/rmmScriptPresets.js";

let ensured = false;

// Mirrors schema/patches/20261201_rmm_jobs.sql (idempotent).
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS v_b_rmm_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id UUID NOT NULL REFERENCES v_b_rmm_agents(id) ON DELETE CASCADE,
    client_id INTEGER,
    kind VARCHAR(40) NOT NULL,
    label TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(16) NOT NULL DEFAULT 'queued',
    timeout_seconds INTEGER NOT NULL DEFAULT 300,
    created_by TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 day',
    sent_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    exit_code INTEGER,
    output TEXT,
    error TEXT,
    result JSONB,
    CONSTRAINT v_b_rmm_jobs_status_check
      CHECK (status IN ('queued', 'sent', 'succeeded', 'failed', 'cancelled', 'expired', 'lost'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_rmm_jobs_agent_created ON v_b_rmm_jobs (agent_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_rmm_jobs_queued ON v_b_rmm_jobs (agent_id) WHERE status = 'queued'`,
  `CREATE TABLE IF NOT EXISTS v_b_rmm_scripts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    shell VARCHAR(16) NOT NULL,
    platform VARCHAR(16) NOT NULL DEFAULT 'any',
    body TEXT NOT NULL,
    timeout_seconds INTEGER NOT NULL DEFAULT 300,
    created_by TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

async function grantToAppRole(client) {
  await client.query(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_rmm_jobs TO veritas_user;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_rmm_scripts TO veritas_user;
      END IF;
    END $$;
  `);
}

/** Remote actions queue (scripts, services, updates…) and the shared script library. */
export async function ensureRmmJobsSchema() {
  if (ensured) return true;
  if (!(await hasCoreSchema())) return false;
  const client = await pool.connect();
  try {
    const { rows } = await client.query(`SELECT to_regclass('public.v_b_rmm_agents') AS reg`);
    if (!rows[0]?.reg) return false;
    for (const statement of STATEMENTS) {
      await client.query(statement);
    }
    // Step reported by the agent while a job runs (schema/patches/20261217_rmm_jobs_progress.sql).
    // Optional: without it (table owned by another role) jobs still run, without a progress bar.
    try {
      await client.query(`ALTER TABLE v_b_rmm_jobs ADD COLUMN IF NOT EXISTS progress JSONB`);
    } catch (err) {
      console.warn("[rmm-jobs] Progress column skipped:", err.message);
    }
    try {
      await grantToAppRole(client);
    } catch (err) {
      console.warn("[rmm-jobs] Grant skipped:", err.message);
    }
    try {
      const added = await seedRmmScriptPresetsOnce(client);
      if (added) console.log(`[rmm-jobs] ${added} ready-made scripts added to the library`);
    } catch (err) {
      console.warn("[rmm-jobs] Ready-made scripts skipped:", err.message);
    }
    ensured = true;
    return true;
  } catch (err) {
    console.error("[rmm-jobs] Automatic migration failed:", err.message);
    return false;
  } finally {
    client.release();
  }
}
