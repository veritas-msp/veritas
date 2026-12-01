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
  const backups: string[] = [];

  test.afterAll(async () => {
    const cookie = await signIn(readAccounts().admin);
    for (const filename of backups) {
      await api("DELETE", `/api/maintenance/backup/${encodeURIComponent(filename)}`, { cookie });
    }
    for (const client of await findClients(cookie)) {
      await api("DELETE", `/api/clients/${client.id}?force=true`, { cookie });
    }
  });

  /** Enterprises named after the marker. */
  async function findClients(cookie: string): Promise<{ id: number; name: string }[]> {
    const res = await api<any[]>("GET", "/api/clients", { cookie });
    return (Array.isArray(res.data) ? res.data : []).filter((c) => c.name === marker);
  }

  test("une sauvegarde restaurée remet les données dans leur état", async ({ page }) => {
    const cookie = await signIn(readAccounts().admin);

    // 1. Data that must survive: an enterprise created just before the backup.
    const created = await api("POST", "/api/clients", { cookie, body: { name: marker } });
    expect(created.status, JSON.stringify(created.data)).toBeLessThan(300);
    expect(await findClients(cookie)).toHaveLength(1);

    // 2. Backup from the administration page.
    await page.goto("/admin/server");
    await page.getByRole("tab", { name: "Sauvegardes" }).click();
    await expect(page.getByText("Sauvegardes de la base de données")).toBeVisible();
    await page.getByRole("button", { name: "Sauvegarder maintenant" }).click();
    await expect(page.getByTestId("backup-last-run")).toContainText("Réussie", {
      timeout: 60_000,
    });
    const list = await api<any[]>("GET", "/api/maintenance/backups", { cookie });
    const backup = list.data.find((f) => !f.automatic);
    expect(backup, "fichier de sauvegarde listé").toBeTruthy();
    backups.push(backup.filename);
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
    for (const client of await findClients(cookie)) {
      const res = await api("DELETE", `/api/clients/${client.id}?force=true`, { cookie });
      expect(res.status).toBe(200);
    }
    expect(await findClients(cookie)).toHaveLength(0);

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
    expect(await findClients(cookie)).toHaveLength(1);
  });
});
