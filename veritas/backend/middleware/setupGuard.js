import verifyJWT from "./auth.js";
import { getSetupStatus } from "../utils/platform/setupState.js";
import { getUserPermissions } from "../services/auth/permissionService.ts";

function hasAdminPanelAccess(perms) {
  for (const key of perms) {
    if (String(key).startsWith("admin_panel.")) return true;
  }
  return false;
}

function setupStatusUnavailable(res, err) {
  console.error("[setupGuard] Setup status check failed:", err?.message || err);
  return res.status(503).json({
    error: "Unable to verify installation status.",
    code: "SETUP_STATUS_UNAVAILABLE",
  });
}

function setupAlreadyComplete(res) {
  return res.status(403).json({
    error: "Initial setup is already complete.",
    code: "SETUP_ALREADY_COMPLETE",
  });
}

/** Wizard steps that stay open until installation is complete (admin account, MFA). */
export function requireSetupIncomplete(req, res, next) {
  getSetupStatus()
    .then(({ needsSetup }) => (needsSetup ? next() : setupAlreadyComplete(res)))
    .catch((err) => setupStatusUnavailable(res, err));
}

/**
 * Wizard steps that rewrite secrets or the database connection. They close as soon
 * as any account exists, so a half-finished install cannot be hijacked either.
 */
export function requireSetupBeforeAccounts(req, res, next) {
  getSetupStatus()
    .then(({ needsSetup, accountsExist }) =>
      needsSetup && !accountsExist ? next() : setupAlreadyComplete(res),
    )
    .catch((err) => setupStatusUnavailable(res, err));
}

/** Setup wizard (before any account exists) OR authenticated admin / admin_panel.* permission. */
export function requireSetupOrAdmin(req, res, next) {
  getSetupStatus()
    .then(({ needsSetup, accountsExist }) => {
      if (needsSetup && !accountsExist) return next();
      verifyJWT(req, res, async () => {
        try {
          if (String(req.user?.role || "").toLowerCase() === "admin") return next();
          const perms = await getUserPermissions(req.user);
          if (hasAdminPanelAccess(perms)) return next();
        } catch (err) {
          console.error("[setupGuard] requireSetupOrAdmin:", err.message);
          return res.status(500).json({
            error: "Permission check failed.",
          });
        }
        return res.status(403).json({
          error: "Access denied. Insufficient role.",
          code: "SETUP_OR_ADMIN_REQUIRED",
        });
      });
    })
    .catch((err) => setupStatusUnavailable(res, err));
}
