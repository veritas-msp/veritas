import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cronMatches, parseCron } from "../utils/cron.ts";

/** Stand-in for the backup service, used by the scheduler tests. */
const backup = vi.hoisted(() => ({
  plan: { enabled: true, schedule: "0 2 * * *", retentionDays: 14 },
  createBackup: vi.fn(async (_trigger: string) => ({ filename: "veritas-auto-x.sql", size: 10 })),
  pruneAutomaticBackups: vi.fn(async (_days: number, _now: Date) => [] as string[]),
}));

const at = (iso: string) => new Date(iso);

describe("expressions cron", () => {
  it("tous les jours à 2 h", () => {
    const cron = parseCron("0 2 * * *");
    expect(cronMatches(cron, at("2026-11-29T02:00:30"))).toBe(true);
    expect(cronMatches(cron, at("2026-11-29T02:01:00"))).toBe(false);
    expect(cronMatches(cron, at("2026-11-29T14:00:00"))).toBe(false);
  });

  it("pas, plages et listes", () => {
    const cron = parseCron("*/15 8-18 * * 1-5");
    expect(cronMatches(cron, at("2026-11-30T08:45:00"))).toBe(true); // lundi
    expect(cronMatches(cron, at("2026-11-30T08:50:00"))).toBe(false);
    expect(cronMatches(cron, at("2026-11-29T09:00:00"))).toBe(false); // dimanche
  });

  it("dimanche vaut 0 ou 7", () => {
    expect(cronMatches(parseCron("0 3 * * 7"), at("2026-11-29T03:00:00"))).toBe(true);
    expect(cronMatches(parseCron("0 3 * * 0"), at("2026-11-29T03:00:00"))).toBe(true);
  });

  it("jour du mois OU jour de la semaine quand les deux sont restreints", () => {
    const cron = parseCron("0 4 1 * 1");
    expect(cronMatches(cron, at("2026-12-01T04:00:00"))).toBe(true); // le 1er
    expect(cronMatches(cron, at("2026-11-30T04:00:00"))).toBe(true); // un lundi
    expect(cronMatches(cron, at("2026-12-02T04:00:00"))).toBe(false);
  });

  it("refuse les expressions invalides", () => {
    for (const bad of ["", "0 2 * *", "61 * * * *", "0 25 * * *", "a b c d e", "*/0 * * * *"]) {
      expect(() => parseCron(bad), bad).toThrow();
    }
  });
});

describe("rétention des sauvegardes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "veritas-backups-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("ne supprime que les sauvegardes automatiques trop anciennes", async () => {
    vi.stubEnv("VERITAS_BACKUPS_DIR", dir);
    vi.resetModules();
    vi.doMock("../database/db.js", () => ({ pool: { query: vi.fn() } }));
    const { pruneAutomaticBackups } = await import("../services/platform/databaseBackup.ts");
    const now = new Date("2026-11-29T03:00:00Z");
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
    const files: [string, Date][] = [
      ["veritas-auto-old.sql", daysAgo(20)],
      ["veritas-auto-recent.sql", daysAgo(2)],
      ["backup-manual-old.sql", daysAgo(200)],
      ["upload-old.dump", daysAgo(200)],
    ];
    for (const [name, mtime] of files) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, "-- dump");
      fs.utimesSync(file, mtime, mtime);
    }
    const removed = await pruneAutomaticBackups(14, now);
    expect(removed).toEqual(["veritas-auto-old.sql"]);
    expect(fs.readdirSync(dir).sort()).toEqual([
      "backup-manual-old.sql",
      "upload-old.dump",
      "veritas-auto-recent.sql",
    ]);
    vi.unstubAllEnvs();
    vi.doUnmock("../database/db.js");
  });
});

describe("planificateur", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.doMock("../services/platform/databaseBackup.ts", () => ({
      readBackupPlan: async () => backup.plan,
      createBackup: backup.createBackup,
      pruneAutomaticBackups: backup.pruneAutomaticBackups,
    }));
    backup.createBackup.mockClear();
    backup.pruneAutomaticBackups.mockClear();
    backup.plan = { enabled: true, schedule: "0 2 * * *", retentionDays: 14 };
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("sauvegarde à l'heure prévue, une seule fois par minute, puis applique la rétention", async () => {
    const { runScheduledBackupIfDue } = await import("../services/platform/backupScheduler.ts");
    expect(await runScheduledBackupIfDue(at("2026-11-29T01:59:00"))).toBe(false);
    expect(await runScheduledBackupIfDue(at("2026-11-29T02:00:05"))).toBe(true);
    expect(await runScheduledBackupIfDue(at("2026-11-29T02:00:35"))).toBe(false);
    expect(backup.createBackup).toHaveBeenCalledTimes(1);
    expect(backup.createBackup).toHaveBeenCalledWith("schedule");
    expect(backup.pruneAutomaticBackups).toHaveBeenCalledWith(14, at("2026-11-29T02:00:05"));
  });

  it("ne fait rien quand le plan est désactivé", async () => {
    backup.plan = { ...backup.plan, enabled: false };
    const { runScheduledBackupIfDue } = await import("../services/platform/backupScheduler.ts");
    expect(await runScheduledBackupIfDue(at("2026-11-29T02:00:00"))).toBe(false);
    expect(backup.createBackup).not.toHaveBeenCalled();
  });

  it("un échec est journalisé sans arrêter le planificateur", async () => {
    backup.createBackup.mockRejectedValueOnce(new Error("pg_dump is not installed"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { runScheduledBackupIfDue } = await import("../services/platform/backupScheduler.ts");
    expect(await runScheduledBackupIfDue(at("2026-11-29T02:00:00"))).toBe(true);
    expect(error).toHaveBeenCalledWith(
      "[backup] Scheduled backup failed:",
      "pg_dump is not installed",
    );
  });
});
