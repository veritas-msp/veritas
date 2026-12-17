import express from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import { fileURLToPath } from "url";
import { body, param, query, validationResult } from "express-validator";
import verifyJWT from "../../middleware/auth.js";
import { sendMail } from "../../utils/mail/sendMail.js";
import { requirePermission } from "../../middleware/permissions.js";
import { veritasTemplate } from "../mail/mailer.js";
import {
  getEmailAppearance,
  readEmailAppearanceSettings,
  resolveEmailAppearance,
  normalizeEmailAppearance,
  saveEmailAppearance,
  defaultEmailFooter,
} from "../../utils/mail/emailAppearance.js";
import {
  getSystemNotificationCatalogPayload,
  renderSystemTemplate,
} from "../../services/notifications/systemNotificationCatalog.js";
import {
  archiveAllNotifications,
  archiveNotification,
  createTestUserNotification,
  getNotificationCenterState,
  getUnreadNotificationCount,
  getUserInAppPreferencesPayload,
  listUserNotifications,
  loadInAppSettings,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  saveAdminInAppSettings,
  saveUserInAppPreferences,
  unarchiveNotification,
} from "../../services/notifications/userNotificationService.js";
import {
  addNotificationStreamClient,
  removeNotificationStreamClient,
} from "../../utils/notifications/userNotificationStream.js";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EMAIL_ASSETS_UPLOAD_ROOT = path.join(__dirname, "..", "..", "uploads", "email-assets");
fs.mkdirSync(EMAIL_ASSETS_UPLOAD_ROOT, {
  recursive: true,
});

const ALLOWED_EMAIL_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const ALLOWED_EMAIL_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const MAX_EMAIL_ASSET_BYTES = 5 * 1024 * 1024;

const EMAIL_PREVIEW_SAMPLE_CONTEXT = {
  resetLink: "https://veritas.example/reset?token=demo",
  activateLink: "https://veritas.example/portal/activate?token=demo",
  portalLink: "https://veritas.example/portal/documents",
  changedFields: "statut, priorité",
  user: {
    username: "j.dupont",
    email: "j.dupont@example.com",
  },
  contact: {
    prenom: "Marie",
    nom: "Martin",
    email: "marie.martin@client.example",
  },
  requester: {
    prenom: "Marie",
    nom: "Martin",
    email: "marie.martin@client.example",
  },
  agent: {
    username: "a.tech",
  },
  inviter: {
    username: "a.tech",
  },
  subscription: {
    typeLabel: "le périphérique",
    name: "SRV-FICHIERS-01",
  },
  reply: {
    content:
      "<p>Bonjour Marie,</p><p>Le serveur a été redémarré, tout est rentré dans l'ordre.</p>",
    author: "Alex Tech",
  },
  report: {
    period: "novembre 2026",
    scope: "Toutes les entreprises",
  },
  organisation: {
    nom: "Votre MSP",
  },
  ticket: {
    ticket_number: "1042",
    title: "Impossible de se connecter au VPN",
    status: "Ouvert",
    priority: "Haute",
  },
  entreprise: {
    nom: "Acme SAS",
  },
  comment: {
    author: "a.tech",
    preview: "Nous avons redémarré le tunnel VPN, pouvez-vous retester ?",
  },
  satisfaction: {
    author: "Marie Martin",
    rating: "5",
    message: "Intervention rapide, merci !",
  },
  validation: {
    message: "Merci de valider la résolution proposée.",
    validator: "j.dupont",
    decision: "approuvé",
  },
  event: {
    label: "Nouvel élément ajouté au ticket",
    title: "Intervention sur site",
    type: "Intervention",
    start: "15/04/2026 09:00",
    end: "15/04/2026 12:00",
    description: "Remplacement du switch cœur.",
  },
  document: {
    file_name: "Contrat_maintenance.pdf",
    category: "Contrats",
    description: "Contrat 2026",
  },
  secret: {
    title: "Accès firewall",
    description: "Identifiants admin firewall site principal",
    expires_at: "30/04/2026",
    max_views: "3",
  },
};

function validationErrorOrNull(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return null;
  return res.status(400).json({
    error: "Validation error",
    errors: errors.array(),
  });
}

function isAllowedEmailImage(file) {
  const mime = String(file?.mimetype || "").toLowerCase();
  if (ALLOWED_EMAIL_IMAGE_TYPES.has(mime)) return true;
  if (!mime || mime === "application/octet-stream") {
    return ALLOWED_EMAIL_IMAGE_EXTS.has(path.extname(file?.originalname || "").toLowerCase());
  }
  return false;
}

