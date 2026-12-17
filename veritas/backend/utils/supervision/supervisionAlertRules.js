import { pool } from "../../database/db.js";
import { ensureSupervisionAlertRulesSchema } from "../../services/schema/ensureSupervisionAlertRulesSchema.js";
const SINGLETON_ID = 1;
const SEVERITIES = new Set(["low", "normal", "high", "urgent"]);
/** Garantie, licence de maintenance et batterie (par famille de périphérique). */
export const CENTRE_LIFECYCLE_CRITERION_KEYS = [
  "warranty_expired",
  "warranty_soon",
  "maintenance_expired",
  "maintenance_soon",
  "battery_expired",
  "battery_soon",
];
/** Critères retirés : plus évalués, plus créés, alertes ouvertes auto-résolues. */
// « unmapped » : un équipement pas encore relié à Checkmk est une tâche de configuration
// (assistant de mapping), pas une panne ; il ne crée plus d'alerte ni de ticket.
const RETIRED_SUPERVISION_CRITERION_KEYS = ["missing_ip", "unmapped"];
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
      "RMM-managed endpoint with no inventory since the alert threshold (distinct from the RMM agent online status). On a server also watched by Checkmk, Checkmk reports it instead.",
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
    label: "Stale updates",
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
];
const SUPERVISION_FAMILIES = [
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
];
/**
 * Provenance des alertes (Règles d'alerte › Par provenance) : l'outil qui lève l'alerte,
 * reconnu au préfixe de `queue_item_id` posé par chaque synchro. Les alertes de Veritas
 * lui-même (échéances d'inventaire, alerte test) n'en dépendent pas : elles ont leurs blocs.
 */
export const SUPERVISION_ALERT_SOURCES = [
  { key: "checkmk", label: "Checkmk", prefixes: ["mk:"], metaSources: ["monitoring_reconcile"] },
  { key: "proxmox", label: "Proxmox VE", prefixes: ["pve:"] },
  { key: "virt", label: "Hyper-V, AWS, Azure", prefixes: ["virt:"] },
  { key: "bitdefender", label: "Bitdefender", prefixes: ["bd:"] },
  { key: "unifi", label: "UniFi", prefixes: ["unifi:"] },
  { key: "hycu", label: "HYCU", prefixes: ["hycu:"] },
  { key: "mailinblack", label: "Mailinblack", prefixes: ["mib:"] },
  { key: "ovh", label: "OVHcloud", prefixes: ["ovh:"] },
  { key: "rmm", label: "Veritas RMM agent", prefixes: ["rmm-"], domains: ["rmm"] },
];
const SOURCE_KEYS = new Set(SUPERVISION_ALERT_SOURCES.map((s) => s.key));
/** Clé réservée, à la racine des règles, des réglages par provenance. */
const SOURCES_KEY = "__sources";
const SOURCE_MIN_SEVERITIES = new Set(["warning", "critical"]);
const DEFAULT_SOURCE_RULE = { enabled: true, minSeverity: "warning", notify: true };

function normalizeSourceRule(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const minSeverity = String(input.minSeverity || "").toLowerCase();
  return {
    enabled: input.enabled !== false,
    minSeverity: SOURCE_MIN_SEVERITIES.has(minSeverity)
      ? minSeverity
      : DEFAULT_SOURCE_RULE.minSeverity,
    notify: input.notify !== false,
  };
}

/** Réglage complet de chaque provenance connue (valeurs par défaut pour les manquantes). */
export function normalizeSupervisionSourceRules(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const source of SUPERVISION_ALERT_SOURCES) {
    out[source.key] = normalizeSourceRule(input[source.key]);
  }
  return out;
}

/**
 * Provenance d'une alerte (ou d'une alerte voulue par une synchro) : clé de
 * SUPERVISION_ALERT_SOURCES, ou null pour une alerte de Veritas sans outil.
 */
export function resolveSupervisionAlertSourceKey(alert) {
  const queueItemId = String(alert?.queueItemId || alert?.queue_item_id || "");
  const domain = String(alert?.domain || "").toLowerCase();
  const metaSource = String(alert?.meta?.source || "").toLowerCase();
  for (const source of SUPERVISION_ALERT_SOURCES) {
    if (source.prefixes.some((prefix) => queueItemId.startsWith(prefix))) return source.key;
  }
  for (const source of SUPERVISION_ALERT_SOURCES) {
    if (source.domains?.includes(domain)) return source.key;
    if (source.metaSources?.includes(metaSource)) return source.key;
  }
  return null;
}

/** Réglage d'une provenance (les provenances inconnues ou absentes restent actives). */
export function getSupervisionSourceRule(sourceKey, rules) {
  if (!SOURCE_KEYS.has(sourceKey)) return { ...DEFAULT_SOURCE_RULE };
  return normalizeSourceRule(rules?.[SOURCES_KEY]?.[sourceKey]);
}

/**
 * Vrai si la provenance laisse passer une alerte de cette gravité : coupée, plus rien ;
 * « critiques seulement », les warnings (et infos) restent dehors.
 */
export function isSupervisionSourceAlertAllowed(sourceKey, severity, rules) {
  if (!sourceKey) return true;
  const rule = getSupervisionSourceRule(sourceKey, rules);
  if (!rule.enabled) return false;
  if (rule.minSeverity === "critical") {
    return String(severity || "").toLowerCase() === "critical";
  }
  return true;
}

