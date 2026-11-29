import { expect, supportTest as test } from "../lib/fixtures.ts";
import { api, readAccounts, signIn } from "../lib/instance.ts";

/** Pages a profile limited to Support must not see. */
const HIDDEN_PAGES = ["/enterprises", "/contacts", "/planning", "/dashboard", "/documents"];

test.describe("Droits d'un profil limité au support", () => {
  // In Community every profile sees Entreprises and Contact, and rights are not customisable.
  test.skip(() => readAccounts().edition !== "pro", "Permissions personnalisées : édition Pro.");

  test("le menu ne montre que le support", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('a[href="/tickets"]').first()).toBeVisible();
    for (const href of HIDDEN_PAGES) {
      await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
    }
  });

  test("une page interdite ouverte par son adresse renvoie à l'accueil", async ({ page }) => {
    await page.goto("/enterprises");
    await expect(page.locator('a[href="/tickets"]').first()).toBeVisible();
    await expect(page).not.toHaveURL(/\/enterprises/);
  });

  test("l'API refuse les données clients", async () => {
    const cookie = await signIn(readAccounts().support);
    expect((await api("GET", "/api/clients", { cookie })).status).toBe(403);
    expect((await api("POST", "/api/clients", { cookie, body: { name: "x" } })).status).toBe(403);
  });
});
