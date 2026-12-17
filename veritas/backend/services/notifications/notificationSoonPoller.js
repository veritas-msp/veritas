import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../../utils/supervision/equipmentLifecycleSupervisionReconcile.js";
import { runNotificationSoonScheduler } from "./notificationDispatcher.js";
import { purgeOldUserNotifications } from "./userNotificationService.js";

const TICK_MS = 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 45 * 1000;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;
let setupSkipLogged = false;
/** Ménage de la cloche (anciennes notifications) : une fois par jour suffit. */
const PURGE_EVERY_MS = 24 * 60 * 60 * 1000;
let lastPurgeAt = 0;

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    if (!(await canRunAutoSchemaMigrations())) {
      if (!setupSkipLogged) {
        console.log("[notification-soon-poller] Waiting for setup to complete.");
        setupSkipLogged = true;
      }
      return;
    }
    setupSkipLogged = false;
    await runNotificationSoonScheduler();
    if (Date.now() - lastPurgeAt >= PURGE_EVERY_MS) {
      lastPurgeAt = Date.now();
      await purgeOldUserNotifications().catch((err) =>
        console.warn("[notification-soon-poller] purge:", err?.message || err),
      );
    }
    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true }).catch((err) => {
      console.warn(
        "[notification-soon-poller] lifecycle supervision reconcile:",
        err?.message || err,
      );
    });
  } catch (err) {
    console.error("[notification-soon-poller]", err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

export function startNotificationSoonPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
  timer.unref?.();
  firstRunTimer.unref?.();
}

export function stopNotificationSoonPoller() {
  if (firstRunTimer) {
    clearTimeout(firstRunTimer);
    firstRunTimer = null;
  }
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
