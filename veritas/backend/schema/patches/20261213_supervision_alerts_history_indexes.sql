-- Historique du centre de supervision : tri par date de fin et filtre par équipement.
CREATE INDEX IF NOT EXISTS idx_supervision_alerts_history_order
  ON v_b_supervision_alerts ((COALESCE(deleted_at, closed_at, updated_at, created_at)) DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_supervision_alerts_equipment
  ON v_b_supervision_alerts ((LOWER(TRIM(equipment_id))))
  WHERE equipment_id IS NOT NULL;
