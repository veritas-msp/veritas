import { adminTest as test, collectPageErrors, expect } from "../lib/fixtures.ts";

/** Every page of the main menu, for an administrator who sees them all. */
const PAGES = [
  "/",
  "/enterprises",
  "/contacts",
  "/prestataires",
  "/tickets",
  "/sales",
  "/planning",
  "/supervision",
  "/campaigns",
  "/inventory",
  "/cybersecurity",
  "/services",
  "/dashboard",
  "/knowledge-base",
  "/documents",
  "/reports",
  "/admin",
];

test.describe("Navigation administrateur", () => {
  for (const path of PAGES) {
    test(`la page ${path} s'affiche sans erreur`, async ({ page }) => {
      const errors = collectPageErrors(page);
      await page.goto(path);
      await expect(page).not.toHaveURL(/\/login/);
      // The menu is part of every page once the app has rendered.
      await expect(page.locator('a[href="/enterprises"]').first()).toBeVisible();
      // Some pages poll continuously (supervision): let the first loads settle instead
      // of waiting for an idle network.
      await page.waitForTimeout(1500);
      expect(errors).toEqual([]);
    });
  }
});
