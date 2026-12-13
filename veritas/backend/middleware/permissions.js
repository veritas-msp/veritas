import { userHasAllPermissions, userHasAnyPermission } from "../services/auth/permissionService.ts";
export function requirePermission(...keys) {
  const required = keys.flat().filter(Boolean);
  const guard = async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: "Not authenticated",
      });
    }
    try {
      if (await userHasAllPermissions(req.user, required)) return next();
    } catch (err) {
      console.error("[permissions] Check failed:", err.message);
      return res.status(500).json({
        error: "Permission check failed.",
      });
    }
    return res.status(403).json({
      error: "You do not have permission to perform this action.",
      code: "PERMISSION_DENIED",
    });
  };
  // Read by scripts/list-routes.mjs to report which routes are guarded.
  guard.requiredPermissions = required;
  return guard;
}
export function requireAnyPermission(...keys) {
  const required = keys.flat().filter(Boolean);
  const guard = async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: "Not authenticated",
      });
    }
    try {
      if (await userHasAnyPermission(req.user, required)) return next();
    } catch (err) {
      console.error("[permissions] Check failed:", err.message);
      return res.status(500).json({
        error: "Permission check failed.",
      });
    }
    return res.status(403).json({
      error: "You do not have permission to perform this action.",
      code: "PERMISSION_DENIED",
    });
  };
  // Read by scripts/list-routes.mjs to report which routes are guarded.
  guard.requiredPermissions = required;
  return guard;
}
