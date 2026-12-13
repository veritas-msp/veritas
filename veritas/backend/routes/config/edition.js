import express from "express";
import { getEditionPayload } from "../../utils/platform/edition.js";
import { ensureFreshLicense } from "../../utils/platform/proLicense.js";
const router = express.Router();
router.get("/", async (_req, res) => {
  try {
    // Use cached edition for snappy UI; kick a non-blocking refresh for Pro.
    ensureFreshLicense().catch((error) => {
      console.error("[edition] background license refresh:", error.message);
    });
    res.json(getEditionPayload());
  } catch (error) {
    console.error("[edition] GET /:", error.message);
    res.status(503).json({
      error: "License validation unavailable",
      code: "LICENSE_CHECK_FAILED",
    });
  }
});
export default router;
