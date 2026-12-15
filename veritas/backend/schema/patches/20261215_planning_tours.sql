-- Tournées des techniciens (Planning › Tournée) : une tournée par technicien et par jour,
-- arrêts ordonnés issus de tickets, d'événements du planning ou d'adresses libres.
-- Une tournée publiée devient des événements « Intervention » du planning (event_owned).
-- Miroir idempotent : services/schema/ensurePlanningToursSchema.js
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS v_b_planning_tours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  technician_id UUID NOT NULL REFERENCES v_b_users(id) ON DELETE CASCADE,
  tour_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft',
  start_time TIME NOT NULL DEFAULT '08:30',
  day_end_time TIME NOT NULL DEFAULT '18:00',
  start_label TEXT NOT NULL DEFAULT '',
  start_address TEXT NOT NULL DEFAULT '',
  start_latitude DOUBLE PRECISION,
  start_longitude DOUBLE PRECISION,
  return_to_start BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NOT NULL DEFAULT '',
  published_at TIMESTAMPTZ,
  published_by UUID,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT v_b_planning_tours_status_chk CHECK (status IN ('draft', 'published')),
  CONSTRAINT v_b_planning_tours_tech_day_uniq UNIQUE (technician_id, tour_date)
);

CREATE INDEX IF NOT EXISTS idx_v_b_planning_tours_date
  ON v_b_planning_tours (tour_date);

CREATE TABLE IF NOT EXISTS v_b_planning_tour_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tour_id UUID NOT NULL REFERENCES v_b_planning_tours(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  kind VARCHAR(16) NOT NULL DEFAULT 'ticket',
  ticket_id UUID REFERENCES v_b_tickets(id) ON DELETE SET NULL,
  event_id INTEGER REFERENCES v_b_events(id) ON DELETE SET NULL,
  event_owned BOOLEAN NOT NULL DEFAULT FALSE,
  client_id BIGINT REFERENCES v_b_clients(id) ON DELETE SET NULL,
  site_id TEXT,
  label TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  fixed_time TIME,
  planned_start TIME,
  planned_end TIME,
  travel_minutes INTEGER,
  travel_km NUMERIC(8, 1),
  status VARCHAR(16) NOT NULL DEFAULT 'planned',
  notes TEXT NOT NULL DEFAULT '',
  completed_at TIMESTAMPTZ,
  completed_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT v_b_planning_tour_stops_kind_chk
    CHECK (kind IN ('ticket', 'event', 'custom', 'break')),
  CONSTRAINT v_b_planning_tour_stops_status_chk
    CHECK (status IN ('planned', 'done', 'skipped')),
  CONSTRAINT v_b_planning_tour_stops_duration_chk
    CHECK (duration_minutes BETWEEN 0 AND 1440)
);

CREATE INDEX IF NOT EXISTS idx_v_b_planning_tour_stops_tour
  ON v_b_planning_tour_stops (tour_id, position);

CREATE INDEX IF NOT EXISTS idx_v_b_planning_tour_stops_ticket
  ON v_b_planning_tour_stops (ticket_id)
  WHERE ticket_id IS NOT NULL;

-- Un événement du planning n'appartient qu'à une seule tournée.
CREATE UNIQUE INDEX IF NOT EXISTS uq_v_b_planning_tour_stops_event
  ON v_b_planning_tour_stops (event_id)
  WHERE event_id IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'veritas_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      v_b_planning_tours,
      v_b_planning_tour_stops
    TO veritas_user;
  END IF;
END $$;

COMMIT;
