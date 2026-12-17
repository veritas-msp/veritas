/**
 * Rules of a Windows update deployment (Cybersécurité › Correctifs › Déploiements): input
 * checks, waves, what the dispatcher does next, how an RMM job ends up on a target.
 * Pure functions: services/patches/patchDeployments.js reads and writes the tables.
 *
 * A deployment installs updates (security or all, or chosen KBs) on machines with the RMM
 * agent, in one wave or two: a pilot group first, then the others once the pilot is done and
 * the delay has passed. With "halt on failure", a failed install in the pilot pauses the rest
 * until someone resumes or cancels it.
 */

export const DEPLOYMENT_LIMITS = {
  maxTargets: 2000,
  maxKbs: 20,
  maxNameLength: 120,
  maxWaveDelayHours: 168,
  maxStartDays: 60,
  minExpiryHours: 1,
  maxExpiryHours: 168,
};

export const DEFAULT_TIME_ZONE = "Europe/Paris";

/** A target in one of these states has nothing left to do. */
export const TERMINAL_TARGET_STATUSES = new Set([
  "succeeded",
  "partial",
  "failed",
  "offline",
  "skipped",
  "cancelled",
  "not_needed",
]);
export const ACTIVE_TARGET_STATUSES = new Set(["pending", "queued", "running"]);
/** Counted as a failure of the wave (pauses the next one with haltOnFailure). */
export const FAILED_TARGET_STATUSES = new Set(["failed", "partial"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAMILIES = new Set(["ordinateurs", "serveurs"]);

export function normalizeKb(value) {
  const m = /^(?:KB)?(\d{6,8})$/i.exec(String(value ?? "").trim());
  return m ? `KB${m[1]}` : null;
}

export function isValidTimeZone(value) {
  if (!value || typeof value !== "string" || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** "7:05" / "07:05" → "07:05"; anything else → null. */
export function parseHhmm(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

function intIn(value, min, max, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r < min || r > max ? null : r;
}

/** Equipment key used by the console and the targets table. */
export function targetKey(family, id) {
  return `${family}:${String(id).toLowerCase()}`;
}

/**
 * Checks and normalises what the console sends.
 * @returns {{ value: object } | { error: string, field: string }}
 */
export function validateDeploymentInput(body, { now = Date.now() } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const fail = (field, error) => ({ error, field });

  const name = String(b.name ?? "")
    .trim()
    .slice(0, DEPLOYMENT_LIMITS.maxNameLength);

  const scope =
    b.scope === "all" ? "all" : b.scope === "security" || b.scope == null ? "security" : null;
  if (!scope) return fail("scope", "scope must be security or all");

  let kbs = [];
  if (b.kbs !== undefined && b.kbs !== null) {
    if (!Array.isArray(b.kbs) || b.kbs.length > DEPLOYMENT_LIMITS.maxKbs) {
      return fail("kbs", `At most ${DEPLOYMENT_LIMITS.maxKbs} KB numbers`);
    }
    for (const raw of b.kbs) {
      const kb = normalizeKb(raw);
      if (!kb) return fail("kbs", `Invalid KB number: ${String(raw).slice(0, 20)}`);
      if (!kbs.includes(kb)) kbs.push(kb);
    }
  }

  if (!Array.isArray(b.targets) || b.targets.length === 0) return fail("targets", "No target");
  if (b.targets.length > DEPLOYMENT_LIMITS.maxTargets) {
    return fail("targets", `At most ${DEPLOYMENT_LIMITS.maxTargets} machines per deployment`);
  }
  const targets = [];
  const seen = new Set();
  for (const t of b.targets) {
    const family = String(t?.family || "");
    const id = String(t?.id || "");
    if (!FAMILIES.has(family) || !UUID_RE.test(id)) return fail("targets", "Invalid target");
    const key = targetKey(family, id);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ family, id: id.toLowerCase(), key });
  }

  const pilotKeys = new Set();
  if (Array.isArray(b.pilotKeys)) {
    for (const raw of b.pilotKeys) {
      const key = String(raw || "").toLowerCase();
      if (seen.has(key)) pilotKeys.add(key);
    }
  }
  if (pilotKeys.size && pilotKeys.size >= targets.length) {
    return fail("pilotKeys", "The pilot group must leave machines for the second wave");
  }
  const waveDelayHours = intIn(b.waveDelayHours, 0, DEPLOYMENT_LIMITS.maxWaveDelayHours, 24);
  if (waveDelayHours === null) return fail("waveDelayHours", "Invalid delay");
  const haltOnFailure = b.haltOnFailure !== false;

  let startAt = now;
  if (b.startAt) {
    const t = Date.parse(String(b.startAt));
    if (!Number.isFinite(t)) return fail("startAt", "Invalid start date");
    if (t < now - 5 * 60_000) return fail("startAt", "The start date is in the past");
    if (t > now + DEPLOYMENT_LIMITS.maxStartDays * 86_400_000) {
      return fail("startAt", `Start within ${DEPLOYMENT_LIMITS.maxStartDays} days`);
    }
    startAt = Math.max(t, now);
  }

  const reboot = ["never", "if_required", "scheduled"].includes(b.reboot)
    ? b.reboot
    : b.reboot == null
      ? "never"
      : null;
  if (!reboot) return fail("reboot", "reboot must be never, if_required or scheduled");
  const rebootTime = reboot === "scheduled" ? parseHhmm(b.rebootTime) : null;
  if (reboot === "scheduled" && !rebootTime)
    return fail("rebootTime", "Reboot time expected as HH:MM");
  const timeZone = isValidTimeZone(b.timeZone) ? b.timeZone : DEFAULT_TIME_ZONE;

  const jobExpiryHours = intIn(
    b.jobExpiryHours,
    DEPLOYMENT_LIMITS.minExpiryHours,
    DEPLOYMENT_LIMITS.maxExpiryHours,
    24,
  );
  if (jobExpiryHours === null) return fail("jobExpiryHours", "Invalid waiting time");

  return {
    value: {
      name,
      content: kbs.length ? { scope, kbs } : { scope },
      targets: targets.map((t) => ({
        ...t,
        wave: pilotKeys.size ? (pilotKeys.has(t.key) ? 1 : 2) : 1,
      })),
      waves: pilotKeys.size
        ? [
            { index: 1, delayHours: 0 },
            { index: 2, delayHours: waveDelayHours },
          ]
        : [{ index: 1, delayHours: 0 }],
      haltOnFailure,
      startAt: new Date(startAt).toISOString(),
      reboot,
      rebootTime,
      timeZone,
      jobExpiryHours,
    },
  };
}

/**
 * Next step of a deployment for the dispatcher.
 * @param {{ status: string, start_at: string | Date, current_wave?: number, wave_started_at?: string | Date | null,
 *   waves?: Array<{ index: number, delayHours: number }>, halt_on_failure?: boolean }} deployment
 * @param {Array<{ wave: number, status: string }>} targets
 * @param {{ now?: number, pendingReboots?: number }} [opts]
 * @returns {{ action: "none" | "wait" | "dispatch" | "advance" | "pause" | "complete", wave?: number, failures?: number }}
 */
export function decideDeploymentStep(
  deployment,
  targets,
  { now = Date.now(), pendingReboots = 0 } = {},
) {
  if (!deployment || !["scheduled", "running"].includes(deployment.status))
    return { action: "none" };
  if (now < new Date(deployment.start_at).getTime()) return { action: "wait" };
  const current = Number(deployment.current_wave) || 1;
  const waveTargets = targets.filter((t) => Number(t.wave) === current);
  if (waveTargets.some((t) => t.status === "pending")) return { action: "dispatch", wave: current };
  if (waveTargets.some((t) => ACTIVE_TARGET_STATUSES.has(t.status))) return { action: "wait" };

  const waveIndexes = [
    ...(Array.isArray(deployment.waves) ? deployment.waves.map((w) => Number(w.index)) : []),
    ...targets.map((t) => Number(t.wave)),
  ].filter(Number.isFinite);
  const lastWave = waveIndexes.length ? Math.max(...waveIndexes) : current;
  if (current >= lastWave) {
    return pendingReboots > 0 ? { action: "wait" } : { action: "complete" };
  }
  const failures = waveTargets.filter((t) => FAILED_TARGET_STATUSES.has(t.status)).length;
  if (deployment.halt_on_failure && failures > 0)
    return { action: "pause", wave: current, failures };
  const next = (deployment.waves || []).find((w) => Number(w.index) === current + 1);
  const delayMs = Math.max(0, Number(next?.delayHours) || 0) * 3_600_000;
  const startedAt = new Date(deployment.wave_started_at || deployment.start_at).getTime();
  if (now >= startedAt + delayMs) return { action: "advance", wave: current + 1 };
  return { action: "wait" };
}

const NOTHING_PENDING_RE = /none of the requested updates is pending/i;

/**
 * Target state read from its RMM job. null: nothing changes.
 * @param {{ status: string, expires_at?: string | Date, sent_at?: string | Date | null,
 *   timeout_seconds?: number, result?: any, error?: string | null, output?: string | null } | null} job
 */
export function targetUpdateFromJob(job, { now = Date.now() } = {}) {
  if (!job) return { status: "failed", detail: "job_missing" };
  switch (job.status) {
    case "queued":
      if (job.expires_at && new Date(job.expires_at).getTime() < now) {
        return { status: "offline", detail: "not_picked_up", expireJob: true };
      }
      return null;
    case "sent": {
      const sent = job.sent_at ? new Date(job.sent_at).getTime() : NaN;
      const limit = ((Number(job.timeout_seconds) || 300) + 600) * 1000;
      if (Number.isFinite(sent) && now > sent + limit) {
        return { status: "failed", detail: "no_result", loseJob: true };
      }
      return { status: "running" };
    }
    case "succeeded": {
      const r = job.result && typeof job.result === "object" ? job.result : {};
      const installed = Number.isFinite(Number(r.installed)) ? Number(r.installed) : null;
      const failedCount = Number.isFinite(Number(r.failed)) ? Number(r.failed) : 0;
      return {
        status: failedCount > 0 ? "partial" : installed === 0 ? "not_needed" : "succeeded",
        installed,
        failedCount,
        rebootRequired: r.rebootRequired === true,
        detail:
          failedCount > 0
            ? String(job.error || `${failedCount} update(s) failed`).slice(0, 500)
            : null,
      };
    }
    case "failed": {
      const text = `${job.error || ""}\n${job.output || ""}`;
      if (NOTHING_PENDING_RE.test(text)) return { status: "not_needed", installed: 0 };
      const r = job.result && typeof job.result === "object" ? job.result : {};
      return {
        status: "failed",
        installed: Number.isFinite(Number(r.installed)) ? Number(r.installed) : null,
        failedCount: Number.isFinite(Number(r.failed)) ? Number(r.failed) : null,
        rebootRequired: r.rebootRequired === true,
        detail: String(job.error || "failed").slice(0, 500),
      };
    }
    case "cancelled":
      return { status: "cancelled" };
    case "expired":
      return { status: "offline", detail: "not_picked_up" };
    case "lost":
      return { status: "failed", detail: "no_result" };
    default:
      return null;
  }
}

function timeZoneOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * First moment after `after` when the clock of `timeZone` shows `hhmm` (scheduled reboot).
 * @returns {Date}
 */
export function nextLocalTime(after, hhmm, timeZone = DEFAULT_TIME_ZONE) {
  const time = parseHhmm(hhmm) || "22:00";
  const tz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
  const [h, m] = time.split(":").map(Number);
  const base = new Date(after);
  const local = new Date(base.getTime() + timeZoneOffsetMs(base, tz));
  for (let day = 0; day <= 2; day++) {
    const wallUtc = Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + day,
      h,
      m,
    );
    let candidate = wallUtc - timeZoneOffsetMs(new Date(wallUtc), tz);
    // Daylight saving: the offset at the candidate itself is the right one.
    candidate = wallUtc - timeZoneOffsetMs(new Date(candidate), tz);
    if (candidate > base.getTime()) return new Date(candidate);
  }
  return new Date(base.getTime() + 86_400_000);
}

/** Counts per status, for the list and the progress bar. */
export function summarizeTargets(targets) {
  const counts = { total: 0 };
  for (const t of targets || []) {
    counts.total += 1;
    counts[t.status] = (counts[t.status] || 0) + 1;
  }
  const done = [...TERMINAL_TARGET_STATUSES].reduce((sum, s) => sum + (counts[s] || 0), 0);
  return { ...counts, done };
}
