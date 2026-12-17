import { resolveEquipmentFamilyForAlerts } from "../../../api/equipment/equipmentMonitoringAlerts";
import { ALERT_SOURCE_RULES, alertSourceRuleKey } from "./supervisionAlertProvenance";

const SEVERITIES = new Set(["low", "normal", "high", "urgent"]);

/** Critères monitoring du centre (après sync CheckMK). */
const CENTRE_MONITORING_CRITERION_KEYS = ["monitor_critical", "monitor_warning", "no_data"];
/** Critères contrats / licences du centre. */
const CENTRE_CONTRACT_CRITERION_KEYS = [
  "contract_expired",
  "contract_expiring",
  "contract_suspended",
  "license_expired",
  "license_expiring",
];
/** Garantie, licence de maintenance et batterie (par famille). */
const CENTRE_LIFECYCLE_CRITERION_KEYS = [
  "warranty_expired",
  "warranty_soon",
  "maintenance_expired",
  "maintenance_soon",
  "battery_expired",
  "battery_soon",
];
/** Tous les critères du panneau « règles du centre ». */
const CENTRE_CRITERION_KEYS = [
  ...CENTRE_MONITORING_CRITERION_KEYS,
  ...CENTRE_LIFECYCLE_CRITERION_KEYS,
  ...CENTRE_CONTRACT_CRITERION_KEYS,
];

export const SUPERVISION_ALERT_CRITERIA = [
  {
    key: "monitor_critical",
    label: "Critical",
    description: "Critical state reported by CheckMK or monitoring.",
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
    description: "Warning reported by CheckMK or monitoring (e.g. Memory, Filesystem).",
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
    description: "RMM-managed endpoint with no inventory since the alert threshold.",
    families: ["ordinateurs", "servers"],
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
    label: "Pending updates",
    description: "Pending Windows updates on an RMM endpoint.",
    families: ["ordinateurs", "servers"],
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
    key: "updates_security_overdue",
    label: "Overdue security updates",
    description:
      "Windows security update still pending on an RMM endpoint this many days after Microsoft released it (agent 1.3+).",
    families: ["ordinateurs", "servers"],
    defaultEnabled: true,
    defaultSeverity: "high",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days since release",
        min: 1,
        max: 365,
        default: 30,
        unit: "d",
      },
    ],
  },
  {
    key: "updates_scan_stale",
    label: "Windows Update scan failing",
    description:
      "No successful Windows Update scan for this many hours (agent 1.3+, online): the pending list can no longer be trusted.",
    families: ["ordinateurs", "servers"],
    defaultEnabled: true,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "hours",
        type: "number",
        label: "Hours without a successful scan",
        min: 24,
        max: 720,
        default: 72,
        unit: "h",
      },
    ],
  },
  {
    key: "updates_reboot_pending",
    label: "Reboot pending",
    description: "Updates installed but waiting for a reboot for this many days.",
    families: ["ordinateurs", "servers"],
    defaultEnabled: false,
    defaultSeverity: "normal",
    parameters: [
      {
        key: "days",
        type: "number",
        label: "Days waiting for a reboot",
        min: 1,
        max: 90,
        default: 7,
        unit: "d",
      },
    ],
  },
  {
    key: "updates_install_failed",
    label: "Update installation failed",
    description:
      "A Windows update failed to install in the last 30 days and has not succeeded since (agent 1.3+).",
    families: ["ordinateurs", "servers"],
    defaultEnabled: false,
    defaultSeverity: "normal",
    parameters: [],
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
    label: "No monitoring data",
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
    defaultEnabled: false,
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
    description: "Warranty ends within the configured number of days.",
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
];

export const SUPERVISION_FAMILIES = [
  { key: "ordinateurs", label: "Computers", icon: "mdi:laptop" },
  { key: "servers", label: "Servers", icon: "mdi:server" },
  { key: "stockage", label: "Storage", icon: "mdi:nas" },
  { key: "firewall", label: "Firewalls", icon: "mdi:firewall" },
  { key: "switch", label: "Switch", icon: "mdi:switch" },
  { key: "wifi", label: "Wi‑Fi AP", icon: "mdi:wifi" },
  { key: "routeur", label: "Router / SD-WAN", icon: "mdi:router-wireless" },
  { key: "internet", label: "Internet", icon: "mdi:web" },
  { key: "toip", label: "TOIP", icon: "mdi:phone-voip" },
  { key: "alimentation", label: "Power", icon: "mdi:battery-charging" },
  { key: "contrats", label: "Contracts", icon: "mdi:file-document-alert-outline" },
];

const criteriaByKey = new Map(SUPERVISION_ALERT_CRITERIA.map((c) => [c.key, c]));

function defaultParametersForCriterion(meta) {
  const params = {};
  for (const field of meta?.parameters || []) {
    params[field.key] = field.default;
  }
  return params;
}

