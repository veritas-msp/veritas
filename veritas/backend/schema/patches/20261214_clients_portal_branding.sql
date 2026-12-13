-- Portail client personnalisé par entreprise : logo, couleur, message d'accueil et
-- communication importante affichée aux contacts de l'entreprise.

ALTER TABLE v_b_clients
  ADD COLUMN IF NOT EXISTS portal_logo TEXT,
  ADD COLUMN IF NOT EXISTS portal_accent_color VARCHAR(16),
  ADD COLUMN IF NOT EXISTS portal_welcome_title VARCHAR(120),
  ADD COLUMN IF NOT EXISTS portal_welcome_message TEXT,
  ADD COLUMN IF NOT EXISTS portal_announcement_text TEXT,
  ADD COLUMN IF NOT EXISTS portal_announcement_level VARCHAR(16),
  ADD COLUMN IF NOT EXISTS portal_announcement_until DATE,
  ADD COLUMN IF NOT EXISTS portal_branding_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS portal_branding_updated_by UUID;
