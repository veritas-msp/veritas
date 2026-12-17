import express from "express";
import bcrypt from "bcrypt";
import crypto from "crypto";
import { pool } from "../../database/db.js";
import { sendSystemNotification } from "../../services/notifications/systemNotificationService.js";
import { getPrimaryFrontendBaseUrl } from "../../utils/platform/envFile.js";
import verifyJWT, { verifyToken, checkSessionAccount } from "../../middleware/auth.js";
import mfaRoutes from "./mfa.js";
import {
  validateStrongPassword,
  validatePortalPassword,
  PORTAL_PASSWORD_MIN_LENGTH,
} from "../../utils/auth/passwordPolicy.js";
import { normalizePortal } from "../../utils/portal/authPortal.js";
import {
  completePortalSignup,
  describePortalSignup,
  PortalSignupError,
} from "../../utils/portal/portalSignup.js";
import { attachUserAvatar, USER_AVATAR_SETTING_KEY } from "../../utils/auth/userAvatar.js";
import {
  loginRateLimit,
  loginAccountFailureLimit,
  forgotPasswordRateLimit,
  resetPasswordRateLimit,
} from "../../middleware/rateLimit.js";
import {
  buildSessionPayload,
  clearImpersonatorCookie,
  clearSessionCookie,
  isImpersonationPayload,
  buildImpersonationClientPayload,
  buildImpersonationAgentPayload,
  setImpersonatorCookie,
  setSessionCookie,
  signSessionToken,
  sessionAuthTime,
  sessionMaxLifetimeMs,
} from "../../utils/auth/authSession.js";
import { isSuperAdminPresetProfile } from "../../config/permissionPresets.js";
import {
  PORTAL_LOGIN_STATUS,
  recordPortalLoginEvent,
} from "../../utils/portal/portalLoginEvents.js";
import { touchLastLogin } from "../../utils/auth/lastLogin.js";
const router = express.Router();
const PORTAL_PASSWORD_ERROR = `Password too weak: at least ${PORTAL_PASSWORD_MIN_LENGTH} characters, with at least one letter and one digit.`;
router.use("/mfa", mfaRoutes);
function passwordFingerprint(passwordHash) {
  return crypto
    .createHash("sha256")
    .update(String(passwordHash || ""))
    .digest("hex")
    .slice(0, 16);
}
/**
 * Hash compared against when the e-mail matches no account, so that an unknown address takes
 * as long to refuse as a wrong password (no account enumeration by response time).
 */
