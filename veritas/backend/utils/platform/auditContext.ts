import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";

/**
 * Who is behind a database write, for the audit log (Administration › Journal des modifications).
 *
 * Every change to a business table is recorded by a PostgreSQL trigger (see
 * services/schema/ensureAuditLogSchema.ts). The trigger learns who made it from the session
 * setting `veritas.audit`, which database/db.js sets on each connection it hands out, from the
 * context kept here:
 * - a write request (POST, PUT, PATCH, DELETE) carries its user, IP address and route;
 * - a background job can name itself with runAsAuditTask();
 * - schema migrations run under runWithoutAudit() and record nothing;
 * - anything else (pollers, syncs) is recorded as "system".
 */

export const AUDIT_SETTING = "veritas.audit";

/** Value of the setting that turns the triggers off (schema migrations). */
export const AUDIT_OFF = "off";

export type AuditSource =
  | "user"
  | "portal"
  | "system"
  | "webhook"
  | "public"
  | "rmm_agent"
  | "auth"
  | "setup"
  | "anonymous";

interface AuditStore {
  req?: Request;
  off?: boolean;
  task?: string;
}

/** Compact JSON read by the trigger: short keys, absent when unknown. */
export interface AuditActorPayload {
  src: AuditSource;
  u?: string;
  e?: string;
  r?: string;
  imp?: string;
  impe?: string;
  task?: string;
  rid?: string;
  m?: string;
  p?: string;
  ip?: string;
}

const storage = new AsyncLocalStorage<AuditStore>();

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Opens the audit context of a write request. Reads keep none: they change nothing, and a
 * connection only needs the extra round trip that sets the context when it is about to write.
 */
export function auditContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (!WRITE_METHODS.has(req.method)) {
    next();
    return;
  }
  storage.run({ req }, next);
}

/** Runs fn without recording anything (schema migrations, bulk maintenance). */
export function runWithoutAudit<T>(fn: () => T): T {
  return storage.run({ off: true }, fn);
}

/** Runs fn as a named background task: its changes show this name instead of "Système". */
export function runAsAuditTask<T>(task: string, fn: () => T): T {
  return storage.run({ task: String(task || "").slice(0, 80) }, fn);
}

// A path segment that looks like a credential (webhook token, reset token…), not an id.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_SEGMENT_RE = /^[A-Za-z0-9_\-.~%]{20,}$/;

/**
 * Path of a request as stored in the log: no query string (it may carry tokens), long random
 * segments replaced by ":token" (inbound webhooks carry their secret in the path).
 */
export function sanitizeAuditPath(url: string | undefined | null): string {
  const path = String(url || "").split("?")[0] ?? "";
  const cleaned = path
    .split("/")
    .map((segment) => {
      if (!segment || UUID_RE.test(segment)) return segment;
      if (TOKEN_SEGMENT_RE.test(segment) && /\d/.test(segment) && /[A-Za-z]/.test(segment)) {
        return ":token";
      }
      return segment;
    })
    .join("/");
  return cleaned.slice(0, 300);
}

/** Origin of a request made without a session. */
export function anonymousSource(path: string): AuditSource {
  if (/^\/api\/inbound(\/|$)/.test(path)) return "webhook";
  if (/^\/api\/public(\/|$)/.test(path)) return "public";
  if (/^\/(api\/)?rmm(\/|$)/.test(path)) return "rmm_agent";
  if (/^\/(api\/)?auth(\/|$)/.test(path)) return "auth";
  if (/^\/api\/setup(\/|$)/.test(path)) return "setup";
  return "anonymous";
}

function text(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const str = String(value).trim();
  return str ? str.slice(0, 320) : undefined;
}

/** Who is behind this request. Read when a connection is handed out: req.user is set by then. */
export function describeAuditRequest(req: Request): AuditActorPayload {
  const path = sanitizeAuditPath(req.originalUrl || req.url);
  const user = req.user as Record<string, unknown> | undefined;
  const role = text(user?.role)?.toLowerCase();
  const base = {
    rid: text(req.id),
    m: req.method,
    p: path,
    ip: text(req.ip),
  };
  // Token the Checkmk sync signs to call the API itself: a system task, not a person.
  if (role === "system") {
    return { src: "system", task: text(user?.username) || "system", ...base };
  }
  const userId = text(user?.id);
  if (!userId) return { src: anonymousSource(path), ...base };
  return {
    src: role === "client" ? "portal" : "user",
    u: userId,
    e: text(user?.email),
    r: role,
    imp: text(user?.impersonated_by),
    impe: text(user?.impersonated_by_email),
    ...base,
  };
}

function compact(payload: AuditActorPayload): AuditActorPayload {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined && value !== ""),
  ) as unknown as AuditActorPayload;
}

/**
 * Value to give `veritas.audit` on a connection handed out now: "" (system), "off", or the
 * JSON describing the request or task.
 */
export function currentAuditSetting(): string {
  const store = storage.getStore();
  if (!store) return "";
  if (store.off) return AUDIT_OFF;
  if (store.task) return JSON.stringify(compact({ src: "system", task: store.task }));
  if (store.req) return JSON.stringify(compact(describeAuditRequest(store.req)));
  return "";
}
