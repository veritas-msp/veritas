import crypto from "crypto";
import express from "express";
import { body, param, validationResult } from "express-validator";
import { pool } from "../database/db.js";
import { isCommunity } from "../utils/platform/edition.js";
import { isSalesTicket } from "../services/tickets/supportCredits.js";
import { createRateLimiter, publicKnowledgeRateLimit } from "../middleware/rateLimit.js";
import { normalizeVisibilityRules } from "../services/tickets/salesFormConditions.js";
import {
  applyFormTicketTargets,
  normalizeTicketTargetsConfig,
  parseTicketTargetsFromRow,
  resolveMatchingRules,
} from "../services/tickets/salesFormTicketTargets.js";

const router = express.Router();
router.use(publicKnowledgeRateLimit);
/** Each submission opens tickets: 10 per 10 minutes and per address. */
const submitRateLimit = createRateLimiter({
  name: "public-form-submit",
  windowMs: 10 * 60_000,
  max: 10,
  message: "Too many submissions. Please try again in a few minutes.",
});
const MAX_VALUE_LENGTH = 5000;

function boundedText(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/**
 * Only values of the form's own fields, as short text. Labels come from the form definition:
 * whatever the browser claims, an agent reads the labels the administrator wrote.
 */
function sanitizeSubmittedValues(form, raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const field of form.fields) {
    if (!Object.prototype.hasOwnProperty.call(raw, field.fieldKey)) continue;
    const value = raw[field.fieldKey];
    if (Array.isArray(value)) {
      out[field.fieldKey] = value
        .slice(0, 50)
        .map((item) => boundedText(String(item ?? ""), MAX_VALUE_LENGTH));
    } else if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
      out[field.fieldKey] =
        typeof value === "string" ? boundedText(value, MAX_VALUE_LENGTH) : value;
    }
  }
  return out;
}

const SLUG = param("slug")
  .isString()
  .isLength({ min: 2, max: 120 })
  .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i);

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

function mapPublicField(row) {
  if (!row || row.enabled === false) return null;
  const fieldType = String(row.field_type || "");
  // Anonymous public forms cannot resolve authenticated entity lookups.
  if (
    fieldType === "file" ||
    fieldType === "user" ||
    fieldType === "contact" ||
    fieldType === "client" ||
    fieldType === "equipment" ||
    fieldType === "site"
  ) {
    return null;
  }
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
    fieldKey: row.field_key,
    label: row.label,
    fieldType: row.field_type,
    required: row.required === true,
    placeholder: row.placeholder || "",
    options: Array.isArray(options) ? options : [],
    visibilityRules: normalizeVisibilityRules(visibilityRules),
    displayOrder: Number(row.display_order || 0),
  };
}

async function loadPublicFormBySlug(slug) {
  const formResult = await pool.query(
    `SELECT *
       FROM v_b_support_form_definitions
      WHERE public_enabled = TRUE
        AND enabled = TRUE
        AND lower(public_slug) = lower($1)
      LIMIT 1`,
    [String(slug || "").trim()],
  );
  if (!formResult.rows[0]) return null;
  const form = formResult.rows[0];
  const fieldsResult = await pool.query(
    `SELECT *
       FROM v_b_support_form_fields
      WHERE form_id = $1
        AND enabled = TRUE
      ORDER BY display_order ASC, id ASC`,
    [form.id],
  );
  return {
    id: form.id,
    kind: form.kind,
    key: form.form_key,
    label: form.label,
    icon: form.icon,
    categorySlug: form.category_slug,
    description: form.description || "",
    publicSlug: form.public_slug,
    // Server side only: rules hold internal user and team ids (see toPublicForm).
    ticketTargets: parseTicketTargetsFromRow(form),
    fields: (fieldsResult.rows || []).map(mapPublicField).filter(Boolean),
    allowAttachments: false,
  };
}

/** What an anonymous visitor may see of a form. */
function toPublicForm(form) {
  const { ticketTargets: _internal, ...visible } = form;
  return visible;
}