let dummyPasswordHash = null;
function getDummyPasswordHash() {
  dummyPasswordHash ??= bcrypt.hash(crypto.randomBytes(24).toString("hex"), 12);
  return dummyPasswordHash;
}
function tooManyLoginFailures(res, retryAfter) {
  res.setHeader("Retry-After", String(retryAfter));
  return res.status(429).json({
    error: "Too many login attempts. Please try again later.",
    code: "RATE_LIMITED",
  });
}
async function getUserByEmail(email) {
  const { rows } = await pool.query(
    `SELECT id, email, username, password_hash AS password, role, profile, client_id, contact_id,
            COALESCE(is_active, true) AS is_active,
            COALESCE(mfa_enabled, false) AS mfa_enabled, mfa_secret,
            COALESCE(password_pending, false) AS password_pending
     FROM v_b_users WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))`,
    [email],
  );
  return rows[0];
}
function isClientRole(role) {
  return String(role || "").toLowerCase() === "client";
}
async function logClientPortalAttempt(req, user, status, failureReason = null) {
  if (!user || !isClientRole(user.role)) return;
  await recordPortalLoginEvent({
    userId: user.id,
    contactId: user.contact_id || null,
    clientId: user.client_id || null,
    email: user.email,
    status,
    failureReason,
    req,
  });
}
router.post("/login", loginRateLimit, async (req, res) => {
  const { email, password } = req.body;
  const portal = normalizePortal(req.body.portal);
  if (!email || !password) {
    return res.status(400).json({
      error: "Email and password required.",
      code: "MISSING_FIELDS",
    });
  }
  if (typeof email !== "string" || typeof password !== "string" || password.length > 1024) {
    return res.status(400).json({
      error: "Email and password required.",
      code: "MISSING_FIELDS",
    });
  }
  const accountKey = email.trim().toLowerCase();
  const blockedFor = loginAccountFailureLimit.isBlocked(req, accountKey);
  if (blockedFor) return tooManyLoginFailures(res, blockedFor);
  try {
    const user = await getUserByEmail(email);
    if (!user) {
      await bcrypt.compare(password, await getDummyPasswordHash());
      loginAccountFailureLimit.fail(req, accountKey);
      return res.status(401).json({
        error: "Invalid credentials.",
        code: "INVALID_CREDENTIALS",
      });
    }
    if (user.password_pending && isClientRole(user.role)) {
      await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.PENDING, "password_pending");
      return res.status(403).json({
        error: "Account not activated. Use the link received by email to set your password.",
        code: "ACCOUNT_PENDING",
        passwordPending: true,
      });
    }
    if (!user.password || !(await bcrypt.compare(password, user.password))) {
      loginAccountFailureLimit.fail(req, accountKey);
      if (isClientRole(user.role) || portal === "client") {
        await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.FAILURE, "invalid_password");
      }
      return res.status(401).json({
        error: "Invalid credentials.",
        code: "INVALID_CREDENTIALS",
      });
    }
    loginAccountFailureLimit.reset(req, accountKey);
    // Une seule page de connexion : le compte décide où l'on arrive (agent → appli,
    // contact client → portail). L'adresse utilisée (/login ou /portail) ne sert qu'à l'habillage.
    if (user.is_active === false) {
      if (isClientRole(user.role)) {
        await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.BLOCKED, "account_disabled");
      }
      return res.status(403).json({
        error: "This account is disabled. Contact your provider.",
        code: "ACCOUNT_DISABLED",
      });
    }
    let effectiveRole = user.role;
    const roleMissing = effectiveRole == null || String(effectiveRole).trim() === "";
    if (roleMissing) {
      try {
        await pool.query(
          `UPDATE v_b_users SET role = 'utilisateur'
           WHERE id = $1 AND (role IS NULL OR TRIM(COALESCE(role, '')) = '')`,
          [user.id],
        );
      } catch (healErr) {
        console.warn("[auth] Heal role failed:", healErr.message);
      }
      effectiveRole = "utilisateur";
      user.role = effectiveRole;
    }
    if (user.mfa_enabled && user.mfa_secret) {
      const mfaToken = signSessionToken(
        {
          id: user.id,
          email: user.email,
          role: user.role,
          profile: user.profile ?? null,
          client_id: user.client_id ?? null,
          contact_id: user.contact_id ?? null,
          portal,
          purpose: "mfa",
        },
        "5m",
      );
      return res.json({
        mfaRequired: true,
        mfaToken,
      });
    }
    await touchLastLogin(user.id);
    if (isClientRole(user.role)) {
      await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.SUCCESS);
    }
    const token = signSessionToken(buildSessionPayload(user));
    setSessionCookie(req, res, token);
    res.json({
      id: user.id,
      email: user.email,
      username: user.username || null,
      role: user.role,
      profile: user.profile ?? null,
      client_id: user.client_id ?? null,
      mfa_enabled: false,
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({
      error: "Server error during login.",
    });
  }
});
router.post("/logout", (req, res) => {
  clearSessionCookie(req, res);
  clearImpersonatorCookie(req, res);
  res.json({
    message: "Logged out.",
  });
});
router.post("/forgot-password", forgotPasswordRateLimit, async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({
      error: "Email required.",
    });
  }
  try {
    const user = await getUserByEmail(email);
    if (!user) {
      return res.json({
        success: true,
      });
    }
    const token = signSessionToken(
      {
        id: user.id,
        email: user.email,
        purpose: "password_reset",
        fp: passwordFingerprint(user.password),
      },
      "15m",
    );
    const resetLink = `${getPrimaryFrontendBaseUrl(req)}/reset-password#token=${token}`;
    const mailResult = await sendSystemNotification("auth.password_reset", {
      emails: [email],
      requireSend: true,
      context: {
        resetLink,
        user: {
          id: user.id,
          email: user.email,
          username: user.username || user.email,
        },
      },
    });
    // The link is a password: it never goes into the response (anyone could reset any
    // account by asking for it). Without mail in development it is only written to the log.
    if (mailResult?.skipped && process.env.NODE_ENV === "development") {
      console.info(
        `[auth] Mail not configured; password reset link for ${user.email}: ${resetLink}`,
      );
    }
    res.json({
      success: true,
    });
  } catch (err) {
    console.error("Forgot-password error:", err);
    res.status(500).json({
      error: "Error sending email",
    });
  }
});
router.post("/reset-password", resetPasswordRateLimit, async (req, res) => {
  const { token, newPassword } = req.body;
  if (!token || !newPassword) {
    return res.status(400).json({
      error: "Token and new password required.",
    });
  }
  try {
    const decoded = verifyToken(token);
    if (decoded.purpose !== "password_reset") {
      return res.status(400).json({
        error: "Invalid or expired token.",
      });
    }
    const { rows: current } = await pool.query(
      "SELECT password_hash, role FROM v_b_users WHERE id = $1",
      [decoded.id],
    );
    if (!current[0]) {
      return res.status(400).json({
        error: "Invalid or expired token.",
      });
    }
    const isClient = String(current[0].role || "").toLowerCase() === "client";
    const { valid } = isClient
      ? validatePortalPassword(newPassword)
      : validateStrongPassword(newPassword);
    if (!valid) {
      return res.status(400).json({
        error: isClient
          ? PORTAL_PASSWORD_ERROR
          : "Password too weak: at least 12 characters, with uppercase, lowercase, digit and special character.",
      });
    }
    if (!decoded.fp || decoded.fp !== passwordFingerprint(current[0].password_hash)) {
      return res.status(400).json({
        error: "This link has already been used or is no longer valid.",
      });
    }
    const hashed = await bcrypt.hash(newPassword, 12);
    await pool.query(
      "UPDATE v_b_users SET password_hash = $1, password_pending = false WHERE id = $2",
      [hashed, decoded.id],
    );
    await sendSystemNotification("auth.password_changed", {
      emails: [decoded.email],
      context: {
        user: {
          id: decoded.id,
          email: decoded.email,
          username: decoded.email,
        },
      },
    }).catch(() => {});
    res.json({
      success: true,
    });
  } catch {
    res.status(400).json({
      error: "Invalid or expired token.",
    });
  }
});
router.post("/activate-portal", resetPasswordRateLimit, async (req, res) => {
  const { token, newPassword } = req.body;
  if (!token || !newPassword) {
    return res.status(400).json({
      error: "Token and password required.",
    });
  }
  try {
    const decoded = verifyToken(token);
    if (decoded.purpose !== "portal_invite") {
      return res.status(400).json({
        error: "Invalid or expired link.",
      });
    }
    const { valid } = validatePortalPassword(newPassword);
    if (!valid) {
      return res.status(400).json({
        error: PORTAL_PASSWORD_ERROR,
      });
    }
    const { rows: current } = await pool.query(
      `SELECT id, email, username, role, profile, client_id, contact_id, password_hash,
              COALESCE(is_active, true) AS is_active,
              COALESCE(password_pending, false) AS password_pending
       FROM v_b_users WHERE id = $1`,
      [decoded.id],
    );
    const user = current[0];
    if (!user || String(user.role).toLowerCase() !== "client") {
      return res.status(400).json({
        error: "Invalid or expired link.",
      });
    }
    if (!user.password_pending) {
      return res.status(400).json({
        error: "This account is already activated. Sign in normally.",
      });
    }
    if (!decoded.fp || decoded.fp !== passwordFingerprint(user.password_hash)) {
      return res.status(400).json({
        error: "This link has already been used or is no longer valid.",
      });
    }
    const hashed = await bcrypt.hash(newPassword, 12);
    await pool.query(
      "UPDATE v_b_users SET password_hash = $1, password_pending = false WHERE id = $2",
      [hashed, user.id],
    );
    await touchLastLogin(user.id);
    await recordPortalLoginEvent({
      userId: user.id,
      contactId: user.contact_id || null,
      clientId: user.client_id || null,
      email: user.email,
      status: PORTAL_LOGIN_STATUS.SUCCESS,
      failureReason: "activation",
      req,
    });
    const sessionUser = {
      ...user,
      password: hashed,
      password_pending: false,
    };
    const sessionToken = signSessionToken(buildSessionPayload(sessionUser));
    setSessionCookie(req, res, sessionToken);
    res.json({
      success: true,
      id: user.id,
      email: user.email,
      username: user.username || null,
      role: user.role,
      client_id: user.client_id ?? null,
    });
  } catch {
    res.status(400).json({
      error: "Invalid or expired link.",
    });
  }
});
/** Inscription au portail par lien de bienvenue : la page affiche d'abord l'entreprise et l'email. */
router.post("/portal-signup/check", resetPasswordRateLimit, async (req, res) => {
  try {
    res.json(await describePortalSignup(req.body?.token));
  } catch (err) {
    if (err instanceof PortalSignupError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error("POST /auth/portal-signup/check:", err);
    res.status(500).json({ error: "Server error" });
  }
});
router.post("/portal-signup", resetPasswordRateLimit, async (req, res) => {
  try {
    const { portal } = await completePortalSignup(req.body?.token, req.body || {});
    await touchLastLogin(portal.id);
    await recordPortalLoginEvent({
      userId: portal.id,
      contactId: portal.contact_id || null,
      clientId: portal.client_id || null,
      email: portal.email,
      status: PORTAL_LOGIN_STATUS.SUCCESS,
      failureReason: "signup",
      req,
    });
    setSessionCookie(req, res, signSessionToken(buildSessionPayload(portal)));
    res.status(201).json({
      success: true,
      id: portal.id,
      email: portal.email,
      role: portal.role,
      client_id: portal.client_id ?? null,
    });
  } catch (err) {
    if (err?.code?.startsWith("COMMUNITY_")) {
      return res.status(403).json({ error: err.message, code: "LIMIT_REACHED" });
    }
    if (err instanceof PortalSignupError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error("POST /auth/portal-signup:", err);
    res.status(400).json({ error: err.message || "Unable to create the account." });
  }
});
router.post("/refresh", verifyJWT, async (req, res) => {
  const endSession = (error) => {
    clearSessionCookie(req, res);
    clearImpersonatorCookie(req, res);
    return res.status(401).json({ error });
  };
  try {
    const { rows } = await pool.query(
      `SELECT id, email, role, profile, client_id, COALESCE(is_active, true) AS is_active,
              sessions_valid_after
       FROM v_b_users WHERE id = $1`,
      [req.user.id],
    );
    const user = rows[0];
    if (!user || user.is_active === false) return endSession("Invalid Session.");
    const authTime = sessionAuthTime(req.user);
    // Sliding refresh is bounded: past the maximum lifetime the user signs in again.
    if (Date.now() - authTime * 1000 > sessionMaxLifetimeMs()) {
      return endSession("Session expired, please sign in again");
    }
    // A password change ends the sessions opened before it.
    const validAfter = user.sessions_valid_after ? new Date(user.sessions_valid_after) : null;
    if (validAfter && authTime < Math.floor(validAfter.getTime() / 1000)) {
      return endSession("Session expired, please sign in again");
    }
    let token;
    // Without the agent's own session to go back to, an impersonation ends: it must never
    // turn into an ordinary session of the impersonated account (no audit trail).
    if (isImpersonationPayload(req.user) && !req.cookies?.impersonator_token) {
      return endSession("Impersonation ended.");
    }
    if (isImpersonationPayload(req.user)) {
      // The impersonator must still be allowed to impersonate.
      const { rows: actorRows } = await pool.query(
        `SELECT id, email, role, profile, COALESCE(is_active, true) AS is_active
         FROM v_b_users WHERE id = $1`,
        [req.user.impersonated_by],
      );
      const actor = actorRows[0];
      const isAgentImpersonation =
        req.user.purpose === "agent_impersonation" ||
        String(user.role || "").toLowerCase() !== "client";
      const actorAllowed =
        actor &&
        actor.is_active !== false &&
        String(actor.role || "").toLowerCase() !== "client" &&
        (!isAgentImpersonation || isSuperAdminPresetProfile(actor.profile));
      if (!actorAllowed) return endSession("Impersonation ended.");
      const impersonator = { id: actor.id, email: actor.email };
      const payload = isAgentImpersonation
        ? buildImpersonationAgentPayload(user, impersonator)
        : buildImpersonationClientPayload(user, impersonator);
      token = signSessionToken({ ...payload, auth_time: authTime });
    } else {
      token = signSessionToken({ ...buildSessionPayload(user), auth_time: authTime });
    }
    setSessionCookie(req, res, token);
    return res.status(204).send();
  } catch (err) {
    console.error("/refresh error:", err);
    return res.status(500).json({
      error: "Server error.",
    });
  }
});
router.post("/impersonate/users/:id", verifyJWT, async (req, res) => {
  try {
    if (isImpersonationPayload(req.user) || req.cookies?.impersonator_token) {
      return res.status(400).json({
        error: "An impersonation is already active. Exit it before starting a new one.",
      });
    }
    const targetId = String(req.params.id || "").trim();
    if (!targetId) {
      return res.status(400).json({
        error: "Invalid user id.",
      });
    }
    const { rows: actorRows } = await pool.query(
      `SELECT id, email, username, role, profile, COALESCE(is_active, true) AS is_active
       FROM v_b_users WHERE id = $1`,
      [req.user.id],
    );
    const actor = actorRows[0];
    if (!actor || actor.is_active === false) {
      return res.status(401).json({
        error: "Invalid Session.",
      });
    }
    if (!isSuperAdminPresetProfile(actor.profile)) {
      return res.status(403).json({
        error: "Only Super Admin can impersonate agents.",
        code: "SUPER_ADMIN_REQUIRED",
      });
    }
    if (String(actor.id) === targetId) {
      return res.status(400).json({
        error: "You cannot impersonate yourself.",
      });
    }
    const { rows: targetRows } = await pool.query(
      `SELECT id, email, username, role, profile, client_id, COALESCE(is_active, true) AS is_active
       FROM v_b_users WHERE id = $1`,
      [targetId],
    );
    const target = targetRows[0];
    if (!target) {
      return res.status(404).json({
        error: "User not found.",
      });
    }
    if (String(target.role || "").toLowerCase() === "client") {
      return res.status(400).json({
        error: "Use portal impersonation for client contacts.",
      });
    }
    if (target.is_active === false) {
      return res.status(403).json({
        error: "This agent account is disabled.",
      });
    }
    const agentToken = req.cookies?.token;
    if (!agentToken) {
      return res.status(401).json({
        error: "Agent session not found.",
      });
    }
    const sessionToken = signSessionToken(
      buildImpersonationAgentPayload(target, {
        id: actor.id,
        email: actor.email,
      }),
    );
    setImpersonatorCookie(req, res, agentToken);
    setSessionCookie(req, res, sessionToken);
    console.info(
      `[impersonation][agent][audit] ts=${new Date().toISOString()} ip=${req.ip} actor=${actor.id} actor_email=${actor.email} target=${target.id} target_email=${target.email}`,
    );
    res.json({
      id: target.id,
      email: target.email,
      username: target.username || null,
      role: target.role,
      profile: target.profile || null,
      client_id: target.client_id ?? null,
      impersonating: true,
    });
  } catch (err) {
    console.error("POST /auth/impersonate/users/:id:", err);
    res.status(500).json({
      error: "Unable to start impersonation.",
    });
  }
});
router.post("/impersonate/stop", verifyJWT, async (req, res) => {
  const restoreToken = req.cookies?.impersonator_token;
  if (!restoreToken || !isImpersonationPayload(req.user)) {
    return res.status(400).json({
      error: "No active impersonation.",
    });
  }
  try {
    const decoded = verifyToken(restoreToken);
    // The cookie is under the client's control: it must hold the plain session of the very
    // agent who started this impersonation (never an MFA, reset or other purpose token,
    // which would turn a known password into a full session without the second factor).
    const isAgentSession =
      !decoded.purpose &&
      !isImpersonationPayload(decoded) &&
      String(decoded.role || "").toLowerCase() !== "client" &&
      decoded.id !== undefined &&
      String(decoded.id) === String(req.user.impersonated_by ?? "");
    if (!isAgentSession || (await checkSessionAccount(decoded))) {
      clearSessionCookie(req, res);
      clearImpersonatorCookie(req, res);
      return res.status(401).json({
        error: "Agent session expired. Sign in again.",
      });
    }
    const { rows } = await pool.query(
      `SELECT id, email, username, role, profile, client_id, COALESCE(is_active, true) AS is_active
       FROM v_b_users WHERE id = $1`,
      [decoded.id],
    );
    const agent = rows[0];
    if (!agent || agent.is_active === false) {
      clearSessionCookie(req, res);
      clearImpersonatorCookie(req, res);
      return res.status(401).json({
        error: "Agent session expired. Sign in again.",
      });
    }
    // Back to the agent's own session: keep its original sign-in time.
    const token = signSessionToken({
      ...buildSessionPayload(agent),
      auth_time: sessionAuthTime(decoded),
    });
    setSessionCookie(req, res, token);
    clearImpersonatorCookie(req, res);
    res.json({
      id: agent.id,
      email: agent.email,
      username: agent.username || null,
      role: agent.role,
      client_id: agent.client_id ?? null,
    });
  } catch {
    clearSessionCookie(req, res);
    clearImpersonatorCookie(req, res);
    return res.status(401).json({
      error: "Session expired. Sign in again.",
    });
  }
});
/** Set (per user, server side) once the welcome guide has been shown. */
const WELCOME_GUIDE_SETTING_KEY = "welcome_guide_seen";
router.get("/me", verifyJWT, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.username, u.role, u.profile, u.client_id,
              COALESCE(u.mfa_enabled, false) AS mfa_enabled,
              av.setting_value AS avatar_setting_raw,
              -- The welcome guide plays once, on a new account's first sign-in. Accounts older
              -- than two weeks predate this flag: they have already been welcomed.
              (wg.user_id IS NULL
                AND COALESCE(u.created_at, NOW()) > NOW() - INTERVAL '14 days') AS welcome_guide_pending
       FROM v_b_users u
       LEFT JOIN v_b_users_settings av
         ON av.user_id = u.id AND av.setting_key = $2
       LEFT JOIN v_b_users_settings wg
         ON wg.user_id = u.id AND wg.setting_key = $3
       WHERE u.id = $1`,
      [req.user.id, USER_AVATAR_SETTING_KEY, WELCOME_GUIDE_SETTING_KEY],
    );
    if (!rows[0])
      return res.status(404).json({
        error: "User not found.",
      });
    res.json({
      ...attachUserAvatar(rows[0]),
      impersonating: isImpersonationPayload(req.user),
      impersonated_by: req.user.impersonated_by ?? null,
      impersonated_by_email: req.user.impersonated_by_email ?? null,
    });
  } catch (err) {
    console.error("/me error:", err);
    res.status(500).json({
      error: "Server error.",
    });
  }
});
export default router;
