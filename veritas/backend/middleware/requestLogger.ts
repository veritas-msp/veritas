import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { logger, isJsonLogs } from "../utils/logger.ts";

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const QUIET_PATHS = /^\/(health(\/|$)|status$|db-status$|(api\/)?rmm\/heartbeat$)/;
const LOGGED_PATHS = /^\/(api|rmm|uploads|auth|users|profiles|teams|maintenance)(\/|$)/;

/**
 * Gives every request an id (X-Request-Id, kept from a proxy when well-formed) and, with
 * JSON logs, writes one access line per API request when it ends. The query string is
 * left out: it can carry tokens.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const incoming = String(req.headers["x-request-id"] || "");
  const id = REQUEST_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  req.id = id;
  res.setHeader("X-Request-Id", id);

  const logged = isJsonLogs || process.env.LOG_REQUESTS === "true";
  const path = req.path;
  if (!logged || !LOGGED_PATHS.test(path)) return next();

  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const fields = {
      reqId: id,
      method: req.method,
      path,
      status: res.statusCode,
      durationMs: Math.round(Number(process.hrtime.bigint() - started) / 1e5) / 10,
      ...(req.user?.id ? { userId: req.user.id } : {}),
    };
    const msg = `${req.method} ${path} ${res.statusCode}`;
    if (res.statusCode >= 500) logger.error(msg, fields);
    else if (QUIET_PATHS.test(path)) logger.debug(msg, fields);
    else logger.info(msg, fields);
  });
  next();
}
