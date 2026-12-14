import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import { restoreMaskedSecrets } from "../../../utils/platform/settingsHelper.js";
import {
  authenticateHycu,
  getHycuCredentialsFromRequest,
  getHycuSettingsFromStore,
  listHycuJobs,
} from "./utils.js";

const router = express.Router();

router.post("/test", verifyJWT, async (req, res) => {
  try {
    await restoreMaskedSecrets(
      req.body,
      {
        HYCU_API_KEY: "HYCU_API_KEY",
        apiKey: "HYCU_API_KEY",
        HYCU_PASSWORD: "HYCU_PASSWORD",
        password: "HYCU_PASSWORD",
      },
      {
        boundTo: [
          { fields: ["HYCU_API_URL", "apiUrl"], setting: "HYCU_API_URL" },
          { fields: ["HYCU_USERNAME", "username"], setting: "HYCU_USERNAME" },
        ],
      },
    );
    const fromBody = getHycuCredentialsFromRequest(req);
    const hasBodyCreds =
      Boolean(fromBody.apiUrl) &&
      (Boolean(fromBody.apiKey) || (Boolean(fromBody.username) && Boolean(fromBody.password)));
    const credentials = hasBodyCreds ? fromBody : await getHycuSettingsFromStore();
    const auth = await authenticateHycu(credentials);
    const jobs = await listHycuJobs(auth, { limit: 50 });
    res.json({
      success: true,
      message: "HYCU connection OK",
      jobsCount: jobs.length,
      mode: auth.mode,
      testedAt: new Date().toISOString(),
    });
  } catch (error) {
    const message = error.message || "HYCU connection error";
    const isConfig = /required|incomplete|not configured/i.test(message);
    const isAuth = /invalid|401|403|credentials|auth|token/i.test(message);
    res.status(isConfig ? 400 : isAuth ? 401 : 500).json({
      success: false,
      error: message,
      details: message,
    });
  }
});

export default router;
