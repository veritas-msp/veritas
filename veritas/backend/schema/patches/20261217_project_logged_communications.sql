-- Projets : échanges consignés à la main (appel, réunion, e-mail hors Veritas…) dans
-- l'historique de la communication. kind = 'email' (envoyé depuis Veritas) ou 'logged'.
BEGIN;

ALTER TABLE v_b_clients_c_project_messages
  ADD COLUMN IF NOT EXISTS kind VARCHAR(10) NOT NULL DEFAULT 'email',
  ADD COLUMN IF NOT EXISTS channel VARCHAR(20),
  ADD COLUMN IF NOT EXISTS direction VARCHAR(10),
  ADD COLUMN IF NOT EXISTS participants TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

COMMENT ON COLUMN v_b_clients_c_project_messages.kind IS
  'email = envoyé depuis Veritas ; logged = échange hors Veritas saisi par un agent';

COMMIT;
