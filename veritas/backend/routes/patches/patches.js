import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requireProAuth } from "../../middleware/edition.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import {
  getCatalogStatus,
  isCatalogSyncRunning,
  syncCveCatalog,
} from "../../services/patches/cveCatalog.js";
import { getDeviceCves, getFleetCves, getPatchFleet } from "../../services/patches/patchFleet.js";
import {
  DeploymentError,
  cancelDeployment,
  createDeployment,
  getDeployment,
  listDeployments,
  resumeDeployment,
  retryDeploymentFailures,
} from "../../services/patches/patchDeployments.js";

/**
 * Cybersécurité › Correctifs: Windows vulnerabilities of the fleet (RMM agent inventory crossed
 * with Microsoft's monthly documents and CISA's exploited list) and update deployments.
 * Vulnerabilities and pending updates are read in both editions; deployments are Veritas Pro
 * (`requireProAuth`: 403 `PRO_FEATURE_REQUIRED` in Community).
 */
const router = express.Router();

/** Reading: the cybersecurity module, or the RMM people. */
const requireViewer = requireAnyPermission(
  "cybersecurite.view",
  "rmm.remote_actions",
  "rmm.manage",
  "admin_panel.rmm",
);
/** Installing updates on machines: the RMM remote actions right. */
const requireActor = requireAnyPermission("rmm.remote_actions");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveActor(req) {
  const userId = req.user?.id || req.user?.user_id || null;
  const fallback = req.user?.name || req.user?.username || req.user?.email || "Unknown user";
  if (!userId) return { userId: null, userName: fallback };
  try {
    const { rows } = await pool.query(`SELECT email, username FROM v_b_users WHERE id::text = $1`, [
      String(userId),
    ]);
    if (rows[0]) return { userId, userName: rows[0].email || rows[0].username || fallback };
  } catch {
    /* fallback below */
  }
  return { userId, userName: fallback };
}

function fail(res, err, what) {
  if (err instanceof DeploymentError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  console.error(`[patches] ${what}:`, err?.message || err);
  return res.status(500).json({ error: "Server error" });
}

router.get("/overview", verifyJWT, requireViewer, async (_req, res) => {
  try {
    const [catalog, fleet] = await Promise.all([getCatalogStatus(), getPatchFleet()]);
    res.json({ catalog, devices: fleet.devices, kpis: fleet.kpis });
  } catch (err) {
    fail(res, err, "overview");
  }
});

router.get("/cves", verifyJWT, requireViewer, async (_req, res) => {
  try {
    const fleet = await getPatchFleet();
    res.json({ cves: await getFleetCves(fleet.tuples) });
  } catch (err) {
    fail(res, err, "cves");
  }
});

router.get("/devices/:family/:id/cves", verifyJWT, requireViewer, async (req, res) => {
  const { family, id } = req.params;
  if (!["ordinateurs", "serveurs"].includes(family) || !UUID_RE.test(id)) {
    return res.status(400).json({ error: "Invalid equipment" });
  }
  try {
    const result = await getDeviceCves({ family, id });
    if (!result) return res.status(404).json({ error: "Equipment not found or without agent" });
    res.json(result);
  } catch (err) {
    fail(res, err, "device cves");
  }
});

router.get("/catalog", verifyJWT, requireViewer, async (_req, res) => {
  try {
    res.json(await getCatalogStatus());
  } catch (err) {
    fail(res, err, "catalog");
  }
});

router.post("/catalog/sync", verifyJWT, requireActor, async (req, res) => {
  try {
    if (!isCatalogSyncRunning()) {
      syncCveCatalog({ force: req.body?.force === true }).catch((err) =>
        console.warn("[patches] manual catalog sync:", err?.message || err),
      );
    }
    res.status(202).json(await getCatalogStatus());
  } catch (err) {
    fail(res, err, "catalog sync");
  }
});

router.get("/deployments", requireProAuth, requireViewer, async (_req, res) => {
  try {
    res.json({ deployments: await listDeployments() });
  } catch (err) {
    fail(res, err, "deployments");
  }
});

router.get("/deployments/:id", requireProAuth, requireViewer, async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "Invalid id" });
  try {
    const deployment = await getDeployment(req.params.id);
    if (!deployment) return res.status(404).json({ error: "Deployment not found" });
    res.json(deployment);
  } catch (err) {
    fail(res, err, "deployment");
  }
});

router.post("/deployments", requireProAuth, requireActor, async (req, res) => {
  try {
    const actor = await resolveActor(req);
    const locale = typeof req.body?.locale === "string" ? req.body.locale.slice(0, 5) : "fr";
    const created = await createDeployment(req.body || {}, { ...actor, locale });
    res.status(201).json(created);
  } catch (err) {
    fail(res, err, "create deployment");
  }
});

for (const [path, action] of [
  ["cancel", async (id, req) => cancelDeployment(id, await resolveActor(req))],
  ["resume", async (id) => resumeDeployment(id)],
  ["retry", async (id) => retryDeploymentFailures(id)],
]) {
  router.post(`/deployments/:id/${path}`, requireProAuth, requireActor, async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const result = await action(req.params.id, req);
      if (!result)
        return res
          .status(409)
          .json({ error: "Nothing to do in this state", code: "INVALID_STATE" });
      res.json({ ok: true, result });
    } catch (err) {
      fail(res, err, path);
    }
  });
}

export default router;
