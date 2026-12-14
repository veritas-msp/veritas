import { pool } from "../../database/db.js";
import { fetchRmmSettingsForAgent } from "./rmmSettings.js";

/**
 * Fleet-wide RMM sync without stampede.
 *
 * - A sync request for many agents gets a per-agent `syncNotBefore` spread over a window that
 *   grows with the fleet size, so agents do not all post their full inventory in the same 20 s.
 * - Full inventories are processed at most RMM_MAX_CONCURRENT_FULL_SYNC at a time per backend
 *   process; extra ones get 503 + Retry-After and the request stays pending for that agent.
 * - Agent command polls (every ~20 s per agent) read settings from a short cache and only
 *   touch last_seen_at once a minute.
 */

const MAX_CONCURRENT_FULL_SYNC = Math.max(
  1,
  Number.parseInt(process.env.RMM_MAX_CONCURRENT_FULL_SYNC || "4", 10) || 4,
);
/** Seconds of spread per agent in a bulk sync (100 agents ≈ 2.5 min, capped at 15 min). */
const SPREAD_SECONDS_PER_AGENT = 1.5;
const MAX_SPREAD_SECONDS = 15 * 60;
export const COMMAND_POLL_SECONDS = Math.max(
  10,
  Number.parseInt(process.env.RMM_COMMAND_POLL_SECONDS || "20", 10) || 20,
);

let fullSyncInFlight = 0;

/** Reserve a full-inventory slot; returns a release function, or null when saturated. */
export function tryAcquireFullSyncSlot() {
  if (fullSyncInFlight >= MAX_CONCURRENT_FULL_SYNC) return null;
  fullSyncInFlight += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    fullSyncInFlight = Math.max(0, fullSyncInFlight - 1);
  };
}

export function fullSyncLoad() {
  return { inFlight: fullSyncInFlight, max: MAX_CONCURRENT_FULL_SYNC };
}

/** Back-off handed to an agent we turn away: grows with the queue, jittered. */
export function busyRetryAfterSeconds() {
  const base = 20 + fullSyncInFlight * 10;
  return Math.min(300, base + Math.floor(Math.random() * 30));
}

export function bulkSpreadSeconds(agentCount) {
  const n = Math.max(0, Number(agentCount) || 0);
  if (n <= 3) return 0;
  return Math.min(MAX_SPREAD_SECONDS, Math.round(n * SPREAD_SECONDS_PER_AGENT));
}

/** True when the agent may run its pending full sync now. */
export function syncDue(config, now = Date.now()) {
  if (!config?.syncRequestedAt) return false;
  const notBefore = config.syncNotBefore ? Date.parse(config.syncNotBefore) : NaN;
  return Number.isNaN(notBefore) || notBefore <= now;
}

/**
 * Flags agents for a full sync, staggered. `where` is a SQL predicate on alias `a`
 * (already restricted to active agents) with its params.
 * @returns {Promise<{count:number, spreadSeconds:number, requestedAt:string, ids:string[]}>}
 */
export async function requestStaggeredFullSync(where = "TRUE", params = []) {
  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS n FROM v_b_rmm_agents a WHERE a.status = 'active' AND (${where})`,
    params,
  );
  const count = countResult.rows[0]?.n || 0;
  const spread = bulkSpreadSeconds(count);
  const requestedAt = new Date().toISOString();
  const p = params.length;
  const result = await pool.query(
    `UPDATE v_b_rmm_agents a
        SET config = COALESCE(a.config, '{}'::jsonb)
                     || jsonb_build_object(
                          'syncRequestedAt', $${p + 1}::text,
                          'syncNotBefore', to_char(
                             (NOW() + (random() * $${p + 2}::double precision) * INTERVAL '1 second') AT TIME ZONE 'UTC',
                             'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                        ),
            updated_at = NOW()
      WHERE a.status = 'active' AND (${where})
      RETURNING a.id`,
    [...params, requestedAt, spread],
  );
  return {
    count: result.rowCount || 0,
    spreadSeconds: spread,
    requestedAt,
    ids: result.rows.map((r) => r.id),
  };
}

/** Pushes back one agent's pending sync after we answered 503. */
export async function postponeAgentSync(agentId, seconds) {
  await pool.query(
    `UPDATE v_b_rmm_agents
        SET config = COALESCE(config, '{}'::jsonb)
                     || jsonb_build_object('syncNotBefore', to_char(
                          (NOW() + ($2::double precision) * INTERVAL '1 second') AT TIME ZONE 'UTC',
                          'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      WHERE id = $1 AND (config ? 'syncRequestedAt')`,
    [agentId, seconds],
  );
}

/**
 * Clears the sync request this full inventory answers — and only that one: a request made
 * after the agent started collecting stays pending.
 */
export async function acknowledgeFullSync(agentId, { echoedRequestAt, collectedAt }) {
  const collected =
    collectedAt && !Number.isNaN(Date.parse(collectedAt))
      ? new Date(collectedAt).toISOString()
      : null;
  await pool.query(
    `UPDATE v_b_rmm_agents
        SET config = (COALESCE(config, '{}'::jsonb) - 'syncRequestedAt' - 'syncNotBefore')
                     || jsonb_build_object('lastFullSyncAt', to_jsonb(NOW()::text)),
            updated_at = NOW()
      WHERE id = $1
        AND (
          NOT (config ? 'syncRequestedAt')
          OR ($2::text IS NOT NULL AND config->>'syncRequestedAt' = $2::text)
          OR ($3::timestamptz IS NOT NULL AND (config->>'syncRequestedAt')::timestamptz <= $3::timestamptz)
          OR ($2::text IS NULL AND $3::timestamptz IS NULL)
        )`,
    [agentId, echoedRequestAt || null, collected],
  );
}

// ---------- settings cache for hot agent endpoints ----------

const SETTINGS_TTL_MS = 30_000;
const settingsCache = new Map(); // tokenId|__global__ → { at, value }

export async function cachedSettingsForAgent(agent) {
  const key = agent?.enrollment_token_id || "__global__";
  const hit = settingsCache.get(key);
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.value;
  const value = await fetchRmmSettingsForAgent(agent);
  settingsCache.set(key, { at: Date.now(), value });
  return value;
}

export function invalidateRmmSettingsCache() {
  settingsCache.clear();
}
