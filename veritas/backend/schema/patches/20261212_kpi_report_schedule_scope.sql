-- Programmations de rapports KPI ciblées sur une entreprise ou un agent.
ALTER TABLE v_b_kpi_report_schedules ADD COLUMN IF NOT EXISTS client_id BIGINT;
ALTER TABLE v_b_kpi_report_schedules ADD COLUMN IF NOT EXISTS agent_id UUID;
