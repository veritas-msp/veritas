-- Proxmox VE clusters connected to Veritas (API token, read only) and their last inventory.
CREATE TABLE IF NOT EXISTS v_b_proxmox_clusters (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  api_url TEXT NOT NULL,
  token_id TEXT NOT NULL,
  token_secret_encrypted TEXT,
  token_secret_iv TEXT,
  token_secret_auth_tag TEXT,
  verify_tls BOOLEAN NOT NULL DEFAULT FALSE,
  client_id INTEGER,
  import_servers BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  backup_max_age_hours INTEGER NOT NULL DEFAULT 48,
  storage_warn_percent INTEGER NOT NULL DEFAULT 85,
  storage_crit_percent INTEGER NOT NULL DEFAULT 95,
  inventory JSONB,
  last_sync_at TIMESTAMPTZ,
  last_sync_status TEXT,
  last_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_v_b_proxmox_clusters_client_id
  ON v_b_proxmox_clusters (client_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_proxmox_clusters TO veritas_user;
GRANT USAGE, SELECT ON SEQUENCE v_b_proxmox_clusters_id_seq TO veritas_user;