function hashAnswer(answer) {
  return crypto
    .createHash("sha256")
    .update(
      String(answer || "")
        .trim()
        .toLowerCase(),
    )
    .digest("hex");
}

async function createTicketFromPublicForm({ form, values, displayValues, fieldLabels, meta }) {
  const title = String(meta.title || "").trim() || form.label;
  const description =
    String(meta.description || "").trim() || `Soumission publique · ${form.label}`;
  const formFieldValues = values && typeof values === "object" ? values : {};
  const targetsConfig = normalizeTicketTargetsConfig(form.ticketTargets);
  const matchedRules = resolveMatchingRules(targetsConfig, formFieldValues);
  const rulesToApply =
    matchedRules.length > 0
      ? matchedRules
      : [
          {
            id: "default",
            label: "Default",
            targets: {
              priority: "medium",
              type: form.kind,
            },
          },
        ];

  const createdTickets = [];
  const community = isCommunity();
  for (const rule of rulesToApply) {
    let ticketType = String(rule.targets?.type || form.kind || "demande").trim() || "demande";
    // categorySlug du formulaire = clé technique, pas une catégorie catalogue.
    let ticketCategory = String(rule.targets?.categorySlug || "").trim();
    // Community: a target that makes a Services & installations ticket (Veritas Pro) is dropped.
    // The request still arrives, as a support request.
    if (community && isSalesTicket(ticketType, ticketCategory)) {
      ticketCategory = "";
      if (isSalesTicket(ticketType, "")) ticketType = "demande";
    }
    const ticketPriority = String(rule.targets?.priority || "medium").trim() || "medium";
    const supportFormData = {
      formId: form.id,
      formKey: form.key,
      formLabel: form.label,
      kind: form.kind,
      categorySlug: form.categorySlug,
      publicSubmission: true,
      submitterName: meta.name || "",
      submitterEmail: meta.email || "",
      submitterPhone: meta.phone || "",
      values: formFieldValues,
      displayValues: displayValues && typeof displayValues === "object" ? displayValues : {},
      fieldLabels: fieldLabels && typeof fieldLabels === "object" ? fieldLabels : {},
      targetRuleId: rule.id || null,
      targetRuleLabel: rule.label || null,
    };

    const columns = [
      "title",
      "description",
      "status",
      "priority",
      "type",
      "category",
      "channel",
      "created_at",
      "updated_at",
    ];
    const valuesSql = ["$1", "$2", "'open'", "$3", "$4", "$5", "'web'", "NOW()", "NOW()"];
    const params = [title, description, ticketPriority, ticketType, ticketCategory];
    let p = 6;

    const hasSupportFormData = await pool.query(
      `SELECT 1
         FROM information_schema.columns
        WHERE table_name = 'v_b_tickets' AND column_name = 'support_form_data'
        LIMIT 1`,
    );
    if (hasSupportFormData.rows.length) {
      columns.push("support_form_data");
      valuesSql.push(`$${p++}::jsonb`);
      params.push(JSON.stringify(supportFormData));
    }

    const insert = await pool.query(
      `INSERT INTO v_b_tickets (${columns.join(", ")})
       VALUES (${valuesSql.join(", ")})
       RETURNING id, ticket_number, title, type, category, priority, status, created_at`,
      params,
    );
    const ticket = insert.rows[0];
    try {
      await applyFormTicketTargets(ticket.id, rule.targets || {});
    } catch (err) {
      console.warn("Public support form targets apply failed:", err.message);
    }
    createdTickets.push(ticket);
  }
  return createdTickets;
}

router.get("/:slug", [SLUG], async (req, res) => {
  if (validationErrorOrNull(req, res)) return;
  try {
    const form = await loadPublicFormBySlug(req.params.slug);
    if (!form) return res.status(404).json({ error: "Form not found" });
    res.setHeader("Cache-Control", "public, max-age=30");
    return res.json({ form: toPublicForm(form) });
  } catch (err) {
    console.error("[GET /public/support-forms/:slug]", err);
    return res.status(500).json({ error: "Error loading form" });
  }
});

