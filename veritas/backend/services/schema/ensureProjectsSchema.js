import { pool } from "../../database/db.js";
import { hasCoreSchema } from "../../utils/platform/setupState.js";
import { ensureClientFileFoldersSchema } from "./ensureClientFileFoldersSchema.js";

let ensured = false;

// Mirrors schema/patches/20261214_projects.sql, 20261217_project_logged_communications.sql and
// 20261221_project_feed_and_labels.sql (idempotent).
const STATEMENTS = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
  `CREATE TABLE IF NOT EXISTS v_b_clients_c_project (
    id SERIAL PRIMARY KEY,
    client_id BIGINT NOT NULL REFERENCES v_b_clients(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(30) NOT NULL DEFAULT 'en_preparation',
    start_date DATE,
    end_date DATE,
    global_progress INTEGER NOT NULL DEFAULT 0,
    referent_id UUID,
    budget_hours NUMERIC(10, 2),
    budget_amount NUMERIC(12, 2),
    management JSONB NOT NULL DEFAULT '{}'::jsonb,
    visible_to_client BOOLEAN NOT NULL DEFAULT TRUE,
    vault_folder_id UUID REFERENCES v_b_client_file_folders(id) ON DELETE SET NULL,
    created_by UUID,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT v_b_clients_c_project_name_chk CHECK (char_length(trim(name)) > 0)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_clients_c_project_client
    ON v_b_clients_c_project (client_id, status)`,
  `CREATE TABLE IF NOT EXISTS v_b_clients_c_project_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id INTEGER NOT NULL REFERENCES v_b_clients_c_project(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    assigned_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    start_at TIMESTAMPTZ,
    end_at TIMESTAMPTZ,
    duration_hours NUMERIC(8, 2),
    completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at TIMESTAMPTZ,
    order_index INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_clients_c_project_steps_project
    ON v_b_clients_c_project_steps (project_id, order_index)`,
  `CREATE TABLE IF NOT EXISTS v_b_clients_c_project_tickets (
    project_id INTEGER NOT NULL REFERENCES v_b_clients_c_project(id) ON DELETE CASCADE,
    ticket_id UUID NOT NULL REFERENCES v_b_tickets(id) ON DELETE CASCADE,
    role VARCHAR(10) NOT NULL DEFAULT 'linked',
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, ticket_id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_v_b_clients_c_project_tickets_ticket
    ON v_b_clients_c_project_tickets (ticket_id)`,
  `CREATE TABLE IF NOT EXISTS v_b_clients_c_project_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id INTEGER NOT NULL REFERENCES v_b_clients_c_project(id) ON DELETE CASCADE,
    step_id UUID,
    to_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
    cc_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
    subject TEXT NOT NULL DEFAULT '',
    body_html TEXT NOT NULL DEFAULT '',
    status VARCHAR(10) NOT NULL DEFAULT 'sent',
    error TEXT,
    sent_by UUID,
    sent_by_name TEXT,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_clients_c_project_messages_project
    ON v_b_clients_c_project_messages (project_id, sent_at DESC)`,
  `ALTER TABLE v_b_clients_c_project_messages
    ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'email',
    ADD COLUMN IF NOT EXISTS channel VARCHAR(20),
    ADD COLUMN IF NOT EXISTS direction VARCHAR(10),
    ADD COLUMN IF NOT EXISTS participants TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  // 20261221 : icône, couleur et catégorie libre pour distinguer et regrouper les projets.
  `ALTER TABLE v_b_clients_c_project
    ADD COLUMN IF NOT EXISTS icon VARCHAR(60),
    ADD COLUMN IF NOT EXISTS color VARCHAR(20),
    ADD COLUMN IF NOT EXISTS category VARCHAR(80)`,
  `CREATE INDEX IF NOT EXISTS idx_v_b_clients_c_project_category
    ON v_b_clients_c_project (lower(category))
    WHERE category IS NOT NULL`,
  // 20261221 : le bloc-notes « Notes internes » devient la première information du fil du projet.
  `WITH legacy AS (
    SELECT id, management->>'notes' AS notes, COALESCE(updated_at, created_at, NOW()) AS noted_at
      FROM v_b_clients_c_project
     WHERE btrim(COALESCE(management->>'notes', ''), E' \\t\\r\\n') <> ''
       FOR UPDATE
  ), cleared AS (
    UPDATE v_b_clients_c_project p
       SET management = p.management - 'notes'
      FROM legacy
     WHERE p.id = legacy.id
    RETURNING p.id
  )
  INSERT INTO v_b_clients_c_project_messages
    (project_id, kind, channel, subject, body_html, status, sent_at)
  SELECT legacy.id, 'note', 'notepad', '',
         replace(replace(replace(replace(replace(replace(replace(
           btrim(legacy.notes, E' \\t\\r\\n'), E'\\r\\n', E'\\n'),
           '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
           '"', '&quot;'), '''', '&#39;'), E'\\n', '<br>'),
         'note', legacy.noted_at
    FROM legacy JOIN cleared ON cleared.id = legacy.id`,
];

const PROJECT_TABLES = [
  "v_b_clients_c_project",
  "v_b_clients_c_project_steps",
  "v_b_clients_c_project_tickets",
  "v_b_clients_c_project_messages",
];

async function tableExists(client, table) {
  const { rows } = await client.query(`SELECT to_regclass($1) AS reg`, [`public.${table}`]);
  return Boolean(rows[0]?.reg);
}

/** Client projects (Projets page, client detail tab, portal). */
export async function ensureProjectsSchema() {
  if (ensured) return true;
  if (!(await hasCoreSchema())) return false;
  await ensureClientFileFoldersSchema();
  const client = await pool.connect();
  try {
    for (const dependency of ["v_b_clients", "v_b_tickets", "v_b_client_file_folders"]) {
      if (!(await tableExists(client, dependency))) return false;
    }
    for (const statement of STATEMENTS) {
      await client.query(statement);
    }
    try {
      await client.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
            GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${PROJECT_TABLES.join(", ")} TO veritas_user;
            GRANT USAGE, SELECT ON SEQUENCE v_b_clients_c_project_id_seq TO veritas_user;
          END IF;
        END $$;
      `);
    } catch (err) {
      console.warn("[projects] Grant skipped:", err.message);
    }
    ensured = true;
    return true;
  } catch (err) {
    console.error("[projects] Automatic migration failed:", err.message);
    return false;
  } finally {
    client.release();
  }
}

export async function hasProjectsSchema() {
  try {
    const { rows } = await pool.query(`SELECT to_regclass('public.v_b_clients_c_project') AS reg`);
    return Boolean(rows[0]?.reg);
  } catch {
    return false;
  }
}
