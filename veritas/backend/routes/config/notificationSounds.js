import express from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { body, param, validationResult } from "express-validator";
import verifyJWT from "../../middleware/auth.js";
import { requireAnyPermission } from "../../middleware/permissions.js";
import { requirePro } from "../../middleware/edition.js";
import { allowAssetEmbedding } from "../../middleware/securityHeaders.js";
import {
  ALERT_ANIMATIONS,
  ALLOWED_SOUND_TYPES,
  MAX_SOUND_BYTES,
  NOTIFICATION_SOUNDS_DIR,
  SOUND_USAGES,
  addSound,
  decodeUploadName,
  deleteSound,
  ensureNotificationSoundsDir,
  getSoundFile,
  isValidSoundChoice,
  publicSoundsConfig,
  readSoundsConfig,
  renameSound,
  saveSoundUsages,
  soundExtension,
} from "../../services/notifications/notificationSoundsService.js";

const router = express.Router();
ensureNotificationSoundsDir();

/** Gérer la bibliothèque : mêmes droits que les règles d'alerte de la supervision. */
// Custom notification sounds are Veritas Pro: Community plays the built-in sounds only.
const canManage = [
  requirePro,
  requireAnyPermission("admin_panel.supervision_alerts", "supervision.manage"),
];

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureNotificationSoundsDir();
      cb(null, NOTIFICATION_SOUNDS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = soundExtension(file.originalname) || ".bin";
      cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
    },
  }),
  limits: { fileSize: MAX_SOUND_BYTES },
  fileFilter: (_req, file, cb) => {
    if (soundExtension(file.originalname)) return cb(null, true);
    cb(new Error("Format non pris en charge. Utilisez MP3, WAV, OGG, M4A ou WebM."));
  },
});

function rejectInvalid(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ error: "Invalid request.", details: errors.array() });
  return true;
}

/**
 * Fichier audio, sans authentification : un élément <audio> n'envoie pas l'en-tête
 * Authorization, et un son de notification n'a rien de confidentiel (id aléatoire).
 */
router.get("/:id/file", [param("id").isUUID()], async (req, res) => {
  if (rejectInvalid(req, res)) return;
  allowAssetEmbedding(res);
  try {
    const sound = await getSoundFile(req.params.id);
    if (!sound || !fs.existsSync(sound.filePath)) {
      return res.status(404).json({ error: "Sound not found." });
    }
    const ext = path.extname(sound.storedName).toLowerCase();
    res.setHeader("Content-Type", ALLOWED_SOUND_TYPES[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=86400");
    fs.createReadStream(sound.filePath).pipe(res);
  } catch (err) {
    console.error("[GET /notification-sounds/:id/file]", err);
    res.status(500).json({ error: "Error loading sound." });
  }
});

router.use(verifyJWT);

/** Tout agent connecté : le centre de supervision doit savoir quel son jouer. */
router.get("/", async (_req, res) => {
  try {
    res.json(publicSoundsConfig(await readSoundsConfig()));
  } catch (err) {
    console.error("[GET /notification-sounds]", err);
    res.status(500).json({ error: "Error loading sounds." });
  }
});

router.post(
  "/",
  canManage,
  (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (!err) return next();
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? `Fichier trop lourd (max ${MAX_SOUND_BYTES / 1024 / 1024} Mo).`
          : err.message || "Fichier invalide.";
      res.status(400).json({ error: message });
    });
  },
  async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "Fichier requis." });
    try {
      const ext = soundExtension(req.file.originalname);
      const { sound, config } = await addSound({
        name: req.body?.name,
        fileName: decodeUploadName(req.file.originalname),
        storedName: req.file.filename,
        mimeType: ALLOWED_SOUND_TYPES[ext],
        size: req.file.size,
      });
      res.status(201).json({ soundId: sound.id, ...publicSoundsConfig(config) });
    } catch (err) {
      fs.unlink(path.join(NOTIFICATION_SOUNDS_DIR, req.file.filename), () => {});
      console.error("[POST /notification-sounds]", err);
      res.status(err.status || 500).json({ error: err.message || "Error saving sound." });
    }
  },
);

router.patch(
  "/:id",
  canManage,
  [param("id").isUUID(), body("name").isString().trim().isLength({ min: 1, max: 60 })],
  async (req, res) => {
    if (rejectInvalid(req, res)) return;
    try {
      const config = await renameSound(req.params.id, req.body.name);
      if (!config) return res.status(404).json({ error: "Sound not found." });
      res.json(publicSoundsConfig(config));
    } catch (err) {
      console.error("[PATCH /notification-sounds/:id]", err);
      res.status(500).json({ error: "Error renaming sound." });
    }
  },
);

router.delete("/:id", canManage, [param("id").isUUID()], async (req, res) => {
  if (rejectInvalid(req, res)) return;
  try {
    const config = await deleteSound(req.params.id);
    if (!config) return res.status(404).json({ error: "Sound not found." });
    res.json(publicSoundsConfig(config));
  } catch (err) {
    console.error("[DELETE /notification-sounds/:id]", err);
    res.status(500).json({ error: "Error deleting sound." });
  }
});

router.put(
  "/usages",
  canManage,
  [
    body("volume").optional().isInt({ min: 0, max: 100 }),
    body("animation").optional().isIn(ALERT_ANIMATIONS),
    // Avis « Alerte résolue » : chaque valeur est remise dans une forme sûre à l'écriture.
    body("resolvedNotice").optional().isObject(),
    body("usages").optional().isObject(),
    body("usages.*")
      .optional()
      .custom((value) => isValidSoundChoice(value)),
  ],
  async (req, res) => {
    if (rejectInvalid(req, res)) return;
    try {
      const usages = Object.fromEntries(
        Object.entries(req.body?.usages || {}).filter(([key]) => key in SOUND_USAGES),
      );
      const config = await saveSoundUsages({
        usages,
        volume: req.body?.volume,
        animation: req.body?.animation,
        resolvedNotice: req.body?.resolvedNotice,
      });
      res.json(publicSoundsConfig(config));
    } catch (err) {
      console.error("[PUT /notification-sounds/usages]", err);
      res.status(500).json({ error: "Error saving sound settings." });
    }
  },
);

export default router;
