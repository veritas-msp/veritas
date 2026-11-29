import { expect, test } from "../lib/fixtures.ts";
import { api, randomPassword, readAccounts, signIn } from "../lib/instance.ts";

test.describe("Collaborateurs", () => {
  test("deux comptes ne peuvent pas partager la même adresse email", async () => {
    const { admin, support } = readAccounts();
    const cookie = await signIn(admin);
    const duplicate = await api("POST", "/api/users", {
      cookie,
      body: {
        email: support.email.toUpperCase(),
        password: randomPassword(),
        username: "e2e-doublon",
      },
    });
    expect(duplicate.status).toBe(409);
    // The original account still signs in.
    await signIn(support);
  });
});
