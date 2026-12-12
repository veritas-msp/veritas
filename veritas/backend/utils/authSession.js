import jwt from "jsonwebtoken";
import { getJwtSecret } from "../middleware/auth.js";
export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const SESSION_JWT_EXPIRES_IN = "1d";
export function cookieOptions(req) {
  const secure =
    req.protocol === "https" || req.headers["x-forwarded-proto"] === "https" || req.secure === true;
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? "strict" : "lax",
    maxAge: SESSION_MAX_AGE_MS,
  };
}
/**
 * A session can be refreshed for at most this long after the login that opened it; the
 * user then signs in again. Override with SESSION_MAX_LIFETIME_HOURS (default 7 days).
 */
const DEFAULT_SESSION_MAX_LIFETIME_HOURS = 7 * 24;
export function sessionMaxLifetimeMs() {
  const hours = Number(process.env.SESSION_MAX_LIFETIME_HOURS);
  const value = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SESSION_MAX_LIFETIME_HOURS;
  return value * 60 * 60 * 1000;
}
/** When the session behind this token was opened (seconds since epoch). */
export function sessionAuthTime(user) {
  const authTime = Number(user?.auth_time);
  if (Number.isFinite(authTime) && authTime > 0) return authTime;
  // Tokens issued before auth_time existed: count from their own issue time.
  const issuedAt = Number(user?.iat);
  return Number.isFinite(issuedAt) && issuedAt > 0 ? issuedAt : Math.floor(Date.now() / 1000);
}
/**
 * Signs a session token. auth_time (when the user actually signed in) is set on new
 * sessions and must be carried over by /refresh so that it never moves forward.
 */
export function signSessionToken(payload, expiresIn = SESSION_JWT_EXPIRES_IN) {
  const claims = { ...payload };
  delete claims.iat;
  delete claims.exp;
  if (!claims.auth_time) claims.auth_time = Math.floor(Date.now() / 1000);
  return jwt.sign(claims, getJwtSecret(), {
    expiresIn,
    algorithm: "HS256",
  });
}
export function buildSessionPayload(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    profile: user.profile ?? null,
    client_id: user.client_id ?? null,
  };
}
export const IMPERSONATOR_COOKIE = "impersonator_token";
export function isImpersonationPayload(user) {
  return Boolean(
    user?.impersonated_by ||
    user?.purpose === "client_impersonation" ||
    user?.purpose === "agent_impersonation",
  );
}
export function buildImpersonationClientPayload(portalUser, impersonator) {
  return {
    id: portalUser.id,
    email: portalUser.email,
    role: "client",
    client_id: portalUser.client_id ?? null,
    impersonated_by: impersonator.id,
    impersonated_by_email: impersonator.email ?? null,
    purpose: "client_impersonation",
  };
}
export function buildImpersonationAgentPayload(targetUser, impersonator) {
  return {
    id: targetUser.id,
    email: targetUser.email,
    role: targetUser.role,
    profile: targetUser.profile ?? null,
    client_id: targetUser.client_id ?? null,
    impersonated_by: impersonator.id,
    impersonated_by_email: impersonator.email ?? null,
    purpose: "agent_impersonation",
  };
}
export function setImpersonatorCookie(req, res, token) {
  res.cookie(IMPERSONATOR_COOKIE, token, cookieOptions(req));
}
export function clearImpersonatorCookie(req, res) {
  const opts = cookieOptions(req);
  res.clearCookie(IMPERSONATOR_COOKIE, {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
  });
}
export function setSessionCookie(req, res, token) {
  res.cookie("token", token, cookieOptions(req));
}
export function clearSessionCookie(req, res) {
  const opts = cookieOptions(req);
  res.clearCookie("token", {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
  });
}
