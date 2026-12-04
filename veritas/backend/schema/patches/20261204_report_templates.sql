-- Modèles de rapports personnalisés (Administration > Rapports > Modèles).
-- Chaque modèle décrit ses étapes (sections) et leurs champs dans « sections » (JSONB).
-- Miroir idempotent : services/ensureReportTemplatesSchema.js
BEGIN;

CREATE TABLE IF NOT EXISTS v_b_report_templates (
  id TEXT PRIMARY KEY,
  label VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon VARCHAR(64) NOT NULL DEFAULT 'mdi:file-document-edit-outline',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INT NOT NULL DEFAULT 0,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_v_b_report_templates_order
  ON v_b_report_templates (display_order, label);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_report_templates TO veritas_user;
  END IF;
END $$;

COMMIT;
