-- Période de priorité d'un client (ex. vendanges) : ses alertes passent devant et l'équipe
-- est prévenue, avec une consigne à suivre.

ALTER TABLE v_b_clients
  ADD COLUMN IF NOT EXISTS priority_starts_on DATE,
  ADD COLUMN IF NOT EXISTS priority_ends_on DATE,
  ADD COLUMN IF NOT EXISTS priority_reason VARCHAR(120),
  ADD COLUMN IF NOT EXISTS priority_instructions TEXT,
  ADD COLUMN IF NOT EXISTS priority_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS priority_updated_by UUID;

CREATE INDEX IF NOT EXISTS idx_v_b_clients_priority_period
  ON v_b_clients (priority_starts_on, priority_ends_on)
  WHERE priority_ends_on IS NOT NULL;
