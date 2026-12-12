import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import {
  addInterventionEntry,
  countOpenFollowups,
  createSupervisionFollowup,
  getSupervisionInterventionDetail,
  listSupervisionFollowups,
  listSupervisionInterventions,
  updateSupervisionFollowup,
  updateSupervisionIntervention,
} from "../../utils/supervisionInterventions.js";

const canView = requireAnyPermission("supervision.view", "supervision.manage");
const canAct = requireAnyPermission("supervision.manage", "supervision.view");

function sendError(res, label, err) {
  console.error(`[supervision] ${label}:`, err?.message || err);
  const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({ error: status === 500 ? "Server error" : err.message });
}

/* ------------------------------------------------------- /api/supervision/interventions */
export const interventionsRouter = express.Router();

interventionsRouter.get("/", verifyJWT, canView, async (req, res) => {
  try {
    const interventions = await listSupervisionInterventions({
      status: req.query.status || "active",
      assigneeUserId: req.query.mine === "1" ? req.user?.id : req.query.assignee || null,
      query: req.query.q || null,
      limit: req.query.limit,
    });
    res.json({ interventions });
  } catch (err) {
    sendError(res, "GET interventions", err);
  }
});

interventionsRouter.get("/:id", verifyJWT, canView, async (req, res) => {
  try {
    const detail = await getSupervisionInterventionDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: "Intervention not found" });
    res.json(detail);
  } catch (err) {
    sendError(res, "GET intervention", err);
  }
});

interventionsRouter.patch("/:id", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await updateSupervisionIntervention({
      id: req.params.id,
      status: body.status || null,
      waitingReason: body.waitingReason ?? null,
      assigneeUserId:
        body.assignToMe === true
          ? req.user?.id || null
          : Object.prototype.hasOwnProperty.call(body, "assigneeUserId")
            ? body.assigneeUserId
            : undefined,
      title: body.title ?? null,
      actorUserId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    sendError(res, "PATCH intervention", err);
  }
});

interventionsRouter.post("/:id/entries", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await addInterventionEntry({
      interventionId: req.params.id,
      body: body.body,
      minutes: body.minutes,
      kind: body.kind,
      actorUserId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    sendError(res, "POST intervention entry", err);
  }
});

/* ---------------------------------------------------------- /api/supervision/followups */
export const followupsRouter = express.Router();

followupsRouter.get("/", verifyJWT, canView, async (req, res) => {
  try {
    const followups = await listSupervisionFollowups({
      status: req.query.status || "open",
      interventionId: req.query.interventionId || null,
      assigneeUserId: req.query.mine === "1" ? req.user?.id : req.query.assignee || null,
      clientId: req.query.clientId || null,
      equipmentId: req.query.equipmentId || null,
      query: req.query.q || null,
      limit: req.query.limit,
    });
    res.json({ followups });
  } catch (err) {
    sendError(res, "GET followups", err);
  }
});

followupsRouter.get("/counts", verifyJWT, canView, async (req, res) => {
  try {
    res.json(await countOpenFollowups(req.user?.id || null));
  } catch (err) {
    sendError(res, "GET followup counts", err);
  }
});

followupsRouter.post("/", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await createSupervisionFollowup({
      interventionId: body.interventionId || null,
      alertId: body.alertId || null,
      kind: body.kind,
      title: body.title,
      description: body.description ?? null,
      dueAt: body.dueAt ?? null,
      assigneeUserId: body.assigneeUserId ?? null,
      linkedTicketId: body.linkedTicketId ?? null,
      linkedTicketNumber: body.linkedTicketNumber ?? null,
      playbookKey: body.playbookKey ?? null,
      actorUserId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    sendError(res, "POST followup", err);
  }
});

followupsRouter.patch("/:id", verifyJWT, canAct, async (req, res) => {
  try {
    const body = req.body || {};
    const pick = (key) => (Object.prototype.hasOwnProperty.call(body, key) ? body[key] : undefined);
    const result = await updateSupervisionFollowup({
      id: req.params.id,
      status: pick("status"),
      title: pick("title"),
      description: pick("description"),
      dueAt: pick("dueAt"),
      assigneeUserId: pick("assigneeUserId"),
      closeNote: pick("closeNote"),
      linkedTicketId: pick("linkedTicketId"),
      linkedTicketNumber: pick("linkedTicketNumber"),
      actorUserId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    sendError(res, "PATCH followup", err);
  }
});
