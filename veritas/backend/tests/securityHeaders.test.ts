import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { securityHeaders } from "../middleware/securityHeaders.js";
import { requestLogger } from "../middleware/requestLogger.ts";

const app = express();
app.use(requestLogger);
app.use(securityHeaders);
app.get("/{*splat}", (req, res) => res.json({ id: req.id }));

describe("en-têtes de sécurité", () => {
  it("API : CSP fermée", async () => {
    const res = await request(app).get("/api/tickets");
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["cross-origin-opener-policy"]).toBe("same-origin");
  });

  it("application : scripts limités à l'origine, sans inline", async () => {
    const csp = (await request(app).get("/tickets")).headers["content-security-policy"];
    expect(csp).toMatch(/script-src 'self'(;|$)/);
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("application : iframes limitées à l'origine et aux sites d'intégration connus", async () => {
    const csp = String((await request(app).get("/kb")).headers["content-security-policy"]);
    const frameSrc = csp
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("frame-src"));
    expect(frameSrc).toContain("'self'");
    expect(frameSrc).toContain("https://www.youtube.com");
    expect(frameSrc).toContain("https://www.google.com");
    expect(frameSrc).not.toMatch(/(^|\s)(https?:|\*)(\s|$)/);
  });

  it("pas de HSTS hors production", async () => {
    const res = await request(app).get("/").set("X-Forwarded-Proto", "https");
    expect(res.headers["strict-transport-security"]).toBeUndefined();
  });
});

describe("identifiant de requête", () => {
  it("en crée un", async () => {
    const res = await request(app).get("/api/x");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.id).toBe(res.headers["x-request-id"]);
  });

  it("garde celui d'un proxy s'il est bien formé", async () => {
    const res = await request(app).get("/api/x").set("X-Request-Id", "proxy-123");
    expect(res.headers["x-request-id"]).toBe("proxy-123");
  });

  it("remplace un identifiant mal formé", async () => {
    const res = await request(app).get("/api/x").set("X-Request-Id", "bad id <script>");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});
