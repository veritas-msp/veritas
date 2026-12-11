-- Hyper-V hosts (read by an RMM agent), AWS accounts and Azure subscriptions connected to
-- Veritas, with their last inventory. The secret (AWS secret key, Azure client secret) is
-- encrypted at rest; Hyper-V has none.
CREATE TABLE IF NOT EXISTS v_b_virt_connections (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  secret_encrypted TEXT,
  secret_iv TEXT,
  secret_auth_tag TEXT,
  client_id INTEGER,
  import_servers BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  backup_max_age_hours INTEGER NOT NULL DEFAULT 48,
  storage_warn_percent INTEGER NOT NULL DEFAULT 85,
  storage_crit_percent INTEGER NOT NULL DEFAULT 95,
  checkpoint_max_age_days INTEGER NOT NULL DEFAULT 7,
  pending_job_id TEXT,
  inventory JSONB,
  last_sync_at TIMESTAMPTZ,
  last_sync_status TEXT,
  last_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT v_b_virt_connections_provider_check CHECK (provider IN ('hyperv', 'aws', 'azure'))
);

CREATE INDEX IF NOT EXISTS idx_v_b_virt_connections_client_id
  ON v_b_virt_connections (client_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_virt_connections TO veritas_user;
GRANT USAGE, SELECT ON SEQUENCE v_b_virt_connections_id_seq TO veritas_user;
