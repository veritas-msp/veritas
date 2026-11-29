import express from "express";
import { readRequestToken, verifyToken } from "./auth.js";

// Body size: anonymous requests are small (login, public forms), signed-in users may send
// images embedded in tickets, articles and reports, RMM agents send their inventory.
export const BODY_LIMITS = { anonymous: "1mb", agent: "10mb", session: "50mb" };

function makeBodyParsers(limit) {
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
const bodyParsers = Object.fromEntries(
  Object.entries(BODY_LIMITS).map(([kind, limit]) => [kind, makeBodyParsers(limit)]),
);

/** Which limit applies: a session counts only when its token verifies. */
export function bodyLimitKind(req) {
  if (/^\/(api\/)?rmm(\/|$)/.test(req.path)) return "agent";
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
export function bodyParser(req, res, next) {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (contentType.includes("multipart/form-data")) return next();
  const parsers = bodyParsers[bodyLimitKind(req)];
  parsers.json(req, res, (err) => {
    if (err) return next(err);
    parsers.urlencoded(req, res, (err2) => {
      if (err2) return next(err2);
      req.body ??= {};
      next();
    });
  });
}
