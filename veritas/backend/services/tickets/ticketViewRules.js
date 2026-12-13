const TICKET_VIEW_FIELDS = new Set([
  "title",
  "description",
  "type",
  "section",
  "category",
  "status",
  "priority",
  "channel",
  "client_id",
  "assigned",
  "assigned_user_id",
  "pending_validator_user_id",
  "requester_contact_id",
  "requester_user_id",
  "ticket_number",
  "tags",
  "is_major_incident",
  "sla_breached",
  "needs_planning",
]);
const TICKET_VIEW_OPERATORS = new Set([
  "contains",
  "not_contains",
  "equals",
  "not_equals",
  "starts_with",
  "ends_with",
  "in",
  "not_in",
  "is_empty",
  "is_not_empty",
]);
import {
  normalizeFilterRoot,
  validateFilterTreeNodes,
  collectRuleNodes,
} from "./ticketViewFilterTree.js";
function normalizeRules(rules = {}) {
  const raw = rules && typeof rules === "object" ? rules : {};
  const filterRoot = normalizeFilterRoot(raw.filterRoot, raw);
  const legacyCriteria = collectRuleNodes(filterRoot).map(({ field, operator, value }) => ({
    field,
    operator,
    value,
  }));
  const criteriaFromRaw = Array.isArray(raw.criteria) ? raw.criteria.filter(Boolean) : [];
  const hasFilterTreeRules = (filterRoot?.children || []).length > 0;
  const criteria = hasFilterTreeRules
    ? legacyCriteria
    : criteriaFromRaw.length > 0
      ? criteriaFromRaw
      : legacyCriteria;
  return {
    matchMode: raw.matchMode === "any" ? "any" : "all",
    viewMode: raw.viewMode === "trash" ? "trash" : "active",
    filterRoot,
    criteria,
  };
}
function parseListValue(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  }
  return String(value || "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}
function validateCriterion(criterion = {}) {
  const field = String(criterion?.field || "").trim();
  const operator = String(criterion?.operator || "contains").trim();
  if (!TICKET_VIEW_FIELDS.has(field)) {
    return `Invalid field: ${field || "(empty)"}`;
  }
  if (!TICKET_VIEW_OPERATORS.has(operator)) {
    return `Invalid operator: ${operator}`;
  }
  if (!["is_empty", "is_not_empty", "in", "not_in"].includes(operator)) {
    if (!String(criterion?.value ?? "").trim()) return "A value is required for this criterion";
  }
  if (["in", "not_in"].includes(operator) && parseListValue(criterion?.value).length === 0) {
    return "A value list is required";
  }
  return null;
}
function validateViewRules(rulesInput = {}) {
  const rules = normalizeRules(rulesInput);
  if (rules.filterRoot?.children?.length) {
    return validateFilterTreeNodes(rules.filterRoot, validateCriterion);
  }
  for (const criterion of rules.criteria) {
    const err = validateCriterion(criterion);
    if (err) return err;
  }
  return null;
}
export { normalizeRules, validateViewRules };
