/**
 * Runs the scheduled database backup when the saved plan's cron expression matches the
 * current minute, then prunes the scheduled backups past the retention.
 */
import { cronMatches, parseCron } from "../utils/cron.ts";
import { createBackup, pruneAutomaticBackups, readBackupPlan } from "./databaseBackup.ts";

const TICK_MS = 30_000;

let timer: NodeJS.Timeout | null = null;
let lastMinute = "";

function minuteKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()} ${date.getHours()}:${date.getMinutes()}`;
}

export async function runScheduledBackupIfDue(now = new Date()): Promise<boolean> {
  const key = minuteKey(now);
  if (key === lastMinute) return false;
  const plan = await readBackupPlan();
  if (!plan.enabled || !cronMatches(parseCron(plan.schedule), now)) return false;
  lastMinute = key;
  try {
    const file = await createBackup("schedule");
    const removed = await pruneAutomaticBackups(plan.retentionDays, now);
    console.log(
      `[backup] Scheduled backup ${file.filename} (${file.size} bytes)` +
        (removed.length ? `, ${removed.length} old backup(s) removed.` : "."),
    );
  } catch (err) {
    console.error("[backup] Scheduled backup failed:", (err as Error).message);
  }
  return true;
}

export function startBackupScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    runScheduledBackupIfDue().catch((err) =>
      console.error("[backup] Scheduler tick failed:", (err as Error).message),
    );
  }, TICK_MS);
  timer.unref();
}

export function stopBackupScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** For tests. */
export function resetBackupScheduler(): void {
  lastMinute = "";
}
