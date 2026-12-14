import { pool } from "../database/db.js";
import { resolveEquipmentFamilyKey } from "./equipmentMonitoringAlerts.js";
import { ensureSupervisionAlertRulesSchema } from "../services/ensureSupervisionAlertRulesSchema.js";
const SINGLETON_ID = 1;
const SEVERITIES = new Set(["low", "normal", "high", "urgent"]);
/** Critères monitoring du centre (réconciliation après sync CheckMK). */
export const CENTRE_MONITORING_CRITERION_KEYS = ["monitor_critical", "monitor_warning", "no_data"];
/** Critères contrats / licences du centre. */
export const CENTRE_CONTRACT_CRITERION_KEYS = [
  "contract_expired",
  "contract_expiring",
  "contract_suspended",
  "license_expired",
  "license_expiring",
];
/** Garantie, licence de maintenance et batterie (par famille de périphérique). */
export const CENTRE_LIFECYCLE_CRITERION_KEYS = [
  "warranty_expired",
  "warranty_soon",
  "maintenance_expired",
  "maintenance_soon",
  "battery_expired",
  "battery_soon",
];
/** Critères des intégrations (antivirus, antispam, sauvegardes, Microsoft 365, UniFi). */
export const CENTRE_INTEGRATION_CRITERION_KEYS = [
  "av_threat",
  "av_outdated",
  "av_unprotected",
  "av_policy",
  "antispam_inactive",
  "licences_over",
  "m365_admin_mfa",
  "m365_secure_score",
  "backup_late",
  "unifi_offline",
  "integration_stale",
];
/** Tous les critères exposés dans le panneau « règles du centre ». */
export const CENTRE_CRITERION_KEYS = [
  ...CENTRE_MONITORING_CRITERION_KEYS,
  ...CENTRE_LIFECYCLE_CRITERION_KEYS,
  ...CENTRE_CONTRACT_CRITERION_KEYS,
  ...CENTRE_INTEGRATION_CRITERION_KEYS,
];
/** Critères retirés : plus évalués, plus créés, alertes ouvertes auto-résolues. */
// « unmapped » : un équipement pas encore relié à Checkmk est une tâche de configuration
// (assistant de mapping), pas une panne ; il ne crée plus d'alerte ni de ticket.
export const RETIRED_SUPERVISION_CRITERION_KEYS = ["missing_ip", "unmapped"];
const RETIRED_CRITERION_SET = new Set(RETIRED_SUPERVISION_CRITERION_KEYS);
export function isRetiredSupervisionCriterion(criterionKey) {
  return RETIRED_CRITERION_SET.has(String(criterionKey || "").trim());
}

