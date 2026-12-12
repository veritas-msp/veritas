-- Centre de supervision : alerte (pilotée par l'outil) → intervention (pilotée par l'humain)
-- → suites (tâche, demande de devis, ticket client, surveillance).

-- Période d'observation : l'outil ne signale plus le problème, on attend avant de résoudre.
ALTER TABLE v_b_supervision_alerts
  ADD COLUMN IF NOT EXISTS recovering_since TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS intervention_id UUID NULL,
  ADD COLUMN IF NOT EXISTS occurrences INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS v_b_supervision_interventions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq BIGSERIAL,
  client_id BIGINT,
  equipment_id VARCHAR(128),
  title VARCHAR(255),
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  assignee_user_id UUID,
  created_by UUID,
  waiting_reason TEXT,
  close_reason VARCHAR(32),
  closed_at TIMESTAMPTZ,
  closed_by UUID,
  reopened_count INTEGER NOT NULL DEFAULT 0,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supervision_interventions_status
  ON v_b_supervision_interventions (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_supervision_interventions_equipment
  ON v_b_supervision_interventions (equipment_id, status);
CREATE INDEX IF NOT EXISTS idx_supervision_alerts_intervention
  ON v_b_supervision_alerts (intervention_id)
  WHERE intervention_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS v_b_supervision_intervention_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intervention_id UUID NOT NULL REFERENCES v_b_supervision_interventions(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL DEFAULT 'note',
  body TEXT,
  minutes INTEGER,
  author_user_id UUID,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supervision_intervention_entries_intervention
  ON v_b_supervision_intervention_entries (intervention_id, created_at);

CREATE TABLE IF NOT EXISTS v_b_supervision_followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intervention_id UUID REFERENCES v_b_supervision_interventions(id) ON DELETE SET NULL,
  alert_id UUID REFERENCES v_b_supervision_alerts(id) ON DELETE SET NULL,
  client_id BIGINT,
  equipment_id VARCHAR(128),
  kind VARCHAR(24) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'open',
  assignee_user_id UUID,
  due_at TIMESTAMPTZ,
  linked_ticket_id VARCHAR(64),
  linked_ticket_number VARCHAR(64),
  created_by UUID,
  closed_at TIMESTAMPTZ,
  closed_by UUID,
  close_note TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supervision_followups_status
  ON v_b_supervision_followups (status, due_at);
CREATE INDEX IF NOT EXISTS idx_supervision_followups_intervention
  ON v_b_supervision_followups (intervention_id);

COMMENT ON COLUMN v_b_supervision_alerts.recovering_since IS 'Depuis quand l''outil ne signale plus le problème (période d''observation avant résolution)';
COMMENT ON COLUMN v_b_supervision_alerts.intervention_id IS 'Intervention en cours sur cette alerte';
COMMENT ON COLUMN v_b_supervision_alerts.occurrences IS 'Nombre de fois où l''alerte est apparue';
