-- RMM : actions à distance (file de tâches) et bibliothèque de scripts
-- Applied automatically at startup by services/ensureRmmJobsSchema.js.

CREATE TABLE IF NOT EXISTS v_b_rmm_jobs (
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
  );

CREATE INDEX IF NOT EXISTS idx_v_b_rmm_jobs_agent_created ON v_b_rmm_jobs (agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_v_b_rmm_jobs_queued ON v_b_rmm_jobs (agent_id) WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS v_b_rmm_scripts (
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
  );

