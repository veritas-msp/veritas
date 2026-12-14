import { describe, expect, it } from "vitest";

import {
  buildPortalSignupLink,
  normalizeInviteEmail,
  readPortalSignupToken,
  validateSignupInput,
} from "../utils/portal/portalSignup.js";

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as { code?: string }).code ?? "unknown";
  }
};

describe("invitation de bienvenue au portail", () => {
  it("normalise l'adresse et refuse une adresse invalide", () => {
    expect(normalizeInviteEmail("  Camille.Test@Exemple.FR ")).toBe("camille.test@exemple.fr");
    expect(normalizeInviteEmail("pas-une-adresse")).toBeNull();
  });

  it("le lien d'inscription porte l'entreprise et l'email, et se relit", () => {
    const link = buildPortalSignupLink({ clientId: 42, email: "camille@exemple.fr" });
    expect(link).toContain("/portail/inscription#token=");
    const token = link.split("#token=")[1];
    const payload = readPortalSignupToken(token);
    expect(payload.clientId).toBe(42);
    expect(payload.email).toBe("camille@exemple.fr");
    expect(payload.portalRole).toBe("user");
  });

  it("refuse un lien abîmé", () => {
    expect(codeOf(() => readPortalSignupToken("abc.def.ghi"))).toBe("INVALID_LINK");
    expect(codeOf(() => readPortalSignupToken(""))).toBe("INVALID_LINK");
  });

  it("vérifie le formulaire d'inscription", () => {
    const base = { firstName: "Camille", lastName: "Test", password: "Vendanges2026" };
    expect(validateSignupInput({ ...base, phone: "06 12 34 56 78" }).phone).toBe("06 12 34 56 78");
    expect(codeOf(() => validateSignupInput({ ...base, lastName: "  " }))).toBe("NAME_REQUIRED");
    expect(codeOf(() => validateSignupInput({ ...base, phone: "abc" }))).toBe("INVALID_PHONE");
    expect(codeOf(() => validateSignupInput({ ...base, password: "court1" }))).toBe(
      "WEAK_PASSWORD",
    );
  });
});