export const SUPERVISION_ALERT_CRITERIA = [
  {
    key: "monitor_critical",
    label: "Critical",
    description: "Critical state reported by CheckMK or supervision.",
    families: [
      "servers",
      "stockage",
      "firewall",
      "switch",
      "wifi",
      "routeur",
      "internet",
      "toip",
      "alimentation",
    ],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "monitor_warning",
    label: "Warning",
    description: "Warning reported by CheckMK or supervision.",
    families: [
      "servers",
      "stockage",
      "firewall",
      "switch",
      "wifi",
      "routeur",
      "internet",
      "toip",
      "alimentation",
    ],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [],
  },
  {
    key: "agent_offline",
    label: "RMM agent offline",
    description:
      "RMM-managed endpoint with no inventory since the alert threshold (distinct from the RMM agent online status).",
    families: ["ordinateurs"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [
      {
        key: "minutes",
        type: "number",
        label: "Offline alert threshold (minutes)",
        min: 15,
        max: 43200,
        default: 2880,
        unit: "min",
      },
    ],
  },
  {
    key: "updates_pending",
    label: "Stale updates",
    description: "Pending Windows updates on an RMM endpoint.",
    families: ["ordinateurs"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "minPending",
        type: "number",
        label: "Minimum pending updates",
        min: 1,
        max: 500,
        default: 1,
      },
    ],
  },
  {
    key: "disk_critical",
    label: "Critical disk",
    description: "Critical disk usage on an RMM endpoint.",
    families: ["ordinateurs"],
    defaultEnabled: true,
    defaultSeverity: "urgent",
    parameters: [
      {
        key: "percent",
        type: "number",
        label: "Critical threshold (%)",
        min: 1,
        max: 100,
        default: 90,
        unit: "%",
      },
    ],
  },
  {
    key: "disk_warn",
    label: "Disk warning",
    description: "High disk usage on an RMM endpoint.",
    families: ["ordinateurs"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "percent",
        type: "number",
        label: "Warning threshold (%)",
        min: 1,
        max: 100,
        default: 80,
        unit: "%",
      },
    ],
  },
  {
    key: "unmapped",
    label: "Not mapped to supervision",
    description: "Eligible device with no link to a supervision integration (coverage alert).",
    families: ["servers", "stockage", "firewall", "switch", "wifi", "routeur", "internet", "toip"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [],
  },
  {
    key: "no_data",
    label: "No supervision data",
    description: "Device linked to a supervision integration but without recent data.",
    families: [
      "servers",
      "stockage",
      "firewall",
      "switch",
      "wifi",
      "routeur",
      "internet",
      "toip",
      "alimentation",
    ],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [],
  },
  {
    key: "warranty_expired",
    label: "Warranty expired",
    description: "Warranty end date has passed.",
    families: ["servers", "stockage", "firewall", "switch", "wifi", "routeur", "alimentation"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [],
  },
  {
    key: "warranty_soon",
    label: "Warranty expiring soon",
    description: "Warranty ends within the next days (configurable threshold).",
    families: ["servers", "stockage", "firewall", "switch", "wifi", "routeur", "alimentation"],
    defaultEnabled: true,
    defaultSeverity: "low",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days before expiration",
        min: 1,
        max: 365,
        default: 30,
        unit: "d",
      },
    ],
  },
  {
    key: "maintenance_expired",
    label: "Maintenance license expired",
    description: "Firewall maintenance contract has expired.",
    families: ["firewall", "servers", "stockage"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "maintenance_soon",
    label: "Maintenance license soon",
    description: "Firewall maintenance contract due for renewal.",
    families: ["firewall", "servers", "stockage"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days before expiration",
        min: 1,
        max: 365,
        default: 30,
        unit: "d",
      },
    ],
  },
  {
    key: "battery_expired",
    label: "Battery replacement needed",
    description: "UPS / battery out of service.",
    families: ["alimentation"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "battery_soon",
    label: "Battery to monitor",
    description: "UPS battery date is approaching.",
    families: ["alimentation"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days before expiration",
        min: 1,
        max: 365,
        default: 30,
        unit: "d",
      },
    ],
  },
  {
    key: "contract_expired",
    label: "MSP contract expired",
    description: "Company MSP contract end date has passed.",
    families: ["contrats"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "contract_expiring",
    label: "MSP contract expiring soon",
    description: "MSP contract ends within the configured number of days.",
    families: ["contrats"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days before expiration",
        min: 1,
        max: 365,
        default: 60,
        unit: "d",
      },
    ],
  },
  {
    key: "contract_suspended",
    label: "MSP contract suspended",
    description: "Company MSP contract is marked as suspended.",
    families: ["contrats"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "license_expired",
    label: "License / module expired",
    description: "A client license or module (antivirus, domain, SSL, etc.) has expired.",
    families: ["contrats"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "license_expiring",
    label: "License / module expiring soon",
    description: "A client license or module ends within the configured number of days.",
    families: ["contrats"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days before expiration",
        min: 1,
        max: 365,
        default: 60,
        unit: "d",
      },
    ],
  },
  // ── Intégrations (antivirus, antispam, sauvegardes, Microsoft 365, UniFi) ──
  {
    key: "av_threat",
    label: "Threat detected",
    description: "An endpoint is infected or a malware was detected.",
    families: ["antivirus"],
    defaultEnabled: true,
    defaultSeverity: "urgent",
    parameters: [],
  },
  {
    key: "av_outdated",
    label: "Agent or signatures out of date",
    description: "Endpoints whose antivirus agent or signatures are not up to date.",
    families: ["antivirus"],
    defaultEnabled: false,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "minEndpoints",
        type: "number",
        label: "From how many endpoints",
        min: 1,
        max: 1000,
        default: 1,
        unit: "",
      },
    ],
  },
  {
    key: "av_unprotected",
    label: "Unprotected endpoints",
    description: "Endpoints known by the antivirus console but not managed (no agent).",
    families: ["antivirus"],
    defaultEnabled: false,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "minEndpoints",
        type: "number",
        label: "From how many endpoints",
        min: 1,
        max: 1000,
        default: 1,
        unit: "",
      },
    ],
  },
  {
    key: "av_policy",
    label: "Policy not applied",
    description: "Endpoints whose security policy is not applied.",
    families: ["antivirus"],
    defaultEnabled: false,
    defaultSeverity: "low",
    parameters: [],
  },
  {
    key: "antispam_inactive",
    label: "Protection inactive",
    description: "The antispam service of the client is not active.",
    families: ["antispam"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "licences_over",
    label: "More licences used than purchased",
    description: "The client uses more licences than it has.",
    families: ["antivirus", "antispam", "microsoft365"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [],
  },
  {
    key: "m365_admin_mfa",
    label: "Administrators without MFA",
    description: "Microsoft 365 administrator accounts without multi-factor authentication.",
    families: ["microsoft365"],
    defaultEnabled: false,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "m365_secure_score",
    label: "Low Secure Score",
    description: "The Microsoft Secure Score is below the threshold.",
    families: ["microsoft365"],
    defaultEnabled: false,
    defaultSeverity: "low",
    parameters: [
      {
        key: "percent",
        type: "number",
        label: "Below (%)",
        min: 1,
        max: 100,
        default: 40,
        unit: "%",
      },
    ],
  },
  {
    key: "backup_late",
    label: "Backup late",
    description: "No backup since the configured number of hours.",
    families: ["sauvegardes"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [
      {
        key: "hours",
        type: "number",
        label: "Hours without backup",
        min: 1,
        max: 720,
        default: 36,
        unit: "h",
      },
    ],
  },
  {
    key: "unifi_offline",
    label: "Device offline",
    description: "A UniFi console, gateway, switch or access point is offline.",
    families: ["unifi"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [],
  },
  {
    key: "integration_stale",
    label: "Data not synchronised",
    description:
      "The integration data is older than the configured number of days. Beyond that, the other alerts of the source are not evaluated.",
    families: ["antivirus", "antispam", "microsoft365"],
    defaultEnabled: false,
    defaultSeverity: "low",
    parameters: [
      { key: "days", type: "number", label: "Days", min: 1, max: 90, default: 7, unit: "d" },
    ],
  },
];
export const SUPERVISION_FAMILIES = [
  {
    key: "ordinateurs",
    label: "Computers",
  },
  {
    key: "servers",
    label: "Servers",
  },
  {
    key: "stockage",
    label: "Storage",
  },
  {
    key: "firewall",
    label: "Firewalls",
  },
  {
    key: "switch",
    label: "Switch",
  },
  {
    key: "wifi",
    label: "Wi‑Fi AP",
  },
  {
    key: "routeur",
    label: "Router / SD-WAN",
  },
  {
    key: "internet",
    label: "Internet",
  },
  {
    key: "toip",
    label: "TOIP",
  },
  {
    key: "alimentation",
    label: "Power",
  },
  {
    key: "contrats",
    label: "Contracts",
  },
  { key: "antivirus", label: "Antivirus" },
  { key: "antispam", label: "Antispam" },
  { key: "sauvegardes", label: "Backups" },
  { key: "microsoft365", label: "Microsoft 365" },
  { key: "unifi", label: "UniFi" },
];
const criteriaByKey = new Map(SUPERVISION_ALERT_CRITERIA.map((c) => [c.key, c]));
export function getCriteriaForFamily(familyKey) {
  const key = String(familyKey || "").toLowerCase();
  return SUPERVISION_ALERT_CRITERIA.filter((c) => c.families.includes(key));
}
function defaultParametersForCriterion(meta) {
  const params = {};
  for (const field of meta?.parameters || []) {
    params[field.key] = field.default;
  }
  return params;
}
export function buildDefaultRuleValue(criterionKeyOrMeta) {
  const meta =
    typeof criterionKeyOrMeta === "string"
      ? criteriaByKey.get(criterionKeyOrMeta)
      : criterionKeyOrMeta;
  if (!meta) {
    return {
      enabled: true,
      parameters: {},
      severity: "normal",
      supportFormId: null,
      subjectFieldKey: null,
      descriptionFieldKey: null,
    };
  }
  return {
    enabled: Boolean(meta.defaultEnabled),
    parameters: defaultParametersForCriterion(meta),
    severity: SEVERITIES.has(meta.defaultSeverity) ? meta.defaultSeverity : "normal",
    supportFormId: null,
    subjectFieldKey: null,
    descriptionFieldKey: null,
  };
}
function clampNumber(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n)) return field.default;
  let out = n;
  if (field.min != null) out = Math.max(field.min, out);
  if (field.max != null) out = Math.min(field.max, out);
  return Math.round(out);
}
export function normalizeRuleValue(raw, criterionKey) {
  const meta = criteriaByKey.get(criterionKey);
  const defaults = buildDefaultRuleValue(meta || criterionKey);
  if (typeof raw === "boolean") {
    return {
      ...defaults,
      enabled: raw,
    };
  }
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const parameters = {
    ...defaults.parameters,
  };
  for (const field of meta?.parameters || []) {
    if (raw.parameters?.[field.key] != null) {
      parameters[field.key] = clampNumber(raw.parameters[field.key], field);
    } else if (raw[field.key] != null) {
      parameters[field.key] = clampNumber(raw[field.key], field);
    }
  }
  const severity = SEVERITIES.has(String(raw.severity || "").toLowerCase())
    ? String(raw.severity).toLowerCase()
    : defaults.severity;
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : defaults.enabled,
    parameters,
    severity,
    supportFormId:
      raw.supportFormId != null && String(raw.supportFormId).trim() !== ""
        ? String(raw.supportFormId).trim()
        : null,
    subjectFieldKey:
      raw.subjectFieldKey != null && String(raw.subjectFieldKey).trim() !== ""
        ? String(raw.subjectFieldKey).trim()
        : null,
    descriptionFieldKey:
      raw.descriptionFieldKey != null && String(raw.descriptionFieldKey).trim() !== ""
        ? String(raw.descriptionFieldKey).trim()
        : null,
  };
}
export function buildDefaultSupervisionAlertRules() {
  const rules = {};
  for (const family of SUPERVISION_FAMILIES) {
    rules[family.key] = {};
    for (const criterion of getCriteriaForFamily(family.key)) {
      rules[family.key][criterion.key] = buildDefaultRuleValue(criterion);
    }
  }
  return rules;
}
function mergeStoredRules(stored) {
  const defaults = buildDefaultSupervisionAlertRules();
  const input = stored && typeof stored === "object" ? stored : {};
  const merged = {};
  for (const family of SUPERVISION_FAMILIES) {
    merged[family.key] = {};
    const inputFamily =
      input[family.key] && typeof input[family.key] === "object" ? input[family.key] : {};
    for (const criterion of getCriteriaForFamily(family.key)) {
      const raw =
        inputFamily[criterion.key] !== undefined
          ? inputFamily[criterion.key]
          : defaults[family.key][criterion.key];
      merged[family.key][criterion.key] = normalizeRuleValue(raw, criterion.key);
    }
  }
  return merged;
}
export function getSupervisionCriterionRule(familyKey, criterionKey, rules) {
  const family = String(familyKey || "").toLowerCase();
  const criterion = String(criterionKey || "");
  const raw = rules?.[family]?.[criterion];
  return normalizeRuleValue(raw, criterion);
}
export function isSupervisionCriterionEnabled(familyKey, criterionKey, rules) {
  return getSupervisionCriterionRule(familyKey, criterionKey, rules).enabled;
}
/**
 * Priorité des alertes Checkmk : elle suit l'état Checkmk (critique → haute, warning →
 * normale) et ne se règle plus dans Veritas ; les autres critères gardent leur réglage.
 */