function resolveEmailImageExt(file) {
  const ext = path.extname(file?.originalname || "").toLowerCase();
  if (ext === ".jpeg") return ".jpg";
  if (ALLOWED_EMAIL_IMAGE_EXTS.has(ext)) return ext;
  if (file?.mimetype === "image/png") return ".png";
  if (file?.mimetype === "image/webp") return ".webp";
  if (file?.mimetype === "image/gif") return ".gif";
  return ".jpg";
}

function publicEmailAssetUrl(req, relativePath) {
  const configured = String(process.env.PUBLIC_API_BASE_URL || "").replace(/\/+$/, "");
  if (configured) return `${configured}${relativePath}`;
  const host = req.get("x-forwarded-host") || req.get("host");
  const proto = req.get("x-forwarded-proto") || req.protocol || "http";
  if (host) return `${proto}://${host}${relativePath}`;
  const frontend = String(process.env.FRONTEND_BASE_URL || "").replace(/\/+$/, "");
  return frontend ? `${frontend}${relativePath}` : relativePath;
}

const emailAssetUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, EMAIL_ASSETS_UPLOAD_ROOT),
    filename: (_req, file, cb) => {
      const stamp = Date.now().toString(36);
      const rand = Math.random().toString(16).slice(2, 8);
      cb(null, `notif-${stamp}-${rand}${resolveEmailImageExt(file)}`);
    },
  }),
  limits: {
    fileSize: MAX_EMAIL_ASSET_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedEmailImage(file)) {
      return cb(new Error("Unsupported image type (png, jpg, webp, gif)"));
    }
    cb(null, true);
  },
});

router.use(verifyJWT);
router.get("/preferences", async (req, res) => {
  try {
    const payload = await getUserInAppPreferencesPayload(req.user.id);
    res.json(payload);
  } catch (err) {
    console.error("GET /notifications/preferences:", err);
    res.status(500).json({
      error: "Error retrieving preferences",
    });
  }
});
router.put("/preferences", [body("userPreferences").isObject()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const saved = await saveUserInAppPreferences(req.user.id, req.body.userPreferences);
    const payload = await getUserInAppPreferencesPayload(req.user.id);
    res.json({
      success: true,
      userPreferences: saved,
      ...payload,
    });
  } catch (err) {
    console.error("PUT /notifications/preferences:", err);
    res.status(500).json({
      error: "Error saving preferences",
    });
  }
});
router.get(
  "/",
  [
    query("limit").optional().isInt({
      min: 1,
      max: 100,
    }),
    query("offset").optional().isInt({
      min: 0,
    }),
    query("unreadOnly").optional().isBoolean(),
    query("archivedOnly").optional().isBoolean(),
    query("view").optional().isIn(["unread", "inbox", "archived"]),
    query("ticketId").optional().isUUID(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const view = req.query.view ? String(req.query.view) : null;
      const unreadOnly =
        req.query.unreadOnly === "true" ||
        req.query.unreadOnly === true ||
        req.query.unreadOnly === "1";
      const archivedOnly =
        req.query.archivedOnly === "true" ||
        req.query.archivedOnly === true ||
        req.query.archivedOnly === "1";
      const payload = await listUserNotifications(req.user.id, {
        limit: Number(req.query.limit) || 30,
        offset: Number(req.query.offset) || 0,
        view,
        unreadOnly,
        archivedOnly,
        ticketId: req.query.ticketId ? String(req.query.ticketId) : null,
      });
      res.json(payload);
    } catch (err) {
      console.error("GET /notifications:", err);
      res.status(500).json({
        error: "Error retrieving notifications",
      });
    }
  },
);
/** Réception active ? (administrateur, utilisateur) et façon d'annoncer les nouvelles. */
router.get("/state", async (req, res) => {
  try {
    res.json(await getNotificationCenterState(req.user.id));
  } catch (err) {
    console.error("GET /notifications/state:", err);
    res.status(500).json({ error: "Error retrieving notification state" });
  }
});

/**
 * Flux temps réel : un signal à chaque changement (nouvelle notification, lecture, archivage),
 * le navigateur relit alors sa liste. Sans flux (trop de connexions, proxy), il relève toutes
 * les 30 s.
 */
