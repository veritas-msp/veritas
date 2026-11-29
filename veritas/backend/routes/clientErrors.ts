/**
 * Errors raised in users' browsers (uncaught exceptions, rejected promises, React render
 * crashes). They are written to the server logs — JSON in production — so they can be
 * found and alerted on like server errors, without waiting for a user to report them.
 */
import express from "express";
import type { Request, Response } from "express";
import { readRequestToken, verifyToken } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { logger } from "../utils/logger.ts";

const router = express.Router();

const clientErrorRateLimit = createRateLimiter({
  name: "client-errors",
  windowMs: 60_000,
  max: 30,
});

const SOURCES = new Set(["error", "unhandledrejection", "react"]);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

/** Signed-in user, when there is one: errors on the login page are reported too. */
function userId(req: Request): string | undefined {
  const token = readRequestToken(req);
  if (!token) return undefined;
  try {
    const decoded = verifyToken(token);
    return typeof decoded === "object" && decoded && typeof decoded.id === "string"
      ? decoded.id
      : undefined;
  } catch {
    return undefined;
  }
}

router.post("/", clientErrorRateLimit, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const message = text(body.message, 1000);
  if (!message) return res.status(400).json({ error: "message is required." });
  const source =
    typeof body.source === "string" && SOURCES.has(body.source) ? body.source : "error";
  // Path only: the query string can carry tokens.
  const page = text(body.path, 500)?.split(/[?#]/)[0];
  logger.error(`[frontend] ${message}`, {
    source,
    page,
    stack: text(body.stack, 8000),
    componentStack: text(body.componentStack, 4000),
    release: text(body.release, 64),
    userAgent: text(req.headers["user-agent"], 300),
    userId: userId(req),
    reqId: req.id,
  });
  return res.status(204).end();
});

export default router;
