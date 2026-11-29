import crypto from "crypto";
import { logger, isJsonLogs } from "../utils/logger.js";

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const QUIET_PATHS = /^\/(health(\/|$)|status$|db-status$|(api\/)?rmm\/heartbeat$)/;

/**
 * Gives every request an id (X-Request-Id, kept from a proxy when well-formed) and, with
 * JSON logs, writes one access line per API request when it ends. The query string is
 * left out: it can carry tokens.
 */
export function requestLogger(req, res, next) {
  const incoming = String(req.headers["x-request-id"] || "");
  req.id = REQUEST_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);

  const logged = isJsonLogs || process.env.LOG_REQUESTS === "true";
  const path = req.path;
  if (!logged || !/^\/(api|rmm|uploads|auth|users|profiles|teams|maintenance)(\/|$)/.test(path)) {
    return next();
  }
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const fields = {
      reqId: req.id,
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
