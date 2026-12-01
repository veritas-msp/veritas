import { isRmmAgentVersionAtLeast } from "../EquipementPage/rmmMonitoringUtils";

/**
 * Remote update lifecycle of one agent, as the console shows it:
 *   outdated → queued (asked, agent not reached yet) → installing (order received by the agent)
 *            → updated (agent reported success) | failed (agent reported an error)
 * upToDate / unknown (no package published for its platform) are the resting states.
 */
export const UPDATE_STATE_ORDER = [
  "failed",
  "installing",
  "queued",
  "outdated",
  "updated",
  "upToDate",
  "unknown",
];

/** Order received but no outcome after this long: shown as "no answer". */
export const UPDATE_STALLED_MS = 30 * 60 * 1000;
/** A successful update stays highlighted this long. */
export const UPDATE_RECENT_SUCCESS_MS = 24 * 60 * 60 * 1000;

function time(value) {
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? ms : null;
}

export function isAgentBehind(agent) {
  const latest = agent?.latest_agent_version;
  if (!latest) return false;
  const current = agent?.agent_version;
  if (!current) return true;
  return !isRmmAgentVersionAtLeast(current, latest);
}

/** Live stages sent by agents ≥ 1.2.1 while they update themselves, in order. */
export const UPDATE_PROGRESS_STAGES = ["downloading", "verifying", "installing", "restarting"];

/**
 * Live stage reported by the agent for the current attempt (ignores leftovers older than
 * the request or the last outcome).
 * @returns {{stage: string, percent: number|null, at: string}|null}
 */
export function getAgentUpdateProgress(agent, sinceIso = null) {
  const progress = agent?.update_progress;
  if (!progress?.stage || !UPDATE_PROGRESS_STAGES.includes(progress.stage)) return null;
  const atMs = time(progress.at);
  const sinceMs = time(sinceIso);
  if (atMs == null || (sinceMs != null && atMs + 2000 < sinceMs)) return null;
  return {
    stage: progress.stage,
    percent: Number.isFinite(progress.percent) ? progress.percent : null,
    at: progress.at,
  };
}

/**
 * @returns {{state: string, step: number, from?: string|null, target?: string|null,
 *   requestedAt?: string|null, deliveredAt?: string|null, at?: string|null,
 *   error?: string|null, stalled?: boolean, waitingOffline?: boolean,
 *   stage?: string|null, percent?: number|null, stageAt?: string|null}}
 * step: 0 none, 1 requested, 2 received by the agent, 3 finished (success or failure).
 * stage/percent: live step reported by agents ≥ 1.2.1 (downloading 40 %, installing…).
 */
export function getAgentUpdateState(agent, now = Date.now()) {
  const latest = agent?.latest_agent_version || null;
  const current = agent?.agent_version || null;
  const status = agent?.update_status || null;
  const requestedAt = agent?.update_requested_at || null;
  const progress = getAgentUpdateProgress(agent, requestedAt);

  if (requestedAt) {
    const requestedMs = time(requestedAt);
    // Servers older than the delivery stamp: a heartbeat after the request means the order went out.
    const seenMs = time(agent?.last_seen_at);
    const deliveredAt =
      agent?.update_delivered_at ||
      progress?.at ||
      (requestedMs != null && seenMs != null && seenMs > requestedMs + 2000
        ? agent.last_seen_at
        : null);
    if (deliveredAt) {
      // Stalled = no sign of life from the update for a while (last stage, else delivery).
      const lastSignMs = time(progress?.at) ?? time(deliveredAt);
      return {
        state: "installing",
        step: 2,
        from: current,
        target: latest,
        requestedAt,
        deliveredAt,
        stage: progress?.stage || null,
        percent: progress?.percent ?? null,
        stageAt: progress?.at || null,
        stalled: lastSignMs != null && now - lastSignMs > UPDATE_STALLED_MS,
      };
    }
    return {
      state: "queued",
      step: 1,
      from: current,
      target: latest,
      requestedAt,
      deliveredAt: null,
      waitingOffline: agent?.online === false,
    };
  }

  const behind = isAgentBehind(agent);
  // Automatic update (no console request) currently running on the agent.
  if (progress && behind && now - time(progress.at) < UPDATE_STALLED_MS) {
    return {
      state: "installing",
      step: 2,
      from: current,
      target: latest,
      requestedAt: null,
      deliveredAt: progress.at,
      stage: progress.stage,
      percent: progress.percent,
      stageAt: progress.at,
      stalled: false,
    };
  }
  if (status?.state === "failed" && behind) {
    return {
      state: "failed",
      step: 3,
      from: status.fromVersion || current,
      target: status.targetVersion || latest,
      at: status.receivedAt || status.at || null,
      error: status.error || null,
    };
  }
  if (!latest) return { state: "unknown", step: 0, from: current, target: null };
  if (behind) return { state: "outdated", step: 0, from: current, target: latest };

  if (status?.state === "succeeded") {
    const at = status.receivedAt || status.at || null;
    const atMs = time(at);
    if (atMs != null && now - atMs < UPDATE_RECENT_SUCCESS_MS) {
      return {
        state: "updated",
        step: 3,
        from: status.fromVersion || null,
        target: status.targetVersion || current,
        at,
      };
    }
  }
  return { state: "upToDate", step: 3, from: current, target: latest };
}

/** Counts per state over a list of agents. */
export function summarizeUpdateStates(agents, now = Date.now()) {
  const counts = Object.fromEntries(UPDATE_STATE_ORDER.map((key) => [key, 0]));
  for (const agent of agents || []) {
    counts[getAgentUpdateState(agent, now).state] += 1;
  }
  return counts;
}

/** Agents a new update request would apply to (behind and not already asked). */
export function canRequestAgentUpdate(agent) {
  return !agent?.update_requested_at && isAgentBehind(agent);
}
