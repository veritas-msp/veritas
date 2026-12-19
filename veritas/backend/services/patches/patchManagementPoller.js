/**
 * Cybersécurité › Correctifs, in the background: every minute the update deployments move on
 * (jobs followed, next wave, scheduled reboots); once a day the Windows CVE catalog is refreshed.
 * Deployments are Veritas Pro: skipped silently in Community, where the catalog still syncs.
 */
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { isCatalogSyncDue, syncCveCatalog } from "./cveCatalog.js";
import { runDeploymentDispatcher } from "./patchDeployments.js";

const TICK_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    if (!(await canRunAutoSchemaMigrations())) return;
    if (!isCommunity()) await runDeploymentDispatcher();
    if (await isCatalogSyncDue()) {
      // A few minutes on the first run (12 documents of ~20 MB): not awaited.
      syncCveCatalog().catch((err) => console.warn("[patches] catalog sync:", err?.message || err));
    }
  } catch (err) {
    console.error("[patches]", err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

export function startPatchManagementPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
}

export function stopPatchManagementPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}
