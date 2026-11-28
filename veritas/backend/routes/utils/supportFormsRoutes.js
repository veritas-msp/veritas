import express from "express";
import { body, param, query, validationResult } from "express-validator";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { userHasAnyPermission } from "../../services/permissionService.js";
import {
  getUserTeamIds,
  hasAssignmentTargets,
  hasPortalAudienceTargets,
  loadAssignmentsByFormIds,
  loadPortalAudienceByFormIds,
  mapFormAssignments,
  mapFormPortalAudience,
  syncFormAssignments,
  syncFormPortalAudience,
  userCanAccessForm,
} from "../../services/supportFormAssignments.js";
import {
  normalizeTicketTargetsConfig,
  parseTicketTargetsFromRow,
} from "../../services/salesFormTicketTargets.js";
import { normalizeVisibilityRules } from "../../services/salesFormConditions.js";
const router = express.Router();
router.use(verifyJWT);
const MANAGE_SUPPORT_FORMS_PERMISSION = "admin_panel.tickets";
const requireSupportFormsAdmin = requirePermission(MANAGE_SUPPORT_FORMS_PERMISSION);
const SUPPORT_KINDS = new Set(["incident", "demande", "probleme", "changement"]);
const FIELD_TYPES = new Set([
  "section",
  "text",
  "textarea",
  "select",
  "radio",
  "multiselect",
  "checkbox",
  "user",
  "contact",
  "client",
  "equipment",
  "site",
  "number",
  "currency",
  "email",
  "phone",
  "url",
  "date",
  "time",
  "datetime",
  "rating",
  "file",
]);
const VISIBILITY_VALUES = new Set(["public", "assigned"]);
function validationErrorOrNull(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      error: errors.array()[0]?.msg || "Invalid data",
      details: errors.array(),
    });
    return true;
  }
  return false;
}
async function canManageSupportForms(req) {
  return userHasAnyPermission(req.user, [MANAGE_SUPPORT_FORMS_PERMISSION]);
}
async function getUserProfileName(userId) {
  if (!userId) return null;
  const result = await pool.query(`SELECT profile FROM v_b_users WHERE id = $1`, [userId]);
  return result.rows[0]?.profile || null;
}
function slugifyCategory(kind, formKey) {
  const safeKey = String(formKey || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${kind}-${safeKey}`;
}
function normalizeVisibility(value) {
  const v = String(value || "public");
  return VISIBILITY_VALUES.has(v) ? v : "public";
}
function extractAssignmentsFromBody(body = {}, fallback = {}) {
  return {
    profileNames: body.profileNames !== undefined ? body.profileNames : fallback.profileNames || [],
    userIds: body.userIds !== undefined ? body.userIds : fallback.userIds || [],
    teamIds: body.teamIds !== undefined ? body.teamIds : fallback.teamIds || [],
  };
}
function extractPortalAudienceFromBody(body = {}, fallback = {}) {
  return {
    portalClientIds:
      body.portalClientIds !== undefined ? body.portalClientIds : fallback.portalClientIds || [],
    portalContactIds:
      body.portalContactIds !== undefined ? body.portalContactIds : fallback.portalContactIds || [],
  };
}
function normalizeBoolean(value, defaultValue = false) {
  if (value === undefined || value === null) return defaultValue;
  return value === true || value === "true" || value === 1 || value === "1";
}
function slugifyPublicSlug(value, fallbackKey = "") {
  const raw = String(value || fallbackKey || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return raw.slice(0, 100) || `form-${Date.now().toString(36)}`;
}
function mapFormRow(
  row,
  fields = [],
  assignments = null,
  usageCount = null,
  portalAudience = null,
) {
  if (!row) return null;
  const mapped = {
    id: row.id,
    kind: row.kind,
    key: row.form_key,
    label: row.label,
    icon: row.icon,
    categorySlug: row.category_slug,
    description: row.description || "",
    displayOrder: Number(row.display_order || 0),
    enabled: row.enabled !== false,
    visibility: normalizeVisibility(row.visibility),
    visibleToAgents: row.visible_to_agents !== false,
    visibleToPortal: row.visible_to_portal === true,
    portalVisibleToAll: row.portal_visible_to_all === true,
    ticketTargets: parseTicketTargetsFromRow(row),
    publicEnabled: row.public_enabled === true,
    publicSlug: row.public_slug || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fields: fields.map(mapFieldRow).filter(Boolean),
  };
  if (usageCount != null) {
    mapped.usageCount = Number(usageCount) || 0;
  }
  if (assignments) {
    Object.assign(mapped, mapFormAssignments(assignments));
  }
  if (portalAudience) {
    Object.assign(mapped, mapFormPortalAudience(portalAudience));
  }
  return mapped;
}
function mapFieldRow(row) {
  if (!row) return null;
  let options = row.options;
  if (typeof options === "string") {
    try {
      options = JSON.parse(options);
    } catch {
      options = [];
    }
  }
  let visibilityRules = row.visibility_rules;
  if (typeof visibilityRules === "string") {
    try {
      visibilityRules = JSON.parse(visibilityRules);
    } catch {
      visibilityRules = {};
    }
  }
  return {
    id: row.id,
    formId: row.form_id,
    fieldKey: row.field_key,
    label: row.label,
    fieldType: row.field_type,
    required: row.required === true,
    placeholder: row.placeholder || "",
    options: Array.isArray(options) ? options : [],
    visibilityRules: normalizeVisibilityRules(visibilityRules),
    displayOrder: Number(row.display_order || 0),
    enabled: row.enabled !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
async function loadUsageCountsByFormIds(formIds = []) {
  if (!formIds.length) return {};
  try {
    const result = await pool.query(
      `SELECT support_form_data->>'formId' AS form_id,
            COUNT(*)::int AS usage_count
       FROM v_b_tickets
      WHERE support_form_data->>'formId' = ANY($1::text[])
      GROUP BY support_form_data->>'formId'`,
      [formIds],
    );
    const counts = {};
    (result.rows || []).forEach((row) => {
      if (row.form_id) counts[String(row.form_id)] = Number(row.usage_count) || 0;
    });
    return counts;
  } catch (err) {
    console.warn("Failed to load support form usage counts:", err.message);
    return {};
  }
}
async function loadFormsWithFields({
  kind,
  includeDisabled = false,
  userId = null,
  userProfileName = null,
  userTeamIds = [],
  skipVisibilityFilter = false,
  includeAssignments = false,
  includeUsageCounts = false,
} = {}) {
  const values = [];
  const where = [];
  let joinSql = "";
  if (kind) {
    values.push(kind);
    where.push(`d.kind = $${values.length}`);
  }
  if (!includeDisabled) {
    where.push("d.enabled = TRUE");
  }
  if (!skipVisibilityFilter) {
    where.push("COALESCE(d.visible_to_agents, TRUE) = TRUE");
  }
  if (!skipVisibilityFilter && userId) {
    values.push(userId, userProfileName);
    const userIdx = values.length - 1;
    const profileIdx = values.length;
    joinSql = `
      LEFT JOIN v_b_support_form_profiles fp ON fp.form_id = d.id
      LEFT JOIN v_b_support_form_users fu ON fu.form_id = d.id
      LEFT JOIN v_b_support_form_teams ft ON ft.form_id = d.id
      LEFT JOIN v_b_team_members tm ON tm.team_id = ft.team_id AND tm.user_id = $${userIdx}`;
    where.push(`(
      d.visibility = 'public'
      OR (
        d.visibility = 'assigned'
        AND (
          fp.profile_name = $${profileIdx}
          OR fu.user_id = $${userIdx}
          OR tm.user_id IS NOT NULL
        )
      )
    )`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const distinctSql = !skipVisibilityFilter && userId ? "DISTINCT" : "";
  const formsResult = await pool.query(
    `SELECT ${distinctSql} d.*
     FROM v_b_support_form_definitions d
     ${joinSql}
     ${whereSql}
     ORDER BY d.kind ASC, d.display_order ASC, d.label ASC`,
    values,
  );
  const forms = formsResult.rows || [];
  if (forms.length === 0) return [];
  const formIds = forms.map((row) => row.id);
  const fieldsResult = await pool.query(
    `SELECT f.*
     FROM v_b_support_form_fields f
     WHERE f.form_id = ANY($1::text[])
       ${includeDisabled ? "" : "AND f.enabled = TRUE"}
     ORDER BY f.display_order ASC, f.id ASC`,
    [formIds],
  );
  const fieldsByForm = new Map();
  (fieldsResult.rows || []).forEach((field) => {
    const list = fieldsByForm.get(field.form_id) || [];
    list.push(field);
    fieldsByForm.set(field.form_id, list);
  });
  let assignmentMap = {};
  let portalAudienceMap = {};
  if (includeAssignments) {
    [assignmentMap, portalAudienceMap] = await Promise.all([
      loadAssignmentsByFormIds(formIds),
      loadPortalAudienceByFormIds(formIds),
    ]);
  }
  const usageMap = includeUsageCounts ? await loadUsageCountsByFormIds(formIds) : null;
  return forms.map((form) =>
    mapFormRow(
      form,
      fieldsByForm.get(form.id) || [],
      includeAssignments ? assignmentMap[String(form.id)] : null,
      includeUsageCounts ? usageMap[String(form.id)] || 0 : null,
      includeAssignments ? portalAudienceMap[String(form.id)] : null,
    ),
  );
}
async function loadFormById(
  formId,
  { includeDisabledFields = true, includeAssignments = false } = {},
) {
  const formResult = await pool.query(`SELECT * FROM v_b_support_form_definitions WHERE id = $1`, [
    formId,
  ]);
  if (!formResult.rows.length) return null;
  const fieldsResult = await pool.query(
    `SELECT *
     FROM v_b_support_form_fields
     WHERE form_id = $1
       ${includeDisabledFields ? "" : "AND enabled = TRUE"}
     ORDER BY display_order ASC, id ASC`,
    [formId],
  );
  let assignments = null;
  let portalAudience = null;
  if (includeAssignments) {
    const [assignmentMap, portalAudienceMap] = await Promise.all([
      loadAssignmentsByFormIds([formId]),
      loadPortalAudienceByFormIds([formId]),
    ]);
    assignments = assignmentMap[String(formId)] || null;
    portalAudience = portalAudienceMap[String(formId)] || null;
  }
  return mapFormRow(formResult.rows[0], fieldsResult.rows || [], assignments, null, portalAudience);
}
async function assertUserCanAccessForm(req, res, formRow) {
  if (!formRow) {
    res.status(404).json({
      error: "Form not found",
    });
    return false;
  }
  if (
    (await canManageSupportForms(req)) &&
    (req.query?.includeDisabled === "true" || req.query?.includeDisabled === true)
  ) {
    return true;
  }
  if (formRow.visible_to_agents === false) {
    res.status(403).json({
      error: "Access denied to this form",
    });
    return false;
  }
  const visibility = normalizeVisibility(formRow.visibility);
  if (visibility === "public") return true;
  const userId = req.user?.id;
  const userProfileName = await getUserProfileName(userId);
  const userTeamIds = await getUserTeamIds(userId);
  const assignmentMap = await loadAssignmentsByFormIds([formRow.id]);
  const assignments = assignmentMap[String(formRow.id)];
  if (
    userCanAccessForm(
      {
        visibility,
        visibleToAgents: formRow.visible_to_agents !== false,
      },
      assignments,
      userId,
      userProfileName,
      userTeamIds,
    )
  )
    return true;
  res.status(403).json({
    error: "Access denied to this form",
  });
  return false;
}
router.get(
  "/",
  verifyJWT,
  [
    query("kind").optional().isIn(["incident", "demande", "probleme", "changement"]),
    query("includeDisabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const kind = req.query?.kind ? String(req.query.kind) : "";
      const includeDisabled =
        req.query?.includeDisabled === "true" || req.query?.includeDisabled === true;
      const isAdmin = await canManageSupportForms(req);
      const userId = req.user?.id;
      const userProfileName = await getUserProfileName(userId);
      const userTeamIds = await getUserTeamIds(userId);
      const rows = await loadFormsWithFields({
        kind: kind || undefined,
        includeDisabled: includeDisabled && isAdmin,
        userId: includeDisabled && isAdmin ? null : userId,
        userProfileName,
        userTeamIds,
        skipVisibilityFilter: includeDisabled && isAdmin,
        includeAssignments: includeDisabled && isAdmin,
        includeUsageCounts: includeDisabled && isAdmin,
      });
      return res.json(rows);
    } catch (err) {
      console.error("Failed to load support forms:", err);
      return res.status(500).json({
        error: "Error during loading support forms",
      });
    }
  },
);
router.get("/:formId", verifyJWT, [param("formId").isString().notEmpty()], async (req, res) => {
  const validationResponse = validationErrorOrNull(req, res);
  if (validationResponse) return;
  try {
    const formId = String(req.params.formId);
    const raw = await pool.query(`SELECT * FROM v_b_support_form_definitions WHERE id = $1`, [
      formId,
    ]);
    if (!(await assertUserCanAccessForm(req, res, raw.rows[0]))) return;
    const canManage = await canManageSupportForms(req);
    const form = await loadFormById(formId, {
      includeDisabledFields: canManage,
      includeAssignments: canManage,
    });
    return res.json(form);
  } catch (err) {
    console.error("Failed to load support form:", err);
    return res.status(500).json({
      error: "Error during loading form",
    });
  }
});
router.post(
  "/",
  requireSupportFormsAdmin,
  [
    body("kind").isIn(["incident", "demande", "probleme", "changement"]),
    body("key").isString().notEmpty(),
    body("label").isString().notEmpty(),
    body("icon").optional({ nullable: true }).isString(),
    body("categorySlug").optional({ nullable: true }).isString(),
    body("description").optional({ nullable: true }).isString(),
    body("displayOrder").optional({ nullable: true }).isInt(),
    body("enabled").optional({ nullable: true }).isBoolean(),
    body("visibility").optional({ nullable: true }).isIn(["public", "assigned"]),
    body("visibleToAgents").optional({ nullable: true }).isBoolean(),
    body("visibleToPortal").optional({ nullable: true }).isBoolean(),
    body("portalVisibleToAll").optional({ nullable: true }).isBoolean(),
    body("portalClientIds").optional({ nullable: true }).isArray(),
    body("portalContactIds").optional({ nullable: true }).isArray(),
    body("publicEnabled").optional({ nullable: true }).isBoolean(),
    body("publicSlug").optional({ nullable: true }).isString(),
    body("profileNames").optional({ nullable: true }).isArray(),
    body("userIds").optional({ nullable: true }).isArray(),
    body("teamIds").optional({ nullable: true }).isArray(),
    body("ticketTargets").optional({ nullable: true }).isObject(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const kind = String(req.body.kind);
      const formKey = String(req.body.key || "").trim();
      const label = String(req.body.label || "").trim();
      const icon = String(req.body.icon || "mdi:file-document-outline").trim();
      const categorySlug = String(req.body.categorySlug || slugifyCategory(kind, formKey)).trim();
      const description = String(req.body.description || "").trim();
      const displayOrder = Number.isFinite(Number(req.body.displayOrder))
        ? Number(req.body.displayOrder)
        : 0;
      const enabled = req.body.enabled !== false;
      const visibility = normalizeVisibility(req.body.visibility);
      const visibleToAgents = normalizeBoolean(req.body.visibleToAgents, true);
      const visibleToPortal = normalizeBoolean(req.body.visibleToPortal, false);
      const portalVisibleToAll =
        visibleToPortal && normalizeBoolean(req.body.portalVisibleToAll, false);
      const publicEnabled = req.body.publicEnabled === true;
      const publicSlug = publicEnabled ? slugifyPublicSlug(req.body.publicSlug, formKey) : null;
      const ticketTargets = normalizeTicketTargetsConfig(req.body.ticketTargets);
      const assignments = extractAssignmentsFromBody(req.body);
      const portalAudience = extractPortalAudienceFromBody(req.body);
      if (!visibleToAgents && !visibleToPortal) {
        return res.status(400).json({
          error: "Select at least one audience: agents or client portal",
        });
      }
      if (visibleToAgents && visibility === "assigned" && !hasAssignmentTargets(assignments)) {
        return res.status(400).json({
          error: "Select at least one profile, user or team",
        });
      }
      if (visibleToPortal && !portalVisibleToAll && !hasPortalAudienceTargets(portalAudience)) {
        return res.status(400).json({
          error: "Select at least one company or contact for the portal audience",
        });
      }
      const id = `support-form-${kind}-${formKey}-${Date.now().toString(36)}`;
      await pool.query(
        `INSERT INTO v_b_support_form_definitions
          (id, kind, form_key, label, icon, category_slug, description, display_order, enabled, visibility,
           visible_to_agents, visible_to_portal, portal_visible_to_all,
           ticket_targets, public_enabled, public_slug, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, NOW(), NOW())
         RETURNING *`,
        [
          id,
          kind,
          formKey,
          label,
          icon,
          categorySlug,
          description,
          displayOrder,
          enabled,
          visibility,
          visibleToAgents,
          visibleToPortal,
          portalVisibleToAll,
          JSON.stringify(ticketTargets),
          publicEnabled,
          publicSlug,
        ],
      );
      if (visibleToAgents && visibility === "assigned") {
        await syncFormAssignments(id, assignments);
      }
      if (visibleToPortal) {
        await syncFormPortalAudience(
          id,
          portalVisibleToAll ? { portalClientIds: [], portalContactIds: [] } : portalAudience,
        );
      }
      const form = await loadFormById(id, {
        includeDisabledFields: true,
        includeAssignments: true,
      });
      return res.status(201).json(form);
    } catch (err) {
      if (String(err?.code) === "23505") {
        return res.status(409).json({
          error: "A form with this key, category or public URL already exists",
        });
      }
      console.error("Failed to create support form:", err);
      return res.status(500).json({
        error: "Error creating form",
      });
    }
  },
);
router.put(
  "/:formId",
  requireSupportFormsAdmin,
  [
    param("formId").isString().notEmpty(),
    body("kind")
      .optional({ nullable: true })
      .isIn(["incident", "demande", "probleme", "changement"]),
    body("key").optional({ nullable: true }).isString(),
    body("label").optional({ nullable: true }).isString(),
    body("icon").optional({ nullable: true }).isString(),
    body("categorySlug").optional({ nullable: true }).isString(),
    body("description").optional({ nullable: true }).isString(),
    body("displayOrder").optional({ nullable: true }).isInt(),
    body("enabled").optional({ nullable: true }).isBoolean(),
    body("visibility").optional({ nullable: true }).isIn(["public", "assigned"]),
    body("visibleToAgents").optional({ nullable: true }).isBoolean(),
    body("visibleToPortal").optional({ nullable: true }).isBoolean(),
    body("portalVisibleToAll").optional({ nullable: true }).isBoolean(),
    body("portalClientIds").optional({ nullable: true }).isArray(),
    body("portalContactIds").optional({ nullable: true }).isArray(),
    body("publicEnabled").optional({ nullable: true }).isBoolean(),
    body("publicSlug").optional({ nullable: true }).isString(),
    body("profileNames").optional({ nullable: true }).isArray(),
    body("userIds").optional({ nullable: true }).isArray(),
    body("teamIds").optional({ nullable: true }).isArray(),
    body("ticketTargets").optional({ nullable: true }).isObject(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const formId = String(req.params.formId);
      const existing = await pool.query(
        `SELECT * FROM v_b_support_form_definitions WHERE id = $1`,
        [formId],
      );
      if (!existing.rows.length)
        return res.status(404).json({
          error: "Form not found",
        });
      const updates = [];
      const values = [];
      let idx = 1;
      const patchMap = {
        kind: "kind",
        key: "form_key",
        label: "label",
        icon: "icon",
        categorySlug: "category_slug",
        description: "description",
        displayOrder: "display_order",
        enabled: "enabled",
        visibility: "visibility",
      };
      Object.entries(patchMap).forEach(([bodyKey, column]) => {
        if (!Object.prototype.hasOwnProperty.call(req.body, bodyKey)) return;
        let value = req.body[bodyKey];
        if (
          bodyKey === "key" ||
          bodyKey === "label" ||
          bodyKey === "icon" ||
          bodyKey === "categorySlug" ||
          bodyKey === "description"
        ) {
          value = String(value || "").trim();
        }
        if (bodyKey === "displayOrder") value = Number(value || 0);
        if (bodyKey === "enabled") value = value !== false;
        if (bodyKey === "visibility") value = normalizeVisibility(value);
        updates.push(`${column} = $${idx++}`);
        values.push(value);
      });
      if (Object.prototype.hasOwnProperty.call(req.body, "visibleToAgents")) {
        updates.push(`visible_to_agents = $${idx++}`);
        values.push(normalizeBoolean(req.body.visibleToAgents, true));
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "visibleToPortal")) {
        updates.push(`visible_to_portal = $${idx++}`);
        values.push(normalizeBoolean(req.body.visibleToPortal, false));
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "portalVisibleToAll")) {
        updates.push(`portal_visible_to_all = $${idx++}`);
        values.push(normalizeBoolean(req.body.portalVisibleToAll, false));
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "ticketTargets")) {
        updates.push(`ticket_targets = $${idx++}::jsonb`);
        values.push(JSON.stringify(normalizeTicketTargetsConfig(req.body.ticketTargets)));
      }
      const nextPublicEnabled = Object.prototype.hasOwnProperty.call(req.body, "publicEnabled")
        ? req.body.publicEnabled === true
        : existing.rows[0].public_enabled === true;
      if (
        Object.prototype.hasOwnProperty.call(req.body, "publicEnabled") ||
        Object.prototype.hasOwnProperty.call(req.body, "publicSlug")
      ) {
        updates.push(`public_enabled = $${idx++}`);
        values.push(nextPublicEnabled);
        const slugSource = Object.prototype.hasOwnProperty.call(req.body, "publicSlug")
          ? req.body.publicSlug
          : existing.rows[0].public_slug || existing.rows[0].form_key;
        updates.push(`public_slug = $${idx++}`);
        values.push(
          nextPublicEnabled ? slugifyPublicSlug(slugSource, existing.rows[0].form_key) : null,
        );
      }
      const hasAssignmentPatch =
        Object.prototype.hasOwnProperty.call(req.body, "profileNames") ||
        Object.prototype.hasOwnProperty.call(req.body, "userIds") ||
        Object.prototype.hasOwnProperty.call(req.body, "teamIds");
      const hasPortalAudiencePatch =
        Object.prototype.hasOwnProperty.call(req.body, "portalClientIds") ||
        Object.prototype.hasOwnProperty.call(req.body, "portalContactIds") ||
        Object.prototype.hasOwnProperty.call(req.body, "portalVisibleToAll") ||
        Object.prototype.hasOwnProperty.call(req.body, "visibleToPortal");
      const nextVisibility = Object.prototype.hasOwnProperty.call(req.body, "visibility")
        ? normalizeVisibility(req.body.visibility)
        : normalizeVisibility(existing.rows[0].visibility);
      const nextVisibleToAgents = Object.prototype.hasOwnProperty.call(req.body, "visibleToAgents")
        ? normalizeBoolean(req.body.visibleToAgents, true)
        : existing.rows[0].visible_to_agents !== false;
      const nextVisibleToPortal = Object.prototype.hasOwnProperty.call(req.body, "visibleToPortal")
        ? normalizeBoolean(req.body.visibleToPortal, false)
        : existing.rows[0].visible_to_portal === true;
      const nextPortalVisibleToAll = Object.prototype.hasOwnProperty.call(
        req.body,
        "portalVisibleToAll",
      )
        ? normalizeBoolean(req.body.portalVisibleToAll, false)
        : existing.rows[0].portal_visible_to_all === true;
      const [assignmentMap, portalAudienceMap] = await Promise.all([
        loadAssignmentsByFormIds([formId]),
        loadPortalAudienceByFormIds([formId]),
      ]);
      const nextAssignments = hasAssignmentPatch
        ? extractAssignmentsFromBody(req.body)
        : assignmentMap[String(formId)] || {};
      const nextPortalAudience = hasPortalAudiencePatch
        ? extractPortalAudienceFromBody(req.body, portalAudienceMap[String(formId)] || {})
        : portalAudienceMap[String(formId)] || {};
      if (updates.length === 0 && !hasAssignmentPatch && !hasPortalAudiencePatch) {
        return res.status(400).json({
          error: "No fields to update",
        });
      }
      if (!nextVisibleToAgents && !nextVisibleToPortal) {
        return res.status(400).json({
          error: "Select at least one audience: agents or client portal",
        });
      }
      if (
        nextVisibleToAgents &&
        nextVisibility === "assigned" &&
        !hasAssignmentTargets(nextAssignments)
      ) {
        return res.status(400).json({
          error: "Select at least one profile, user or team",
        });
      }
      if (
        nextVisibleToPortal &&
        !nextPortalVisibleToAll &&
        !hasPortalAudienceTargets(nextPortalAudience)
      ) {
        return res.status(400).json({
          error: "Select at least one company or contact for the portal audience",
        });
      }
      if (updates.length > 0) {
        updates.push("updated_at = NOW()");
        values.push(formId);
        await pool.query(
          `UPDATE v_b_support_form_definitions SET ${updates.join(", ")} WHERE id = $${idx}`,
          values,
        );
      }
      if (nextVisibleToAgents && nextVisibility === "assigned") {
        await syncFormAssignments(formId, nextAssignments);
      } else if (!nextVisibleToAgents || nextVisibility === "public") {
        await syncFormAssignments(formId, {
          profileNames: [],
          userIds: [],
          teamIds: [],
        });
      }
      if (nextVisibleToPortal) {
        await syncFormPortalAudience(
          formId,
          nextPortalVisibleToAll
            ? { portalClientIds: [], portalContactIds: [] }
            : nextPortalAudience,
        );
        if (
          Object.prototype.hasOwnProperty.call(req.body, "portalVisibleToAll") ||
          Object.prototype.hasOwnProperty.call(req.body, "visibleToPortal")
        ) {
          await pool.query(
            `UPDATE v_b_support_form_definitions
              SET portal_visible_to_all = $2, updated_at = NOW()
            WHERE id = $1`,
            [formId, nextPortalVisibleToAll],
          );
        }
      } else {
        await syncFormPortalAudience(formId, { portalClientIds: [], portalContactIds: [] });
        await pool.query(
          `UPDATE v_b_support_form_definitions
            SET portal_visible_to_all = FALSE, updated_at = NOW()
          WHERE id = $1`,
          [formId],
        );
      }
      const form = await loadFormById(formId, {
        includeDisabledFields: true,
        includeAssignments: true,
      });
      return res.json(form);
    } catch (err) {
      if (String(err?.code) === "23505") {
        return res.status(409).json({
          error: "Conflict of key, category or public URL",
        });
      }
      console.error("Failed to update support form:", err);
      return res.status(500).json({
        error: "Error updating form",
      });
    }
  },
);
router.delete(
  "/:formId",
  requireSupportFormsAdmin,
  [param("formId").isString().notEmpty()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const formId = String(req.params.formId);
      const result = await pool.query(`DELETE FROM v_b_support_form_definitions WHERE id = $1`, [
        formId,
      ]);
      if (result.rowCount === 0)
        return res.status(404).json({
          error: "Form not found",
        });
      return res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete support form:", err);
      return res.status(500).json({
        error: "Error deleting form",
      });
    }
  },
);
router.post(
  "/:formId/fields",
  requireSupportFormsAdmin,
  [
    param("formId").isString().notEmpty(),
    body("fieldKey").isString().notEmpty(),
    body("label").isString().notEmpty(),
    body("fieldType").optional().isString(),
    body("required").optional().isBoolean(),
    body("placeholder").optional().isString(),
    body("options").optional().isArray(),
    body("visibilityRules").optional().isObject(),
    body("displayOrder").optional().isInt(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const formId = String(req.params.formId);
      const formExists = await pool.query(
        `SELECT id FROM v_b_support_form_definitions WHERE id = $1`,
        [formId],
      );
      if (!formExists.rows.length)
        return res.status(404).json({
          error: "Form not found",
        });
      const fieldKey = String(req.body.fieldKey || "").trim();
      const label = String(req.body.label || "").trim();
      const fieldType = FIELD_TYPES.has(String(req.body.fieldType))
        ? String(req.body.fieldType)
        : "text";
      const required = req.body.required === true;
      const placeholder = String(req.body.placeholder || "").trim();
      const options = Array.isArray(req.body.options) ? req.body.options : [];
      const visibilityRules = normalizeVisibilityRules(req.body.visibilityRules);
      const displayOrder = Number.isFinite(Number(req.body.displayOrder))
        ? Number(req.body.displayOrder)
        : 0;
      const enabled = req.body.enabled !== false;
      const id = `support-field-${formId}-${fieldKey}-${Date.now().toString(36)}`;
      const result = await pool.query(
        `INSERT INTO v_b_support_form_fields
          (id, form_id, field_key, label, field_type, required, placeholder, options, visibility_rules, display_order, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, NOW(), NOW())
         RETURNING *`,
        [
          id,
          formId,
          fieldKey,
          label,
          fieldType,
          required,
          placeholder,
          JSON.stringify(options),
          JSON.stringify(visibilityRules),
          displayOrder,
          enabled,
        ],
      );
      return res.status(201).json(mapFieldRow(result.rows[0]));
    } catch (err) {
      if (String(err?.code) === "23505") {
        return res.status(409).json({
          error: "A field with this key already exists on this form",
        });
      }
      console.error("Failed to create champ sales form:", err);
      return res.status(500).json({
        error: "Error creating field",
      });
    }
  },
);
router.put(
  "/:formId/fields/:fieldId",
  requireSupportFormsAdmin,
  [
    param("formId").isString().notEmpty(),
    param("fieldId").isString().notEmpty(),
    body("fieldKey").optional().isString(),
    body("label").optional().isString(),
    body("fieldType").optional().isString(),
    body("required").optional().isBoolean(),
    body("placeholder").optional().isString(),
    body("options").optional().isArray(),
    body("visibilityRules").optional().isObject(),
    body("displayOrder").optional().isInt(),
    body("enabled").optional().isBoolean(),
  ],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const formId = String(req.params.formId);
      const fieldId = String(req.params.fieldId);
      const updates = [];
      const values = [];
      let idx = 1;
      const patchMap = {
        fieldKey: "field_key",
        label: "label",
        fieldType: "field_type",
        required: "required",
        placeholder: "placeholder",
        displayOrder: "display_order",
        enabled: "enabled",
      };
      Object.entries(patchMap).forEach(([bodyKey, column]) => {
        if (!Object.prototype.hasOwnProperty.call(req.body, bodyKey)) return;
        let value = req.body[bodyKey];
        if (bodyKey === "fieldType" && !FIELD_TYPES.has(String(value))) return;
        if (bodyKey === "required" || bodyKey === "enabled") value = value === true;
        if (bodyKey === "displayOrder") value = Number(value || 0);
        if (typeof value === "string") value = value.trim();
        updates.push(`${column} = $${idx++}`);
        values.push(value);
      });
      if (Object.prototype.hasOwnProperty.call(req.body, "options")) {
        updates.push(`options = $${idx++}::jsonb`);
        values.push(JSON.stringify(Array.isArray(req.body.options) ? req.body.options : []));
      }
      if (Object.prototype.hasOwnProperty.call(req.body, "visibilityRules")) {
        updates.push(`visibility_rules = $${idx++}::jsonb`);
        values.push(JSON.stringify(normalizeVisibilityRules(req.body.visibilityRules)));
      }
      if (updates.length === 0)
        return res.status(400).json({
          error: "No fields to update",
        });
      updates.push("updated_at = NOW()");
      values.push(fieldId, formId);
      const result = await pool.query(
        `UPDATE v_b_support_form_fields
         SET ${updates.join(", ")}
         WHERE id = $${idx++} AND form_id = $${idx}
         RETURNING *`,
        values,
      );
      if (!result.rows.length)
        return res.status(404).json({
          error: "Field not found",
        });
      return res.json(mapFieldRow(result.rows[0]));
    } catch (err) {
      console.error("Failed to update champ sales form:", err);
      return res.status(500).json({
        error: "Error updating field",
      });
    }
  },
);
router.delete(
  "/:formId/fields/:fieldId",
  requireSupportFormsAdmin,
  [param("formId").isString().notEmpty(), param("fieldId").isString().notEmpty()],
  async (req, res) => {
    const validationResponse = validationErrorOrNull(req, res);
    if (validationResponse) return;
    try {
      const result = await pool.query(
        `DELETE FROM v_b_support_form_fields WHERE id = $1 AND form_id = $2`,
        [String(req.params.fieldId), String(req.params.formId)],
      );
      if (result.rowCount === 0)
        return res.status(404).json({
          error: "Field not found",
        });
      return res.json({
        success: true,
      });
    } catch (err) {
      console.error("Failed to delete champ sales form:", err);
      return res.status(500).json({
        error: "Error deleting field",
      });
    }
  },
);
export { loadFormsWithFields, mapFormRow, slugifyCategory, SUPPORT_KINDS, FIELD_TYPES };
export default router;
