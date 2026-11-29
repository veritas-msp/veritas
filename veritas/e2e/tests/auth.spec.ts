import { expect, test } from "../lib/fixtures.ts";
import { readAccounts } from "../lib/instance.ts";

test.describe("Connexion", () => {
  test("un mauvais mot de passe est refusé", async ({ page }) => {
    const { support } = readAccounts();
    await page.goto("/login");
    await page.locator("#auth-email").fill(support.email);
    await page.locator("#auth-password").fill("mauvais-mot-de-passe");
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("link", { name: "Entreprises" })).toHaveCount(0);
  });

  test("un collaborateur se connecte et arrive sur l'accueil", async ({ page }) => {
    const { support } = readAccounts();
    await page.goto("/login");
    await page.locator("#auth-email").fill(support.email);
    await page.locator("#auth-password").fill(support.password);
    await page.locator("form button[type=submit]").click();
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.locator('a[href="/tickets"]').first()).toBeVisible();
    // A collaborator without every right gets a home page, not a permission error.
    await page.waitForTimeout(1500);
    await expect(page.getByText(/permission|Impossible de charger/i)).toHaveCount(0);
  });

  test("une page protégée renvoie vers la connexion", async ({ page }) => {
    await page.goto("/enterprises");
    await expect(page).toHaveURL(/\/login/);
  });
});
