import { pool } from "../../database/db.js";
import { hasCoreSchema } from "../../utils/platform/setupState.js";

let ensured = false;

// Mirrors schema/patches/20260706_rmm_serveurs_agents.sql (never wired into the startup
// migrations: server enrollment failed with "column agent_id does not exist") and
// 20261130_rmm_agents_platform.sql. Idempotent.
const STATEMENTS = [
  `ALTER TABLE v_b_clients_m_servers
     ADD COLUMN IF NOT EXISTS agent_id UUID REFERENCES v_b_rmm_agents(id) ON DELETE SET NULL`,
  `ALTER TABLE v_b_rmm_agents ADD COLUMN IF NOT EXISTS serveur_id UUID`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_clients_m_servers_agent_id
     ON v_b_clients_m_servers (agent_id)
     WHERE agent_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_rmm_agents_serveur_id
     ON v_b_rmm_agents (serveur_id)
     WHERE serveur_id IS NOT NULL`,
  `ALTER TABLE v_b_rmm_agents ADD COLUMN IF NOT EXISTS platform VARCHAR(16) NOT NULL DEFAULT 'windows'`,
  `ALTER TABLE v_b_rmm_agents ADD COLUMN IF NOT EXISTS os_arch VARCHAR(16)`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_rmm_agents_platform
     ON v_b_rmm_agents (platform)
     WHERE status = 'active'`,
];

/** RMM agents on servers + platform / arch columns (Linux and macOS agents). */
export async function ensureRmmAgentPlatformSchema() {
  if (ensured) return true;
  if (!(await hasCoreSchema())) return false;
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      `SELECT to_regclass('public.v_b_rmm_agents') AS agents, to_regclass('public.v_b_clients_m_servers') AS servers`,
    );
    if (!rows[0]?.agents || !rows[0]?.servers) return false;
    for (const statement of STATEMENTS) {
      await client.query(statement);
    }
    ensured = true;
    return true;
  } catch (err) {
    console.error("[rmm] Platform schema migration failed:", err.message);
    return false;
  } finally {
    client.release();
  }
}
