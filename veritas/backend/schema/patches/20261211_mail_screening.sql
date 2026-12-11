-- Filtrage des e-mails entrants (Administration > Collecte mail > Filtrage / Quarantaine).
-- Listes d'expéditeurs bloqués / autorisés, et messages mis en quarantaine avant de devenir des tickets.
-- Miroir idempotent : services/ensureMailScreeningSchema.js
BEGIN;

CREATE TABLE IF NOT EXISTS v_b_mail_sender_rules (
  id TEXT PRIMARY KEY,
  list VARCHAR(10) NOT NULL,
  match_type VARCHAR(10) NOT NULL,
  value VARCHAR(320) NOT NULL,
  action VARCHAR(12) NOT NULL DEFAULT 'quarantine',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_v_b_mail_sender_rules_unique
  ON v_b_mail_sender_rules (list, match_type, value);

CREATE TABLE IF NOT EXISTS v_b_mail_quarantine (
  id TEXT PRIMARY KEY,
  collector_id TEXT,
  message_id TEXT,
  from_address VARCHAR(320) NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  preview TEXT NOT NULL DEFAULT '',
  reason VARCHAR(32) NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  raw_source BYTEA,
  size_bytes INT NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'held',
  ticket_number TEXT,
  handled_by TEXT,
  handled_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_v_b_mail_quarantine_status
  ON v_b_mail_quarantine (status, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_v_b_mail_quarantine_sender
  ON v_b_mail_quarantine (from_address, received_at DESC);

-- Dernier accusé de réception automatique envoyé à chaque adresse (un par heure au plus, RFC 3834).
CREATE TABLE IF NOT EXISTS v_b_mail_auto_ack (
  address VARCHAR(320) PRIMARY KEY,
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_mail_sender_rules TO veritas_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_mail_quarantine TO veritas_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE v_b_mail_auto_ack TO veritas_user;
  END IF;
END $$;

COMMIT;
