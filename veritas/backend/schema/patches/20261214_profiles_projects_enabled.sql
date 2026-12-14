-- Accès à la page Projets par profil

ALTER TABLE v_b_users_profiles
  ADD COLUMN IF NOT EXISTS projects_enabled BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE v_b_users_profiles
SET projects_enabled = TRUE
WHERE tickets_enabled = TRUE
   OR name IN ('Super Admin', 'Administrateur', 'Administrator');
