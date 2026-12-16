/** Reads every enabled Proxmox cluster every PROXMOX_SYNC_INTERVAL_MINUTES (default 30). */
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { getSettingsMap } from "../../utils/platform/settingsHelper.js";
import { listEnabledClusterIds } from "../../routes/integrations/proxmox/store.js";
import { runProxmoxClusterSync } from "../../routes/integrations/proxmox/sync.js";

const TICK_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 45 * 1000;
const DEFAULT_INTERVAL_MIN = 30;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;
let lastRunAt = 0;

async function intervalMs() {
  try {
    const map = await getSettingsMap(["PROXMOX_SYNC_INTERVAL_MINUTES"]);
    const n = Number.parseInt(String(map.PROXMOX_SYNC_INTERVAL_MINUTES || ""), 10);
    return (Number.isFinite(n) && n >= 5 ? n : DEFAULT_INTERVAL_MIN) * 60 * 1000;
  } catch {
    return DEFAULT_INTERVAL_MIN * 60 * 1000;
  }
}

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    // Proxmox: Pro integration, nothing to read in Community.
    if (isCommunity()) return;
    if (!(await canRunAutoSchemaMigrations())) return;
    if (Date.now() - lastRunAt < (await intervalMs())) return;
    lastRunAt = Date.now();
    const ids = await listEnabledClusterIds();
    for (const id of ids) {
      const result = await runProxmoxClusterSync(id);
      if (!result.ok) console.warn(`[proxmox-sync] cluster ${id}: ${result.error}`);
    }
  } catch (err) {
    console.error("[proxmox-sync]", err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

export function startProxmoxSyncPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
}

export function stopProxmoxSyncPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}
