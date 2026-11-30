-- RMM : agents multi-plateformes (Windows, Linux, macOS)
-- Applied automatically at startup by services/ensureRmmAgentPlatformSchema.js.

ALTER TABLE v_b_rmm_agents
  ADD COLUMN IF NOT EXISTS platform VARCHAR(16) NOT NULL DEFAULT 'windows';

ALTER TABLE v_b_rmm_agents
  ADD COLUMN IF NOT EXISTS os_arch VARCHAR(16);

CREATE INDEX IF NOT EXISTS idx_v_b_rmm_agents_platform
  ON v_b_rmm_agents (platform)
  WHERE status = 'active';
