import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";
import { describe, expect, it } from "vitest";

const { createCrossSiteWriteGuard } = await import("../middleware/csrf.js");

const ALLOWED = new Set(["https://app.example.com"]);
const app = express();
app.use(cookieParser());
app.use(createCrossSiteWriteGuard((origin: string) => ALLOWED.has(origin)));
app.all("/{*splat}", (_req, res) => res.json({ reached: true }));

const session = "token=abc";

describe("cross-site writes with the session cookie", () => {
  it("lets same-origin writes through", async () => {
    const res = await request(app)
      .post("/api/tickets")
      .set("Cookie", session)
      .set("Sec-Fetch-Site", "same-origin");
    expect(res.status).toBe(200);
  });

  it("refuses a form posted from another site", async () => {
    const res = await request(app)
      .post("/api/users")
      .set("Cookie", session)
      .set("Sec-Fetch-Site", "cross-site")
      .set("Origin", "https://evil.example.net");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CROSS_SITE_REQUEST");
  });

  it("refuses a sibling sub-domain that CORS does not allow", async () => {
    const res = await request(app)
      .delete("/api/clients/1")
      .set("Cookie", session)
      .set("Sec-Fetch-Site", "same-site")
      .set("Origin", "https://blog.example.com");
    expect(res.status).toBe(403);
  });

  it("accepts the separately hosted front-end listed in the allowed origins", async () => {
    const res = await request(app)
      .patch("/api/tickets/1")
      .set("Cookie", session)
      .set("Sec-Fetch-Site", "same-site")
      .set("Origin", "https://app.example.com");
    expect(res.status).toBe(200);
  });

  it("falls back on Origin for browsers without Fetch Metadata", async () => {
    const evil = await request(app)
      .post("/api/tickets")
      .set("Cookie", session)
      .set("Origin", "https://evil.example.net");
    expect(evil.status).toBe(403);
    const sameHost = await request(app)
      .post("/api/tickets")
      .set("Cookie", session)
      .set("Host", "veritas.local:3001")
      .set("Origin", "http://veritas.local:3001");
    expect(sameHost.status).toBe(200);
  });

  it("ignores reads, cookie-less calls (webhooks, agents) and server-side calls", async () => {
    expect(
      (
        await request(app)
          .get("/api/tickets")
          .set("Cookie", session)
          .set("Sec-Fetch-Site", "cross-site")
          .set("Origin", "https://evil.example.net")
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post("/api/inbound/webhook/x")
          .set("Sec-Fetch-Site", "cross-site")
          .set("Origin", "https://evil.example.net")
      ).status,
    ).toBe(200);
    expect((await request(app).post("/api/tickets").set("Cookie", session)).status).toBe(200);
  });
});