const CHECKMK_FIXED_SEVERITY = { monitor_critical: "high", monitor_warning: "normal" };
export function getSupervisionCriterionSeverity(familyKey, criterionKey, rules) {
  const fixed = CHECKMK_FIXED_SEVERITY[String(criterionKey || "")];
  if (fixed) return fixed;
  return getSupervisionCriterionRule(familyKey, criterionKey, rules).severity;
}
export function getSupervisionCriterionParameters(familyKey, criterionKey, rules) {
  return getSupervisionCriterionRule(familyKey, criterionKey, rules).parameters;
}
export function getOfflineAlertThresholdMinutesFromRules(rules) {
  const params = getSupervisionCriterionParameters("ordinateurs", "agent_offline", rules);
  const minutes = Number(params?.minutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : 2880;
}
export function getEvaluationThresholdsFromRules(familyKey, rules) {
  const family = String(familyKey || "").toLowerCase();
  return {
    offlineAlertThresholdMinutes: getOfflineAlertThresholdMinutesFromRules(rules),
    diskCriticalPercent:
      Number(getSupervisionCriterionParameters(family, "disk_critical", rules)?.percent) || 90,
    diskWarnPercent:
      Number(getSupervisionCriterionParameters(family, "disk_warn", rules)?.percent) || 80,
    updatesMinPending:
      Number(getSupervisionCriterionParameters(family, "updates_pending", rules)?.minPending) || 1,
    warrantySoonDays:
      Number(getSupervisionCriterionParameters(family, "warranty_soon", rules)?.days) || 30,
    maintenanceSoonDays:
      Number(getSupervisionCriterionParameters(family, "maintenance_soon", rules)?.days) || 30,
    batterySoonDays:
      Number(getSupervisionCriterionParameters(family, "battery_soon", rules)?.days) || 30,
  };
}
let rulesCache = null;
let rulesCacheAt = 0;
const CACHE_TTL_MS = 5000;

export async function getSupervisionAlertRules({ fresh = false } = {}) {
  if (!fresh && rulesCache && Date.now() - rulesCacheAt < CACHE_TTL_MS) {
    return rulesCache;
  }
  const ready = await ensureSupervisionAlertRulesSchema();
  if (!ready) {
    const defaults = buildDefaultSupervisionAlertRules();
    rulesCache = defaults;
    rulesCacheAt = Date.now();
    return defaults;
  }
  const result = await pool.query(
    `SELECT data FROM v_b_supervision_alert_rules_config WHERE id = $1 LIMIT 1`,
    [SINGLETON_ID],
  );
  const merged = mergeStoredRules(result.rows[0]?.data);
  rulesCache = merged;
  rulesCacheAt = Date.now();
  return merged;
}
export async function saveSupervisionAlertRules(rules) {
  const ready = await ensureSupervisionAlertRulesSchema();
  if (!ready) {
    const err = new Error("Supervision alert rules table is missing. Run schema migrations.");
    err.status = 503;
    throw err;
  }
  const merged = mergeStoredRules(rules);
  await pool.query(
    `INSERT INTO v_b_supervision_alert_rules_config (id, data, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
    [SINGLETON_ID, JSON.stringify(merged)],
  );
  rulesCache = merged;
  rulesCacheAt = Date.now();
  return merged;
}
export function resolveCriterionFromMonitorStatus(monitorStatus, source = "checkmk") {
  const status = String(monitorStatus || "").toLowerCase();
  if (status === "critical") return "monitor_critical";
  if (status === "warning") return "monitor_warning";
  if (status === "offline") return source === "rmm" ? "agent_offline" : "monitor_critical";
  if (status === "unmapped") return "unmapped";
  if (status === "no_data") return "no_data";
  return null;
}
export function resolveEquipmentFamilyFromType(type) {
  return resolveEquipmentFamilyKey(type);
}
export async function isSupervisionAlertAllowed({
  equipmentFamily,
  monitorStatus,
  source = "checkmk",
  criterionKey = null,
}) {
  const rules = await getSupervisionAlertRules();
  const family = String(equipmentFamily || "").toLowerCase();
  const key = criterionKey || resolveCriterionFromMonitorStatus(monitorStatus, source);
  if (!key) return true;
  if (isRetiredSupervisionCriterion(key)) return false;
  return isSupervisionCriterionEnabled(family, key, rules);
}
export function getSupervisionAlertRulesPayload(rules) {
  return {
    families: SUPERVISION_FAMILIES,
    criteria: SUPERVISION_ALERT_CRITERIA,
    rules: rules || buildDefaultSupervisionAlertRules(),
  };
}
