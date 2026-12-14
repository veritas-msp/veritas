import express from "express";

import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import {
  PORTAL_BRANDING_COLUMNS,
  PortalBrandingError,
  mapPortalBrandingRow,
  normalizePortalBrandingInput,
} from "../../utils/portal/clientPortalBranding.js";

/** Réglages du portail d'une entreprise, côté agents : /api/clients/:id/portal-branding */
const router = express.Router();

function requireAgent(req, res, next) {
  if (String(req.user?.role || "").toLowerCase() === "client") {
    return res.status(403).json({ error: "Access restricted to MSP agents." });
  }
  next();
}

const parseClientId = (raw) => {
  const id = Number.parseInt(String(raw), 10);
  return Number.isFinite(id) && id > 0 ? id : null;
};

async function loadBranding(clientId) {
  const { rows } = await pool.query(
    `SELECT id, ${PORTAL_BRANDING_COLUMNS.join(", ")}, portal_branding_updated_at
       FROM v_b_clients WHERE id = $1`,
    [clientId],
  );
  return rows[0] || null;
}

router.get(
  "/:id/portal-branding",
  verifyJWT,
  requireAgent,
  requirePermission("clients.view"),
  async (req, res) => {
    const clientId = parseClientId(req.params.id);
    if (!clientId) return res.status(400).json({ error: "Invalid client id." });
    try {
      const row = await loadBranding(clientId);
      if (!row) return res.status(404).json({ error: "Client not found." });
      res.json(mapPortalBrandingRow(row));
    } catch (err) {
      console.error("portal-branding read:", err);
      res.status(500).json({ error: "Unable to load portal settings." });
    }
  },
);

router.put(
  "/:id/portal-branding",
  verifyJWT,
  requireAgent,
  requirePermission("clients_detail.edit"),
  async (req, res) => {
    const clientId = parseClientId(req.params.id);
    if (!clientId) return res.status(400).json({ error: "Invalid client id." });
    let values;
    try {
      values = normalizePortalBrandingInput(req.body || {});
    } catch (err) {
      if (err instanceof PortalBrandingError) {
        return res.status(400).json({ error: err.message, code: err.code });
      }
      throw err;
    }
    try {
      const sets = PORTAL_BRANDING_COLUMNS.map((column, i) => `${column} = $${i + 1}`);
      const params = PORTAL_BRANDING_COLUMNS.map((column) => values[column]);
      const { rows } = await pool.query(
        `UPDATE v_b_clients
            SET ${sets.join(", ")},
                portal_branding_updated_at = NOW(),
                portal_branding_updated_by = $${params.length + 1}
          WHERE id = $${params.length + 2}
        RETURNING id, ${PORTAL_BRANDING_COLUMNS.join(", ")}, portal_branding_updated_at`,
        [...params, req.user?.id || null, clientId],
      );
      if (!rows[0]) return res.status(404).json({ error: "Client not found." });
      await pool
        .query(
          `INSERT INTO v_b_clients_logs (client_id, user_id, action, details)
           VALUES ($1, $2, $3, $4)`,
          [
            clientId,
            req.user?.id || null,
            "Portal branding update",
            JSON.stringify({
              logo: Boolean(values.portal_logo),
              accentColor: values.portal_accent_color,
              welcome: Boolean(values.portal_welcome_message || values.portal_welcome_title),
              announcement: values.portal_announcement_text
                ? {
                    level: values.portal_announcement_level,
                    until: values.portal_announcement_until,
                  }
                : null,
            }),
          ],
        )
        .catch((logError) => console.warn("portal-branding log:", logError.message));
      res.json(mapPortalBrandingRow(rows[0]));
    } catch (err) {
      console.error("portal-branding save:", err);
      res.status(500).json({ error: "Unable to save portal settings." });
    }
  },
);

export default router;
