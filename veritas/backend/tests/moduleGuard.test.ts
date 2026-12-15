import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The guard asks permissionService; here a user's rights are simply listed in the token.
vi.mock("../services/auth/permissionService.ts", () => ({
  // Vitest may call the mock without arguments while loading the module.
  userHasAnyPermission: vi.fn(async (user?: { grants?: string[] }, keys?: string[]) =>
    (keys ?? []).some((k) => (user?.grants ?? []).includes(k)),
  ),
}));

const { moduleGuard, MODULE_GUARDS } = await import("../middleware/moduleGuards.ts");
const { userHasAnyPermission } = await import("../services/auth/permissionService.ts");

const app = express();
app.use(moduleGuard);
app.all("/{*splat}", (req, res) => res.json({ reached: true }));

const SECRET = String(process.env.JWT_SECRET);
const token = (payload: object) =>
  jwt.sign(payload, SECRET, { algorithm: "HS256", expiresIn: "5m" });
const as = (payload: Record<string, unknown>) => ({
  Authorization: `Bearer ${token({ id: "u1", ...payload })}`,
});

beforeEach(() => vi.mocked(userHasAnyPermission).mockClear());

describe("garde par module", () => {
  it("laisse passer une requête sans session (le routeur répond 401 ou sert du public)", async () => {
    const res = await request(app).get("/api/tickets");
    expect(res.status).toBe(200);
    expect(userHasAnyPermission).not.toHaveBeenCalled();
  });

  it("ignore un jeton invalide", async () => {
    const res = await request(app).get("/api/tickets").set("Authorization", "Bearer forged");
    expect(res.status).toBe(200);
  });

  it("refuse la lecture des tickets sans droit de lecture", async () => {
    const res = await request(app)
      .get("/api/tickets")
      .set(as({ grants: [] }));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("PERMISSION_DENIED");
  });

  it("autorise la lecture des tickets avec tickets.view", async () => {
    const res = await request(app)
      .get("/api/tickets/42")
      .set(as({ grants: ["tickets.view"] }));
    expect(res.status).toBe(200);
  });

  it("vérifie la liste write pour les autres méthodes", async () => {
    const reader = as({ grants: ["tickets.view"] });
    expect((await request(app).post("/api/tickets").set(reader)).status).toBe(200);
    const nobody = as({ grants: [] });
    expect((await request(app).post("/api/tickets").set(nobody)).status).toBe(403);
  });

  it("ne garde pas les comptes du portail client (confinés ailleurs)", async () => {
    const res = await request(app)
      .get("/api/tickets")
      .set(as({ role: "client", grants: [] }));
    expect(res.status).toBe(200);
  });

  it("applique le préfixe le plus long", async () => {
    // /api/notifications is open, /api/notifications/email-preview-test is admin only.
    const user = as({ grants: [] });
    expect((await request(app).get("/api/notifications").set(user)).status).toBe(200);
    expect(
      (await request(app).post("/api/notifications/email-preview-test").set(user)).status,
    ).toBe(403);
  });

  it("ne confond pas un préfixe avec un nom plus long", async () => {
    const res = await request(app)
      .get("/api/ticketsfoo")
      .set(as({ grants: [] }));
    expect(res.status).toBe(200);
  });

  it("garde aussi les anciens chemins sans /api", async () => {
    const user = as({ grants: [] });
    const viaApi = await request(app).post("/api/users").set(user);
    const legacy = await request(app).post("/users").set(user);
    expect(legacy.status).toBe(viaApi.status);
  });

  it("refuse db-apply à un collaborateur qui n'a qu'un droit d'administration mineur", async () => {
    const res = await request(app)
      .post("/api/db-apply")
      .set(as({ grants: ["admin_panel.users"] }));
    expect(res.status).toBe(403);
  });

  it("répond 500 si la vérification échoue", async () => {
    vi.mocked(userHasAnyPermission).mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await request(app)
      .get("/api/tickets")
      .set(as({ grants: [] }));
    expect(res.status).toBe(500);
  });
});

describe("garde des projets", () => {
  it("lecture avec projects.view, écriture réservée à projects.edit", async () => {
    const viewer = as({ grants: ["projects.view"] });
    expect((await request(app).get("/api/projects/3").set(viewer)).status).toBe(200);
    expect((await request(app).put("/api/projects/3").set(viewer)).status).toBe(403);
    const editor = as({ grants: ["projects.edit"] });
    expect((await request(app).post("/api/projects").set(editor)).status).toBe(200);
    const ticketsOnly = as({ grants: ["tickets.view", "tickets.create"] });
    expect((await request(app).get("/api/projects").set(ticketsOnly)).status).toBe(403);
  });
});

describe("garde des tournées", () => {
  it("réservée au planning ; le technicien coche ses arrêts avec planning.view", async () => {
    const technician = as({ grants: ["planning.view"] });
    expect((await request(app).get("/api/planning-tours/day").set(technician)).status).toBe(200);
    expect(
      (await request(app).patch("/api/planning-tours/t1/stops/s1").set(technician)).status,
    ).toBe(200);
    const planner = as({ grants: ["planning.edit"] });
    expect((await request(app).put("/api/planning-tours/day").set(planner)).status).toBe(200);
    const ticketsOnly = as({ grants: ["tickets.view"] });
    expect((await request(app).get("/api/planning-tours/day").set(ticketsOnly)).status).toBe(403);
  });
});

describe("table des gardes", () => {
  it("chaque entrée a des listes read et write (ou null)", () => {
    for (const [prefix, guard] of Object.entries(MODULE_GUARDS)) {
      expect(prefix.startsWith("/api/"), prefix).toBe(true);
      for (const mode of ["read", "write"] as const) {
        const keys = guard[mode];
        const valid = keys === null || (Array.isArray(keys) && keys.length > 0);
        expect(valid, `${prefix} ${mode}`).toBe(true);
      }
    }
  });

  it("ne référence que des droits du catalogue", async () => {
    const { ALL_PERMISSION_KEYS } = await import("../config/permissionCatalog.js");
    const known = new Set(ALL_PERMISSION_KEYS);
    for (const [prefix, guard] of Object.entries(MODULE_GUARDS)) {
      for (const key of [...(guard.read || []), ...(guard.write || [])]) {
        expect(known.has(key), `${prefix} → ${key}`).toBe(true);
      }
    }
  });

  it("laisse passer les appels internes de la synchro Checkmk", async () => {
    const system = {
      Authorization: `Bearer ${token({ id: 0, username: "system-checkmk", role: "system", purpose: null })}`,
    };
    expect((await request(app).get("/api/checkmk/host/srv1").set(system)).status).toBe(200);
    const other = {
      Authorization: `Bearer ${token({ id: 0, username: "someone", role: "system", purpose: null })}`,
    };
    expect((await request(app).get("/api/checkmk/host/srv1").set(other)).status).toBe(403);
  });
});
