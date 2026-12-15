// @vitest-environment node
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildSkinSurfacesCss,
  isHardBackground,
  mapValue,
  OUTPUT,
  skinnedDarkSelector,
  surfaceToken,
} from "../../../scripts/skinSurfaces.mjs";

describe("skinSurfaces.generated.css", () => {
  // Relit et compile tout le CSS du projet : seul il prend 2 à 3 s, mais dépasse les 5 s par
  // défaut quand toute la suite tourne en parallèle (hook pre-push sur une machine chargée).
  it("est à jour (sinon : node scripts/skinSurfaces.mjs)", { timeout: 30_000 }, async () => {
    const expected = await buildSkinSurfacesCss();
    expect(fs.readFileSync(OUTPUT, "utf8")).toBe(expected);
  });

  it("ne retient que les fonds écrits en dur", () => {
    expect(isHardBackground("#fff")).toBe(true);
    expect(isHardBackground("light-dark(#ffffff, var(--msp-surface))")).toBe(true);
    expect(isHardBackground("linear-gradient(180deg, #f9fafb, #f3f4f6)")).toBe(true);
    expect(isHardBackground("var(--msp-surface, #fff)")).toBe(false);
    expect(
      isHardBackground(
        "color-mix(in srgb, var(--msp-surface-2, #f4f7fb) 70%, var(--msp-surface, #fff))",
      ),
    ).toBe(false);
    expect(isHardBackground("transparent")).toBe(false);
  });

  it("ramène les fonds marine de Classique sombre à la surface du thème de même rang", () => {
    expect(mapValue("#02050a", surfaceToken)).toBe("--msp-bg");
    expect(mapValue("#152238", surfaceToken)).toBe("--msp-surface-2");
    expect(mapValue("#1f2d4a", surfaceToken)).toBe("--msp-surface");
    expect(mapValue("linear-gradient(180deg, #283858, #2a3a55)", surfaceToken)).toBe(
      "--msp-surface-3",
    );
    // Teintes de statut, translucides ou déjà sur les jetons : inchangées.
    expect(mapValue("#3b1d1d", surfaceToken)).toBeNull();
    expect(mapValue("rgba(26, 37, 64, 0.3)", surfaceToken)).toBeNull();
    expect(mapValue("var(--msp-surface, #1a2540)", surfaceToken)).toBeNull();
  });

  it("limite les règles sombres aux thèmes habillés", () => {
    expect(skinnedDarkSelector("html.dark .x")).toBe("html.dark[data-skinned] .x");
    expect(skinnedDarkSelector(".dark .x")).toBe(
      ":is(html[data-skinned].dark, html[data-skinned] .dark) .x",
    );
    expect(skinnedDarkSelector("body.dark .x")).toBeNull();
    expect(skinnedDarkSelector("html:not(.dark) .x")).toBeNull();
    expect(skinnedDarkSelector(".x")).toBeNull();
  });
});
