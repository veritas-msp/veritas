import { pool } from "../../database/db.js";
import { ensureCheckmkSyncRunsSchema } from "../../services/schema/ensureCheckmkSyncRunsSchema.js";

const MAX_KEPT_RUNS = 80;

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    status: row.status,
    trigger: row.trigger_source,
    targetsTotal: row.targets_total ?? 0,
    synced: row.synced ?? 0,
    skipped: row.skipped ?? 0,
    failed: row.failed ?? 0,
    alertsCreated: row.alerts_created ?? 0,
    alertsResolved: row.alerts_resolved ?? 0,
    message: row.message || null,
    details: row.details && typeof row.details === "object" ? row.details : {},
  };
}

export async function startCheckmkSyncRun({
  trigger = "poller",
  targetsTotal = 0,
  details = {},
} = {}) {
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  const result = await pool.query(
    `INSERT INTO v_b_checkmk_sync_runs (status, trigger_source, targets_total, details)
     VALUES ('running', $1, $2, $3::jsonb)
     RETURNING *`,
    [
      String(trigger || "poller").slice(0, 40),
      Number(targetsTotal) || 0,
      JSON.stringify(details && typeof details === "object" ? details : {}),
    ],
  );
  return mapRun(result.rows[0]);
}

export async function finishCheckmkSyncRun(runId, payload = {}) {
  if (!runId) return null;
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  const {
    status = "success",
    synced = 0,
    skipped = 0,
    failed = 0,
    alertsCreated = 0,
    alertsResolved = 0,
    message = null,
    details = {},
    targetsTotal = null,
  } = payload;
  const result = await pool.query(
    `UPDATE v_b_checkmk_sync_runs
        SET finished_at = NOW(),
            status = $2,
            synced = $3,
            skipped = $4,
            failed = $5,
            alerts_created = $6,
            alerts_resolved = $7,
            message = $8,
            details = $9::jsonb,
            targets_total = COALESCE($10, targets_total)
      WHERE id = $1::uuid
      RETURNING *`,
    [
      runId,
      String(status).slice(0, 24),
      Number(synced) || 0,
      Number(skipped) || 0,
      Number(failed) || 0,
      Number(alertsCreated) || 0,
      Number(alertsResolved) || 0,
      message || null,
      JSON.stringify(details || {}),
      targetsTotal == null ? null : Number(targetsTotal) || 0,
    ],
  );
  await pruneCheckmkSyncRuns().catch(() => {});
  return mapRun(result.rows[0]);
}

export async function updateCheckmkSyncRunProgress(runId, payload = {}) {
  if (!runId) return null;
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  const {
    synced = null,
    skipped = null,
    failed = null,
    message = null,
    details = null,
    currentHost = null,
  } = payload;
  // progressAt : signal de vie. Une run « running » qui n'avance plus (serveur redémarré,
  // traitement bloqué) est repérée par closeStaleCheckmkSyncRuns.
  const nextDetails = JSON.stringify({
    ...(details && typeof details === "object" ? details : {}),
    ...(currentHost != null ? { currentHost } : {}),
    progressAt: new Date().toISOString(),
  });
  const result = await pool.query(
    `UPDATE v_b_checkmk_sync_runs
        SET synced = COALESCE($2, synced),
            skipped = COALESCE($3, skipped),
            failed = COALESCE($4, failed),
            message = COALESCE($5, message),
            details = CASE
              WHEN $6::jsonb IS NULL THEN details
              ELSE COALESCE(details, '{}'::jsonb) || $6::jsonb
            END
      WHERE id = $1::uuid
        AND status = 'running'
      RETURNING *`,
    [
      runId,
      synced == null ? null : Number(synced) || 0,
      skipped == null ? null : Number(skipped) || 0,
      failed == null ? null : Number(failed) || 0,
      message || null,
      nextDetails,
    ],
  );
  return mapRun(result.rows[0]);
}

export async function getCheckmkSyncRun(runId) {
  if (!runId) return null;
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  const result = await pool.query(
    `SELECT * FROM v_b_checkmk_sync_runs WHERE id = $1::uuid LIMIT 1`,
    [runId],
  );
  return mapRun(result.rows[0]);
}

/** Sans progrès depuis ce délai, une run « running » est considérée comme morte. */
const STALE_RUN_MS = 10 * 60 * 1000;

/**
 * Ferme les runs restées « running » sans progrès depuis `olderThanMs` (0 = toutes) :
 * sinon le centre de supervision s'y rattache et affiche une synchro figée pour toujours.
 * @param {{ olderThanMs?: number, reason?: string }} [options]
 */
export async function closeStaleCheckmkSyncRuns({
  olderThanMs = STALE_RUN_MS,
  reason = "Interrompue (aucun progrès depuis 10 min)",
} = {}) {
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return 0;
  const result = await pool.query(
    `UPDATE v_b_checkmk_sync_runs
        SET status = 'error',
            finished_at = NOW(),
            message = $2,
            details = COALESCE(details, '{}'::jsonb) || '{"interrupted": true}'::jsonb
      WHERE status = 'running'
        AND COALESCE(NULLIF(details->>'progressAt', '')::timestamptz, started_at)
            < NOW() - ($1::int * INTERVAL '1 millisecond')`,
    [Math.max(0, Math.round(Number(olderThanMs) || 0)), reason],
  );
  return result.rowCount || 0;
}

export async function getLatestRunningCheckmkSyncRun() {
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  await closeStaleCheckmkSyncRuns().catch(() => 0);
  const result = await pool.query(
    `SELECT * FROM v_b_checkmk_sync_runs
      WHERE status = 'running'
      ORDER BY started_at DESC
      LIMIT 1`,
  );
  return mapRun(result.rows[0]);
}

export async function listCheckmkSyncRuns({ limit = 40 } = {}) {
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return [];
  const lim = Math.min(Math.max(Number(limit) || 40, 1), 100);
  const result = await pool.query(
    `SELECT * FROM v_b_checkmk_sync_runs
      ORDER BY started_at DESC
      LIMIT $1`,
    [lim],
  );
  return result.rows.map(mapRun);
}

/** Dernière run terminée pour un trigger (exclut running / skipped). */
export async function getLatestFinishedCheckmkSyncRun({ trigger = null } = {}) {
  const ready = await ensureCheckmkSyncRunsSchema();
  if (!ready) return null;
  const params = [];
  let where = `status NOT IN ('running', 'skipped')`;
  if (trigger) {
    params.push(String(trigger).slice(0, 40));
    where += ` AND trigger_source = $${params.length}`;
  }
  const result = await pool.query(
    `SELECT * FROM v_b_checkmk_sync_runs
      WHERE ${where}
      ORDER BY COALESCE(finished_at, started_at) DESC
      LIMIT 1`,
    params,
  );
  return mapRun(result.rows[0]);
}

async function pruneCheckmkSyncRuns() {
  await pool.query(
    `DELETE FROM v_b_checkmk_sync_runs
      WHERE id IN (
        SELECT id FROM v_b_checkmk_sync_runs
         ORDER BY started_at DESC
         OFFSET $1
      )`,
    [MAX_KEPT_RUNS],
  );
}
