// Bridge between the web UI (menu « Mise à jour ») and the veritas-updater sidecar.
//
// The backend never runs git or docker itself: it drops a request file in the
// volume shared with the updater (/updater by default) and reads back the status,
// version info and log the updater writes there. See veritas/updater/updater.sh.
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

export const UPDATER_DIR = process.env.VERITAS_UPDATER_DIR || "/updater";
/** The updater writes a heartbeat every ~2 s; past this it is considered down. */
const HEARTBEAT_STALE_MS = 30_000;
const LOG_TAIL_BYTES = 64 * 1024;
const ALLOWED_ACTIONS = new Set(["check", "update"]);

const file = (name) => path.join(UPDATER_DIR, name);

async function readJson(name) {
  try {
    return JSON.parse(await fs.readFile(file(name), "utf8"));
  } catch {
    return null;
  }
}

async function readLogTail() {
  let handle;
  try {
    handle = await fs.open(file("update.log"), "r");
    const { size } = await handle.stat();
    const start = Math.max(0, size - LOG_TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    let text = buffer.toString("utf8");
    // Drop the first, possibly cut, line when the tail does not start at the beginning.
    if (start > 0) text = text.slice(text.indexOf("\n") + 1);
    return { text, truncated: start > 0 };
  } catch {
    return { text: "", truncated: false };
  } finally {
    await handle?.close().catch(() => {});
  }
}

/** Compare "2.0.99" and "2.1.0" numerically; NaN parts count as 0. */
export function compareVersions(a, b) {
  const pa = String(a || "")
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || "")
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Reads the PATCH_NOTES array of frontend/src/constants/patchNotes.js as data, without
 * running it: the object literal is turned into JSON (quoted keys, no trailing commas).
 */
export function parsePatchNotesSource(source) {
  const text = String(source || "");
  const start = text.indexOf("[", text.indexOf("PATCH_NOTES"));
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  const json = text
    .slice(start, end + 1)
    .replace(/([{,]\s*)(version|date|highlights)\s*:/g, '$1"$2":')
    .replace(/,(\s*[\]}])/g, "$1");
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.version === "string")
      .map((entry) => ({
        version: entry.version,
        date: typeof entry.date === "string" ? entry.date : null,
        highlights: Array.isArray(entry.highlights)
          ? entry.highlights.filter((h) => typeof h === "string")
          : [],
      }));
  } catch {
    return [];
  }
}

/** Patch notes of the versions newer than the installed one, newest first. */
async function readUpcomingReleases(info) {
  let source;
  try {
    source = await fs.readFile(file("remote-patch-notes.js"), "utf8");
  } catch {
    return null; // older updater or nothing fetched yet
  }
  const all = parsePatchNotesSource(source).sort((a, b) => compareVersions(b.version, a.version));
  const installed = info?.current?.version;
  return {
    latest: all[0] || null,
    upcoming: installed ? all.filter((e) => compareVersions(e.version, installed) > 0) : [],
  };
}

/** https://github.com/owner/repo from an https or ssh remote URL (credentials dropped). */
export function toRepoWebUrl(originUrl) {
  const raw = String(originUrl || "").trim();
  if (!raw) return null;
  const ssh = raw.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return `https://${url.host}${url.pathname.replace(/\.git$/, "").replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

async function readPendingRequest() {
  return (await readJson("request.json")) || (await readJson("request.processing.json"));
}

export async function getUpdaterState({ includeLog = true } = {}) {
  const [heartbeat, status, info, pending, log] = await Promise.all([
    readJson("heartbeat.json"),
    readJson("status.json"),
    readJson("info.json"),
    readPendingRequest(),
    includeLog ? readLogTail() : Promise.resolve(null),
  ]);
  const heartbeatAt = heartbeat?.at ? Date.parse(heartbeat.at) : NaN;
  const available = Number.isFinite(heartbeatAt) && Date.now() - heartbeatAt < HEARTBEAT_STALE_MS;
  const running = status?.state === "updating" || status?.state === "checking";
  const releases = await readUpcomingReleases(info);
  return {
    available,
    updaterDir: UPDATER_DIR,
    heartbeat,
    status: status || { state: "idle" },
    info,
    pending: pending
      ? { action: pending.action, id: pending.id, requestedAt: pending.requestedAt }
      : null,
    busy: running || Boolean(pending),
    updateAvailable: Boolean(info && Number(info.behind) > 0),
    releases,
    repoUrl: toRepoWebUrl(info?.originUrl),
    log: log?.text ?? null,
    logTruncated: Boolean(log?.truncated),
  };
}

export class UpdaterError extends Error {
  constructor(message, status = 400, code = "UPDATER_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function requestUpdaterAction(action, user) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new UpdaterError("Action inconnue.", 400, "UNKNOWN_ACTION");
  }
  const state = await getUpdaterState({ includeLog: false });
  if (!state.available) {
    throw new UpdaterError(
      "Le service de mise à jour (veritas-updater) ne répond pas sur ce serveur.",
      503,
      "UPDATER_UNAVAILABLE",
    );
  }
  if (state.busy) {
    throw new UpdaterError("Une opération est déjà en cours.", 409, "UPDATER_BUSY");
  }
  const request = {
    id: crypto.randomUUID(),
    action,
    requestedAt: new Date().toISOString(),
    requestedBy: user?.username || user?.email || (user?.id != null ? String(user.id) : null),
  };
  // Write then rename so the updater never reads a half-written file.
  const tmp = file(`request.json.${request.id}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(request), "utf8");
  await fs.rename(tmp, file("request.json"));
  return request;
}
