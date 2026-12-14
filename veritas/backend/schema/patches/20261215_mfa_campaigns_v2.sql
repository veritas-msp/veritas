-- Campagnes MFA v2 : cadrage (config), bilan (closing), jalons de cycle de vie,
-- série temporelle de progression côté serveur et journal d'événements.

ALTER TABLE v_b_clients_c_campaign
  ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS closing JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS launched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_capture_at TIMESTAMPTZ;

-- Les durées d'étape sont calculées en heures décimales (créneaux de 30 min).
ALTER TABLE v_b_clients_c_campaign_steps
  ALTER COLUMN duration_hours TYPE NUMERIC(8, 2) USING duration_hours::numeric;

ALTER TABLE v_b_clients_c_campaign_steps
  ADD COLUMN IF NOT EXISTS kind VARCHAR(30),
  ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE INDEX IF NOT EXISTS idx_campaign_snapshot_campaign_type
  ON v_b_clients_c_campaign_snapshot (campaign_id, snapshot_type);

CREATE TABLE IF NOT EXISTS v_b_clients_c_campaign_points (
  id BIGSERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source VARCHAR(20) NOT NULL DEFAULT 'manual',
  population INTEGER NOT NULL DEFAULT 0,
  covered INTEGER NOT NULL DEFAULT 0,
  admins INTEGER NOT NULL DEFAULT 0,
  admins_covered INTEGER NOT NULL DEFAULT 0,
  phishing_resistant INTEGER NOT NULL DEFAULT 0,
  excluded INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_campaign_points_campaign_time
  ON v_b_clients_c_campaign_points (campaign_id, captured_at);

CREATE TABLE IF NOT EXISTS v_b_clients_c_campaign_events (
  id BIGSERIAL PRIMARY KEY,
  campaign_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  type VARCHAR(40) NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_campaign_events_campaign_time
  ON v_b_clients_c_campaign_events (campaign_id, created_at DESC);
