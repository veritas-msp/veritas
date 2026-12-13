import { collectPageErrors, expect, test } from "../lib/fixtures.ts";
import { api, readAccounts, signIn } from "../lib/instance.ts";

/**
 * « Voir la supervision » sans « gérer » : on consulte le centre, on n'agit sur rien.
 * Une action refusée répond 403 ; une alerte inconnue, pour l'admin, répond 404
 * (la route existe : le 403 du collaborateur vient bien du droit, pas d'une route absente).
 */
const ACTIONS: Array<[method: string, path: string, body?: unknown]> = [
  ["POST", "/api/supervision/alerts/e2e-unknown/take", { note: "x" }],
  ["POST", "/api/supervision/alerts/e2e-unknown/ack", {}],
  ["POST", "/api/supervision/alerts/e2e-unknown/link", { linkedTicketId: 1 }],
  ["POST", "/api/supervision/alerts/exclusions", { equipmentId: "x", family: "servers" }],
  ["DELETE", "/api/supervision/alerts/exclusions/1"],
  ["PATCH", "/api/supervision/interventions/1", { status: "done" }],
  ["POST", "/api/supervision/interventions/1/entries", { text: "x" }],
  ["POST", "/api/supervision/park-snapshots/capture", {}],
];

test.describe("Supervision en lecture seule", () => {
  test.skip(() => !readAccounts().viewer, "Profil personnalisé : édition Pro.");

  test("l'API laisse consulter mais refuse toute action", async () => {
    const cookie = await signIn(readAccounts().viewer!);
    expect((await api("GET", "/api/supervision/alerts/active", { cookie })).status).toBe(200);
    for (const [method, path, body] of ACTIONS) {
      const res = await api(method, path, { cookie, body });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  test("pour l'admin, prendre une alerte inconnue répond 404, sans rien créer", async () => {
    const cookie = await signIn(readAccounts().admin);
    const res = await api("POST", "/api/supervision/alerts/e2e-unknown/take", {
      cookie,
      body: { note: "x" },
    });
    expect(res.status).toBe(404);
  });

  test("le centre de supervision s'ouvre sans erreur", async ({ page, context, baseURL }) => {
    const cookie = await signIn(readAccounts().viewer!);
    await context.addCookies([
      { name: "token", value: cookie.slice("token=".length), url: baseURL! },
    ]);
    const errors = collectPageErrors(page);
    await page.goto("/supervision");
    await expect(page.getByRole("tab", { name: /Alertes/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Créer un suivi/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
