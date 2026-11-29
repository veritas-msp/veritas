import { pool } from "../database/db.js";
import { readRequestToken, verifyToken } from "./auth.js";

/**
 * Client-portal accounts (role "client", including agents impersonating one) share the
 * session token format with agents, so any route guarded only by verifyJWT used to be
 * reachable from the portal — e.g. every customer's contacts, companies or tickets.
 * This middleware confines portal tokens to the endpoints the portal actually uses.
 */

// [method or "*", path relative to /api]
const PORTAL_ALLOWED_API = [
  ["*", /^\/client-portal(\/|$)/],
  ["*", /^\/auth(\/|$)/],
  ["*", /^\/public(\/|$)/],
  ["*", /^\/user-settings(\/|$)/],
  ["*", /^\/users\/me(\/|$)/],
  // Own account updates; handlers already enforce "self or admin_panel.users".
  ["PATCH", /^\/users\/[0-9a-f-]{36}\/(password|username|email)$/i],
  ["POST", /^\/client-errors$/],
  ["GET", /^\/setup\/status$/],
  ["GET", /^\/edition(\/|$)/],
  ["GET", /^\/general-settings(\/|$)/],
  ["GET", /^\/login-branding(\/|$)/],
  ["GET", /^\/maintenance\/status$/],
  ["GET", /^\/status$/],
  ["GET", /^\/knowledge-emojis\/[0-9a-f-]{36}\/image$/i],
];

function isPortalToken(req) {
  const token = readRequestToken(req);
  if (!token) return false;
  try {
    return String(verifyToken(token)?.role || "").toLowerCase() === "client";
  } catch {
    // Invalid or expired: let the route's own authentication reject it.
    return false;
  }
}

function forbidden(res) {
  return res.status(403).json({
    error: "This resource is not available from the client portal.",
    code: "PORTAL_ACCOUNT_FORBIDDEN",
  });
}

export function restrictPortalAccountsToPortalApi(req, res, next) {
  if (!isPortalToken(req)) return next();
  const allowed = PORTAL_ALLOWED_API.some(
    ([method, pattern]) => (method === "*" || method === req.method) && pattern.test(req.path),
  );
  return allowed ? next() : forbidden(res);
}

/**
 * Portal accounts may only download avatars and attachments of non-internal
 * comments on tickets of the company their session is scoped to.
 */
export async function restrictPortalAccountsOnUploads(req, res, next) {
  const token = readRequestToken(req);
  let user = null;
  try {
    user = token ? verifyToken(token) : null;
  } catch {
    return next();
  }
  if (String(user?.role || "").toLowerCase() !== "client") return next();
  // Avatars show up next to agent replies in the portal thread.
  if (req.path.startsWith("/avatars/")) return next();
  if (!req.path.startsWith("/tickets/") || !user.client_id) return forbidden(res);
  let requested;
  try {
    requested = decodeURIComponent(req.path);
  } catch {
    return forbidden(res);
  }
  try {
    const { rows } = await pool.query(
      `SELECT 1
         FROM v_b_ticket_attachments a
         JOIN v_b_tickets t ON t.id = a.ticket_id
         LEFT JOIN v_b_ticket_comments c ON c.id = a.comment_id
        WHERE a.file_path = $1
          AND t.client_id::text = $2::text
          AND (a.comment_id IS NULL OR c.is_internal = false)
        LIMIT 1`,
      [`/uploads${requested}`, String(user.client_id)],
    );
    return rows.length ? next() : forbidden(res);
  } catch (err) {
    console.error("[portalScope] uploads check failed:", err.message);
    return res.status(500).json({ error: "Unable to verify file access." });
  }
}
