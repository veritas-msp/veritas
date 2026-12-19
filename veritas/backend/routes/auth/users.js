import express from "express";
import { pool } from "../../database/db.js";
import bcrypt from "bcrypt";
import { createHash, randomBytes, randomUUID } from "crypto";
import { sendSystemNotification } from "../../services/notifications/systemNotificationService.js";
import { getPrimaryFrontendBaseUrl } from "../../utils/platform/envFile.js";
import { body, param, validationResult } from "express-validator";
import multer from "multer";
import path from "path";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { userHasAllPermissions } from "../../services/auth/permissionService.ts";
import { isAdminLevelProfile } from "../../config/permissionPresets.js";
import {
  assertCommunityClientPortalLimit,
  assertMspAgentLimit,
  seatJoinedByAccountChange,
  sendCommunityLimitError,
} from "../../utils/platform/communityLimits.js";
import {
  USER_AVATAR_SETTING_KEY,
  attachUserAvatar,
  buildAvatarPublicPath,
  ensureAvatarUploadDir,
  upsertUserAvatarSetting,
  validatePresetAvatarId,
} from "../../utils/auth/userAvatar.js";
import { findPortalUserByEmail } from "../../utils/portal/contactPortal.js";
import { releaseTechnicianTourEvents } from "../../services/planning/planningToursService.js";
import {
  attachProfilesToUser,
  ensureUserHasProfile,
  listUserProfileNames,
  listUserProfilesMap,
  normalizeProfileList,
  replaceUserProfiles,
  userHasAssignedProfile,
} from "../../utils/auth/userProfiles.js";
import {
  buildSessionPayload,
  isImpersonationPayload,
  setSessionCookie,
  signSessionToken,
} from "../../utils/auth/authSession.js";
const router = express.Router();
router.use(verifyJWT);
const DEFAULT_USER_PROFILE = "Agent";

/** Même empreinte que /auth/reset-password : le lien ne sert qu'une fois. */
function passwordFingerprint(passwordHash) {
  return createHash("sha256")
    .update(String(passwordHash || ""))
    .digest("hex")
    .slice(0, 16);
}

/**
 * E-mail « Invitation agent » : lien pour choisir son mot de passe (valable 72 h).
 * Un échec d'envoi n'annule pas la création du compte : il est signalé à l'admin.
 */
async function sendAgentInvite(req, { id, email, hash, usernameValue }) {
  const token = signSessionToken(
    { id, email, purpose: "password_reset", fp: passwordFingerprint(hash) },
    "72h",
  );
  const activateLink = `${getPrimaryFrontendBaseUrl(req)}/reset-password#token=${token}`;
  const result = { inviteSent: false };
  try {
    const sent = await sendSystemNotification("auth.agent_invite", {
      emails: [email],
      requireSend: true,
      context: {
        activateLink,
        user: { id, email, username: usernameValue || email },
        inviter: { username: req.user?.username || req.user?.email || "" },
      },
    });
    result.inviteSent = !sent?.skipped;
  } catch (err) {
    result.inviteError = err?.message || "Invitation non envoyée";
  }
  if (process.env.NODE_ENV !== "production") result.devInviteLink = activateLink;
  return result;
}
const OPTIONAL_BODY = {
  values: "falsy",
};
const ALLOWED_USER_ROLES = ["admin", "superviseur", "utilisateur"];
const MANAGE_USERS_PERMISSION = "admin_panel.users";
function canManageUsers(actor) {
  return userHasAllPermissions(actor, [MANAGE_USERS_PERMISSION]);
}

