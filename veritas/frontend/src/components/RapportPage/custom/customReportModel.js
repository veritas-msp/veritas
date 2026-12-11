// Rapports personnalisés : catalogue des types de champs et modèle de données.
// Un modèle (construit dans Administration > Rapports > Modèles) est une liste de sections ;
// chaque section devient une étape du rapport, suivie d'une étape « Validation » automatique.

export const CUSTOM_REPORT_TYPE = "custom";
const CUSTOM_ID_PREFIX = "custom:";

export function customReportTypeId(templateId) {
  return `${CUSTOM_ID_PREFIX}${templateId}`;
}

export function isCustomReportTypeId(typeId) {
  return String(typeId || "").startsWith(CUSTOM_ID_PREFIX);
}

export function templateIdFromTypeId(typeId) {
  return isCustomReportTypeId(typeId) ? String(typeId).slice(CUSTOM_ID_PREFIX.length) : "";
}

export const FIELD_GROUPS = ["veritas", "input", "choice", "blocks"];

/**
 * type → groupe, icône, largeur par défaut.
 * singleton : un seul champ de ce type par modèle (l'entreprise et le ticket pilotent
 * l'archivage dans le coffre-fort et le suivi du ticket).
 * requiresClient : champ alimenté par l'entreprise du rapport.
 */
export const FIELD_TYPE_DEFS = [
  { type: "client", group: "veritas", icon: "mdi:domain", width: "half", singleton: true },
  {
    type: "site",
    group: "veritas",
    icon: "mdi:map-marker-outline",
    width: "half",
    requiresClient: true,
  },
  {
    type: "contact",
    group: "veritas",
    icon: "mdi:account-box-outline",
    width: "half",
    requiresClient: true,
  },
  {
    type: "ticket",
    group: "veritas",
    icon: "mdi:ticket-confirmation-outline",
    width: "half",
    singleton: true,
    requiresClient: true,
  },
  { type: "technician", group: "veritas", icon: "mdi:account-hard-hat-outline", width: "half" },
  { type: "text", group: "input", icon: "mdi:form-textbox", width: "half" },
  { type: "textarea", group: "input", icon: "mdi:text-long", width: "full" },
  { type: "number", group: "input", icon: "mdi:numeric", width: "half" },
  { type: "date", group: "input", icon: "mdi:calendar-outline", width: "half" },
  { type: "time", group: "input", icon: "mdi:clock-outline", width: "half" },
  { type: "datetime", group: "input", icon: "mdi:calendar-clock-outline", width: "half" },
  { type: "email", group: "input", icon: "mdi:email-outline", width: "half" },
  { type: "phone", group: "input", icon: "mdi:phone-outline", width: "half" },
  { type: "select", group: "choice", icon: "mdi:form-dropdown", width: "half", options: true },
  { type: "radio", group: "choice", icon: "mdi:radiobox-marked", width: "full", options: true },
  {
    type: "multiselect",
    group: "choice",
    icon: "mdi:checkbox-multiple-marked-outline",
    width: "full",
    options: true,
  },
  { type: "yesno", group: "choice", icon: "mdi:toggle-switch-outline", width: "half" },
  { type: "rating", group: "choice", icon: "mdi:star-outline", width: "half" },
  {
    type: "operations",
    group: "blocks",
    icon: "mdi:clipboard-check-multiple-outline",
    width: "full",
  },
  { type: "materials", group: "blocks", icon: "mdi:package-variant-closed", width: "full" },
  { type: "checklist", group: "blocks", icon: "mdi:format-list-checks", width: "full" },
  { type: "photos", group: "blocks", icon: "mdi:image-multiple-outline", width: "full" },
  { type: "signature", group: "blocks", icon: "mdi:draw-pen", width: "half" },
  { type: "info", group: "blocks", icon: "mdi:information-outline", width: "full" },
];

const DEF_BY_TYPE = Object.fromEntries(FIELD_TYPE_DEFS.map((def) => [def.type, def]));

export function getFieldTypeDef(type) {
  return DEF_BY_TYPE[type] || { type, group: "input", icon: "mdi:form-textbox", width: "full" };
}

export const OPERATION_STATUSES = ["ok", "pending", "ko"];
export const MATERIAL_OPERATIONS = ["depot", "recuperation"];

