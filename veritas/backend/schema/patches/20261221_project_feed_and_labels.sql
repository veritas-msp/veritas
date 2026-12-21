-- Projets : icône, couleur et catégorie libre pour distinguer et regrouper les projets dans la liste.
-- Fil du projet : kind = 'note' pour une information postée par un agent (texte,
-- tâche du plan d'action facultative). Le bloc-notes « Notes internes » (management.notes)
-- devient la première information du fil de chaque projet (channel = 'notepad'), puis est vidé.
BEGIN;

ALTER TABLE v_b_clients_c_project
  ADD COLUMN IF NOT EXISTS icon VARCHAR(60),
  ADD COLUMN IF NOT EXISTS color VARCHAR(20),
  ADD COLUMN IF NOT EXISTS category VARCHAR(80);

CREATE INDEX IF NOT EXISTS idx_v_b_clients_c_project_category
  ON v_b_clients_c_project (lower(category))
  WHERE category IS NOT NULL;

COMMENT ON COLUMN v_b_clients_c_project.icon IS 'Icône mdi du projet (ex. mdi:server-network), facultative';
COMMENT ON COLUMN v_b_clients_c_project.color IS 'Clé de couleur : blue, teal, green, lime, amber, orange, red, pink, purple, slate';
COMMENT ON COLUMN v_b_clients_c_project.category IS 'Catégorie libre pour regrouper et filtrer les projets';

COMMENT ON COLUMN v_b_clients_c_project_messages.kind IS
  'email = envoyé depuis Veritas ; logged = échange hors Veritas saisi par un agent ; note = information du fil du projet';

WITH legacy AS (
    SELECT id, management->>'notes' AS notes, COALESCE(updated_at, created_at, NOW()) AS noted_at
      FROM v_b_clients_c_project
     WHERE btrim(COALESCE(management->>'notes', ''), E' \t\r\n') <> ''
       FOR UPDATE
  ), cleared AS (
    UPDATE v_b_clients_c_project p
       SET management = p.management - 'notes'
      FROM legacy
     WHERE p.id = legacy.id
    RETURNING p.id
  )
  INSERT INTO v_b_clients_c_project_messages
    (project_id, kind, channel, subject, body_html, status, sent_at)
  SELECT legacy.id, 'note', 'notepad', '',
         replace(replace(replace(replace(replace(replace(replace(
           btrim(legacy.notes, E' \t\r\n'), E'\r\n', E'\n'),
           '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
           '"', '&quot;'), '''', '&#39;'), E'\n', '<br>'),
         'note', legacy.noted_at
    FROM legacy JOIN cleared ON cleared.id = legacy.id;

COMMIT;
