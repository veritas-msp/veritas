// @vitest-environment node
/// <reference types="node" />
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEGACY_ICONS, buildIconBundle } from "../../../iconBundlePlugin.mjs";

const SRC = path.resolve(import.meta.dirname, "../..");

describe("icônes embarquées", () => {
  const { sets, missing } = buildIconBundle(SRC);

  it("chaque icône utilisée existe dans son jeu (sinon elle s'affiche vide)", () => {
    expect(missing).toEqual([]);
  });

  it("embarque les icônes courantes", () => {
    const mdi = sets.find((set) => set.prefix === "mdi");
    expect(mdi?.icons["account-outline"] ?? mdi?.aliases?.["account-outline"]).toBeTruthy();
  });

  it("les anciens noms, enregistrés en base, restent affichables", () => {
    for (const oldName of Object.keys(LEGACY_ICONS)) {
      const [prefix, name] = oldName.split(":") as [string, string];
      const set = sets.find((s) => s.prefix === prefix);
      expect(set?.icons[name], oldName).toBeTruthy();
    }
  });
});