export function makeId(prefix) {
  const random =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

function defaultConfig(type) {
  switch (type) {
    case "rating":
      return { max: 5 };
    case "photos":
      return { maxPhotos: 8 };
    case "operations":
      return { items: [], listMode: "free" };
    case "checklist":
      return { items: [], listMode: "free", requireMode: "any" };
    case "info":
      return { text: "" };
    case "date":
    case "datetime":
      return { defaultToday: true };
    case "technician":
      return { defaultCurrentUser: true };
    case "signature":
      return { signerLabel: "", showName: true };
    case "ticket":
      return { followUp: true };
    default:
      return {};
  }
}

/** Nouveau champ prêt à l'emploi (libellé par défaut tiré du catalogue traduit). */
export function createField(type, typeLabels = {}) {
  const def = getFieldTypeDef(type);
  return {
    id: makeId("fld"),
    type,
    label: typeLabels[type] || type,
    required: false,
    help: "",
    placeholder: "",
    width: def.width || "full",
    options: def.options ? [] : [],
    config: defaultConfig(type),
    visibleWhen: null,
  };
}

export function createSection(title = "") {
  return { id: makeId("sec"), title, description: "", visibleWhen: null, fields: [] };
}

// ---------------------------------------------------------------------------
// Conditions d'affichage (« Afficher si ») sur les champs et les étapes.
// visibleWhen = { match: "all" | "any", rules: [{ fieldId, operator, value }] } ou null.
// Un champ ne peut dépendre que d'un champ placé avant lui dans le rapport.
// ---------------------------------------------------------------------------
export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "contains",
  "filled",
  "empty",
  "gt",
  "lt",
];
export const VALUELESS_OPERATORS = new Set(["filled", "empty"]);

/** Types de champ utilisables comme source d'une condition. */
export const CONDITION_SOURCE_TYPES = new Set([
  "site",
  "contact",
  "ticket",
  "technician",
  "text",
  "textarea",
  "number",
  "date",
  "time",
  "datetime",
  "email",
  "phone",
  "select",
  "radio",
  "multiselect",
  "yesno",
  "rating",
  "checklist",
  "photos",
  "signature",
  "operations",
  "materials",
]);

/** Opérateurs proposés selon le type du champ source. */
export function conditionOperatorsFor(type) {
  if (type === "yesno") return ["equals", "empty"];
  if (type === "number" || type === "rating")
    return ["equals", "not_equals", "gt", "lt", "filled", "empty"];
  if (type === "multiselect") return ["contains", "filled", "empty"];
  if (type === "select" || type === "radio") return ["equals", "not_equals", "filled", "empty"];
  if (
    ["checklist", "photos", "signature", "operations", "materials", "contact", "ticket"].includes(
      type,
    )
  ) {
    return ["filled", "empty"];
  }
  return ["equals", "not_equals", "contains", "filled", "empty"];
}

export function normalizeVisibleWhen(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rules = (Array.isArray(raw.rules) ? raw.rules : [])
    .map((rule) => ({
      fieldId: String(rule?.fieldId || ""),
      operator: CONDITION_OPERATORS.includes(rule?.operator) ? rule.operator : "equals",
      value: rule?.value == null ? "" : String(rule.value),
    }))
    .filter((rule) => rule.fieldId);
  return rules.length ? { match: raw.match === "any" ? "any" : "all", rules } : null;
}

/** Valeur comparable d'un champ (texte ou liste de textes). */
function comparableValue(field, value) {
  switch (field?.type) {
    case "yesno":
      return value === true ? "true" : value === false ? "false" : "";
    case "multiselect":
      return Array.isArray(value) ? value.map(String) : [];
    case "contact":
      return value?.name || "";
    case "ticket":
      return value?.id || value?.number ? String(value.number || value.id) : "";
    case "rating":
      return Number(value) ? String(value) : "";
    default:
      return value == null ? "" : String(value);
  }
}

function evaluateRule(rule, field, value) {
  if (!field) return true;
  if (rule.operator === "filled") return !isFieldValueEmpty(field, value);
  if (rule.operator === "empty") return isFieldValueEmpty(field, value);
  const actual = comparableValue(field, value);
  const expected = String(rule.value ?? "")
    .trim()
    .toLowerCase();
  if (Array.isArray(actual)) {
    const list = actual.map((v) => v.trim().toLowerCase());
    if (rule.operator === "not_equals") return !list.includes(expected);
    return list.includes(expected);
  }
  const text = String(actual).trim().toLowerCase();
  switch (rule.operator) {
    case "not_equals":
      return text !== expected;
    case "contains":
      return expected ? text.includes(expected) : true;
    case "gt":
    case "lt": {
      const a = Number(String(actual).replace(",", "."));
      const b = Number(expected.replace(",", "."));
      if (!Number.isFinite(a) || !Number.isFinite(b) || text === "") return false;
      return rule.operator === "gt" ? a > b : a < b;
    }
    default:
      return text === expected;
  }
}

