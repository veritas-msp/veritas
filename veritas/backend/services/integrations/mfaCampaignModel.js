/**
 * Campagnes MFA : modèle pur (aucun accès réseau ni base).
 *
 * Un instantané v3 contient la liste brute des comptes du tenant et sa posture. Tout ce qui
 * dépend du cadrage (périmètre, exclusions, objectifs) est recalculé à la lecture, si bien que
 * l'instantané de début et celui de fin se comparent toujours avec les mêmes règles.
 */

export const SNAPSHOT_VERSION = 3;

/** Niveaux de protection, du plus fort au plus faible. */
export const LEVELS = ["phishingResistant", "app", "phone", "other", "none"];
const LEVEL_RANK = { none: 0, other: 1, phone: 2, app: 3, phishingResistant: 4 };

/** Méthodes normalisées et leur niveau (null = ne compte pas comme second facteur). */
export const METHOD_LEVEL = {
  fido2: "phishingResistant",
  windowsHello: "phishingResistant",
  platformCredential: "phishingResistant",
  authenticatorPasswordless: "app",
  authenticator: "app",
  softwareOath: "app",
  hardwareOath: "app",
  external: "app",
  phone: "phone",
  email: null,
  temporaryAccessPass: null,
};
export const METHOD_KEYS = Object.keys(METHOD_LEVEL);

const METHOD_ALIASES = {
  microsoftauthenticator: "authenticator",
  microsoftauthenticatorpush: "authenticator",
  microsoftauthenticatorotp: "authenticator",
  microsoftauthenticatorpasswordless: "authenticatorPasswordless",
  passwordlessmicrosoftauthenticator: "authenticatorPasswordless",
  softwareonetimepasscode: "softwareOath",
  softwareoath: "softwareOath",
  hardwareonetimepasscode: "hardwareOath",
  hardwareoath: "hardwareOath",
  mobilephone: "phone",
  alternatemobilephone: "phone",
  officephone: "phone",
  phone: "phone",
  sms: "phone",
  voicemobile: "phone",
  voiceoffice: "phone",
  voicealternatemobile: "phone",
  email: "email",
  fido2: "fido2",
  windowshelloforbusiness: "windowsHello",
  passkeydeviceboundwindowshello: "windowsHello",
  macossecureenclavekey: "platformCredential",
  platformcredential: "platformCredential",
  temporaryaccesspass: "temporaryAccessPass",
  external: "external",
  externalauthmethod: "external",
  // Valeurs de « méthode préférée » (userPreferredMethodForSecondaryAuthentication).
  push: "authenticator",
  oath: "softwareOath",
};

