import crypto from "crypto";
import express from "express";
import { pool } from "../../database/db.js";
import verifyJWT from "../../middleware/auth.js";
import { requirePermission } from "../../middleware/permissions.js";
import { ensureReportTemplatesSchema } from "../../services/ensureReportTemplatesSchema.js";

// Modèles de rapports personnalisés : étapes (sections) et champs, construits dans
// Administration > Rapports > Modèles, puis remplis depuis la page Rapports.
const router = express.Router();
router.use(verifyJWT);
router.use(async (_req, res, next) => {
  if (await ensureReportTemplatesSchema()) return next();
  return res.status(503).json({ error: "Report templates are not available yet." });
});

const requireReportsAdmin = requirePermission("admin_panel.reports");

export const REPORT_FIELD_TYPES = new Set([
  // Données Veritas
  "client",
  "site",
  "contact",
  "ticket",
  "technician",
  // Saisie
  "text",
  "textarea",
  "number",
  "date",
  "time",
  "datetime",
  "email",
  "phone",
  // Choix
  "select",
  "radio",
  "multiselect",
  "yesno",
  "rating",
  // Blocs de rapport
  "operations",
  "materials",
  "checklist",
  "photos",
  "signature",
  "info",
]);
const SINGLETON_TYPES = new Set(["client", "ticket"]);
const MAX_SECTIONS = 20;
const MAX_FIELDS_PER_SECTION = 60;
const MAX_OPTIONS = 60;

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function cleanId(value, prefix) {
  const raw = cleanText(value, 64).replace(/[^\w-]/g, "");
  return raw || `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function cleanStringList(list, maxItems, maxLength) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const text = cleanText(entry, maxLength);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanFieldConfig(type, raw) {
  const config = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  if (type === "rating") {
    const max = Number(config.max);
    out.max = [3, 4, 5, 10].includes(max) ? max : 5;
  }
  if (type === "photos") {
    const max = Math.round(Number(config.maxPhotos));
    out.maxPhotos = Number.isFinite(max) ? Math.min(20, Math.max(1, max)) : 8;
  }
  if (type === "operations" || type === "checklist") {
    out.items = cleanStringList(config.items, 40, 200);
    // free : saisie libre · fixed : liste imposée · mixed : imposée + ajouts.
    out.listMode = ["free", "fixed", "mixed"].includes(config.listMode)
      ? config.listMode
      : out.items.length
        ? "mixed"
        : "free";
  }
  if (type === "checklist") out.requireMode = config.requireMode === "all" ? "all" : "any";
  if (type === "info") out.text = cleanText(config.text, 4000);
  if (type === "date" || type === "datetime") out.defaultToday = config.defaultToday !== false;
  if (type === "technician") out.defaultCurrentUser = config.defaultCurrentUser !== false;
  if (type === "signature") {
    out.signerLabel = cleanText(config.signerLabel, 120);
    out.showName = config.showName !== false;
  }
  if (type === "ticket") out.followUp = config.followUp !== false;
  return out;
}

/** Normalise la structure envoyée par l'éditeur (types connus, tailles bornées). */
const CONDITION_OPERATORS = new Set([
  "equals",
  "not_equals",
  "contains",
  "filled",
  "empty",
  "gt",
  "lt",
]);
const MAX_CONDITION_RULES = 10;

/** « Afficher si » : règles sur des champs du modèle ; null = toujours affiché. */
function cleanVisibleWhen(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rules = (Array.isArray(raw.rules) ? raw.rules : [])
    .slice(0, MAX_CONDITION_RULES)
    .map((rule) => ({
      fieldId: cleanText(rule?.fieldId, 80),
      operator: CONDITION_OPERATORS.has(String(rule?.operator)) ? String(rule.operator) : "equals",
      value: cleanText(rule?.value == null ? "" : String(rule.value), 200),
    }))
    .filter((rule) => rule.fieldId);
  if (!rules.length) return null;
  return { match: raw.match === "any" ? "any" : "all", rules };
}

/** Retire les règles qui pointent vers un champ absent ou vers le champ lui-même. */
function pruneConditions(sections) {
  const ids = new Set(sections.flatMap((section) => section.fields.map((field) => field.id)));
  const prune = (visibleWhen, selfId = null) => {
    if (!visibleWhen) return null;
    const rules = visibleWhen.rules.filter(
      (rule) => ids.has(rule.fieldId) && rule.fieldId !== selfId,
    );
    return rules.length ? { ...visibleWhen, rules } : null;
  };
  return sections.map((section) => ({
    ...section,
    visibleWhen: prune(section.visibleWhen),
    fields: section.fields.map((field) => ({
      ...field,
      visibleWhen: prune(field.visibleWhen, field.id),
    })),
  }));
}

export function sanitizeTemplateSections(rawSections) {
  return pruneConditions(sanitizeSectionsShape(rawSections));
}

function sanitizeSectionsShape(rawSections) {
  const sections = Array.isArray(rawSections) ? rawSections.slice(0, MAX_SECTIONS) : [];
  const usedFieldIds = new Set();
  const usedSingletons = new Set();
  return sections.map((section, sectionIndex) => {
    const fields = Array.isArray(section?.fields)
      ? section.fields.slice(0, MAX_FIELDS_PER_SECTION)
      : [];
    return {
      id: cleanId(section?.id, "sec"),
      title: cleanText(section?.title, 160) || `Section ${sectionIndex + 1}`,
      description: cleanText(section?.description, 600),
      visibleWhen: cleanVisibleWhen(section?.visibleWhen),
      fields: fields
        .filter((field) => REPORT_FIELD_TYPES.has(String(field?.type || "")))
        .filter((field) => {
          if (!SINGLETON_TYPES.has(field.type)) return true;
          if (usedSingletons.has(field.type)) return false;
          usedSingletons.add(field.type);
          return true;
        })
        .map((field) => {
          let id = cleanId(field.id, "fld");
          while (usedFieldIds.has(id)) id = cleanId("", "fld");
          usedFieldIds.add(id);
          const type = field.type;
          const hasOptions = ["select", "radio", "multiselect"].includes(type);
          return {
            id,
            type,
            label: cleanText(field.label, 200) || type,
            required: type === "info" ? false : Boolean(field.required),
            help: cleanText(field.help, 500),
            placeholder: cleanText(field.placeholder, 200),
            width: field.width === "half" ? "half" : "full",
            options: hasOptions ? cleanStringList(field.options, MAX_OPTIONS, 120) : [],
            config: cleanFieldConfig(type, field.config),
            visibleWhen: cleanVisibleWhen(field.visibleWhen),
          };
        }),
    };
  });
}

function mapRow(row) {
  return {
    id: row.id,
    label: row.label,
    description: row.description || "",
    icon: row.icon || "mdi:file-document-edit-outline",
    enabled: Boolean(row.enabled),
    displayOrder: Number(row.display_order) || 0,
    sections: Array.isArray(row.sections) ? row.sections : [],
    createdBy: row.created_by_name || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readPayload(body) {
  const label = cleanText(body?.label, 160);
  return {
    label,
    description: cleanText(body?.description, 1000),
    icon: cleanText(body?.icon, 64).replace(/[^\w:-]/g, "") || "mdi:file-document-edit-outline",
    enabled: body?.enabled !== false,
    sections: sanitizeTemplateSections(body?.sections),
  };
}

function userName(user) {
  return (
    cleanText(
      user?.name ||
        [user?.prenom || user?.firstName, user?.nom || user?.lastName].filter(Boolean).join(" ") ||
        user?.email,
      160,
    ) || null
  );
}

// Liste : les agents voient les modèles actifs ; ?all=1 (administration) les voit tous.
router.get("/", async (req, res) => {
  try {
    const all = req.query.all === "1";
    const { rows } = await pool.query(
      `SELECT * FROM v_b_report_templates
       ${all ? "" : "WHERE enabled = TRUE"}
       ORDER BY display_order ASC, LOWER(label) ASC`,
    );
    res.json({ templates: rows.map(mapRow) });
  } catch (err) {
    console.error("[GET /report-templates]", err.message);
    res.status(500).json({ error: "Unable to load report templates." });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM v_b_report_templates WHERE id = $1`, [
      cleanText(req.params.id, 64),
    ]);
    if (!rows.length) return res.status(404).json({ error: "Template not found." });
    res.json({ template: mapRow(rows[0]) });
  } catch (err) {
    console.error("[GET /report-templates/:id]", err.message);
    res.status(500).json({ error: "Unable to load the report template." });
  }
});

