-- Historique des révisions des messages de ticket (une ligne par version remplacée)
BEGIN;

CREATE TABLE IF NOT EXISTS v_b_ticket_comment_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID NOT NULL REFERENCES v_b_ticket_comments(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL REFERENCES v_b_tickets(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  is_internal BOOLEAN NOT NULL DEFAULT false,
  version_at TIMESTAMPTZ NULL,
  replaced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  replaced_by_user_id UUID NULL REFERENCES v_b_users(id) ON DELETE SET NULL
);

COMMENT ON TABLE v_b_ticket_comment_revisions IS 'Versions précédentes des messages de ticket, conservées à chaque modification';
COMMENT ON COLUMN v_b_ticket_comment_revisions.version_at IS 'Date à laquelle cette version a été publiée (création ou modification précédente)';
COMMENT ON COLUMN v_b_ticket_comment_revisions.replaced_at IS 'Date à laquelle cette version a été remplacée';

CREATE INDEX IF NOT EXISTS idx_v_b_ticket_comment_revisions_comment
  ON v_b_ticket_comment_revisions (comment_id, replaced_at ASC);

COMMIT;
