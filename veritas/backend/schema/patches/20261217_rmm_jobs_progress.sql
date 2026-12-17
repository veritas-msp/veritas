-- RMM : progression d'une action longue (installation / désinstallation d'un logiciel)
-- envoyée par l'agent 1.3.0+ pendant l'exécution : { phase, percent, detail, at }.
-- Applied automatically at startup by services/ensureRmmJobsSchema.js.

ALTER TABLE v_b_rmm_jobs ADD COLUMN IF NOT EXISTS progress JSONB;