router.get("/stream", (req, res) => {
  const userId = String(req.user?.id || "");
  if (!addNotificationStreamClient(userId, res)) {
    return res.status(503).json({ error: "Too many realtime connections." });
  }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  // Nginx : pas de mise en tampon, sinon les signaux arrivent par paquets.
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`retry: 5000\ndata: ${JSON.stringify({ type: "connected" })}\n\n`);
  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      removeNotificationStreamClient(userId, res);
    }
  }, 25000);
  heartbeat.unref?.();
  req.on("close", () => {
    clearInterval(heartbeat);
    removeNotificationStreamClient(userId, res);
  });
});

/* —— Centre de notifications (Administration › Notifications) —— */
const requireNotificationAdmin = requirePermission("admin_panel.notifications");

router.get("/admin-settings", requireNotificationAdmin, async (_req, res) => {
  try {
    res.json({ settings: await loadInAppSettings({ fresh: true }) });
  } catch (err) {
    console.error("GET /notifications/admin-settings:", err);
    res.status(500).json({ error: "Error retrieving notification settings" });
  }
});

router.put(
  "/admin-settings",
  requireNotificationAdmin,
  [body("settings").isObject()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      res.json({ success: true, settings: await saveAdminInAppSettings(req.body.settings) });
    } catch (err) {
      console.error("PUT /notifications/admin-settings:", err);
      res.status(500).json({ error: "Error saving notification settings" });
    }
  },
);

router.get("/unread-count", async (req, res) => {
  try {
    const count = await getUnreadNotificationCount(req.user.id);
    res.json({
      count,
    });
  } catch (err) {
    console.error("GET /notifications/unread-count:", err);
    res.status(500).json({
      error: "Error during comptage notifications",
    });
  }
});
router.patch("/:id/read", [param("id").isUUID()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const updated = await markNotificationRead(req.user.id, req.params.id);
    if (!updated) {
      return res.status(404).json({
        error: "Notification not found",
      });
    }
    res.json(updated);
  } catch (err) {
    console.error("PATCH /notifications/:id/read:", err);
    res.status(500).json({
      error: "Error updating notification",
    });
  }
});
router.patch("/:id/archive", [param("id").isUUID()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const updated = await archiveNotification(req.user.id, req.params.id);
    if (!updated) {
      return res.status(404).json({
        error: "Notification not found",
      });
    }
    res.json(updated);
  } catch (err) {
    console.error("PATCH /notifications/:id/archive:", err);
    res.status(500).json({
      error: "Error archiving notification",
    });
  }
});
router.patch("/:id/unread", [param("id").isUUID()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const updated = await markNotificationUnread(req.user.id, req.params.id);
    if (!updated) return res.status(404).json({ error: "Notification not found" });
    res.json(updated);
  } catch (err) {
    console.error("PATCH /notifications/:id/unread:", err);
    res.status(500).json({ error: "Error updating notification" });
  }
});
router.patch("/:id/unarchive", [param("id").isUUID()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const updated = await unarchiveNotification(req.user.id, req.params.id);
    if (!updated) return res.status(404).json({ error: "Notification not found" });
    res.json(updated);
  } catch (err) {
    console.error("PATCH /notifications/:id/unarchive:", err);
    res.status(500).json({ error: "Error restoring notification" });
  }
});
router.post(
  "/test",
  [body("type").optional().isString(), body("locale").optional().isString()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const type = String(req.body?.type || "ticket_commented").trim();
      const locale = String(req.body?.locale || "fr").trim();
      const notification = await createTestUserNotification(req.user.id, type, locale);
      res.status(201).json({
        success: true,
        message: "Test notification created.",
        notification,
      });
    } catch (err) {
      console.error("POST /notifications/test:", err);
      res.status(500).json({
        error: "Unable to send test notification.",
      });
    }
  },
);
router.post("/read-all", [body("ticketId").optional().isUUID()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const count = await markAllNotificationsRead(req.user.id, {
      ticketId: req.body?.ticketId ? String(req.body.ticketId) : null,
    });
    res.json({
      success: true,
      count,
    });
  } catch (err) {
    console.error("POST /notifications/read-all:", err);
    res.status(500).json({
      error: "Error during marquage notifications",
    });
  }
});
router.post(
  "/archive-all",
  [body("ticketId").optional().isUUID(), body("readOnly").optional().isBoolean()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const count = await archiveAllNotifications(req.user.id, {
        ticketId: req.body?.ticketId ? String(req.body.ticketId) : null,
        readOnly: req.body?.readOnly === true,
      });
      res.json({
        success: true,
        count,
      });
    } catch (err) {
      console.error("POST /notifications/archive-all:", err);
      res.status(500).json({
        error: "Error archiving notifications",
      });
    }
  },
);

