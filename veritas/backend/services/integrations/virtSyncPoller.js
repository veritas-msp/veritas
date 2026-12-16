/** Reads every enabled Hyper-V, AWS and Azure connection every VIRT_SYNC_INTERVAL_MINUTES (default 30). A Hyper-V read is an RMM job: each round collects the previous job and queues the next. */
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { getSettingsMap } from "../../utils/platform/settingsHelper.js";
import { listEnabledConnectionIds } from "../../routes/integrations/virt/store.js";
import { runVirtConnectionSync } from "../../routes/integrations/virt/sync.js";

const TICK_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;
const DEFAULT_INTERVAL_MIN = 30;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;
let lastRunAt = 0;

async function intervalMs() {
  try {
    const map = await getSettingsMap(["VIRT_SYNC_INTERVAL_MINUTES"]);
    const n = Number.parseInt(String(map.VIRT_SYNC_INTERVAL_MINUTES || ""), 10);
    return (Number.isFinite(n) && n >= 5 ? n : DEFAULT_INTERVAL_MIN) * 60 * 1000;
  } catch {
    return DEFAULT_INTERVAL_MIN * 60 * 1000;
  }
}

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    // Hyper-V, AWS and Azure: Pro integration, nothing to read in Community.
    if (isCommunity()) return;
    if (!(await canRunAutoSchemaMigrations())) return;
    if (Date.now() - lastRunAt < (await intervalMs())) return;
    lastRunAt = Date.now();
    const ids = await listEnabledConnectionIds();
    for (const id of ids) {
      const result = await runVirtConnectionSync(id);
      if (!result.ok) console.warn(`[virt-sync] connection ${id}: ${result.error}`);
    }
  } catch (err) {
    console.error("[virt-sync]", err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

export function startVirtSyncPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
}

export function stopVirtSyncPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}
