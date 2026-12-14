import express from "express";
import fetch from "node-fetch";
import verifyJWT from "../../../middleware/auth.js";
const router = express.Router();
async function createHttpsAgent(rejectUnauthorized) {
  const https = await import("https");
  return new https.Agent({
    rejectUnauthorized: rejectUnauthorized !== false,
  });
}
/**
 * Controller address → its origin only (scheme, host, port). A path, query or fragment
 * typed in the field would otherwise let the "test" reach any URL of any internal server.
 */
function normalizeUnifiHost(host) {
  let value = String(host || "").trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}
router.post("/equipment-test", verifyJWT, async (req, res) => {
  try {
    const { host, apiKey, rejectUnauthorized = false } = req.body || {};
    const baseUrl = normalizeUnifiHost(host);
    const key = String(apiKey || "").trim();
    if (!baseUrl || !key) {
      return res.status(400).json({
        success: false,
        error: "Controller URL and API key required",
      });
    }
    const testUrl = `${baseUrl}/proxy/network/api/s/default/self`;
    const agent = await createHttpsAgent(rejectUnauthorized);
    const response = await fetch(testUrl, {
      method: "GET",
      headers: {
        "X-API-KEY": key,
        Accept: "application/json",
      },
      agent,
      // A redirect would send the key elsewhere: a controller answers directly.
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      let errorMessage = "Connection to l'API UniFi local failed";
      if (response.status === 401) errorMessage = "Invalid or expired API key";
      else if (response.status === 403) errorMessage = "Access denied — check API key permissions";
      else if (response.status === 404) {
        errorMessage = "Endpoint not found — check controller URL (UDM Pro / UniFi OS)";
      }
      // Only the status: the body of whatever server answered is not echoed back.
      return res.status(400).json({
        success: false,
        error: errorMessage,
        details: `HTTP ${response.status}`,
      });
    }
    return res.json({
      success: true,
      message: "UniFi API connection successful",
      controller: {
        host: baseUrl,
        site: payload?.data?.[0]?.name || payload?.data?.name || "default",
        admin: payload?.data?.[0]?.admin_name || payload?.data?.admin_name || null,
      },
    });
  } catch (err) {
    console.error("POST /unifi/equipment-test:", err);
    return res.status(500).json({
      success: false,
      error: "UniFi controller unreachable",
    });
  }
});
export default router;
