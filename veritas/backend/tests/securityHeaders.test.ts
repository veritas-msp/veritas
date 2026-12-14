import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { allowAssetEmbedding, securityHeaders } from "../middleware/securityHeaders.js";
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

describe("fichiers déposés affichés en ligne", () => {
  const files = express();
  files.use(securityHeaders);
  // Type fixé avant ou après l'appel, comme dans les routes.
  files.get("/before/:type", (req, res) => {
    res.setHeader("Content-Type", decodeURIComponent(req.params.type));
    allowAssetEmbedding(res);
    res.end("<svg><script>alert(1)</script></svg>");
  });
  files.get("/after/:type", (req, res) => {
    allowAssetEmbedding(res);
    res.setHeader("Content-Type", decodeURIComponent(req.params.type));
    res.end("<html><script>alert(1)</script></html>");
  });

  it("isole un SVG ou un HTML (aucun script sur l'origine de l'application)", async () => {
    for (const path of ["/before/image%2Fsvg%2Bxml", "/after/text%2Fhtml"]) {
      const res = await request(files).get(path);
      const csp = res.headers["content-security-policy"];
      expect(csp, path).toContain("sandbox");
      expect(csp, path).toContain("default-src 'none'");
      expect(csp, path).not.toContain("script-src");
      expect(res.headers["x-frame-options"]).toBeUndefined();
    }
  });

  it("laisse un PDF s'afficher dans l'application", async () => {
    const csp = (await request(files).get("/after/application%2Fpdf")).headers[
      "content-security-policy"
    ];
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toContain("sandbox");
  });
});
