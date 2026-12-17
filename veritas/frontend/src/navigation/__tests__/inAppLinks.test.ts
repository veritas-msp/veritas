import { describe, expect, it } from "vitest";
import { isNewTabLinkClick, resolveInAppLink } from "../inAppLinks";

const HERE = "https://veritas.example.com/planning";

function click(overrides: Partial<Parameters<typeof isNewTabLinkClick>[0]> = {}) {
  return {
    button: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...overrides,
  };
}

function anchor(target: string | null, attributes: string[] = []) {
  return { target, hasAttribute: (name: string) => attributes.includes(name) };
}

describe("liens vers Veritas ouverts dans un onglet Veritas", () => {
  it("reconnaît une fiche de l'application, en chemin relatif ou complet", () => {
    expect(resolveInAppLink("/tickets/79", HERE)).toMatchObject({
      path: "/tickets/79",
      docType: "TicketDetail",
      data: { ticketId: "79", ticketNumber: "79" },
      opensTab: true,
    });
    expect(
      resolveInAppLink("https://veritas.example.com/supervision/clients/4/equipment/servers", HERE),
    ).toMatchObject({ docType: "Equipment", opensTab: true });
    // Une page sans onglet à elle : on y va dans l'application.
    expect(resolveInAppLink("/planning", HERE)).toMatchObject({
      docType: "Planning",
      opensTab: false,
    });
  });

  it("laisse au navigateur les autres sites, les fichiers, l'API et le portail", () => {
    expect(resolveInAppLink("https://example.com/tickets/79", HERE)).toBeNull();
    expect(resolveInAppLink("/uploads/rapport.pdf", HERE)).toBeNull();
    expect(resolveInAppLink("/api/tickets/79", HERE)).toBeNull();
    expect(resolveInAppLink("/portail", HERE)).toBeNull();
    expect(resolveInAppLink("mailto:jean@example.com", HERE)).toBeNull();
    expect(resolveInAppLink("", HERE)).toBeNull();
  });

  it("ne prend que les clics qui ouvriraient un onglet du navigateur", () => {
    expect(isNewTabLinkClick(click(), anchor("_blank"))).toBe(true);
    expect(isNewTabLinkClick(click({ button: 1 }), anchor("_blank"))).toBe(true);
    // Lien ordinaire, ou Ctrl / Cmd / Maj : le comportement voulu reste celui du navigateur.
    expect(isNewTabLinkClick(click(), anchor(null))).toBe(false);
    expect(isNewTabLinkClick(click({ ctrlKey: true }), anchor("_blank"))).toBe(false);
    expect(isNewTabLinkClick(click({ metaKey: true }), anchor("_blank"))).toBe(false);
    expect(isNewTabLinkClick(click({ shiftKey: true }), anchor("_blank"))).toBe(false);
    expect(isNewTabLinkClick(click(), anchor("_blank", ["download"]))).toBe(false);
    expect(isNewTabLinkClick(click({ defaultPrevented: true }), anchor("_blank"))).toBe(false);
    expect(isNewTabLinkClick(click({ button: 2 }), anchor("_blank"))).toBe(false);
  });
});
