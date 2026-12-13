import { describe, expect, it } from "vitest";

import { normalizePortal } from "../utils/portal/authPortal.js";
import {
  buildLoginBrandingPayload,
  normalizeLoginBrandingFlat,
} from "../utils/platform/loginBranding.js";

describe("connexion unique agents / portail client", () => {
  it("ramène toute valeur inconnue à la page agents", () => {
    expect(normalizePortal("client")).toBe("client");
    expect(normalizePortal("agent")).toBe("agent");
    expect(normalizePortal(undefined)).toBe("agent");
    expect(normalizePortal("admin")).toBe("agent");
  });
});

describe("modèle de page de connexion", () => {
  it("garde un modèle connu et retombe sur « Classique » sinon", () => {
    const flat: Record<string, string> = normalizeLoginBrandingFlat({
      app_login_client_page_layout: "glass",
      app_login_agent_page_layout: "nimporte-quoi",
    });
    expect(flat.app_login_client_page_layout).toBe("glass");
    expect(flat.app_login_agent_page_layout).toBe("split_left");
    const payload = buildLoginBrandingPayload(flat);
    expect(payload.client.pageLayout).toBe("glass");
    expect(payload.agent.pageLayout).toBe("split_left");
  });
});