export function normalizeMethod(raw) {
  const key = String(raw || "")
    .replace(/^#?microsoft\.graph\./i, "")
    .toLowerCase()
    .replace(/authenticationmethod$/, "")
    .trim();
  if (!key) return null;
  if (METHOD_ALIASES[key]) return METHOD_ALIASES[key];
  if (key.startsWith("passkey")) return "fido2";
  return null;
}

export function normalizeMethods(rawList) {
  const list = Array.isArray(rawList)
    ? rawList
    : typeof rawList === "string"
      ? rawList.split(",")
      : [];
  const out = [];
  for (const raw of list) {
    const key = normalizeMethod(raw);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

/** Meilleur niveau atteint par une liste de méthodes normalisées. */
export function levelFromMethods(methods, registeredHint = false) {
  let best = "none";
  for (const method of methods || []) {
    const level = METHOD_LEVEL[method];
    if (level && LEVEL_RANK[level] > LEVEL_RANK[best]) best = level;
  }
  if (best === "none" && registeredHint) return "other";
  return best;
}

export function levelRank(level) {
  return LEVEL_RANK[level] ?? 0;
}

export function isCovered(level) {
  return levelRank(level) > 0;
}

/** Un rôle d'annuaire compte comme « administrateur » s'il donne des droits d'administration. */
export function isPrivilegedRole(roleName) {
  return /administrator|\badmin\b/i.test(String(roleName || ""));
}

// ---------------------------------------------------------------------------
// Cadrage
// ---------------------------------------------------------------------------

export const ENFORCEMENT_MODES = ["securityDefaults", "conditionalAccess", "perUser", "undecided"];
export const STRENGTHS = ["mfa", "passwordless", "phishingResistant"];
export const EXCLUSION_REASONS = [
  "breakGlass",
  "service",
  "shared",
  "leaving",
  "external",
  "other",
];
export const ALLOWED_METHOD_CHOICES = [
  "authenticator",
  "fido2",
  "windowsHello",
  "softwareOath",
  "hardwareOath",
  "phone",
];

function clampRate(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function asBool(value, fallback) {
  if (value === undefined || value === null) return fallback;
  return value === true || value === "true" || value === 1;
}

function cleanText(value, max = 2000) {
  if (value === undefined || value === null) return "";
  return String(value).slice(0, max);
}

function normalizeExclusions(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, entry] of Object.entries(raw)) {
    if (!id) continue;
    const reason = EXCLUSION_REASONS.includes(entry?.reason) ? entry.reason : "other";
    out[String(id)] = {
      reason,
      note: cleanText(entry?.note, 500),
      upn: cleanText(entry?.upn, 320),
      name: cleanText(entry?.name, 320),
      by: cleanText(entry?.by, 200),
      at: entry?.at || null,
    };
  }
  return out;
}

/**
 * Cadrage complet avec valeurs par défaut : le reste du code ne voit jamais de trou.
 * @param {any} [raw]
 * @param {{ legacyObjective?: number | null }} [options]
 */
export function normalizeConfig(raw = {}, { legacyObjective = null } = {}) {
  const config = raw && typeof raw === "object" ? raw : {};
  const objectives = config.objectives || {};
  const scope = config.scope || {};
  const enforcement = config.enforcement || {};
  const methods = config.methods || {};
  const allowed = Array.isArray(methods.allowed)
    ? methods.allowed.filter((m) => ALLOWED_METHOD_CHOICES.includes(m))
    : ["authenticator", "fido2", "windowsHello", "softwareOath"];
  return {
    objectives: {
      usersRate: clampRate(objectives.usersRate, clampRate(legacyObjective, 95)),
      adminsRate: clampRate(objectives.adminsRate, 100),
      phishingResistantAdmins: asBool(objectives.phishingResistantAdmins, false),
    },
    scope: {
      includeGuests: asBool(scope.includeGuests, false),
      includeUnlicensed: asBool(scope.includeUnlicensed, false),
      excludeServiceAccounts: asBool(scope.excludeServiceAccounts, true),
      exclusions: normalizeExclusions(scope.exclusions),
    },
    enforcement: {
      mode: ENFORCEMENT_MODES.includes(enforcement.mode) ? enforcement.mode : "undecided",
      strength: STRENGTHS.includes(enforcement.strength) ? enforcement.strength : "mfa",
      blockLegacyAuth: asBool(enforcement.blockLegacyAuth, true),
      registrationCampaign: asBool(enforcement.registrationCampaign, true),
      gracePeriodDays: Math.min(
        90,
        Math.max(0, Math.round(Number(enforcement.gracePeriodDays) || 14)),
      ),
      notes: cleanText(enforcement.notes),
    },
    methods: {
      allowed: allowed.length ? allowed : ["authenticator"],
      preferred: ALLOWED_METHOD_CHOICES.includes(methods.preferred)
        ? methods.preferred
        : "authenticator",
      notes: cleanText(methods.notes),
    },
    communication: {
      contactName: cleanText(config.communication?.contactName, 200),
      contactEmail: cleanText(config.communication?.contactEmail, 320),
      supportInfo: cleanText(config.communication?.supportInfo, 500),
    },
  };
}

/** Canaux d'une communication faite hors de Veritas. */
export const COMMUNICATION_CHANNELS = ["email", "teams", "meeting", "phone", "letter", "other"];
const DAY_MS = 86400000;

/**
 * Communication faite hors de Veritas (messagerie du client, Teams, réunion…), consignée
 * pour l'historique de la campagne. Renvoie `{ payload }` à enregistrer, ou `{ error }`.
 * La date est un jour (AAAA-MM-JJ) : au plus le lendemain, pour tolérer les fuseaux.
 */
export function normalizeExternalCommunication(raw, now = new Date()) {
  const input = raw && typeof raw === "object" ? raw : {};
  const date = String(input.occurredAt || "").trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return { error: "date_required" };
  }
  if (date > new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10)) {
    return { error: "date_in_future" };
  }
  const subject = cleanText(input.subject, 200).trim();
  if (!subject) return { error: "subject_required" };
  return {
    payload: {
      external: true,
      occurredAt: date,
      channel: COMMUNICATION_CHANNELS.includes(input.channel) ? input.channel : "other",
      recipientsText: cleanText(input.recipientsText, 300).trim(),
      subject,
      body: cleanText(input.body, 20000),
    },
  };
}