router.post("/email-assets", (req, res) => {
  emailAssetUpload.single("file")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        error: err.message || "File upload error",
      });
    }
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "No file uploaded",
        });
      }
      const relativePath = `/uploads/email-assets/${req.file.filename}`;
      res.status(201).json({
        success: true,
        path: relativePath,
        url: publicEmailAssetUrl(req, relativePath),
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
      });
    } catch (uploadErr) {
      console.error("POST /notifications/email-assets:", uploadErr);
      res.status(500).json({
        error: "Error uploading email asset",
      });
    }
  });
});

/* —— Apparence commune des e-mails (Administration › E-mails › Apparence) —— */
const requireEmailAdmin = requireNotificationAdmin;

/** Modèles par défaut, thèmes et variables : la page d'administration ne les duplique plus. */
router.get("/system-catalog", requireEmailAdmin, (_req, res) => {
  res.json(getSystemNotificationCatalogPayload());
});

router.get("/email-appearance", requireEmailAdmin, async (_req, res) => {
  try {
    const { stored, organizationName, locale } = await readEmailAppearanceSettings();
    res.json({
      settings: stored,
      defaults: { brandName: organizationName, footer: defaultEmailFooter(locale), locale },
    });
  } catch (err) {
    console.error("GET /notifications/email-appearance:", err);
    res.status(500).json({ error: "Impossible de charger l'apparence des e-mails." });
  }
});

router.put("/email-appearance", requireEmailAdmin, async (req, res) => {
  try {
    const settings = await saveEmailAppearance(req.body?.settings || req.body || {});
    res.json({ success: true, settings });
  } catch (err) {
    console.error("PUT /notifications/email-appearance:", err);
    res.status(500).json({ error: "Impossible d'enregistrer l'apparence des e-mails." });
  }
});

/**
 * Rendu HTML complet d'un e-mail, tel qu'il partira : modèle rendu avec les données
 * d'exemple, dans le gabarit commun. `appearance` (brouillon non enregistré) est optionnel.
 */
router.post(
  "/email-render-preview",
  requireEmailAdmin,
  [
    body("subject").optional().isString(),
    body("title").optional().isString(),
    body("htmlContent").optional().isString(),
    body("appearance").optional().isObject(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      let appearance = await getEmailAppearance();
      if (req.body?.appearance) {
        const current = await readEmailAppearanceSettings();
        appearance = resolveEmailAppearance({
          ...current,
          stored: normalizeEmailAppearance({ ...current.stored, ...req.body.appearance }),
        });
      }
      const context = EMAIL_PREVIEW_SAMPLE_CONTEXT;
      const subject = renderSystemTemplate(String(req.body?.subject || ""), context);
      const title = renderSystemTemplate(
        String(req.body?.title || req.body?.subject || ""),
        context,
      );
      const htmlContent = renderSystemTemplate(String(req.body?.htmlContent || ""), context);
      res.json({ subject, html: veritasTemplate({ title, content: htmlContent, appearance }) });
    } catch (err) {
      console.error("POST /notifications/email-render-preview:", err);
      res.status(500).json({ error: "Aperçu indisponible." });
    }
  },
);

router.post(
  "/email-preview-test",
  [
    body("to")
      .optional({
        checkFalsy: true,
      })
      .isEmail(),
    body("subject").optional().isString(),
    body("title").optional().isString(),
    body("htmlContent").isString(),
    body("sampleContext").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const to = String(req.body?.to || req.user?.email || "").trim();
      if (!to) {
        return res.status(400).json({
          error: "No destination email. Provide « to » or ensure your account has an email.",
        });
      }
      const useSample = req.body?.sampleContext !== false;
      const context = useSample ? EMAIL_PREVIEW_SAMPLE_CONTEXT : {};
      const subjectRaw = String(req.body?.subject || "").trim() || "Aperçu notification Veritas";
      const titleRaw = String(req.body?.title || "").trim() || subjectRaw;
      const htmlRaw = String(req.body?.htmlContent || "");
      const subject = `[Aperçu] ${renderSystemTemplate(subjectRaw, context)}`;
      const title = renderSystemTemplate(titleRaw, context);
      const htmlContent = renderSystemTemplate(htmlRaw, context);
      const info = await sendMail({
        to,
        subject,
        title,
        htmlContent,
      });
      res.json({
        success: true,
        to,
        from: info?.from || null,
        messageId: info?.messageId || null,
        skipped: Boolean(info?.skipped),
      });
    } catch (err) {
      console.error("POST /notifications/email-preview-test:", err);
      res.status(500).json({
        error: err.message || "Unable to send preview email",
      });
    }
  },
);

export default router;