/** Admin-level access (role admin, profile Administrator / Super Admin) can only be granted by an admin-level actor. */
async function isAdminLevelActor(actor) {
  // Role and profile as stored now (the token may predate a demotion).
  let role = actor?.role || null;
  let profile = actor?.profile || null;
  if (actor?.id) {
    try {
      const { rows } = await pool.query("SELECT role, profile FROM v_b_users WHERE id = $1", [
        actor.id,
      ]);
      if (!rows[0]) return false;
      role = rows[0].role;
      profile = rows[0].profile;
    } catch {}
  }
  return String(role || "").toLowerCase() === "admin" || isAdminLevelProfile(profile);
}
/** Login looks accounts up by email (case-insensitive): two accounts must never share one. */
async function isEmailTaken(email, excludeUserId = null) {
  const { rows } = await pool.query(
    `SELECT 1 FROM v_b_users
      WHERE LOWER(TRIM(email)) = LOWER(TRIM($1)) AND ($2::uuid IS NULL OR id <> $2::uuid)
      LIMIT 1`,
    [email, excludeUserId],
  );
  return rows.length > 0;
}
/**
 * Who may modify account `targetId`: the user themself, or a collaborator holding
 * admin_panel.users. An administrator account (role admin or admin-level profile)
 * can only be modified by an administrator, so user managers cannot take it over.
 */
async function canModifyUser(actor, targetId) {
  if (actor?.id === targetId) return true;
  if (!(await canManageUsers(actor))) return false;
  const { rows } = await pool.query("SELECT role, profile FROM v_b_users WHERE id = $1", [
    targetId,
  ]);
  const target = rows[0];
  if (!target) return true; // the handler answers 404
  const targetIsAdmin =
    String(target.role || "").toLowerCase() === "admin" || isAdminLevelProfile(target.profile);
  return !targetIsAdmin || (await isAdminLevelActor(actor));
}
const TICKET_HELPDESK_DISPLAY_NAME_KEY = "ticket_helpdesk_display_name";
const TICKET_CHAT_UI_SETTINGS_KEY = "ticket_chat_ui_settings";
const APP_LOCALE_KEY = "app_locale";
const PLANNING_VISIBILITY_KEY = "planning_visibility";
const ALLOWED_APP_LOCALES = new Set(["en", "es", "fr", "de", "it"]);
const AGENTS_LIST_WHERE = `WHERE COALESCE(role, '') <> 'client'`;
const HELPDESK_DISPLAY_JOIN = `
  LEFT JOIN v_b_users_settings hs
    ON hs.user_id = u.id AND hs.setting_key = '${TICKET_HELPDESK_DISPLAY_NAME_KEY}'`;
const CHAT_UI_SETTINGS_JOIN = `
  LEFT JOIN v_b_users_settings cs
    ON cs.user_id = u.id AND cs.setting_key = '${TICKET_CHAT_UI_SETTINGS_KEY}'`;
const APP_LOCALE_JOIN = `
  LEFT JOIN v_b_users_settings ls
    ON ls.user_id = u.id AND ls.setting_key = '${APP_LOCALE_KEY}'`;
const PLANNING_VISIBILITY_JOIN = `
  LEFT JOIN v_b_users_settings pv
    ON pv.user_id = u.id AND pv.setting_key = '${PLANNING_VISIBILITY_KEY}'`;
const AVATAR_JOIN = `
  LEFT JOIN v_b_users_settings av
    ON av.user_id = u.id AND av.setting_key = '${USER_AVATAR_SETTING_KEY}'`;
const avatarStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const dir = ensureAvatarUploadDir(req.user.id);
      cb(null, dir);
    } catch (err) {
      cb(err);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || "")).toLowerCase();
    const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
    cb(null, `avatar-${Date.now()}${safeExt}`);
  },
});
const uploadAvatar = multer({
  storage: avatarStorage,
  limits: {
    fileSize: 2 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Image format not allowed (JPG, PNG or WebP)."));
    }
    cb(null, true);
  },
});
function parseJsonSettingString(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  return String(value).trim() || null;
}
function parseTicketChatUiSettings(value) {
  if (value == null)
    return {
      textSizePx: 16,
      messageSpacingPx: 10,
    };
  let raw = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return {
        textSizePx: 16,
        messageSpacingPx: 10,
      };
    }
  }
  if (!raw || typeof raw !== "object")
    return {
      textSizePx: 16,
      messageSpacingPx: 10,
    };
  const textSizePx = Number(raw.textSizePx);
  const messageSpacingPx = Number(raw.messageSpacingPx);
  return {
    textSizePx: Number.isFinite(textSizePx) ? Math.min(24, Math.max(12, textSizePx)) : 16,
    messageSpacingPx: Number.isFinite(messageSpacingPx)
      ? Math.min(24, Math.max(0, messageSpacingPx))
      : 10,
  };
}
function attachHelpdeskDisplayName(row) {
  if (!row) return row;
  return {
    ...row,
    ticket_helpdesk_display_name: parseJsonSettingString(row.ticket_helpdesk_display_name),
  };
}
function parseAppLocale(value) {
  const locale = parseJsonSettingString(value);
  if (!locale) return null;
  const normalized = locale.toLowerCase();
  return ALLOWED_APP_LOCALES.has(normalized) ? normalized : null;
}
function parsePlanningVisibility(value) {
  const visibility = parseJsonSettingString(value);
  if (!visibility) return "public";
  const normalized = visibility.toLowerCase();
  return normalized === "private" ? "private" : "public";
}
function attachUserProfileSettings(row) {
  if (!row) return row;
  const ticket_chat_ui_settings = parseTicketChatUiSettings(row.ticket_chat_ui_settings_raw);
  const base = attachHelpdeskDisplayName(row);
  delete base.ticket_chat_ui_settings_raw;
  delete base.app_locale_raw;
  delete base.planning_visibility_raw;
  return attachUserAvatar({
    ...base,
    ticket_chat_ui_settings,
    app_locale: parseAppLocale(row.app_locale_raw),
    planning_visibility: parsePlanningVisibility(row.planning_visibility_raw),
  });
}
router.get("/me", verifyJWT, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.email, u.role, u.profile, u.is_active,
              u.last_login_at, u.created_at,
              COALESCE(u.mfa_enabled, false) AS mfa_enabled,
              (COALESCE(u.mfa_enabled, false) = false
               AND u.mfa_secret IS NOT NULL AND TRIM(u.mfa_secret) <> '') AS mfa_pending_setup,
              p.label AS profile_label,
              p.monitoring_enabled,
              p.infrastructure_enabled,
              p.cybersecurite_enabled,
              p.planning_enabled,
              p.service_enabled,
              p.contrat_enabled,
              p.contact_enabled,
              p.prestataire_enabled,
              p.tickets_enabled,
              p.configurateur_enabled,
              p.dashboard_enabled,
              hs.setting_value AS ticket_helpdesk_display_name,
              cs.setting_value AS ticket_chat_ui_settings_raw,
              ls.setting_value AS app_locale_raw,
              pv.setting_value AS planning_visibility_raw,
              av.setting_value AS avatar_setting_raw
       FROM v_b_users u
       LEFT JOIN v_b_users_profiles p ON p.name = u.profile
       ${HELPDESK_DISPLAY_JOIN}
       ${CHAT_UI_SETTINGS_JOIN}
       ${APP_LOCALE_JOIN}
       ${PLANNING_VISIBILITY_JOIN}
       ${AVATAR_JOIN}
       WHERE u.id = $1`,
      [req.user.id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }
    const profiles = await listUserProfileNames(req.user.id);
    const user = attachUserProfileSettings(result.rows[0]);
    const assigned = profiles.length ? profiles : user.profile ? [String(user.profile)] : [];
    res.json({
      ...user,
      profiles: assigned,
    });
  } catch (err) {
    res.status(500).json({
      error: "Server error",
    });
  }
});

router.post(
  "/me/active-profile",
  verifyJWT,
  [
    body("profile").isString().trim().isLength({
      min: 2,
      max: 255,
    }),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        errors: errors.array(),
      });
    }
    const profileName = String(req.body.profile || "").trim();
    try {
      const allowed = await userHasAssignedProfile(req.user.id, profileName);
      if (!allowed) {
        return res.status(403).json({
          error: "This profile is not assigned to your account.",
        });
      }
      await pool.query(`UPDATE v_b_users SET profile = $1 WHERE id = $2`, [
        profileName,
        req.user.id,
      ]);
      await ensureUserHasProfile(req.user.id, profileName);
      const { rows } = await pool.query(
        `SELECT id, email, role, profile, client_id, username
       FROM v_b_users WHERE id = $1`,
        [req.user.id],
      );
      const user = rows[0];
      if (!user) {
        return res.status(404).json({
          error: "User not found",
        });
      }
      const token = signSessionToken(buildSessionPayload(user));
      setSessionCookie(req, res, token);
      const profiles = await listUserProfileNames(req.user.id);
      res.json({
        success: true,
        profile: user.profile,
        profiles: profiles.length ? profiles : user.profile ? [String(user.profile)] : [],
        user: {
          id: user.id,
          email: user.email,
          username: user.username || null,
          role: user.role,
          profile: user.profile,
        },
      });
    } catch (err) {
      console.error("POST /users/me/active-profile", err);
      res.status(err?.status || 500).json({
        error: err?.message || "Unable to switch profile",
      });
    }
  },
);
router.post("/me/avatar", verifyJWT, (req, res) => {
  uploadAvatar.single("avatar")(req, res, async (err) => {
    if (err) {
      return res.status(400).json({
        error: err.message || "Error during upload.",
      });
    }
    if (!req.file) {
      return res.status(400).json({
        error: "Avatar file required.",
      });
    }
    try {
      const avatar = {
        type: "upload",
        url: buildAvatarPublicPath(req.user.id, req.file.filename),
      };
      await upsertUserAvatarSetting(req.user.id, avatar);
      res.json({
        success: true,
        avatar,
      });
    } catch (uploadErr) {
      console.error("POST /users/me/avatar:", uploadErr);
      res.status(500).json({
        error: "Error saving avatar",
      });
    }
  });
});
router.post(
  "/me/avatar/preset",
  verifyJWT,
  [body("presetId").isString().trim().notEmpty()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error:
          errors
            .array()
            .map((e) => e.msg)
            .filter(Boolean)
            .join(" · ") || "Invalid data.",
        errors: errors.array(),
      });
    }
    const presetId = String(req.body.presetId || "").toLowerCase();
    if (!validatePresetAvatarId(presetId)) {
      return res.status(400).json({
        error: "Invalid preset avatar.",
      });
    }
    try {
      const avatar = {
        type: "preset",
        presetId,
      };
      await upsertUserAvatarSetting(req.user.id, avatar);
      res.json({
        success: true,
        avatar,
      });
    } catch (err) {
      console.error("POST /users/me/avatar/preset:", err);
      res.status(500).json({
        error: "Error saving avatar",
      });
    }
  },
);
router.delete("/me/avatar", verifyJWT, async (req, res) => {
  try {
    await upsertUserAvatarSetting(req.user.id, null);
    res.json({
      success: true,
    });
  } catch (err) {
    console.error("DELETE /users/me/avatar:", err);
    res.status(500).json({
      error: "Error deleting avatar",
    });
  }
});
router.get("/active", verifyJWT, async (req, res) => {
  try {
    const result = await pool.query(`SELECT u.id, u.username, u.email,
              hs.setting_value AS ticket_helpdesk_display_name,
              av.setting_value AS avatar_setting_raw
       FROM v_b_users u
       ${HELPDESK_DISPLAY_JOIN}
       ${AVATAR_JOIN}
       ${AGENTS_LIST_WHERE}
         AND u.is_active = true
       ORDER BY u.username NULLS LAST, u.email ASC`);
    res.json(result.rows.map((row) => attachUserAvatar(attachHelpdeskDisplayName(row))));
  } catch (err) {
    res.status(500).json({
      error: "Error retrieving active users",
    });
  }
});
router.get("/", verifyJWT, requirePermission("admin_panel.users"), async (req, res) => {
  try {
    const result =
      await pool.query(`SELECT u.id, u.username, u.email, u.role, u.profile, u.is_active,
              COALESCE(u.mfa_enabled, false) AS mfa_enabled,
              (COALESCE(u.mfa_enabled, false) = false
               AND u.mfa_secret IS NOT NULL AND TRIM(u.mfa_secret) <> '') AS mfa_pending_setup,
              u.last_login_at, u.created_at,
              hs.setting_value AS ticket_helpdesk_display_name,
              av.setting_value AS avatar_setting_raw
       FROM v_b_users u
       ${HELPDESK_DISPLAY_JOIN}
       ${AVATAR_JOIN}
       ${AGENTS_LIST_WHERE}
       ORDER BY u.created_at DESC`);
    const profilesMap = await listUserProfilesMap(result.rows.map((r) => r.id));
    res.json(
      result.rows.map((row) =>
        attachProfilesToUser(attachUserAvatar(attachHelpdeskDisplayName(row)), profilesMap),
      ),
    );
  } catch (err) {
    res.status(500).json({
      error: "Error retrieving users",
    });
  }
});
router.patch(
  "/:id",
  verifyJWT,
  [
    param("id").isUUID(),
    body("role").optional(OPTIONAL_BODY).isIn(ALLOWED_USER_ROLES),
    body("profile").optional(OPTIONAL_BODY).isString().trim().isLength({
      min: 2,
    }),
    body("profiles").optional().isArray(),
    body("profiles.*").optional().isString().trim().isLength({
      min: 2,
      max: 255,
    }),
    body("is_active").optional().isBoolean(),
    body("username").optional(OPTIONAL_BODY).isString().trim().isLength({
      min: 2,
      max: 50,
    }),
    body("email").optional(OPTIONAL_BODY).isEmail(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { id } = req.params;
    const { role, profile, profiles, is_active, username, email } = req.body;
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Not allowed to modify this user.",
      });
    }
    // Role, profiles and activation are access rights: only user managers change them,
    // never the user on their own account.
    const changesAccess = [role, profile, profiles, is_active].some(
      (v) => v !== undefined && v !== null && v !== "",
    );
    if (changesAccess && !(await canManageUsers(req.user))) {
      return res.status(403).json({
        error: "Not allowed to change roles, profiles or activation.",
        code: "PERMISSION_DENIED",
      });
    }
    // A user manager does not raise their own access: someone else (an administrator) does.
    if (
      changesAccess &&
      String(req.user?.id) === String(id) &&
      !(await isAdminLevelActor(req.user))
    ) {
      return res.status(403).json({
        error: "You cannot change your own role, profiles or activation.",
        code: "PERMISSION_DENIED",
      });
    }
    const profileList = Array.isArray(profiles) ? normalizeProfileList(profiles, profile) : null;
    const grantsAdminLevel =
      String(role || "").toLowerCase() === "admin" ||
      isAdminLevelProfile(profile) ||
      (profileList || []).some((name) => isAdminLevelProfile(name));
    if (grantsAdminLevel && !(await isAdminLevelActor(req.user))) {
      return res.status(403).json({
        error: "Only an administrator can grant administrator access.",
      });
    }
    try {
      // Seat limits: reactivating an account or changing its role can move it into the user count
      // or the client portal count: check the one it joins.
      const target = await pool.query(`SELECT id, role, is_active FROM v_b_users WHERE id = $1`, [
        id,
      ]);
      const row = target.rows[0];
      if (row) {
        const hasRoleChange = role !== undefined && role !== null && String(role).trim() !== "";
        const joinedSeat = seatJoinedByAccountChange({
          role: row.role,
          isActive: row.is_active,
          nextRole: hasRoleChange ? role : row.role,
          nextIsActive:
            is_active === undefined || is_active === null
              ? Boolean(row.is_active)
              : is_active === true || is_active === "true",
        });
        if (joinedSeat === "client") await assertCommunityClientPortalLimit(1);
        else if (joinedSeat === "agent") await assertMspAgentLimit(1);
      }
      if (role !== undefined && role !== null && String(role).trim() !== "") {
        await pool.query("UPDATE v_b_users SET role = $1 WHERE id = $2", [role, id]);
      }
      if (profileList) {
        if (!(await canManageUsers(req.user))) {
          return res.status(403).json({
            error: "Not allowed to modify assigned profiles.",
          });
        }
        await replaceUserProfiles(id, profileList, profile);
      } else if (profile !== undefined && profile !== null && String(profile).trim() !== "") {
        await pool.query("UPDATE v_b_users SET profile = $1 WHERE id = $2", [profile, id]);
        await ensureUserHasProfile(id, profile);
      }
      if (is_active !== undefined) {
        await pool.query("UPDATE v_b_users SET is_active = $1 WHERE id = $2", [is_active, id]);
      }
      if (username !== undefined && username !== null && String(username).trim() !== "") {
        await pool.query("UPDATE v_b_users SET username = $1 WHERE id = $2", [username, id]);
      }
      if (email !== undefined && email !== null && String(email).trim() !== "") {
        await pool.query("UPDATE v_b_users SET email = $1 WHERE id = $2", [email, id]);
      }
      res.json({
        success: true,
      });
    } catch (err) {
      if (err?.code?.startsWith("COMMUNITY_") || err?.code === "PRO_AGENT_LIMIT") {
        return sendCommunityLimitError(res, err);
      }
      if (err?.status === 400) {
        return res.status(400).json({
          error: err.message,
        });
      }
      console.error("PATCH /users/:id", err);
      res.status(500).json({
        error: "Error during update",
      });
    }
  },
);
router.patch(
  "/:id/password",
  verifyJWT,
  [
    param("id").isUUID(),
    body("newPassword").isString().isLength({
      min: 6,
    }),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { id } = req.params;
    const { newPassword } = req.body;
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Not allowed to change this password.",
      });
    }
    try {
      const hash = await bcrypt.hash(newPassword, 12);
      await pool.query("UPDATE v_b_users SET password_hash = $1 WHERE id = $2", [hash, id]);
      // The change ends every session opened before it; keep the one that made it.
      if (String(id) === String(req.user.id) && !isImpersonationPayload(req.user)) {
        setSessionCookie(req, res, signSessionToken(buildSessionPayload(req.user)));
      }
      res.json({
        success: true,
      });
    } catch (err) {
      res.status(500).json({
        error: "Error changing password",
      });
    }
  },
);
router.post(
  "/",
  verifyJWT,
  requirePermission("admin_panel.users"),
  [
    body("email").isEmail(),
    body("profile").optional(OPTIONAL_BODY).isString().isLength({
      min: 2,
    }),
    body("profiles").optional().isArray(),
    body("profiles.*").optional().isString().trim().isLength({
      min: 2,
      max: 255,
    }),
    // Avec « Envoyer une invitation », le mot de passe est facultatif : l'agent le choisit
    // lui-même depuis le lien reçu par e-mail.
    body("password")
      .if((_value, { req }) => req.body?.sendInvite !== true)
      .isString()
      .isLength({
        min: 6,
      }),
    body("password").optional(OPTIONAL_BODY).isString().isLength({
      min: 6,
    }),
    body("sendInvite").optional().isBoolean(),
    body("username").optional(OPTIONAL_BODY).isString().trim().isLength({
      min: 2,
      max: 50,
    }),
    body("is_active").optional().isBoolean(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { email, username, is_active, profile, profiles } = req.body;
    const sendInvite = req.body?.sendInvite === true;
    const password = req.body?.password || randomBytes(24).toString("base64url");
    let profileList = normalizeProfileList(
      Array.isArray(profiles) && profiles.length ? profiles : null,
      profile && String(profile).trim() ? String(profile).trim() : DEFAULT_USER_PROFILE,
    );
    if (!profileList.length) {
      profileList = [DEFAULT_USER_PROFILE];
    }
    const activeProfile =
      profile && String(profile).trim() && profileList.includes(String(profile).trim())
        ? String(profile).trim()
        : profileList[0];
    if (
      (profileList.some((name) => isAdminLevelProfile(name)) ||
        isAdminLevelProfile(activeProfile)) &&
      !(await isAdminLevelActor(req.user))
    ) {
      return res.status(403).json({
        error: "Only an administrator can grant administrator access.",
      });
    }
    try {
      if (await isEmailTaken(email)) {
        return res.status(409).json({
          error: "This email is already used by another account.",
          code: "EMAIL_IN_USE",
        });
      }
      const willBeActive = is_active === undefined ? true : is_active;
      if (willBeActive) {
        await assertMspAgentLimit(1);
      }
      const hash = await bcrypt.hash(password, 12);
      const usernameValue =
        username !== undefined && username !== null && String(username).trim() !== ""
          ? String(username).trim()
          : null;
      const userId = randomUUID();
      const result = await pool.query(
        `INSERT INTO v_b_users (id, email, username, profile, password_hash, is_active, role)
         VALUES ($1, $2, $3, $4, $5, $6, 'utilisateur') RETURNING id`,
        [
          userId,
          email,
          usernameValue,
          activeProfile,
          hash,
          is_active === undefined ? true : is_active,
        ],
      );
      try {
        await replaceUserProfiles(result.rows[0].id, profileList, activeProfile);
      } catch (assignErr) {
        console.warn("POST /users assign profiles:", assignErr?.message || assignErr);
        await ensureUserHasProfile(result.rows[0].id, activeProfile);
      }
      const payload = {
        id: result.rows[0].id,
      };
      if (sendInvite) {
        Object.assign(
          payload,
          await sendAgentInvite(req, { id: userId, email, hash, usernameValue }),
        );
      }
      res.status(201).json(payload);
    } catch (err) {
      if (err?.code?.startsWith("COMMUNITY_") || err?.code === "PRO_AGENT_LIMIT") {
        return sendCommunityLimitError(res, err);
      }
      if (err?.status === 400) {
        return res.status(400).json({
          error: err.message,
        });
      }
      res.status(500).json({
        error: "Error creating user",
      });
    }
  },
);
router.delete("/:id", verifyJWT, requirePermission("admin_panel.users"), async (req, res) => {
  const { id } = req.params;
  try {
    const target = await pool.query(`SELECT id, role FROM v_b_users WHERE id = $1`, [id]);
    if (target.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Only an administrator can delete an administrator account.",
      });
    }
    if (target.rows[0].role === "admin") {
      const admins = await pool.query(
        `SELECT COUNT(*)::int AS total FROM v_b_users WHERE role = 'admin'`,
      );
      if ((admins.rows[0]?.total || 0) <= 1) {
        return res.status(409).json({
          error: "Cannot delete the last administrator. At least one admin account must remain.",
        });
      }
    }
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      // Their rounds go with them: the interventions those rounds planned are dealt with first.
      await releaseTechnicianTourEvents(db, id);
      await db.query("DELETE FROM v_b_users WHERE id = $1", [id]);
      await db.query("COMMIT");
    } catch (err) {
      await db.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      db.release();
    }
    res.json({
      success: true,
    });
  } catch (err) {
    console.error("DELETE /users/:id", err);
    res.status(500).json({
      error: "Error during deletion",
    });
  }
});
router.get("/:id", verifyJWT, requirePermission("admin_panel.users"), async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, username, email, role, profile, is_active,
              COALESCE(mfa_enabled, false) AS mfa_enabled,
              (COALESCE(mfa_enabled, false) = false
               AND mfa_secret IS NOT NULL AND TRIM(mfa_secret) <> '') AS mfa_pending_setup,
              last_login_at, created_at
       FROM v_b_users WHERE id = $1`,
      [id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "User not found",
      });
    }
    const profiles = await listUserProfileNames(id);
    const user = result.rows[0];
    res.json({
      ...user,
      profiles: profiles.length ? profiles : user.profile ? [String(user.profile)] : [],
    });
  } catch (err) {
    res.status(500).json({
      error: "Error retrieving user",
    });
  }
});
router.patch(
  "/:id/username",
  verifyJWT,
  [
    param("id").isUUID(),
    body("username").isString().trim().isLength({
      min: 2,
      max: 50,
    }),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { id } = req.params;
    const { username } = req.body;
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Not allowed to modify this username.",
      });
    }
    try {
      await pool.query("UPDATE v_b_users SET username = $1 WHERE id = $2", [username, id]);
      res.json({
        success: true,
      });
    } catch (err) {
      res.status(500).json({
        error: "Error updating username",
      });
    }
  },
);
router.delete(
  "/:id/mfa",
  verifyJWT,
  requirePermission("admin_panel.users"),
  [param("id").isUUID()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { id } = req.params;
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Only an administrator can reset an administrator's MFA.",
      });
    }
    try {
      const existing = await pool.query(
        `SELECT id, COALESCE(mfa_enabled, false) AS mfa_enabled,
              (mfa_secret IS NOT NULL AND TRIM(mfa_secret) <> '') AS has_secret
       FROM v_b_users WHERE id = $1`,
        [id],
      );
      if (existing.rows.length === 0) {
        return res.status(404).json({
          error: "User not found",
        });
      }
      const user = existing.rows[0];
      if (!user.mfa_enabled && !user.has_secret) {
        return res.status(400).json({
          error: "MFA is not configured for this user.",
        });
      }
      await pool.query(
        `UPDATE v_b_users SET mfa_enabled = false, mfa_secret = NULL WHERE id = $1`,
        [id],
      );
      res.json({
        success: true,
        mfa_enabled: false,
        mfa_pending_setup: false,
      });
    } catch (err) {
      console.error("DELETE /users/:id/mfa", err);
      res.status(500).json({
        error: "Error resetting MFA",
      });
    }
  },
);
router.patch(
  "/:id/email",
  verifyJWT,
  [param("id").isUUID(), body("email").isEmail()],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty())
      return res.status(400).json({
        errors: errors.array(),
      });
    const { id } = req.params;
    const { email } = req.body;
    if (!(await canModifyUser(req.user, id))) {
      return res.status(403).json({
        error: "Not allowed to modify this email.",
      });
    }
    try {
      const target = await pool.query(`SELECT id, role, contact_id FROM v_b_users WHERE id = $1`, [
        id,
      ]);
      if (target.rows.length === 0) {
        return res.status(404).json({
          error: "User not found.",
        });
      }
      const row = target.rows[0];
      if (await isEmailTaken(email, id)) {
        return res.status(409).json({
          error: "This email is already used by another account.",
          code: "EMAIL_IN_USE",
        });
      }
      if (String(row.role || "").toLowerCase() === "client") {
        const emailTaken = await findPortalUserByEmail(email, row.contact_id);
        if (emailTaken) {
          return res.status(409).json({
            error: "This email is already used by another account.",
          });
        }
      }
      await pool.query("UPDATE v_b_users SET email = $1 WHERE id = $2", [email, id]);
      if (row.contact_id) {
        await pool.query("UPDATE v_b_contacts SET email = $1 WHERE id = $2", [
          email,
          row.contact_id,
        ]);
      }
      res.json({
        success: true,
      });
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({
          error: "This email is already in use.",
        });
      }
      res.status(500).json({
        error: "Error updating email",
      });
    }
  },
);
export default router;