/** Même test, appliqué à une alerte (provenance lue sur l'alerte). */
export function isSupervisionAlertAllowedBySource(alert, rules) {
  return isSupervisionSourceAlertAllowed(
    resolveSupervisionAlertSourceKey(alert),
    alert?.severity,
    rules,
  );
}

/** Faux quand la provenance est réglée pour arriver sans popup ni son. */
export function isSupervisionSourceNotifying(sourceKey, rules) {
  if (!sourceKey) return true;
  return getSupervisionSourceRule(sourceKey, rules).notify;
}

const criteriaByKey = new Map(SUPERVISION_ALERT_CRITERIA.map((c) => [c.key, c]));
function getCriteriaForFamily(familyKey) {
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
function clampNumber(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n)) return field.default;
  let out = n;
  if (field.min != null) out = Math.max(field.min, out);
  if (field.max != null) out = Math.min(field.max, out);
  return Math.round(out);
}
function normalizeRuleValue(raw, criterionKey) {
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
  rules[SOURCES_KEY] = normalizeSupervisionSourceRules(null);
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
    // « Surveiller ce type de matériel » : coupé, la famille ne crée plus aucune alerte
    // (toutes sources) ; ses règles détaillées gardent leur réglage pour la réactivation.
    merged[family.key][FAMILY_MONITORED_KEY] = inputFamily[FAMILY_MONITORED_KEY] !== false;
  }
  merged[SOURCES_KEY] = normalizeSupervisionSourceRules(input[SOURCES_KEY]);
  return merged;
}
function getSupervisionCriterionRule(familyKey, criterionKey, rules) {
  const family = String(familyKey || "").toLowerCase();
  const criterion = String(criterionKey || "");
  const raw = rules?.[family]?.[criterion];
  return normalizeRuleValue(raw, criterion);
}
/** Clé réservée, dans chaque famille, de l'interrupteur « Surveiller ce type de matériel ». */
const FAMILY_MONITORED_KEY = "__monitored";
export function isSupervisionFamilyMonitored(familyKey, rules) {
  const family = String(familyKey || "").toLowerCase();
  return rules?.[family]?.[FAMILY_MONITORED_KEY] !== false;
}
/** Familles dont la surveillance est coupée. */
export function listUnmonitoredSupervisionFamilies(rules) {
  return SUPERVISION_FAMILIES.map((f) => f.key).filter(
    (key) => !isSupervisionFamilyMonitored(key, rules),
  );
}
export function isSupervisionCriterionEnabled(familyKey, criterionKey, rules) {
  if (!isSupervisionFamilyMonitored(familyKey, rules)) return false;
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
  const familyOfflineMinutes =
    family === "servers"
      ? Number(getSupervisionCriterionParameters(family, "agent_offline", rules)?.minutes)
      : NaN;
  return {
    offlineAlertThresholdMinutes:
      Number.isFinite(familyOfflineMinutes) && familyOfflineMinutes > 0
        ? familyOfflineMinutes
        : getOfflineAlertThresholdMinutesFromRules(rules),
    diskCriticalPercent:
      Number(getSupervisionCriterionParameters(family, "disk_critical", rules)?.percent) || 90,
    diskWarnPercent:
      Number(getSupervisionCriterionParameters(family, "disk_warn", rules)?.percent) || 80,
    updatesMinPending:
      Number(getSupervisionCriterionParameters(family, "updates_pending", rules)?.minPending) || 1,
    updatesScanStaleHours:
      Number(getSupervisionCriterionParameters(family, "updates_scan_stale", rules)?.hours) || 72,
    securityOverdueDays:
      Number(getSupervisionCriterionParameters(family, "updates_security_overdue", rules)?.days) ||
      30,
    rebootPendingDays:
      Number(getSupervisionCriterionParameters(family, "updates_reboot_pending", rules)?.days) || 7,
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
function resolveCriterionFromMonitorStatus(monitorStatus, source = "checkmk") {
  const status = String(monitorStatus || "").toLowerCase();
  if (status === "critical") return "monitor_critical";
  if (status === "warning") return "monitor_warning";
  if (status === "offline") return source === "rmm" ? "agent_offline" : "monitor_critical";
  if (status === "unmapped") return "unmapped";
  if (status === "no_data") return "no_data";
  return null;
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
  // Réglage « Par provenance » : Checkmk ou agent RMM coupé, ou réglé sur « critiques seulement ».
  const sourceKey = source === "rmm" ? "rmm" : source === "checkmk" ? "checkmk" : null;
  const severity = ["high", "urgent"].includes(getSupervisionCriterionSeverity(family, key, rules))
    ? "critical"
    : "warning";
  if (!isSupervisionSourceAlertAllowed(sourceKey, severity, rules)) return false;
  return isSupervisionCriterionEnabled(family, key, rules);
}
export function getSupervisionAlertRulesPayload(rules) {
  return {
    families: SUPERVISION_FAMILIES,
    criteria: SUPERVISION_ALERT_CRITERIA,
    sources: SUPERVISION_ALERT_SOURCES.map(({ key, label }) => ({ key, label })),
    rules: rules || buildDefaultSupervisionAlertRules(),
  };
}
