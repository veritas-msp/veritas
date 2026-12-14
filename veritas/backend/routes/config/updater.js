// Menu « Mise à jour »: check for a new Veritas version and update the server.
// The real work is done by the veritas-updater sidecar (see services/updaterService.js).
import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import {
  getUpdaterState,
  requestUpdaterAction,
  UpdaterError,
} from "../../services/platform/updaterService.js";

const router = express.Router();
const guard = [verifyJWT, requirePermission("admin_panel.maintenance")];

router.get("/status", ...guard, async (req, res) => {
  try {
    const includeLog = req.query.log !== "0";
    res.json(await getUpdaterState({ includeLog }));
  } catch (err) {
    console.error("[updater] Status failed:", err.message);
    res.status(500).json({ error: "Server error" });
  }
});

async function handleAction(action, req, res) {
  try {
    const request = await requestUpdaterAction(action, req.user);
    console.log(
      `[updater] ${action} requested by ${request.requestedBy ?? "unknown user"} (${request.id})`,
    );
    res.status(202).json({ request, state: await getUpdaterState({ includeLog: false }) });
  } catch (err) {
    if (err instanceof UpdaterError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error(`[updater] ${action} request failed:`, err.message);
    res
      .status(500)
      .json({ error: "Impossible de transmettre la demande au service de mise à jour." });
  }
}

router.post("/check", ...guard, (req, res) => handleAction("check", req, res));
router.post("/update", ...guard, (req, res) => handleAction("update", req, res));

export default router;