/** L'élément (champ ou étape) est-il affiché avec les valeurs actuelles ? */
export function isVisible(visibleWhen, template, values) {
  if (!visibleWhen?.rules?.length) return true;
  const byId = Object.fromEntries(templateFields(template).map((f) => [f.id, f]));
  const results = visibleWhen.rules.map((rule) =>
    evaluateRule(rule, byId[rule.fieldId], values?.[rule.fieldId]),
  );
  return visibleWhen.match === "any" ? results.some(Boolean) : results.every(Boolean);
}

/** Sections affichées, chacune réduite à ses champs affichés (dépendances en cascade). */
export function visibleSections(template, values) {
  const hidden = new Set();
  const effective = { ...(values || {}) };
  const out = [];
  (template?.sections || []).forEach((section) => {
    // Un champ masqué compte comme vide pour les conditions qui suivent.
    if (!isVisible(section.visibleWhen, template, effective)) {
      section.fields.forEach((field) => {
        hidden.add(field.id);
        effective[field.id] = undefined;
      });
      return;
    }
    const fields = section.fields.filter((field) => {
      const shown = isVisible(field.visibleWhen, template, effective);
      if (!shown) {
        hidden.add(field.id);
        effective[field.id] = undefined;
      }
      return shown;
    });
    out.push({ ...section, fields });
  });
  return out;
}

/** Champs placés avant `targetId` (champ) ou avant la section `sectionId`, utilisables en condition. */
export function conditionSourceFields(template, { fieldId = null, sectionId = null } = {}) {
  const out = [];
  for (const section of template?.sections || []) {
    if (sectionId && section.id === sectionId) break;
    let stop = false;
    for (const field of section.fields) {
      if (fieldId && field.id === fieldId) {
        stop = true;
        break;
      }
      if (CONDITION_SOURCE_TYPES.has(field.type)) out.push({ field, section });
    }
    if (stop) break;
  }
  return out;
}

export function normalizeTemplate(raw) {
  if (!raw || typeof raw !== "object") return null;
  const sections = Array.isArray(raw.sections) ? raw.sections : [];
  return {
    id: String(raw.id || ""),
    label: String(raw.label || ""),
    description: String(raw.description || ""),
    icon: String(raw.icon || "mdi:file-document-edit-outline"),
    enabled: raw.enabled !== false,
    sections: sections.map((section) => ({
      id: String(section?.id || makeId("sec")),
      title: String(section?.title || ""),
      description: String(section?.description || ""),
      visibleWhen: normalizeVisibleWhen(section?.visibleWhen),
      fields: (Array.isArray(section?.fields) ? section.fields : [])
        .filter((field) => field && DEF_BY_TYPE[field.type])
        .map((field) => ({
          id: String(field.id || makeId("fld")),
          type: field.type,
          label: String(field.label || field.type),
          required: Boolean(field.required),
          help: String(field.help || ""),
          placeholder: String(field.placeholder || ""),
          width: field.width === "half" ? "half" : "full",
          options: Array.isArray(field.options) ? field.options.map(String) : [],
          config: { ...defaultConfig(field.type), ...(field.config || {}) },
          visibleWhen: normalizeVisibleWhen(field.visibleWhen),
        })),
    })),
  };
}

export function templateFields(template) {
  return (template?.sections || []).flatMap((section) => section.fields || []);
}

export function findTemplateField(template, type) {
  return templateFields(template).find((field) => field.type === type) || null;
}

/** Le rapport est-il rattaché à une entreprise (champ « Entreprise » présent) ? */
export function templateHasClient(template) {
  return Boolean(findTemplateField(template, "client"));
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function nowLocalDateTime() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
}

export const LIST_MODES = ["free", "fixed", "mixed"];

/** Mode de liste d'un bloc opérations / check-list (ancien modèle : déduit des éléments). */
export function listModeOf(field) {
  const mode = field?.config?.listMode;
  if (LIST_MODES.includes(mode)) return mode;
  return (field?.config?.items || []).length ? "mixed" : "free";
}

export function createOperationRow(description = "", preset = false) {
  return { id: makeId("op"), description, observations: "", status: "", preset };
}

export function createMaterialRow() {
  return { id: makeId("mat"), qte: "1", reference: "", serial: "", operation: "" };
}

export function createChecklistRow(label = "", preset = false) {
  return { id: makeId("chk"), label, done: false, preset };
}

