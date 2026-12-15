import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { userHasAnyPermission } from "../../services/auth/permissionService.ts";
import { GeocodingError } from "../../services/platform/geocodingService.js";
import {
  TourError,
  deleteTour,
  getTourDay,
  listClientSites,
  listTourCandidates,
  locateClientSite,
  saveTourDay,
  unpublishTour,
  updateTourStopStatus,
} from "../../services/planning/planningToursService.js";
import {
  isUuid,
  normalizeCandidateScope,
  normalizeStopStatus,
  parseTourDate,
  parseTourPayload,
} from "../../utils/planning/tourHelpers.js";

/**
 * Technician rounds (Planning › Tour): reading needs the planning, preparing a round needs
 * the right to edit events; the technician of a round ticks its stops off.
 */
const router = express.Router();
router.use(verifyJWT);

const canView = requirePermission("planning.view");
const canEdit = requirePermission("planning.edit");

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof TourError || err instanceof GeocodingError) {
        return res.status(err.status).json({ error: err.message, code: err.code });
      }
      console.error(`[planning-tours] ${req.method} ${req.originalUrl}:`, err.message);
      return res.status(500).json({ error: "Round request failed." });
    }
  };
}

function readDay(source) {
  const technicianId = String(source?.technicianId || "").trim();
  const date = parseTourDate(source?.date);
  if (!isUuid(technicianId) || !date) {
    throw new TourError(400, "A technician and a day are required.", "VALIDATION_ERROR");
  }
  return { technicianId: technicianId.toLowerCase(), date };
}

function readTourId(req) {
  const id = String(req.params.id || "").trim();
  if (!isUuid(id)) throw new TourError(404, "Round not found.", "TOUR_NOT_FOUND");
  return id;
}

const isPlanner = (user) => userHasAnyPermission(user, ["planning.edit"]);

router.get(
  "/day",
  canView,
  handle(async (req, res) => {
    const { technicianId, date } = readDay(req.query);
    res.json(
      await getTourDay({
        technicianId,
        date,
        viewer: req.user,
        canEdit: await isPlanner(req.user),
      }),
    );
  }),
);

router.get(
  "/candidates",
  canView,
  handle(async (req, res) => {
    const { technicianId, date } = readDay(req.query);
    const clientId = Number.parseInt(String(req.query.clientId || ""), 10);
    const candidates = await listTourCandidates({
      technicianId,
      date,
      scope: normalizeCandidateScope(req.query.scope),
      search: req.query.q,
      clientId: Number.isInteger(clientId) && clientId > 0 ? clientId : null,
      viewer: req.user,
    });
    res.json({ candidates });
  }),
);

router.put(
  "/day",
  canEdit,
  handle(async (req, res) => {
    const { values, errors } = parseTourPayload(req.body);
    if (errors.length) {
      throw new TourError(400, `Invalid fields: ${errors.join(", ")}`, "VALIDATION_ERROR");
    }
    res.json(
      await saveTourDay({
        payload: values,
        actor: req.user,
        canPublish: await userHasAnyPermission(req.user, ["planning.create"]),
      }),
    );
  }),
);

router.get(
  "/client-sites",
  canEdit,
  handle(async (req, res) => {
    const clientId = Number.parseInt(String(req.query.clientId || ""), 10);
    if (!Number.isInteger(clientId) || clientId <= 0) {
      throw new TourError(400, "A company is required.", "VALIDATION_ERROR");
    }
    res.json(await listClientSites({ clientId, actor: req.user }));
  }),
);

router.post(
  "/locate-site",
  canEdit,
  handle(async (req, res) => {
    const clientId = Number.parseInt(String(req.body?.clientId || ""), 10);
    const siteId = String(req.body?.siteId || "").trim();
    if (!Number.isInteger(clientId) || clientId <= 0 || !siteId || siteId.length > 120) {
      throw new TourError(400, "A company and one of its sites are required.", "VALIDATION_ERROR");
    }
    res.json(
      await locateClientSite({ clientId, siteId, actor: req.user, language: req.body?.lang }),
    );
  }),
);

router.post(
  "/:id/unpublish",
  canEdit,
  handle(async (req, res) => {
    res.json(await unpublishTour({ tourId: readTourId(req), actor: req.user }));
  }),
);

router.delete(
  "/:id",
  canEdit,
  handle(async (req, res) => {
    await deleteTour({ tourId: readTourId(req) });
    res.json({ success: true });
  }),
);

router.patch(
  "/:id/stops/:stopId",
  canView,
  handle(async (req, res) => {
    const tourId = readTourId(req);
    const stopId = String(req.params.stopId || "").trim();
    if (!isUuid(stopId)) throw new TourError(404, "Stop not found.", "STOP_NOT_FOUND");
    const status = normalizeStopStatus(req.body?.status);
    if (!status) throw new TourError(400, "Invalid fields: status", "VALIDATION_ERROR");
    res.json(
      await updateTourStopStatus({
        tourId,
        stopId,
        status,
        actor: req.user,
        canEdit: await isPlanner(req.user),
      }),
    );
  }),
);

export default router;
