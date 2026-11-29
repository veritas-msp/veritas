import { adminTest as test, expect } from "../lib/fixtures.ts";
import { api, readAccounts, signIn } from "../lib/instance.ts";

/**
 * Full backup → restore cycle. Restoring overwrites the database, so it only runs on a
 * throwaway instance (CI) with E2E_BACKUP_RESTORE=true.
 */
test.describe("Sauvegardes", () => {
  test.skip(
    process.env.E2E_BACKUP_RESTORE !== "true",
    "Restaure la base : réservé à une instance jetable (E2E_BACKUP_RESTORE=true).",
  );

  const marker = `E2E Restore ${Date.now()}`;
  const created: string[] = [];

  test.afterAll(async () => {
    const cookie = await signIn(readAccounts().admin);
    for (const filename of created) {
      await api("DELETE", `/api/maintenance/backup/${encodeURIComponent(filename)}`, { cookie });
    }
    await api("DELETE", `/api/profiles/${encodeURIComponent(marker)}`, { cookie });
  });

  test("une sauvegarde restaurée remet les données dans leur état", async ({ page }) => {
    const cookie = await signIn(readAccounts().admin);

    // 1. Data that must survive: a profile created just before the backup.
    const profile = await api("POST", "/api/profiles", {
      cookie,
      body: { name: marker, label: "Marqueur de restauration" },
    });
    expect(profile.status).toBeLessThan(300);

    // 2. Backup from the administration page.
    await page.goto("/admin/maintenance");
    await expect(page.getByText("Sauvegardes de la base de données")).toBeVisible();
    await page.getByRole("button", { name: "Sauvegarder maintenant" }).click();
    await expect(page.getByTestId("backup-last-run")).toContainText("Réussie", {
      timeout: 60_000,
    });
    const list = await api<any[]>("GET", "/api/maintenance/backups", { cookie });
    const backup = list.data.find((f) => !f.automatic);
    expect(backup, "fichier de sauvegarde listé").toBeTruthy();
    created.push(backup.filename);
    await expect(page.getByText(backup.filename)).toBeVisible();

    // The file is a real SQL dump and can be downloaded.
    const download = await api<string>(
      "GET",
      `/api/maintenance/backup/${encodeURIComponent(backup.filename)}/download`,
      { cookie },
    );
    expect(download.status).toBe(200);
    expect(String(download.data)).toContain("PostgreSQL database dump");

    // 3. The data disappears…
    expect(
      (await api("DELETE", `/api/profiles/${encodeURIComponent(marker)}`, { cookie })).status,
    ).toBeLessThan(300);
    const without = await api<any[]>("GET", "/api/profiles", { cookie });
    expect(JSON.stringify(without.data)).not.toContain(marker);

    // 4. …and comes back with the restore.
    const restored = await api("POST", "/api/maintenance/restore", {
      cookie,
      body: { filename: backup.filename },
    });
    expect(restored.status).toBe(200);
    // The restore closed every database session: the server must still answer.
    await expect
      .poll(async () => (await api("GET", "/health")).status, { timeout: 30_000 })
      .toBe(200);
    const after = await api<any[]>("GET", "/api/profiles", { cookie });
    expect(JSON.stringify(after.data)).toContain(marker);
  });
});
