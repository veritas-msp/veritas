import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT, { verifyToken } from "../../middleware/auth.js";
import {
  buildSessionPayload,
  setSessionCookie,
  signSessionToken,
} from "../../utils/auth/authSession.js";
import {
  generateMfaSecret,
  buildOtpAuthUrl,
  generateQrDataUrl,
  verifyTotp,
  sealMfaSecret,
  isSealedMfaSecret,
} from "../../utils/auth/mfa.js";
import { mfaLoginRateLimit, mfaAccountFailureLimit } from "../../middleware/rateLimit.js";
import {
  PORTAL_LOGIN_STATUS,
  recordPortalLoginEvent,
} from "../../utils/portal/portalLoginEvents.js";
import { touchLastLogin } from "../../utils/auth/lastLogin.js";
const router = express.Router();
function tooManyMfaFailures(res, retryAfter) {
  res.setHeader("Retry-After", String(retryAfter));
  return res.status(429).json({
    error: "Too many invalid codes. Please try again later.",
    code: "RATE_LIMITED",
  });
}
async function getUserMfa(userId) {
  const { rows } = await pool.query(
    `SELECT id, email, username, role, profile, client_id, contact_id,
            COALESCE(is_active, true) AS is_active,
            mfa_enabled, mfa_secret
     FROM v_b_users WHERE id = $1`,
    [userId],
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
router.post("/login", mfaLoginRateLimit, async (req, res) => {
  const { mfaToken, code } = req.body;
  if (!mfaToken || !code) {
    return res.status(400).json({
      error: "Token et code required.",
    });
  }
  try {
    const decoded = verifyToken(mfaToken);
    if (decoded.purpose !== "mfa") {
      return res.status(400).json({
        error: "Invalid Token.",
      });
    }
    const blockedFor = mfaAccountFailureLimit.isBlocked(req, decoded.id);
    if (blockedFor) return tooManyMfaFailures(res, blockedFor);
    const user = await getUserMfa(decoded.id);
    if (!user?.mfa_enabled || !user.mfa_secret) {
      return res.status(400).json({
        error: "MFA not enabled for this account.",
      });
    }
    if (!verifyTotp(code, user.mfa_secret)) {
      mfaAccountFailureLimit.fail(req, decoded.id);
      await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.MFA_FAILURE, "invalid_mfa_code");
      return res.status(401).json({
        error: "Invalid Code.",
        code: "INVALID_MFA_CODE",
      });
    }
    mfaAccountFailureLimit.reset(req, decoded.id);
    // Secrets stored before encryption at rest are encrypted on their next use.
    if (!isSealedMfaSecret(user.mfa_secret)) {
      const sealed = sealMfaSecret(user.mfa_secret);
      if (isSealedMfaSecret(sealed)) {
        await pool
          .query("UPDATE v_b_users SET mfa_secret = $1 WHERE id = $2 AND mfa_secret = $3", [
            sealed,
            user.id,
            user.mfa_secret,
          ])
          .catch((err) => console.warn("[mfa] Secret encryption failed:", err.message));
      }
    }
    if (user.is_active === false) {
      await logClientPortalAttempt(req, user, PORTAL_LOGIN_STATUS.BLOCKED, "account_disabled");
      return res.status(403).json({
        error: "This account is disabled. Contact your provider.",
        code: "ACCOUNT_DISABLED",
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
      mfa_enabled: true,
    });
  } catch {
    res.status(400).json({
      error: "MFA session expired. Sign in again.",
    });
  }
});
router.post("/setup", verifyJWT, async (req, res) => {
  try {
    const user = await getUserMfa(req.user.id);
    if (!user)
      return res.status(404).json({
        error: "User not found.",
      });
    if (user.mfa_enabled) {
      return res.status(400).json({
        error: "MFA already enabled.",
      });
    }
    const secret = generateMfaSecret();
    await pool.query("UPDATE v_b_users SET mfa_secret = $1 WHERE id = $2", [
      sealMfaSecret(secret),
      user.id,
    ]);
    const otpauthUrl = buildOtpAuthUrl(user.email, secret);
    const qrCodeDataUrl = await generateQrDataUrl(otpauthUrl);
    res.json({
      secret,
      otpauthUrl,
      qrCodeDataUrl,
    });
  } catch (err) {
    console.error("MFA setup error:", err);
    res.status(500).json({
      error: "Error configuring MFA",
    });
  }
});
router.post("/verify", verifyJWT, async (req, res) => {
  const { code } = req.body;
  if (!code)
    return res.status(400).json({
      error: "Code required.",
    });
  try {
    const user = await getUserMfa(req.user.id);
    if (!user)
      return res.status(404).json({
        error: "User not found.",
      });
    if (user.mfa_enabled) {
      return res.status(400).json({
        error: "MFA already enabled.",
      });
    }
    if (!user.mfa_secret) {
      return res.status(400).json({
        error: "MFA configuration not started.",
      });
    }
    if (!verifyTotp(code, user.mfa_secret)) {
      return res.status(400).json({
        error: "Invalid code. Try again.",
      });
    }
    await pool.query("UPDATE v_b_users SET mfa_enabled = true WHERE id = $1", [user.id]);
    res.json({
      success: true,
      mfa_enabled: true,
    });
  } catch (err) {
    console.error("MFA verify error:", err);
    res.status(500).json({
      error: "Error enabling MFA",
    });
  }
});
router.post("/disable", verifyJWT, async (req, res) => {
  const { code } = req.body;
  if (!code)
    return res.status(400).json({
      error: "Code required.",
    });
  try {
    const user = await getUserMfa(req.user.id);
    if (!user)
      return res.status(404).json({
        error: "User not found.",
      });
    if (!user.mfa_enabled || !user.mfa_secret) {
      return res.status(400).json({
        error: "MFA is not enabled.",
      });
    }
    const blockedFor = mfaAccountFailureLimit.isBlocked(req, user.id);
    if (blockedFor) return tooManyMfaFailures(res, blockedFor);
    if (!verifyTotp(code, user.mfa_secret)) {
      mfaAccountFailureLimit.fail(req, user.id);
      return res.status(400).json({
        error: "Invalid code",
      });
    }
    mfaAccountFailureLimit.reset(req, user.id);
    await pool.query("UPDATE v_b_users SET mfa_enabled = false, mfa_secret = NULL WHERE id = $1", [
      user.id,
    ]);
    res.json({
      success: true,
      mfa_enabled: false,
    });
  } catch (err) {
    console.error("MFA disable error:", err);
    res.status(500).json({
      error: "Error disabling MFA",
    });
  }
});
router.get("/status", verifyJWT, async (req, res) => {
  try {
    const user = await getUserMfa(req.user.id);
    if (!user)
      return res.status(404).json({
        error: "User not found.",
      });
    res.json({
      mfa_enabled: Boolean(user.mfa_enabled),
    });
  } catch (err) {
    console.error("MFA status error:", err);
    res.status(500).json({
      error: "Server error.",
    });
  }
});
export default router;