router.post("/", requireReportsAdmin, async (req, res) => {
  try {
    const payload = readPayload(req.body);
    if (!payload.label) return res.status(400).json({ error: "A name is required." });
    const { rows: orderRows } = await pool.query(
      `SELECT COALESCE(MAX(display_order), -1) + 1 AS next FROM v_b_report_templates`,
    );
    const { rows } = await pool.query(
      `INSERT INTO v_b_report_templates
         (id, label, description, icon, enabled, display_order, sections, created_by, created_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING *`,
      [
        crypto.randomUUID(),
        payload.label,
        payload.description,
        payload.icon,
        payload.enabled,
        Number(orderRows[0]?.next) || 0,
        JSON.stringify(payload.sections),
        req.user?.id ? String(req.user.id) : null,
        userName(req.user),
      ],
    );
    res.status(201).json({ template: mapRow(rows[0]) });
  } catch (err) {
    console.error("[POST /report-templates]", err.message);
    res.status(500).json({ error: "Unable to create the report template." });
  }
});

router.put("/:id", requireReportsAdmin, async (req, res) => {
  try {
    const payload = readPayload(req.body);
    if (!payload.label) return res.status(400).json({ error: "A name is required." });
    const { rows } = await pool.query(
      `UPDATE v_b_report_templates
          SET label = $2, description = $3, icon = $4, enabled = $5, sections = $6::jsonb,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [
        cleanText(req.params.id, 64),
        payload.label,
        payload.description,
        payload.icon,
        payload.enabled,
        JSON.stringify(payload.sections),
      ],
    );
    if (!rows.length) return res.status(404).json({ error: "Template not found." });
    res.json({ template: mapRow(rows[0]) });
  } catch (err) {
    console.error("[PUT /report-templates/:id]", err.message);
    res.status(500).json({ error: "Unable to save the report template." });
  }
});

router.patch("/order", requireReportsAdmin, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((id) => cleanText(id, 64)) : [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const [index, id] of ids.entries()) {
      await client.query(`UPDATE v_b_report_templates SET display_order = $2 WHERE id = $1`, [
        id,
        index,
      ]);
    }
    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[PATCH /report-templates/order]", err.message);
    res.status(500).json({ error: "Unable to reorder report templates." });
  } finally {
    client.release();
  }
});

router.delete("/:id", requireReportsAdmin, async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM v_b_report_templates WHERE id = $1`, [
      cleanText(req.params.id, 64),
    ]);
    if (!rowCount) return res.status(404).json({ error: "Template not found." });
    res.json({ success: true });
  } catch (err) {
    console.error("[DELETE /report-templates/:id]", err.message);
    res.status(500).json({ error: "Unable to delete the report template." });
  }
});

export default router;
