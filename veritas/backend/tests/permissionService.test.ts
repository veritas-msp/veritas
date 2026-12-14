import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-ins for the database: users → profile, profile → matrix rows, profile rows.
const { ALL_PERMISSION_KEYS } = await vi.hoisted(() => import("../config/permissionCatalog.js"));
type UserRow = string | { role: string | null; profile: string | null };
interface FakeDb {
  users: Record<string, UserRow>;
  matrices: Record<string, string[]>;
  profiles: Record<string, Record<string, unknown>>;
}
const db = vi.hoisted<FakeDb>(() => ({ users: {}, matrices: {}, profiles: {} }));

vi.mock("../database/db.js", () => ({
  pool: {
    query: vi.fn(async (sql: string, params: string[]) => {
      if (sql.includes("FROM v_b_users WHERE id")) {
        const entry = db.users[params[0] ?? ""];
        if (entry === undefined) return { rows: [] };
        const row = typeof entry === "string" ? { role: "utilisateur", profile: entry } : entry;
        return { rows: [row] };
      }
      if (sql.includes("FROM v_b_profile_permissions")) {
        // Like the real table: one row per catalog key once a matrix is saved.
        const keys = db.matrices[params[0] ?? ""];
        if (!keys) return { rows: [] };
        return {
          rows: ALL_PERMISSION_KEYS.map((permission_key: string) => ({
            permission_key,
            allowed: keys.includes(permission_key),
          })),
        };
      }
      return { rows: [] };
    }),
    connect: vi.fn(async () => ({ query: vi.fn(async () => ({ rows: [] })), release() {} })),
  },
}));
vi.mock("../services/auth/profilePermissions.js", () => ({
  resolveEffectiveProfile: vi.fn(async (name: string) => db.profiles[name] ?? null),
}));

const {
  getUserPermissions,
  userHasAllPermissions,
  userHasAnyPermission,
  invalidateAllPermissions,
  sanitizeGrantedPermissions,
} = await import("../services/auth/permissionService.ts");

const user = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  role: "utilisateur",
  ...extra,
});

beforeEach(() => {
  invalidateAllPermissions();
  db.users = {};
  db.matrices = {};
  db.profiles = {};
});

describe("droits effectifs = matrice ∩ accès pages", () => {
  it("accorde les droits de la matrice quand la page est activée", async () => {
    db.users.u1 = "Support";
    db.profiles.Support = { name: "Support", tickets_enabled: true };
    db.matrices.Support = ["tickets.view", "tickets.create"];
    expect(await userHasAllPermissions(user("u1"), ["tickets.view", "tickets.create"])).toBe(true);
  });

  it("retire les droits d'un module dont la page est désactivée", async () => {
    db.users.u1 = "Support";
    db.profiles.Support = { name: "Support", tickets_enabled: false };
    db.matrices.Support = ["tickets.view", "tickets.create"];
    expect(await userHasAnyPermission(user("u1"), ["tickets.view", "tickets.create"])).toBe(false);
  });

  it("rend les droits quand la page est réactivée (la matrice est conservée)", async () => {
    db.users.u1 = "Support";
    db.profiles.Support = { name: "Support", tickets_enabled: false };
    db.matrices.Support = ["tickets.view"];
    expect(await userHasAllPermissions(user("u1"), ["tickets.view"])).toBe(false);
    db.profiles.Support.tickets_enabled = true;
    invalidateAllPermissions();
    expect(await userHasAllPermissions(user("u1"), ["tickets.view"])).toBe(true);
  });

  it("n'accorde rien pour un profil qui n'existe plus", async () => {
    db.users.u1 = "Fantôme";
    db.matrices["Fantôme"] = ["tickets.view"];
    expect((await getUserPermissions(user("u1"))).size).toBe(0);
  });

  it("un compte supprimé n'a plus aucun droit, même avec un jeton admin", async () => {
    expect((await getUserPermissions(user("supprimé", { role: "admin" }))).size).toBe(0);
  });

  it("n'accorde rien à un utilisateur sans profil", async () => {
    expect((await getUserPermissions(user("u1"))).size).toBe(0);
  });

  it("refuse un droit absent de la matrice même si la page est activée", async () => {
    db.users.u1 = "Lecture";
    db.profiles.Lecture = { name: "Lecture", tickets_enabled: true };
    db.matrices.Lecture = ["tickets.view"];
    expect(await userHasAllPermissions(user("u1"), ["tickets.create"])).toBe(false);
  });
});

describe("contournement de la matrice", () => {
  it("le rôle admin a tous les droits", async () => {
    db.users.u1 = { role: "admin", profile: null };
    expect(await userHasAllPermissions(user("u1"), ["admin_panel.users"])).toBe(true);
  });

  it("un admin rétrogradé perd ses droits même avec un ancien jeton", async () => {
    db.users.u1 = { role: "utilisateur", profile: null };
    expect(await userHasAllPermissions(user("u1", { role: "admin" }), ["admin_panel.users"])).toBe(
      false,
    );
  });

  it("le profil Super Admin a tous les droits", async () => {
    db.users.u1 = "Super Admin";
    expect(await userHasAllPermissions(user("u1"), ["admin_panel.users"])).toBe(true);
  });

  it("le profil Administrateur suit sa matrice", async () => {
    db.users.u1 = "Administrateur";
    db.profiles.Administrateur = { name: "Administrateur", administration_enabled: true };
    db.matrices.Administrateur = ["admin_panel.general", "dashboard.view"];
    expect(await userHasAllPermissions(user("u1"), ["admin_panel.general"])).toBe(true);
    expect(await userHasAllPermissions(user("u1"), ["admin_panel.users"])).toBe(false);
  });

  it("le profil lu en base prime sur celui du jeton", async () => {
    db.users.u1 = "Lecture";
    db.profiles.Lecture = { name: "Lecture", tickets_enabled: true };
    db.matrices.Lecture = ["tickets.view"];
    // A stale token still claiming Super Admin does not bypass the matrix.
    const stale = user("u1", { profile: "Super Admin" });
    expect(await userHasAllPermissions(stale, ["admin_panel.users"])).toBe(false);
  });
});

describe("sanitizeGrantedPermissions", () => {
  it("ignore les clés inconnues", () => {
    const set = sanitizeGrantedPermissions({ "tickets.view": true, "pirate.root": true });
    expect(set.has("tickets.view")).toBe(true);
    expect(set.has("pirate.root")).toBe(false);
  });

  it("ignore les droits à false", () => {
    expect(sanitizeGrantedPermissions({ "tickets.view": false }).has("tickets.view")).toBe(false);
  });
});