function initialValueFor(field, { client, technicianName }) {
  const config = field.config || {};
  switch (field.type) {
    case "client":
      return client
        ? { id: client.id ?? client.uuid ?? null, name: client.name || client.nom || "" }
        : null;
    case "technician":
      return config.defaultCurrentUser !== false ? technicianName || "" : "";
    case "date":
      return config.defaultToday !== false ? todayIso() : "";
    case "datetime":
      return config.defaultToday !== false ? nowLocalDateTime() : "";
    case "multiselect":
      return [];
    case "yesno":
      return null;
    case "rating":
      return 0;
    case "operations": {
      const items = listModeOf(field) === "free" ? [] : config.items || [];
      return items.length
        ? items.map((label) => createOperationRow(label, true))
        : [createOperationRow()];
    }
    case "materials":
      return [];
    case "checklist":
      return (listModeOf(field) === "free" ? [] : config.items || []).map((label) =>
        createChecklistRow(label, true),
      );
    case "photos":
      return [];
    case "signature":
      return { image: "", name: "" };
    case "ticket":
      return { id: null, number: "", followUp: config.followUp !== false };
    case "contact":
      return { id: null, name: "", email: "" };
    case "info":
      return null;
    default:
      return "";
  }
}

export function buildInitialValues(template, context = {}) {
  const values = {};
  templateFields(template).forEach((field) => {
    values[field.id] = initialValueFor(field, context);
  });
  return values;
}

/** Valeurs enregistrées par-dessus les valeurs initiales (champs ajoutés depuis : valeur par défaut). */
export function mergeValues(initial, saved) {
  if (!saved || typeof saved !== "object") return initial;
  const next = { ...initial };
  Object.keys(initial).forEach((key) => {
    if (saved[key] !== undefined) next[key] = saved[key];
  });
  return next;
}

export function isFieldValueEmpty(field, value) {
  switch (field.type) {
    case "info":
      return false;
    case "client":
      return !value || (!value.id && !String(value.name || "").trim());
    case "contact":
      return !value || !String(value.name || "").trim();
    case "ticket":
      return !value || (!value.id && !String(value.number || "").trim());
    case "multiselect":
      return !Array.isArray(value) || value.length === 0;
    case "yesno":
      return value !== true && value !== false;
    case "rating":
      return !Number(value);
    case "operations":
      return !(Array.isArray(value) && value.some((row) => String(row.description || "").trim()));
    case "materials":
      return !(
        Array.isArray(value) &&
        value.some((row) => String(row.reference || "").trim() || String(row.serial || "").trim())
      );
    case "checklist": {
      const rows = (Array.isArray(value) ? value : []).filter((row) =>
        String(row.label || "").trim(),
      );
      // « Toutes les cases » : chaque élément doit être coché.
      if (field.config?.requireMode === "all") {
        return !rows.length || rows.some((row) => !row.done);
      }
      return !rows.some((row) => row.done);
    }
    case "photos":
      return !Array.isArray(value) || value.length === 0;
    case "signature":
      return !value || !value.image;
    default:
      return !String(value ?? "").trim();
  }
}

/** Premier champ obligatoire non rempli d'une section, ou null. */
/** `section` doit être une section déjà filtrée par visibleSections (champs masqués exclus). */
export function findMissingRequiredField(section, values) {
  return (
    (section?.fields || []).find(
      (field) => field.required && isFieldValueEmpty(field, values?.[field.id]),
    ) || null
  );
}

export function isSectionComplete(section, values) {
  return !findMissingRequiredField(section, values);
}

export function buildDefaultSaveName(templateLabel, clientLabel) {
  const date = new Date().toLocaleDateString("fr-FR").replace(/\//g, "-");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return [templateLabel, clientLabel, date, suffix].filter(Boolean).join(" · ");
}

/** Période affichée dans la bibliothèque : première date saisie, sinon aujourd'hui. */
export function buildCustomReportPeriod(template, values) {
  const dateField = templateFields(template).find(
    (field) => (field.type === "date" || field.type === "datetime") && values?.[field.id],
  );
  const raw = dateField ? String(values[dateField.id]) : todayIso();
  return raw.slice(0, 10);
}

export function serializeCustomSavePayload({ template, client, values }) {
  const clientValue = values?.[findTemplateField(template, "client")?.id] || null;
  const clientId = clientValue?.id ?? client?.id ?? client?.uuid ?? null;
  const clientName = clientValue?.name || client?.name || client?.nom || "";
  return {
    config: {
      reportType: CUSTOM_REPORT_TYPE,
      templateId: template.id,
      templateLabel: template.label,
      templateIcon: template.icon,
      // Copie du modèle : le rapport reste lisible même si le modèle change ensuite.
      template,
      client: clientId ? { id: clientId, name: clientName, nom: clientName } : null,
    },
    data: {
      reportType: CUSTOM_REPORT_TYPE,
      custom: { templateId: template.id, values },
    },
  };
}

export function isDuplicateSaveResult(result) {
  if (!result || result.success !== false) return false;
  const message = String(result.message || result.error || "").toLowerCase();
  return (
    message.includes("déjà enregistré") ||
    message.includes("already exists") ||
    message.includes("existiert bereits") ||
    message.includes("esiste già") ||
    message.includes("ya existe")
  );
}
