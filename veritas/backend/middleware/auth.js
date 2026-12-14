import jwt from "jsonwebtoken";
import { pool } from "../database/db.js";
export function getJwtSecret() {
  const secret = String(process.env.JWT_SECRET || "").trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET is required in production");
  }
  console.warn("[auth] JWT_SECRET missing — ephemeral development key (do not use in production)");
  return "veritas-dev-insecure-jwt-secret";
}
export function verifyToken(token) {
  return jwt.verify(token, getJwtSecret(), {
    algorithms: ["HS256"],
  });
}
const NON_SESSION_PURPOSES = new Set(["mfa", "password_reset"]);
export function isSessionPurpose(purpose) {
  if (!purpose) return true;
  return purpose === "client_impersonation" || purpose === "agent_impersonation";
}
/** Session token from the `token` cookie, or else from an `Authorization: Bearer` header. */
export function readRequestToken(req) {
  if (req.cookies?.token) return req.cookies.token;
  const authHeader = req.headers?.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const headerToken = authHeader.substring(7).trim();
    if (headerToken && headerToken !== "null") return headerToken;
  }
  return null;
}
/** Internal token the Checkmk sync signs to call the API itself (no user row behind it). */
function isInternalSystemToken(decoded) {
  return (
    String(decoded?.role || "").toLowerCase() === "system" &&
    String(decoded?.id) === "0" &&
    decoded?.username === "system-checkmk"
  );
}

/**
 * The token alone would keep a disabled, demoted or password-changed account working until it
 * expires (up to a day). Each request therefore checks the account row, cached a few seconds.
 */
const SESSION_STATE_TTL_MS = 10_000;
const SESSION_STATE_CACHE_MAX = 5_000;
const sessionStateCache = new Map();

export function invalidateSessionState(userId) {
  if (userId === undefined || userId === null) sessionStateCache.clear();
  else sessionStateCache.delete(String(userId));
}

async function queryAccountState(userId) {
  const columns = "role, profile, client_id, COALESCE(is_active, true) AS is_active";
  try {
    const { rows } = await pool.query(
      `SELECT ${columns}, sessions_valid_after FROM v_b_users WHERE id = $1`,
      [userId],
    );
    return rows[0] || null;
  } catch (err) {
    // Malformed id in a (validly signed) token: no such account.
    if (err?.code === "22P02") return null;
    // Database not migrated yet: no session revocation column.
    if (err?.code !== "42703") throw err;
    const { rows } = await pool.query(`SELECT ${columns} FROM v_b_users WHERE id = $1`, [userId]);
    return rows[0] || null;
  }
}

async function loadAccountState(userId) {
  const key = String(userId);
  const now = Date.now();
  const cached = sessionStateCache.get(key);
  if (cached && cached.expires > now) return cached.state;
  const state = await queryAccountState(userId);
  if (sessionStateCache.size >= SESSION_STATE_CACHE_MAX) sessionStateCache.clear();
  sessionStateCache.set(key, { state, expires: now + SESSION_STATE_TTL_MS });
  return state;
}

function tokenAuthTime(decoded) {
  const authTime = Number(decoded?.auth_time);
  if (Number.isFinite(authTime) && authTime > 0) return authTime;
  const issuedAt = Number(decoded?.iat);
  return Number.isFinite(issuedAt) && issuedAt > 0 ? issuedAt : 0;
}

/**
 * Why the account behind a decoded session token can no longer use it, or null when it can.
 * On success the role, profile and company of the token are refreshed from the database.
 */
export async function checkSessionAccount(decoded) {
  if (isInternalSystemToken(decoded)) return null;
  if (decoded?.id === undefined || decoded?.id === null || decoded.id === "") {
    return "Invalid session";
  }
  const account = await loadAccountState(decoded.id);
  if (!account || account.is_active === false) return "Invalid session";
  const validAfter = account.sessions_valid_after
    ? Math.floor(new Date(account.sessions_valid_after).getTime() / 1000)
    : 0;
  if (validAfter && tokenAuthTime(decoded) < validAfter) {
    return "Session expired, please sign in again";
  }
  // An impersonation lasts only while the agent behind it is still an active agent.
  if (decoded.impersonated_by !== undefined && decoded.impersonated_by !== null) {
    const actor = await loadAccountState(decoded.impersonated_by);
    if (
      !actor ||
      actor.is_active === false ||
      String(actor.role || "").toLowerCase() === "client"
    ) {
      return "Impersonation ended.";
    }
  }
  if (String(account.role || "").trim()) decoded.role = account.role;
  decoded.profile = account.profile ?? null;
  decoded.client_id = account.client_id ?? null;
  return null;
}

export default async function verifyJWT(req, res, next) {
  const token = readRequestToken(req);
  if (!token) {
    return res.status(401).json({
      error: "Not authenticated",
    });
  }
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch {
    return res.status(401).json({
      error: "Session expired, please sign in again",
    });
  }
  if (NON_SESSION_PURPOSES.has(decoded?.purpose) || !isSessionPurpose(decoded?.purpose)) {
    return res.status(401).json({
      error: "Token not authorized for this resource",
    });
  }
  let refusal;
  try {
    refusal = await checkSessionAccount(decoded);
  } catch (err) {
    console.error("[auth] Session check failed:", err?.message || err);
    return res.status(503).json({
      error: "Unable to verify the session. Try again in a moment.",
    });
  }
  if (refusal) {
    return res.status(401).json({
      error: refusal,
    });
  }
  req.user = decoded;
  return next();
}
