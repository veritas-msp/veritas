import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MyPermissions, PermissionGrants } from "../../api/platform/permissions";
import type { PermissionsContextValue } from "../PermissionsContext";
import type { AuthContextValue, AuthUser } from "../../types/auth";

const auth = vi.hoisted(() => ({ value: null as AuthContextValue | null }));
const api = vi.hoisted(() => ({
  me: null as MyPermissions | null,
  profiles: {} as Record<string, PermissionGrants>,
}));

vi.mock("../AuthContext", () => ({ useAuthContext: () => auth.value }));
vi.mock("../../api/platform/permissions", () => ({
  fetchMyPermissions: vi.fn(async () => api.me),
  fetchProfilePermissions: vi.fn(async (name: string) => ({
    permissions: api.profiles[name] || {},
  })),
}));

const { PermissionsProvider, usePermissions } = await import("../PermissionsContext");

/** Renders the provider and returns a getter for the latest context value. */
function renderProvider(): () => PermissionsContextValue {
  const latest: { current: PermissionsContextValue | null } = { current: null };
  function Probe() {
    latest.current = usePermissions();
    return null;
  }
  render(
    <PermissionsProvider>
      <Probe />
    </PermissionsProvider>,
  );
  return () => {
    if (!latest.current) throw new Error("PermissionsProvider did not render");
    return latest.current;
  };
}

const signedIn = (user: AuthUser, role = "utilisateur"): AuthContextValue => ({
  user,
  userRole: role,
  loading: false,
});

beforeEach(() => {
  sessionStorage.clear();
  api.profiles = {};
});
afterEach(cleanup);

describe("PermissionsProvider", () => {
  it("donne les droits renvoyés par /permissions/me", async () => {
    auth.value = signedIn({ id: "u1", profile: "Support" });
    api.me = { isAdmin: false, permissions: ["tickets.view"] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    expect(ctx().can("tickets.view")).toBe(true);
    expect(ctx().can("tickets.create")).toBe(false);
    expect(ctx().canAny(["tickets.create", "tickets.view"])).toBe(true);
    expect(ctx().canAll(["tickets.create", "tickets.view"])).toBe(false);
  });

  it("un administrateur (isAdmin) a tous les droits", async () => {
    auth.value = signedIn({ id: "u1", profile: "Super Admin" }, "admin");
    api.me = { isAdmin: true, permissions: [] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    expect(ctx().can("admin_panel.users")).toBe(true);
  });

  it("le profil Administrateur suit sa matrice", async () => {
    auth.value = signedIn({ id: "u1", profile: "Administrateur" });
    api.me = { isAdmin: false, permissions: ["admin_panel.general"] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    expect(ctx().can("admin_panel.general")).toBe(true);
    expect(ctx().can("admin_panel.users")).toBe(false);
  });

  it("sans session, aucun droit", async () => {
    auth.value = { user: null, userRole: null, loading: false };
    api.me = { isAdmin: true, permissions: ["tickets.view"] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    expect(ctx().can("tickets.view")).toBe(false);
  });

  it("l'aperçu d'un profil applique ses droits et coupe le mode admin", async () => {
    auth.value = signedIn({ id: "u1", profile: "Super Admin" }, "admin");
    api.me = { isAdmin: true, permissions: [] };
    api.profiles.Support = { "tickets.view": true, "tickets.create": false };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    act(() => {
      expect(ctx().startProfilePreview("Support")).toBe(true);
    });
    await waitFor(() => expect(ctx().isPreviewing && !ctx().loading).toBe(true));
    expect(ctx().isAdmin).toBe(false);
    expect(ctx().can("tickets.view")).toBe(true);
    expect(ctx().can("tickets.create")).toBe(false);
    act(() => ctx().stopProfilePreview());
    expect(ctx().can("tickets.create")).toBe(true);
  });

  it("refuse l'aperçu du profil Super Admin", async () => {
    auth.value = signedIn({ id: "u1", profile: "Super Admin" }, "admin");
    api.me = { isAdmin: true, permissions: [] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    act(() => {
      expect(ctx().startProfilePreview("Super Admin")).toBe(false);
    });
  });

  it("un collaborateur ordinaire ne peut pas lancer d'aperçu", async () => {
    auth.value = signedIn({ id: "u1", profile: "Support" });
    api.me = { isAdmin: false, permissions: ["tickets.view"] };
    const ctx = renderProvider();
    await waitFor(() => expect(ctx().loading).toBe(false));
    act(() => {
      expect(ctx().startProfilePreview("Support")).toBe(false);
    });
  });
});
