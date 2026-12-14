import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { resolveDatabaseCredentials } = await import("../utils/schema/databaseConfigStore.js");

const saved = {
  db_host: "db.internal",
  db_port: "5432",
  db_name: "veritas",
  db_user: "veritas",
  db_password: "s3cret",
};

describe("mot de passe PostgreSQL enregistré", () => {
  it("est repris pour le même serveur quand le champ reste vide", () => {
    expect(resolveDatabaseCredentials({ ...saved, db_password: "" }, saved).db_password).toBe(
      "s3cret",
    );
    expect(resolveDatabaseCredentials({ db_host: "DB.internal" }, saved).db_password).toBe(
      "s3cret",
    );
  });

  it("n'est jamais envoyé vers un autre serveur, port, compte ou base", () => {
    for (const change of [
      { db_host: "attacker.example" },
      { db_port: "6543" },
      { db_user: "postgres" },
      { db_name: "other" },
    ]) {
      expect(
        resolveDatabaseCredentials({ ...change }, saved).db_password,
        JSON.stringify(change),
      ).toBe("");
    }
  });

  it("garde un mot de passe saisi", () => {
    expect(
      resolveDatabaseCredentials({ db_host: "new.example", db_password: "typed" }, saved)
        .db_password,
    ).toBe("typed");
  });
});
