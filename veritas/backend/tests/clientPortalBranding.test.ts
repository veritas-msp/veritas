import { describe, expect, it } from "vitest";

import {
  mapPortalBrandingForPortal,
  normalizePortalBrandingInput,
} from "../utils/portal/clientPortalBranding.js";

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as { code?: string }).code ?? "unknown";
  }
};

describe("portail client personnalisé par entreprise", () => {
  it("garde les réglages valides et nettoie les textes", () => {
    const values = normalizePortalBrandingInput({
      accentColor: "#0F766E",
      welcomeTitle: "  Bienvenue  ",
      welcomeMessage: "",
      announcement: { text: "Maintenance samedi", level: "warning", until: "2026-12-20" },
    });
    expect(values.portal_accent_color).toBe("#0f766e");
    expect(values.portal_welcome_title).toBe("Bienvenue");
    expect(values.portal_welcome_message).toBeNull();
    expect(values.portal_announcement_level).toBe("warning");
    expect(values.portal_announcement_until).toBe("2026-12-20");
  });

  it("sans texte, la communication est effacée avec son niveau et sa date", () => {
    const values = normalizePortalBrandingInput({
      announcement: { text: "  ", level: "critical", until: "2026-12-20" },
    });
    expect(values.portal_announcement_text).toBeNull();
    expect(values.portal_announcement_level).toBeNull();
    expect(values.portal_announcement_until).toBeNull();
  });

  it("refuse une couleur, un logo ou une date invalides", () => {
    expect(codeOf(() => normalizePortalBrandingInput({ accentColor: "rouge" }))).toBe(
      "INVALID_COLOR",
    );
    expect(
      codeOf(() => normalizePortalBrandingInput({ logo: "data:image/svg+xml;base64,PHN2Zz4=" })),
    ).toBe("INVALID_LOGO");
    expect(
      codeOf(() =>
        normalizePortalBrandingInput({ logo: `data:image/png;base64,${"A".repeat(300_000)}` }),
      ),
    ).toBe("LOGO_TOO_LARGE");
    expect(
      codeOf(() => normalizePortalBrandingInput({ announcement: { text: "x", until: "demain" } })),
    ).toBe("INVALID_DATE");
  });

  it("la communication disparaît du portail après sa date de fin (incluse)", () => {
    const row = {
      portal_announcement_text: "Maintenance",
      portal_announcement_level: "info",
      portal_announcement_until: "2026-12-20",
    };
    expect(mapPortalBrandingForPortal(row, new Date(2026, 11, 20, 18)).announcement?.text).toBe(
      "Maintenance",
    );
    expect(mapPortalBrandingForPortal(row, new Date(2026, 11, 21, 8)).announcement).toBeNull();
  });
});