/** Fusionne un cadrage partiel envoyé par l'interface dans le cadrage existant. */
export function mergeConfig(current, patch) {
  const base = normalizeConfig(current);
  if (!patch || typeof patch !== "object") return base;
  const merged = { ...base };
  for (const key of ["objectives", "scope", "enforcement", "methods", "communication"]) {
    if (patch[key] && typeof patch[key] === "object") {
      merged[key] = { ...base[key], ...patch[key] };
    }
  }
  return normalizeConfig(merged);
}

export function normalizeClosing(raw = {}) {
  const closing = raw && typeof raw === "object" ? raw : {};
  const list = (value, max) =>
    (Array.isArray(value) ? value : [])
      .map((item) => cleanText(item, 500).trim())
      .filter(Boolean)
      .slice(0, max);
  return {
    summary: cleanText(closing.summary, 4000),
    decisions: list(closing.decisions, 20),
    nextSteps: list(closing.nextSteps, 20),
    enforcementApplied: asBool(closing.enforcementApplied, false),
    enforcementDate: closing.enforcementDate || null,
  };
}

// ---------------------------------------------------------------------------
// Périmètre et synthèse
// ---------------------------------------------------------------------------

/** Raison pour laquelle un compte est hors périmètre, ou null s'il est dans le périmètre. */
export function scopeReason(user, scope) {
  if (!user || user.enabled === false) return "disabled";
  if (scope.exclusions?.[user.id]) return "excluded";
  if (user.type === "guest" && !scope.includeGuests) return "guest";
  if (user.service && scope.excludeServiceAccounts) return "service";
  if (!user.licensed && !user.admin && !scope.includeUnlicensed) return "unlicensed";
  return null;
}