function buildDefaultRuleValue(criterionKeyOrMeta) {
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

function normalizeRuleValue(raw, criterionKey) {
  const meta = criteriaByKey.get(criterionKey);
  const defaults = buildDefaultRuleValue(meta || criterionKey);
  if (typeof raw === "boolean") {
    return { ...defaults, enabled: raw };
  }
  if (!raw || typeof raw !== "object") {
    return { ...defaults };
  }
  const parameters = { ...defaults.parameters };
  for (const field of meta?.parameters || []) {
    if (raw.parameters?.[field.key] != null) {
      const n = Number(raw.parameters[field.key]);
      parameters[field.key] = Number.isFinite(n) ? n : field.default;
    } else if (raw[field.key] != null) {
      const n = Number(raw[field.key]);
      parameters[field.key] = Number.isFinite(n) ? n : field.default;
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

export function isRuleEnabled(raw) {
  if (raw && typeof raw === "object") return Boolean(raw.enabled);
  return Boolean(raw);
}

export function normalizeRulesTree(
  rules,
  catalogCriteria = SUPERVISION_ALERT_CRITERIA,
  families = SUPERVISION_FAMILIES,
) {
  const criteriaList =
    Array.isArray(catalogCriteria) && catalogCriteria.length
      ? catalogCriteria
      : SUPERVISION_ALERT_CRITERIA;
  const familyList = Array.isArray(families) && families.length ? families : SUPERVISION_FAMILIES;
  const input = rules && typeof rules === "object" ? rules : {};
  const merged = {};
  for (const family of familyList) {
    const familyKey = family.key;
    merged[familyKey] = {};
    const inputFamily =
      input[familyKey] && typeof input[familyKey] === "object" ? input[familyKey] : {};
    const familyCriteria = criteriaList.filter(
      (c) => Array.isArray(c.families) && c.families.includes(familyKey),
    );
    for (const criterion of familyCriteria) {
      merged[familyKey][criterion.key] = normalizeRuleValue(
        inputFamily[criterion.key],
        criterion.key,
      );
    }
    merged[familyKey][FAMILY_MONITORED_KEY] = inputFamily[FAMILY_MONITORED_KEY] !== false;
  }
  merged[SOURCES_KEY] = normalizeSourceRules(input[SOURCES_KEY]);
  return merged;
}

/** Clé réservée de l'interrupteur « Surveiller ce type de matériel » (une par famille). */
const FAMILY_MONITORED_KEY = "__monitored";

/** Clé réservée, à la racine des règles, des réglages « Par provenance ». */
const SOURCES_KEY = "__sources";
const SOURCE_MIN_SEVERITIES = new Set(["warning", "critical"]);

function normalizeSourceRule(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const minSeverity = String(input.minSeverity || "").toLowerCase();
  return {
    enabled: input.enabled !== false,
    minSeverity: SOURCE_MIN_SEVERITIES.has(minSeverity) ? minSeverity : "warning",
    notify: input.notify !== false,
  };
}

/** Réglage complet de chaque provenance (tout, avec popup et son, par défaut). */
export function normalizeSourceRules(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const { key } of ALERT_SOURCE_RULES) out[key] = normalizeSourceRule(input[key]);
  return out;
}

/** `{ enabled, minSeverity, notify }` d'une provenance. */
export function getSourceRule(rules, sourceKey) {
  return normalizeSourceRule(rules?.[SOURCES_KEY]?.[sourceKey]);
}

/** Modifie une partie du réglage d'une provenance (`{ enabled }`, `{ notify }`…). */
export function setSourceRule(rules, sourceKey, patch) {
  const sources = normalizeSourceRules(rules?.[SOURCES_KEY]);
  return {
    ...(rules || {}),
    [SOURCES_KEY]: {
      ...sources,
      [sourceKey]: normalizeSourceRule({ ...sources[sourceKey], ...(patch || {}) }),
    },
  };
}

/**
 * Vrai quand l'alerte doit entrer dans la file sans popup ni son : son outil est réglé
 * « sans popup ni son » dans Règles d'alerte › Par provenance.
 */
export function isAlertSourceSilent(alert, rules) {
  const key = alertSourceRuleKey(alert);
  if (!key) return false;
  return !getSourceRule(rules, key).notify;
}

export function isFamilyMonitored(rules, familyKey) {
  return rules?.[familyKey]?.[FAMILY_MONITORED_KEY] !== false;
}

export function setFamilyMonitored(rules, familyKey, monitored) {
  return {
    ...(rules || {}),
    [familyKey]: { ...(rules?.[familyKey] || {}), [FAMILY_MONITORED_KEY]: Boolean(monitored) },
  };
}

export function buildDefaultMonitoringAlertRules() {
  return normalizeRulesTree(null);
}

export function resolveEquipmentFamilyKey(type) {
  return resolveEquipmentFamilyForAlerts(type);
}
