import cookieParser from "cookie-parser";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { bodyParser } from "../middleware/bodyParser.ts";

const app = express();
app.use(cookieParser());
app.use(bodyParser);
app.post("/{*splat}", (req, res) => res.json({ ok: true }));
app.use(
  (err: { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) =>
    res.status(err.status || 500).json({ type: err.type }),
);

const session = jwt.sign({ id: "u1" }, String(process.env.JWT_SECRET), { algorithm: "HS256" });
const body = (bytes: number) => JSON.stringify({ data: "a".repeat(bytes) });
const MB = 1024 * 1024;

describe("limites de taille des requêtes", () => {
  it("accepte un petit corps anonyme", async () => {
    const res = await request(app).post("/api/auth/login").type("json").send(body(1000));
    expect(res.status).toBe(200);
  });

  it("refuse plus de 1 Mo sans session", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .type("json")
      .send(body(2 * MB));
    expect(res.status).toBe(413);
  });

  it("refuse plus de 1 Mo avec un faux jeton", async () => {
    const res = await request(app)
      .post("/api/tickets")
      .set("Cookie", "token=forged")
      .type("json")
      .send(body(2 * MB));
    expect(res.status).toBe(413);
  });

  it("accepte plusieurs Mo avec une session valide", async () => {
    const res = await request(app)
      .post("/api/tickets")
      .set("Cookie", `token=${session}`)
      .type("json")
      .send(body(5 * MB));
    expect(res.status).toBe(200);
  });

  it("donne 10 Mo aux agents RMM", async () => {
    const ok = await request(app)
      .post("/rmm/heartbeat")
      .type("json")
      .send(body(5 * MB));
    expect(ok.status).toBe(200);
    const tooBig = await request(app)
      .post("/api/rmm/heartbeat")
      .type("json")
      .send(body(11 * MB));
    expect(tooBig.status).toBe(413);
  });

  it("laisse le multipart à multer", async () => {
    const res = await request(app)
      .post("/api/upload")
      .set("Content-Type", "multipart/form-data; boundary=x")
      .send("--x--");
    expect(res.status).toBe(200);
  });
});
