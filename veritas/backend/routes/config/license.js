import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { writeEnvFile, writeFrontendEnvFile } from "../../utils/platform/envFile.js";
import { getEditionPayload } from "../../utils/platform/edition.js";
import { getActiveMspAgentCount } from "../../utils/platform/communityLimits.js";
import {
  applyOfflineActivation,
  getLicenseAdminSummary,
  invalidateLicenseCache,
  isValidLicenseKeyFormat,
  normalizeLicenseKey,
  refreshLicenseIfOlderThan,
  refreshProLicenseState,
} from "../../utils/platform/proLicense.js";

const router = express.Router();

/** The admin summary plus the users this instance counts against the license. */
async function licensePagePayload() {
  const users = await getActiveMspAgentCount().catch(() => null);
  return { ...getLicenseAdminSummary(), usage: { users } };
}

// Administration › Licence reads the license server again when its answer is over a minute old,
// so a change of subscription shows without waiting for the 15-minute check.
const LICENSE_PAGE_RECHECK_MS = 60_000;

router.get("/", verifyJWT, requirePermission("admin_panel.license"), async (_req, res) => {
  await refreshLicenseIfOlderThan(LICENSE_PAGE_RECHECK_MS);
  res.json(await licensePagePayload());
});

router.post("/refresh", verifyJWT, requirePermission("admin_panel.license"), async (_req, res) => {
  await refreshProLicenseState();
  res.json(await licensePagePayload());
});

router.post(
  "/offline-activate",
  verifyJWT,
  requirePermission("admin_panel.license"),
  async (req, res) => {
    try {
      const document = req.body?.document ?? req.body?.lease ?? req.body;
      const offline = applyOfflineActivation(document);
      const key = normalizeLicenseKey(offline.payload.licenseKey);
      process.env.VERITAS_LICENSE_KEY = key;
      writeEnvFile({
        VERITAS_LICENSE_KEY: key,
        VERITAS_EDITION: "pro",
      });
      writeFrontendEnvFile({
        REACT_APP_VERITAS_EDITION: "pro",
      });
      invalidateLicenseCache();
      await refreshProLicenseState();
      return res.json({
        ...getEditionPayload(),
        message:
          "Offline Pro activation applied. Reload the application to apply all frontend modules.",
        leaseExpiresAt: offline.expiresAt,
      });
    } catch (err) {
      const code = err?.code || "OFFLINE_ACTIVATE_FAILED";
      const status =
        code === "LEASE_SECRET_MISSING"
          ? 503
          : code === "INVALID_ACTIVATION_FILE" || code === "LEASE_INVALID"
            ? 400
            : 500;
      return res.status(status).json({
        error: code,
        message:
          code === "LEASE_SECRET_MISSING"
            ? "Offline activation is unavailable on this instance."
            : code === "INVALID_ACTIVATION_FILE"
              ? "Invalid offline activation file."
              : code === "LEASE_INVALID"
                ? "Offline lease is invalid, expired, or signature mismatch."
                : err.message || "Offline activation failed.",
        diagnostics: err?.diagnostics || undefined,
      });
    }
  },
);

router.post("/", verifyJWT, requirePermission("admin_panel.license"), async (req, res) => {
  const key = normalizeLicenseKey(req.body?.licenseKey || "");
  if (!key || !isValidLicenseKeyFormat(key)) {
    return res.status(400).json({
      error: "INVALID_LICENSE_FORMAT",
      message: "Invalid key format (expected: VRT-PRO-XXXX-XXXX-XXXX-XXXX).",
    });
  }
  const previousKey = process.env.VERITAS_LICENSE_KEY;
  process.env.VERITAS_LICENSE_KEY = key;
  const state = await refreshProLicenseState();
  if (!state.valid) {
    if (previousKey) {
      process.env.VERITAS_LICENSE_KEY = previousKey;
    } else {
      delete process.env.VERITAS_LICENSE_KEY;
    }
    await refreshProLicenseState();
    return res.status(400).json({
      error: "LICENSE_INVALID",
      code: state.status,
      message: state.lastError || "Invalid license or inactive subscription.",
    });
  }
  writeEnvFile({
    VERITAS_LICENSE_KEY: key,
    VERITAS_EDITION: "pro",
  });
  writeFrontendEnvFile({
    REACT_APP_VERITAS_EDITION: "pro",
  });
  invalidateLicenseCache();
  await refreshProLicenseState();
  res.json({
    ...getEditionPayload(),
    message: "Pro license activated. Reload the application to apply all frontend modules.",
  });
});

export default router;
