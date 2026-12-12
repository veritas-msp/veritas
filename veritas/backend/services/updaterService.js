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
