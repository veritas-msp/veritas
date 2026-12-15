import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { GeocodingError, geocodeAddress } from "../../services/platform/geocodingService.js";

/** Address search for collaborators (company sites, tour departure points). */
const router = express.Router();
router.use(verifyJWT);

// The geocoder answers one request per second for the whole server: one person may not
// keep more than a few waiting, so the others are not left behind them.
const MAX_WAITING_PER_USER = 3;
const waitingByUser = new Map();

router.get("/search", async (req, res) => {
  if (String(req.user?.role || "").toLowerCase() === "client") {
    return res.status(403).json({ error: "Access restricted to MSP agents." });
  }
  const userKey = String(req.user?.id || "");
  const waiting = waitingByUser.get(userKey) || 0;
  if (waiting >= MAX_WAITING_PER_USER) {
    return res
      .status(429)
      .json({ error: "Too many address searches at once.", code: "RATE_LIMITED" });
  }
  waitingByUser.set(userKey, waiting + 1);
  try {
    const results = await geocodeAddress(req.query.q, {
      language: req.query.lang,
      limit: req.query.limit,
    });
    return res.json({ results });
  } catch (err) {
    if (err instanceof GeocodingError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error("[geocode] Search failed:", err.message);
    return res.status(500).json({ error: "Geolocation failed." });
  } finally {
    const left = (waitingByUser.get(userKey) || 1) - 1;
    if (left > 0) waitingByUser.set(userKey, left);
    else waitingByUser.delete(userKey);
  }
});

export default router;
