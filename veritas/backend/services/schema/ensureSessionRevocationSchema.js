import { pool } from "../../database/db.js";
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";

/**
 * v_b_users.sessions_valid_after: sessions opened before this instant can no longer be
 * refreshed. A trigger sets it whenever the password hash changes, so every password
 * change or reset (self-service, admin, portal, reset link) ends the other sessions.
 */
const STATEMENTS = [
  `ALTER TABLE v_b_users ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ`,
  `CREATE OR REPLACE FUNCTION v_b_users_revoke_sessions_on_password() RETURNS trigger AS $$
   BEGIN
     IF NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN
       NEW.sessions_valid_after := NOW();
     END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS trg_v_b_users_revoke_sessions ON v_b_users`,
  `CREATE TRIGGER trg_v_b_users_revoke_sessions
     BEFORE UPDATE OF password_hash ON v_b_users
     FOR EACH ROW EXECUTE FUNCTION v_b_users_revoke_sessions_on_password()`,
];

let ensured = false;

export async function ensureSessionRevocationSchema() {
  if (ensured) return;
  if (!(await canRunAutoSchemaMigrations())) return;
  const client = await pool.connect();
  try {
    const { rows } = await client.query(`SELECT to_regclass('public.v_b_users') AS reg`);
    if (!rows[0]?.reg) return;
    await client.query("BEGIN");
    for (const sql of STATEMENTS) await client.query(sql);
    await client.query("COMMIT");
    ensured = true;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[auth] Session revocation schema failed:", err.message);
  } finally {
    client.release();
  }
}