router.get("/:slug/captcha", [SLUG], async (req, res) => {
  if (validationErrorOrNull(req, res)) return;
  try {
    const form = await loadPublicFormBySlug(req.params.slug);
    if (!form) return res.status(404).json({ error: "Form not found" });

    await pool.query(`DELETE FROM v_b_support_form_captcha_challenges WHERE expires_at < NOW()`);

    const a = Math.floor(Math.random() * 8) + 2;
    const b = Math.floor(Math.random() * 8) + 1;
    const answer = String(a + b);
    const challengeId = crypto.randomBytes(16).toString("hex");
    await pool.query(
      `INSERT INTO v_b_support_form_captcha_challenges (id, form_id, answer_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes')`,
      [challengeId, form.id, hashAnswer(answer)],
    );
    return res.json({
      challengeId,
      question: `${a} + ${b} = ?`,
      expiresInSec: 600,
    });
  } catch (err) {
    console.error("[GET /public/support-forms/:slug/captcha]", err);
    return res.status(500).json({ error: "Error creating captcha" });
  }
});

router.post(
  "/:slug/submit",
  submitRateLimit,
  [
    SLUG,
    body("captchaChallengeId").isString().notEmpty(),
    body("captchaAnswer").isString().notEmpty(),
    body("title").optional().isString(),
    body("description").optional().isString(),
    body("name").optional().isString(),
    body("email").optional().isEmail(),
    body("phone").optional().isString(),
    body("values").optional().isObject(),
    body("displayValues").optional().isObject(),
    body("fieldLabels").optional().isObject(),
  ],
  async (req, res) => {
    if (validationErrorOrNull(req, res)) return;
    try {
      const form = await loadPublicFormBySlug(req.params.slug);
      if (!form) return res.status(404).json({ error: "Form not found" });

      const challengeId = String(req.body.captchaChallengeId || "").trim();
      const captchaAnswer = String(req.body.captchaAnswer || "").trim();
      // Taken and consumed in one statement: a challenge serves one submission, even when
      // several requests race with the same answer. A wrong answer burns it too.
      const challenge = await pool.query(
        `DELETE FROM v_b_support_form_captcha_challenges
          WHERE id = $1
            AND form_id = $2
            AND expires_at >= NOW()
          RETURNING answer_hash`,
        [challengeId, form.id],
      );
      if (!challenge.rows[0] || challenge.rows[0].answer_hash !== hashAnswer(captchaAnswer)) {
        return res.status(400).json({ error: "Captcha invalid or expired" });
      }

      const values = sanitizeSubmittedValues(form, req.body.values);
      // Strip any file-like payloads for safety
      Object.keys(values).forEach((key) => {
        const field = form.fields.find((f) => f.fieldKey === key);
        if (
          !field ||
          field.fieldType === "file" ||
          field.fieldType === "user" ||
          field.fieldType === "contact" ||
          field.fieldType === "client" ||
          field.fieldType === "equipment" ||
          field.fieldType === "site"
        ) {
          delete values[key];
        }
      });

      const tickets = await createTicketFromPublicForm({
        form,
        values,
        displayValues: sanitizeSubmittedValues(form, req.body.displayValues),
        fieldLabels: Object.fromEntries(form.fields.map((field) => [field.fieldKey, field.label])),
        meta: {
          title: boundedText(req.body.title, 300),
          description: boundedText(req.body.description, 20000),
          name: boundedText(req.body.name, 200),
          email: boundedText(req.body.email, 320),
          phone: boundedText(req.body.phone, 50),
        },
      });

      return res.status(201).json({
        success: true,
        ticketCount: tickets.length,
        tickets: tickets.map((t) => ({
          id: t.id,
          ticketNumber: t.ticket_number,
          title: t.title,
        })),
      });
    } catch (err) {
      console.error("[POST /public/support-forms/:slug/submit]", err);
      return res.status(500).json({ error: "Error submitting form" });
    }
  },
);

export default router;
