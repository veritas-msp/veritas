import express from "express";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import {
  archiveAgentVaultSecret,
  createAgentVaultSecret,
  deleteArchivedAgentVaultSecret,
  listAgentVaultSecrets,
  revokeAgentVaultSecret,
} from "../../services/clients/clientVaultSecretService.js";
import { notifyVaultAccessShared } from "../../services/notifications/systemNotificationService.js";
const router = express.Router();
function requireAgent(req, res, next) {
  const role = String(req.user?.role || "").toLowerCase();
  if (role === "client") {
    return res.status(403).json({
      error: "Access restricted to agents.",
    });
  }
  next();
}
router.use(verifyJWT, requireAgent);
router.get("/", requireAnyPermission("vault.view", "clients_detail.vault"), async (req, res) => {
  try {
    const contactId = Number(req.query.contactId);
    if (!contactId)
      return res.status(400).json({
        error: "contactId required.",
      });
    const secrets = await listAgentVaultSecrets(contactId);
    res.json(secrets);
  } catch (err) {
    console.error("[GET /vault-secrets]", err.message);
    res.status(500).json({
      error: err.message || "Server error.",
    });
  }
});
router.post("/", requireAnyPermission("vault.manage", "clients_detail.vault"), async (req, res) => {
  try {
    const clientId = Number(req.body?.clientId);
    const contactId = Number(req.body?.contactId);
    if (!clientId)
      return res.status(400).json({
        error: "clientId required.",
      });
    if (!contactId)
      return res.status(400).json({
        error: "contactId required.",
      });
    const secret = await createAgentVaultSecret({
      clientId,
      contactId,
      title: req.body?.title,
      description: req.body?.description,
      login: req.body?.login,
      secret: req.body?.secret,
      expiresInDays: req.body?.expiresInDays,
      maxViews: req.body?.maxViews,
      createdBy: req.user,
    });
    notifyVaultAccessShared({
      clientId,
      contactId,
      secret,
    }).catch((err) =>
      console.warn("[POST /vault-secrets] notifyVaultAccessShared:", err?.message || err),
    );
    res.status(201).json(secret);
  } catch (err) {
    console.error("[POST /vault-secrets]", err.message);
    res.status(400).json({
      error: err.message || "Unable to create share.",
    });
  }
});
router.post(
  "/:id/revoke",
  requireAnyPermission("vault.manage", "clients_detail.vault"),
  async (req, res) => {
    try {
      const secret = await revokeAgentVaultSecret(req.params.id, req.user);
      res.json(secret);
    } catch (err) {
      console.error("[POST /vault-secrets/:id/revoke]", err.message);
      const status = err.message?.includes("not found") ? 404 : 400;
      res.status(status).json({
        error: err.message || "Unable to revoke access.",
      });
    }
  },
);
router.post(
  "/:id/archive",
  requireAnyPermission("vault.manage", "clients_detail.vault"),
  async (req, res) => {
    try {
      const secret = await archiveAgentVaultSecret(req.params.id, req.user);
      res.json(secret);
    } catch (err) {
      console.error("[POST /vault-secrets/:id/archive]", err.message);
      const status = err.message?.includes("not found") ? 404 : 400;
      res.status(status).json({
        error: err.message || "Unable to archive access.",
      });
    }
  },
);
router.delete(
  "/:id",
  requireAnyPermission("vault.manage", "clients_detail.vault"),
  async (req, res) => {
    try {
      const result = await deleteArchivedAgentVaultSecret(req.params.id);
      res.json(result);
    } catch (err) {
      console.error("[DELETE /vault-secrets/:id]", err.message);
      const status = err.message?.includes("not found") ? 404 : 400;
      res.status(status).json({
        error: err.message || "Unable to delete archived access.",
      });
    }
  },
);
export default router;
