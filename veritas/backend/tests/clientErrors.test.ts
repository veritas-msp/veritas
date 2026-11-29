import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

const logged = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][] }));
vi.mock("../utils/logger.ts", () => ({
  logger: {
    error: (msg: string, fields: Record<string, unknown>) => logged.calls.push([msg, fields]),
  },
}));

const { default: clientErrorsRouter } = await import("../routes/clientErrors.ts");

const app = express();
app.use(express.json());
app.use("/api/client-errors", clientErrorsRouter);

afterEach(() => {
  logged.calls = [];
});

describe("erreurs remontées par le navigateur", () => {
  it("journalise l'erreur avec son contexte", async () => {
    const res = await request(app).post("/api/client-errors").send({
      message: "x is undefined",
      source: "react",
      stack: "TypeError: x is undefined\n    at Foo",
      path: "/tickets/4?token=secret#top",
    });
    expect(res.status).toBe(204);
    const [msg, fields] = logged.calls[0]!;
    expect(msg).toBe("[frontend] x is undefined");
    expect(fields).toMatchObject({ source: "react", page: "/tickets/4" });
    expect(JSON.stringify(fields)).not.toContain("secret");
  });

  it("refuse un rapport sans message", async () => {
    expect((await request(app).post("/api/client-errors").send({})).status).toBe(400);
  });

  it("tronque les champs trop longs et ignore une source inconnue", async () => {
    await request(app)
      .post("/api/client-errors")
      .send({ message: "m".repeat(5000), source: "pirate", stack: "s".repeat(20000) });
    const [msg, fields] = logged.calls[0]!;
    expect(msg.length).toBeLessThanOrEqual("[frontend] ".length + 1000);
    expect(String(fields.stack).length).toBe(8000);
    expect(fields.source).toBe("error");
  });
});
