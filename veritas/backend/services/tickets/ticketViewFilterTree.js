function createFilterId(prefix = "node") {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}
function buildEmptyFilterRoot() {
  return {
    type: "group",
    id: createFilterId("root"),
    children: [],
  };
}
function normalizeConnector(value) {
  return value === "or" ? "or" : "and";
}
function normalizeRuleNode(raw, index) {
  if (!raw || raw.type === "group") return null;
  const rule = {
    type: "rule",
    id: String(raw.id || createFilterId("rule")),
    field: String(raw.field || "title").trim(),
    operator: String(raw.operator || "contains").trim(),
    value: raw.value ?? "",
  };
  if (index > 0) rule.connector = normalizeConnector(raw.connector);
  return rule;
}
function normalizeGroupNode(raw, { isRoot = false } = {}) {
  if (!raw || typeof raw !== "object") return buildEmptyFilterRoot();
  const children = Array.isArray(raw.children) ? raw.children : [];
  const normalizedChildren = children
    .map((child, index) => {
      if (child?.type === "group") {
        const group = normalizeGroupNode(child);
        if (index > 0) group.connector = normalizeConnector(child.connector);
        return group;
      }
      return normalizeRuleNode(child, index);
    })
    .filter(Boolean);
  const group = {
    type: "group",
    id: String(raw.id || createFilterId(isRoot ? "root" : "group")),
    children: normalizedChildren,
  };
  if (!isRoot && raw.connector) group.connector = normalizeConnector(raw.connector);
  return group;
}
function legacyRulesToFilterRoot(rules = {}) {
  const criteria = Array.isArray(rules?.criteria) ? rules.criteria : [];
  const connector = rules?.matchMode === "any" ? "or" : "and";
  return {
    type: "group",
    id: createFilterId("root"),
    children: criteria.map((criterion, index) => {
      const rule = normalizeRuleNode(
        {
          ...criterion,
          id: criterion.id || createFilterId("rule"),
        },
        index,
      );
      if (index > 0) rule.connector = connector;
      return rule;
    }),
  };
}
export function normalizeFilterRoot(rawRoot, legacyRules = {}) {
  if (rawRoot?.type === "group") {
    return normalizeGroupNode(rawRoot, {
      isRoot: true,
    });
  }
  return legacyRulesToFilterRoot(legacyRules);
}
function walkFilterTree(filterRoot, visitor) {
  if (!filterRoot) return;
  if (filterRoot.type === "group") {
    (filterRoot.children || []).forEach((child) => {
      visitor(child, filterRoot);
      if (child.type === "group") walkFilterTree(child, visitor);
    });
  }
}
export function collectRuleNodes(filterRoot) {
  const rules = [];
  walkFilterTree(filterRoot, (node) => {
    if (node.type === "rule") rules.push(node);
  });
  return rules;
}
export function validateFilterTreeNodes(filterRoot, validateCriterion) {
  const root = normalizeFilterRoot(filterRoot);
  let error = null;
  walkFilterTree(root, (node) => {
    if (error || node.type !== "rule") return;
    error = validateCriterion(node);
  });
  return error;
}
