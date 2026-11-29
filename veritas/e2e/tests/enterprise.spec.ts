import { adminTest as test, collectPageErrors, expect } from "../lib/fixtures.ts";
import { api, readAccounts, signIn } from "../lib/instance.ts";

/** Rows of a list endpoint, whatever its envelope ({ clients }, { contacts }, { rows }…). */
function rowsOf(data: unknown): any[] {
  if (Array.isArray(data)) return data;
  const values = Object.values((data as Record<string, unknown>) || {});
  return (values.find(Array.isArray) as any[]) || [];
}

test.describe("Entreprises", () => {
  const stamp = Date.now();
  const enterpriseName = `E2E Entreprise ${stamp}`;
  const contactName = `E2E Contact ${stamp}`;

  test.afterAll(async () => {
    // Remove what the test created, whatever its outcome. `force` also purges what is
    // linked to the enterprise (a plain delete refuses while anything is attached).
    const cookie = await signIn(readAccounts().admin);
    const failures: string[] = [];
    const clients = await api("GET", "/api/clients", { cookie });
    for (const client of rowsOf(clients.data).filter((c) => c.name === enterpriseName)) {
      const res = await api("DELETE", `/api/clients/${client.id}?force=true`, { cookie });
      if (res.status !== 200) failures.push(`entreprise ${client.id}: ${res.status}`);
    }
    const contacts = await api("GET", `/api/contacts?search=${encodeURIComponent(contactName)}`, {
      cookie,
    });
    for (const contact of rowsOf(contacts.data).filter((c) => c.nom === contactName)) {
      const res = await api("DELETE", `/api/contacts/${contact.id}`, { cookie });
      if (res.status !== 200) failures.push(`contact ${contact.id}: ${res.status}`);
    }
    expect(failures, "nettoyage des données de test").toEqual([]);
  });

  test("créer une entreprise avec son contact principal, puis la retrouver", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto("/enterprises");
    // An empty list shows a second "Nouvelle entreprise" button in its empty state.
    await page.getByRole("button", { name: "Nouvelle entreprise" }).first().click();

    // Identity step: the name.
    await page.getByPlaceholder("Société Dupont").fill(enterpriseName);
    // Contact step: a primary contact is required to create an enterprise.
    await page
      .getByRole("button", { name: /^Contact/ })
      .last()
      .click();
    await page.getByPlaceholder(/Rechercher un contact/).fill(contactName);
    await page.getByRole("button", { name: "Créer un contact" }).click();
    await page.getByPlaceholder("Dupont").fill(contactName);
    await page.getByRole("button", { name: "Valider le contact" }).click();

    await page.getByRole("button", { name: "Créer l'entreprise" }).click();
    await expect(page.getByText(enterpriseName).first()).toBeVisible();

    await page.goto("/enterprises");
    await page.getByRole("textbox", { name: "Rechercher une entreprise" }).fill(enterpriseName);
    await expect(
      page.getByRole("checkbox", { name: `Sélectionner ${enterpriseName}` }),
    ).toBeVisible();
    await expect(page.getByText(contactName).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
