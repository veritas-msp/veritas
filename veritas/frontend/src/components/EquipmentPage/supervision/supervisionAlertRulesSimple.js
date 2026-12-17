/**
 * Règles d'alerte simplifiées (Administration › Règles d'alerte), en 3 blocs :
 * supervision Checkmk, agents RMM, échéances.
 *
 * Le stockage ne change pas (arbre famille → critère → { enabled, parameters, severity,
 * supportFormId… }) : chaque réglage simple lit et écrit un ou plusieurs critères, sur une
 * ou plusieurs familles. Les seuils de supervision se règlent dans Checkmk, pas ici.
 */
import { SUPERVISION_ALERT_CRITERIA, isRuleEnabled } from "./supervisionAlertRulesConfig";

/** Familles supervisées par Checkmk (une ligne chacune dans le bloc 1). */
export const CHECKMK_FAMILIES = [
  "servers",
  "stockage",
  "firewall",
  "switch",
  "wifi",
  "routeur",
  "internet",
  "toip",
  "alimentation",
];

/** Colonnes du bloc Checkmk : un critère chacune. */
export const CHECKMK_COLUMNS = ["monitor_critical", "monitor_warning", "no_data"];

/**
 * Bloc agents RMM (postes et serveurs) : un critère et son paramètre éventuel par ligne.
 * `scale` : le paramètre est stocké dans une unité plus fine que celle affichée (minutes → heures).
 */
export const RMM_ROWS = [
  { criterion: "agent_offline", param: "minutes", scale: 60 },
  { criterion: "disk_critical", param: "percent" },
  { criterion: "disk_warn", param: "percent" },
  { criterion: "updates_pending", param: "minPending" },
  { criterion: "updates_security_overdue", param: "days" },
  { criterion: "updates_scan_stale", param: "hours" },
  { criterion: "updates_reboot_pending", param: "days" },
  { criterion: "updates_install_failed", param: null },
];

/** Bloc échéances : un type par ligne, « expiré » + « bientôt » (délai en jours). */
export const DEADLINE_ROWS = [
  { id: "warranty", criteria: ["warranty_expired", "warranty_soon"], soon: "warranty_soon" },
  {
    id: "maintenance",
    criteria: ["maintenance_expired", "maintenance_soon"],
    soon: "maintenance_soon",
  },
  { id: "battery", criteria: ["battery_expired", "battery_soon"], soon: "battery_soon" },
  {
    id: "contract",
    criteria: ["contract_expired", "contract_expiring", "contract_suspended"],
    soon: "contract_expiring",
  },
  { id: "license", criteria: ["license_expired", "license_expiring"], soon: "license_expiring" },
];

/** Critères dont le formulaire de ticket se règle d'un coup, par bloc. */
export const BLOCK_CRITERIA = {
  checkmk: CHECKMK_COLUMNS,
  rmm: RMM_ROWS.map((row) => row.criterion),
  deadlines: DEADLINE_ROWS.flatMap((row) => row.criteria),
};

const META = new Map(SUPERVISION_ALERT_CRITERIA.map((c) => [c.key, c]));

/** Familles où un critère existe (d'après le catalogue). */
function familiesOf(criterion) {
  return META.get(criterion)?.families || [];
}

/**
 * Toutes les cases (famille, critère) touchées par une liste de critères.
 * @param {string[]} criteria
 * @param {string[] | null} [families]
 */
function cellsFor(criteria, families = null) {
  const cells = [];
  for (const criterion of criteria) {
    for (const family of familiesOf(criterion)) {
      if (families && !families.includes(family)) continue;
      cells.push([family, criterion]);
    }
  }
  return cells;
}

/**
 * Vrai si au moins une des cases est active.
 * @param {any} rules
 * @param {string[]} criteria
 * @param {string[] | null} [families]
 */
export function isAnyEnabled(rules, criteria, families = null) {
  return cellsFor(criteria, families).some(([f, c]) => isRuleEnabled(rules?.[f]?.[c]));
}

function patchCells(rules, cells, patch) {
  const next = { ...(rules || {}) };
  for (const [family, criterion] of cells) {
    const current =
      next[family]?.[criterion] && typeof next[family][criterion] === "object"
        ? next[family][criterion]
        : { enabled: false, parameters: {} };
    next[family] = { ...(next[family] || {}), [criterion]: patch(current) };
  }
  return next;
}

/**
 * Active ou coupe une liste de critères (sur leurs familles, ou sur celles données).
 * @param {any} rules
 * @param {string[]} criteria
 * @param {boolean} enabled
 * @param {string[] | null} [families]
 */
export function setEnabled(rules, criteria, enabled, families = null) {
  return patchCells(rules, cellsFor(criteria, families), (rule) => ({
    ...rule,
    enabled: Boolean(enabled),
  }));
}

/** Valeur d'un paramètre (première famille qui l'a), sinon la valeur par défaut. */
export function readParam(rules, criterion, param) {
  for (const family of familiesOf(criterion)) {
    const value = rules?.[family]?.[criterion]?.parameters?.[param];
    if (value != null && value !== "") return Number(value);
  }
  const field = (META.get(criterion)?.parameters || []).find((p) => p.key === param);
  return field?.default ?? null;
}

/** Bornes d'un paramètre d'après le catalogue, dans l'unité affichée (`scale`). */
export function paramBounds(criterion, param, scale = 1) {
  const field = (META.get(criterion)?.parameters || []).find((p) => p.key === param);
  return {
    min: field?.min != null ? Math.max(1, Math.ceil(field.min / scale)) : 1,
    max: field?.max != null ? Math.floor(field.max / scale) : 100,
  };
}

/** Même paramètre sur toutes les familles du critère, borné par le catalogue. */
export function setParam(rules, criterion, param, value) {
  const field = (META.get(criterion)?.parameters || []).find((p) => p.key === param);
  let n = Number(value);
  if (!Number.isFinite(n)) n = field?.default ?? 0;
  if (field?.min != null) n = Math.max(field.min, n);
  if (field?.max != null) n = Math.min(field.max, n);
  return patchCells(rules, cellsFor([criterion]), (rule) => ({
    ...rule,
    parameters: { ...(rule.parameters || {}), [param]: n },
  }));
}

/**
 * Formulaire de ticket d'un bloc (ou d'une famille) : l'id commun à toutes ses cases, "" si aucun,
 * ou null quand les cases n'ont pas toutes le même (réglage hérité de l'ancienne grille).
 * @param {any} rules
 * @param {string[]} criteria
 * @param {string[] | null} [families]
 */
export function readForm(rules, criteria, families = null) {
  const values = new Set(
    cellsFor(criteria, families).map(([f, c]) => String(rules?.[f]?.[c]?.supportFormId || "")),
  );
  if (values.size === 0) return "";
  return values.size === 1 ? [...values][0] : null;
}

/**
 * Même formulaire pour tout le bloc (ou la famille) ; les champs sujet / description repassent en auto.
 * @param {any} rules
 * @param {string[]} criteria
 * @param {string | null} formId
 * @param {string[] | null} [families]
 */
export function setForm(rules, criteria, formId, families = null) {
  const id = formId ? String(formId) : null;
  return patchCells(rules, cellsFor(criteria, families), (rule) => ({
    ...rule,
    supportFormId: id,
    subjectFieldKey: null,
    descriptionFieldKey: null,
  }));
}