function emptyCounts(keys) {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

function rate(part, total) {
  if (!total) return null;
  return Math.round((part / total) * 1000) / 10;
}

const STALE_DAYS = 90;

function isStale(user, referenceTime) {
  if (!user.lastSignIn) return user.lastSignInKnown !== false;
  const t = new Date(user.lastSignIn).getTime();
  if (Number.isNaN(t)) return false;
  return referenceTime - t > STALE_DAYS * 86400000;
}

export function parseSnapshotData(row) {
  if (!row) return null;
  const raw = row.snapshot_data ?? row;
  try {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

/**
 * Synthèse d'un instantané v3 selon un cadrage. `population` = comptes du périmètre,
 * `covered` = comptes avec au moins un second facteur.
 */
export function summarizeUsers(data, config) {
  const scope = normalizeConfig(config).scope;
  const users = Array.isArray(data?.users) ? data.users : [];
  const referenceTime = new Date(data?.capturedAt || Date.now()).getTime();
  const summary = {
    legacy: false,
    capturedAt: data?.capturedAt || null,
    total: users.length,
    population: 0,
    covered: 0,
    pending: 0,
    admins: 0,
    adminsCovered: 0,
    adminsPhishingResistant: 0,
    phishingResistant: 0,
    passwordless: 0,
    stalePending: 0,
    levels: emptyCounts(LEVELS),
    methods: emptyCounts(METHOD_KEYS),
    outOfScope: emptyCounts(["disabled", "excluded", "guest", "service", "unlicensed"]),
  };
  for (const user of users) {
    const reason = scopeReason(user, scope);
    if (reason) {
      summary.outOfScope[reason] += 1;
      continue;
    }
    summary.population += 1;
    const level = LEVELS.includes(user.level) ? user.level : "none";
    summary.levels[level] += 1;
    const covered = isCovered(level);
    if (covered) summary.covered += 1;
    else {
      summary.pending += 1;
      if (isStale(user, referenceTime)) summary.stalePending += 1;
    }
    if (level === "phishingResistant") summary.phishingResistant += 1;
    if (user.passwordless) summary.passwordless += 1;
    for (const method of user.methods || []) {
      if (summary.methods[method] !== undefined) summary.methods[method] += 1;
    }
    if (user.admin) {
      summary.admins += 1;
      if (covered) summary.adminsCovered += 1;
      if (level === "phishingResistant") summary.adminsPhishingResistant += 1;
    }
  }
  summary.excluded = summary.outOfScope.excluded;
  summary.rate = rate(summary.covered, summary.population);
  summary.adminRate = rate(summary.adminsCovered, summary.admins);
  summary.phishingResistantRate = rate(summary.phishingResistant, summary.population);
  return summary;
}

/** Synthèse d'un ancien instantané (agrégats seuls, sans liste de comptes). */
export function summarizeLegacySnapshot(row) {
  const data = parseSnapshotData(row) || {};
  const population = Number(row?.user_count ?? data.userCount) || 0;
  const covered = Number(row?.mfa_enabled_count ?? data.mfaEnabledCount) || 0;
  const admins = Number(row?.admin_count ?? data.adminCount) || 0;
  const adminsCovered =
    data.adminMfaCount != null
      ? Number(data.adminMfaCount) || 0
      : Math.round((admins * (Number(row?.admin_mfa_percentage) || 0)) / 100);
  const legacyMethods = data.methods || {};
  const methods = emptyCounts(METHOD_KEYS);
  for (const key of ["authenticator", "phone", "email", "fido2", "softwareOath", "windowsHello"]) {
    methods[key] = Number(legacyMethods[key]) || 0;
  }
  methods.temporaryAccessPass = Number(legacyMethods.temporaryAccessPass) || 0;
  const phishingResistant = Number(data.phishingResistantCount) || 0;
  return {
    legacy: true,
    capturedAt: data.capturedAt || row?.created_at || null,
    total: population,
    population,
    covered,
    pending: Math.max(0, population - covered),
    admins,
    adminsCovered,
    adminsPhishingResistant: 0,
    phishingResistant,
    passwordless: 0,
    stalePending: 0,
    levels: {
      ...emptyCounts(LEVELS),
      phishingResistant,
      other: Math.max(0, covered - phishingResistant),
      none: Math.max(0, population - covered),
    },
    methods,
    outOfScope: emptyCounts(["disabled", "excluded", "guest", "service", "unlicensed"]),
    excluded: 0,
    rate: rate(covered, population),
    adminRate: rate(adminsCovered, admins),
    phishingResistantRate: rate(phishingResistant, population),
  };
}

export function isV3Snapshot(data) {
  return Number(data?.version) === SNAPSHOT_VERSION && Array.isArray(data?.users);
}

export function summarizeSnapshotRow(row, config) {
  if (!row) return null;
  const data = parseSnapshotData(row);
  const summary = isV3Snapshot(data) ? summarizeUsers(data, config) : summarizeLegacySnapshot(row);
  return { ...summary, id: row.id ?? null, capturedAt: summary.capturedAt || row.created_at };
}

/** Valeurs d'un point de la courbe de progression. */
export function pointFromSummary(summary) {
  return {
    population: summary.population,
    covered: summary.covered,
    admins: summary.admins,
    admins_covered: summary.adminsCovered,
    phishing_resistant: summary.phishingResistant,
    excluded: summary.excluded || 0,
  };
}

// ---------------------------------------------------------------------------
// Objectifs et comparaison
// ---------------------------------------------------------------------------

export function evaluateObjectives(summary, config) {
  const { objectives } = normalizeConfig(config);
  if (!summary) return null;
  const users = {
    target: objectives.usersRate,
    value: summary.rate,
    met: summary.rate != null && summary.rate >= objectives.usersRate,
    missing:
      summary.population > 0
        ? Math.max(
            0,
            Math.ceil((objectives.usersRate / 100) * summary.population) - summary.covered,
          )
        : 0,
  };
  const admins = {
    target: objectives.adminsRate,
    value: summary.adminRate,
    met: summary.admins === 0 || (summary.adminRate ?? 0) >= objectives.adminsRate,
    missing:
      summary.admins > 0
        ? Math.max(
            0,
            Math.ceil((objectives.adminsRate / 100) * summary.admins) - summary.adminsCovered,
          )
        : 0,
  };
  const result = { users, admins };
  if (objectives.phishingResistantAdmins) {
    result.phishingResistantAdmins = {
      target: 100,
      value: rate(summary.adminsPhishingResistant, summary.admins),
      met: summary.admins === 0 || summary.adminsPhishingResistant >= summary.admins,
      missing: Math.max(0, summary.admins - summary.adminsPhishingResistant),
    };
  }
  result.allMet = Object.values(result).every((entry) => entry.met);
  return result;
}

export const OUTCOMES = ["enrolled", "upgraded", "alreadyCovered", "regressed", "pending"];

/**
 * Situation de chaque compte entre deux instantanés v3. Sans instantané de départ (campagne
 * en préparation), on décrit simplement l'état courant.
 */
export function compareUsers(startData, currentData, config) {
  const scope = normalizeConfig(config).scope;
  const startById = new Map(
    (Array.isArray(startData?.users) ? startData.users : []).map((user) => [user.id, user]),
  );
  const hasStart = isV3Snapshot(startData);
  const rows = [];
  const totals = emptyCounts([...OUTCOMES, "outOfScope", "left", "new"]);
  const seen = new Set();
  for (const user of Array.isArray(currentData?.users) ? currentData.users : []) {
    seen.add(user.id);
    const before = startById.get(user.id) || null;
    const reason = scopeReason(user, scope);
    const level = LEVELS.includes(user.level) ? user.level : "none";
    const startLevel = before ? (LEVELS.includes(before.level) ? before.level : "none") : null;
    let outcome;
    if (reason) outcome = "outOfScope";
    else if (!hasStart) outcome = isCovered(level) ? "alreadyCovered" : "pending";
    else if (!isCovered(level))
      outcome = startLevel && isCovered(startLevel) ? "regressed" : "pending";
    else if (!startLevel || !isCovered(startLevel)) outcome = "enrolled";
    else if (levelRank(level) > levelRank(startLevel)) outcome = "upgraded";
    else outcome = "alreadyCovered";
    totals[outcome] += 1;
    const isNew = hasStart && !before;
    if (isNew && !reason) totals.new += 1;
    rows.push({
      id: user.id,
      upn: user.upn || "",
      name: user.name || user.upn || "",
      mail: user.mail || null,
      type: user.type || "member",
      enabled: user.enabled !== false,
      licensed: Boolean(user.licensed),
      admin: Boolean(user.admin),
      roles: user.roles || [],
      service: Boolean(user.service),
      synced: Boolean(user.synced),
      department: user.department || null,
      level,
      startLevel,
      methods: user.methods || [],
      startMethods: before?.methods || null,
      defaultMethod: user.defaultMethod || null,
      passwordless: Boolean(user.passwordless),
      lastSignIn: user.lastSignIn || null,
      created: user.created || null,
      isNew,
      outcome,
      scopeReason: reason,
      exclusion: reason === "excluded" ? scope.exclusions[user.id] : null,
    });
  }
  if (hasStart) {
    for (const [id, before] of startById) {
      if (seen.has(id) || scopeReason(before, scope)) continue;
      totals.left += 1;
      rows.push({
        id,
        upn: before.upn || "",
        name: before.name || before.upn || "",
        mail: before.mail || null,
        type: before.type || "member",
        enabled: false,
        licensed: Boolean(before.licensed),
        admin: Boolean(before.admin),
        roles: before.roles || [],
        service: Boolean(before.service),
        synced: Boolean(before.synced),
        department: before.department || null,
        level: "none",
        startLevel: before.level || "none",
        methods: [],
        startMethods: before.methods || [],
        defaultMethod: null,
        passwordless: false,
        lastSignIn: before.lastSignIn || null,
        created: before.created || null,
        isNew: false,
        outcome: "left",
        scopeReason: "left",
        exclusion: null,
      });
    }
  }
  return { hasStart, rows, totals };
}

/** Matrice niveau de départ → niveau d'arrivée (comptes du périmètre présents aux deux dates). */
export function levelTransitions(rows) {
  const matrix = Object.fromEntries(LEVELS.map((from) => [from, emptyCounts(LEVELS)]));
  for (const row of rows || []) {
    if (row.outcome === "outOfScope" || row.outcome === "left" || !row.startLevel) continue;
    if (matrix[row.startLevel] && matrix[row.startLevel][row.level] !== undefined) {
      matrix[row.startLevel][row.level] += 1;
    }
  }
  return matrix;
}

// ---------------------------------------------------------------------------
// Posture et recommandations
// ---------------------------------------------------------------------------

/** Lecture synthétique de la posture du tenant (instantané v3). */
export function summarizePosture(posture) {
  if (!posture || typeof posture !== "object") return null;
  const ca = posture.conditionalAccess || {};
  const policies = Array.isArray(ca.policies) ? ca.policies : [];
  const enabled = policies.filter((p) => p.state === "enabled");
  const reportOnly = policies.filter((p) => p.state === "enabledForReportingButNotEnforced");
  const mfaAll = enabled.filter((p) => p.requiresMfa && p.allUsers);
  const mfaAdmins = enabled.filter((p) => p.requiresMfa && (p.allUsers || p.roleCount > 0));
  const legacyBlock = enabled.filter((p) => p.blocksLegacyAuth);
  const securityDefaults = posture.securityDefaults?.available
    ? Boolean(posture.securityDefaults.enabled)
    : null;
  let enforcement = "none";
  if (securityDefaults) enforcement = "securityDefaults";
  else if (mfaAll.length) enforcement = "conditionalAccess";
  else if (mfaAdmins.length || enabled.some((p) => p.requiresMfa)) enforcement = "partial";
  else if (!posture.securityDefaults?.available && !ca.available) enforcement = "unknown";
  return {
    license: posture.license?.tier || null,
    securityDefaults,
    caAvailable: Boolean(ca.available),
    caEnabled: enabled.length,
    caReportOnly: reportOnly.length,
    caMfaAllUsers: mfaAll.length,
    caMfaAdmins: mfaAdmins.length,
    caLegacyBlock: legacyBlock.length,
    legacyAuthBlocked: Boolean(securityDefaults) || legacyBlock.length > 0,
    enforcement,
    registrationCampaign: posture.methodsPolicy?.registrationCampaign?.state || null,
    smsEnabled: posture.methodsPolicy?.available
      ? Boolean(posture.methodsPolicy.methods?.some((m) => m.id === "sms" && m.state === "enabled"))
      : null,
    secureScore: posture.secureScore?.available
      ? {
          current: posture.secureScore.current,
          max: posture.secureScore.max,
          rate: rate(posture.secureScore.current, posture.secureScore.max),
        }
      : null,
    legacySignIns: posture.signIns?.available ? posture.signIns.legacyUsers?.length || 0 : null,
    mfaSignInRate: posture.signIns?.available ? (posture.signIns.mfaRate ?? null) : null,
  };
}

/**
 * Points d'attention calculés : identifiant stable + paramètres ; l'interface les traduit.
 * tone : danger | warn | info | good.
 */
export function buildInsights({ summary, posture, config, objectives, comparison }) {
  const items = [];
  if (!summary) return items;
  const cfg = normalizeConfig(config);
  const postureSummary = summarizePosture(posture);
  const adminsMissing = summary.admins - summary.adminsCovered;
  if (adminsMissing > 0) {
    items.push({
      id: "adminsWithoutMfa",
      tone: "danger",
      count: adminsMissing,
      target: "users:adminsPending",
    });
  }
  if (postureSummary) {
    if (postureSummary.enforcement === "none") {
      items.push({ id: "noEnforcement", tone: "danger" });
    } else if (postureSummary.enforcement === "partial") {
      items.push({ id: "partialEnforcement", tone: "warn" });
    }
    if (postureSummary.caReportOnly > 0) {
      items.push({ id: "caReportOnly", tone: "warn", count: postureSummary.caReportOnly });
    }
    if (!postureSummary.legacyAuthBlocked && postureSummary.enforcement !== "unknown") {
      items.push({ id: "legacyAuthOpen", tone: "warn" });
    }
    if (postureSummary.legacySignIns > 0) {
      items.push({ id: "legacySignIns", tone: "warn", count: postureSummary.legacySignIns });
    }
    if (postureSummary.registrationCampaign && postureSummary.registrationCampaign !== "enabled") {
      items.push({ id: "registrationCampaignOff", tone: "info" });
    }
    if (postureSummary.smsEnabled && !cfg.methods.allowed.includes("phone")) {
      items.push({ id: "smsStillEnabled", tone: "info" });
    }
    if (cfg.enforcement.mode === "conditionalAccess" && postureSummary.license === "free") {
      items.push({ id: "caNeedsP1", tone: "warn" });
    }
  }
  const phoneOnly = summary.levels.phone || 0;
  if (summary.covered > 0 && phoneOnly / summary.covered >= 0.3) {
    items.push({ id: "phoneHeavy", tone: "warn", count: phoneOnly });
  }
  if (cfg.objectives.phishingResistantAdmins && summary.admins > summary.adminsPhishingResistant) {
    items.push({
      id: "adminsNotPhishingResistant",
      tone: "warn",
      count: summary.admins - summary.adminsPhishingResistant,
    });
  }
  if (summary.stalePending > 0) {
    items.push({
      id: "stalePending",
      tone: "info",
      count: summary.stalePending,
      target: "users:stale",
    });
  }
  if (comparison?.totals?.regressed > 0) {
    items.push({
      id: "regressed",
      tone: "warn",
      count: comparison.totals.regressed,
      target: "users:regressed",
    });
  }
  const exclusions = Object.values(cfg.scope.exclusions);
  if (!exclusions.some((entry) => entry.reason === "breakGlass")) {
    items.push({ id: "noBreakGlass", tone: "info" });
  }
  if (summary.outOfScope.unlicensed > 0 && !cfg.scope.includeUnlicensed) {
    items.push({ id: "unlicensedEnabled", tone: "info", count: summary.outOfScope.unlicensed });
  }
  if (objectives?.allMet) {
    items.push({ id: "objectivesMet", tone: "good" });
  }
  const order = { danger: 0, warn: 1, info: 2, good: 3 };
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}

/** Durée d'une étape en heures décimales, bornée au créneau d'une demi-heure. */
export function normalizeDurationHours(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 2) / 2;
}
