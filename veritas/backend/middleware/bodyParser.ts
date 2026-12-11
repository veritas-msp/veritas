import express from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { readRequestToken, verifyToken } from "./auth.js";

type BodyLimitKind = "anonymous" | "agent" | "session";

// Body size: anonymous requests are small (login, public forms), signed-in users may send
// images embedded in tickets, articles and reports, RMM agents send their inventory.
export const BODY_LIMITS: Record<BodyLimitKind, string> = {
  anonymous: "1mb",
  agent: "10mb",
  session: "50mb",
};

interface BodyParsers {
  json: RequestHandler;
  urlencoded: RequestHandler;
}

function makeBodyParsers(limit: string): BodyParsers {
  return {
    json: express.json({
      limit,
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
    urlencoded: express.urlencoded({ extended: true, limit }),
  };
}
const bodyParsers: Record<BodyLimitKind, BodyParsers> = {
  anonymous: makeBodyParsers(BODY_LIMITS.anonymous),
  agent: makeBodyParsers(BODY_LIMITS.agent),
  session: makeBodyParsers(BODY_LIMITS.session),
};

/** Which limit applies: a session counts only when its token verifies. */
export function bodyLimitKind(req: Request): BodyLimitKind {
  if (/^\/(api\/)?rmm(\/|$)/.test(req.path)) return "agent";
  // Pushed emails and webhooks may carry attachments.
  if (/^\/api\/inbound\//.test(req.path)) return "agent";
  const token = readRequestToken(req);
  if (!token) return "anonymous";
  try {
    verifyToken(token);
    return "session";
  } catch {
    return "anonymous";
  }
}

/**
 * JSON + urlencoded parsing (multipart is left to multer), after cookieParser.
 * Express 5 leaves req.body undefined when nothing was parsed; routes expect an object.
 */
export function bodyParser(req: Request, res: Response, next: NextFunction): void {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (contentType.includes("multipart/form-data")) return next();
  const parsers = bodyParsers[bodyLimitKind(req)];
  parsers.json(req, res, (err?: unknown) => {
    if (err) return next(err);
    parsers.urlencoded(req, res, (err2?: unknown) => {
      if (err2) return next(err2);
      req.body ??= {};
      next();
    });
  });
}
