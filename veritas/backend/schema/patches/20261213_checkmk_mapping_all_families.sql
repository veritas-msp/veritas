-- Mapping Checkmk ouvert à toutes les familles de matériel : ordinateurs (fixes,
-- portables…), accès internet et familles personnalisées reçoivent les mêmes
-- colonnes que les serveurs.

ALTER TABLE IF EXISTS v_b_clients_m_ordinateurs
  ADD COLUMN IF NOT EXISTS checkmk_host_name VARCHAR(512),
  ADD COLUMN IF NOT EXISTS checkmk_site VARCHAR(255),
  ADD COLUMN IF NOT EXISTS checkmk_service_name VARCHAR(512);

ALTER TABLE IF EXISTS v_b_clients_m_internet
  ADD COLUMN IF NOT EXISTS checkmk_host_name VARCHAR(512),
  ADD COLUMN IF NOT EXISTS checkmk_site VARCHAR(255),
  ADD COLUMN IF NOT EXISTS checkmk_service_name VARCHAR(512);

ALTER TABLE IF EXISTS v_b_clients_m_custom_equipment
  ADD COLUMN IF NOT EXISTS checkmk_host_name VARCHAR(512),
  ADD COLUMN IF NOT EXISTS checkmk_site VARCHAR(255),
  ADD COLUMN IF NOT EXISTS checkmk_service_name VARCHAR(512);

-- Reprend les mappings déjà enregistrés dans le JSON avant l'ajout des colonnes.
UPDATE v_b_clients_m_ordinateurs
   SET checkmk_host_name = NULLIF(TRIM(data->>'checkmk_host_name'), ''),
       checkmk_site = NULLIF(TRIM(data->>'checkmk_site'), ''),
       checkmk_service_name = NULLIF(TRIM(data->>'checkmk_service_name'), '')
 WHERE checkmk_host_name IS NULL
   AND NULLIF(TRIM(data->>'checkmk_host_name'), '') IS NOT NULL;

UPDATE v_b_clients_m_internet
   SET checkmk_host_name = NULLIF(TRIM(data->>'checkmk_host_name'), ''),
       checkmk_site = NULLIF(TRIM(data->>'checkmk_site'), ''),
       checkmk_service_name = NULLIF(TRIM(data->>'checkmk_service_name'), '')
 WHERE checkmk_host_name IS NULL
   AND NULLIF(TRIM(data->>'checkmk_host_name'), '') IS NOT NULL;

UPDATE v_b_clients_m_custom_equipment
   SET checkmk_host_name = NULLIF(TRIM(data->>'checkmk_host_name'), ''),
       checkmk_site = NULLIF(TRIM(data->>'checkmk_site'), ''),
       checkmk_service_name = NULLIF(TRIM(data->>'checkmk_service_name'), '')
 WHERE checkmk_host_name IS NULL
   AND NULLIF(TRIM(data->>'checkmk_host_name'), '') IS NOT NULL;
