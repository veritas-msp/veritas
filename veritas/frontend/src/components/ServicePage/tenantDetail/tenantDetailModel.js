/**
 * Modèle de la page détail d'un tenant Microsoft 365 (fonctions pures).
 *
 * Entrées : l'instantané enregistré par /office365/sync-all (table v_b_clients_m_o365)
 * et les détails MFA (/office365/mfa-details, à l'échelle du client).
 */
import { getLicenseDisplayName, isFreeLicense } from "../TenantDetailTabs/utils";
import { buildMfaLookupIndex, getMfaUserFromIndex } from "../mfaDetailsUtils";

const DAY_MS = 24 * 60 * 60 * 1000;

export const INACTIVE_DAYS = 90;
export const NO_SIGN_IN_GRACE_DAYS = 30;
export const STALE_SNAPSHOT_DAYS = 7;
export const SECRET_WARN_DAYS = 30;
export const GLOBAL_ADMIN_MAX = 4;
export const DORMANT_SITE_DAYS = 180;
/** Une SKU à 10 000 unités ou plus est une offre gratuite / virale (Power BI, Flow…). */
const VIRAL_SKU_UNITS = 10000;

const GLOBAL_ADMIN_PATTERN =
  /global admin|administrateur g[ée]n[ée]ral|company administrator|administrateur de la soci[ée]t[ée]/i;

export function isGlobalAdminRole(role) {
  return GLOBAL_ADMIN_PATTERN.test(String(role || ""));
}

const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

function toMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function daysBetween(value, now) {
  const ms = toMs(value);
  return ms == null ? null : Math.floor((now - ms) / DAY_MS);
}

const lower = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

function splitList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  return String(value || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Instantané                                                          */
/* ------------------------------------------------------------------ */

const pick = (data, modern, legacy) => {
  const value = data?.[modern];
  if (value !== null && value !== undefined) return value;
  return data?.[legacy] || null;
};

/** Normalise l'instantané (clés modernes `xxxData` ou héritées `xxx`). */
export function normalizeSnapshot(record) {
  const data = record?.data && typeof record.data === "object" ? record.data : null;
  if (!data) return null;
  return {
    tenantId: data.tenantId || record.item_key || null,
    lastUpdate: data.lastUpdate || record.updated_at || record.created_at || null,
    licences: Array.isArray(data.licences)
      ? data.licences
      : Array.isArray(data.licenses)
        ? data.licenses
        : [],
    users: Array.isArray(data.users) ? data.users : [],
    exchange: pick(data, "exchangeData", "exchange"),
    teams: pick(data, "teamsData", "teams"),
    onedrive: pick(data, "onedriveData", "onedrive"),
    sharepoint: pick(data, "sharepointData", "sharepoint"),
    security: pick(data, "securityData", "security"),
    raw: data,
  };
}

/**
 * Choisit l'enregistrement du tenant demandé. Sans correspondance exacte, seul un
 * enregistrement sans tenantId est accepté (anciennes synchronisations).
 */
export function pickSnapshotRecord(records, tenantId) {
  const list = Array.isArray(records) ? records.filter((r) => r?.data) : [];
  if (!list.length) return null;
  if (!tenantId) return list[0];
  const match = list.find(
    (record) => record.data?.tenantId === tenantId || record.item_key === tenantId,
  );
  if (match) return match;
  return list.find((record) => !record.data?.tenantId && !record.item_key) || null;
}

/** Identifiant Azure retenu : par id de credential, puis par tenantId, sinon le seul connu. */
export function pickCredential(list, target) {
  if (!Array.isArray(list) || !list.length) return null;
  if (target?.azureCredentialId) {
    const byId = list.find((item) => String(item.id) === String(target.azureCredentialId));
    if (byId) return byId;
  }
  if (target?.tenantId) {
    return list.find((item) => item.tenantId === target.tenantId) || null;
  }
  // Un identifiant précis était demandé et n'existe plus : ne pas basculer sur un autre tenant.
  if (target?.azureCredentialId) return null;
  return list[0];
}

/** Domaine principal : le plus fréquent parmi les comptes membres (hors onmicrosoft.com). */
export function resolvePrimaryDomain(users = []) {
  const counts = new Map();
  let fallback = null;
  for (const user of users) {
    const upn = lower(user?.userPrincipalName || user?.email);
    if (!upn.includes("@") || upn.includes("#ext#")) continue;
    const domain = upn.split("@").pop();
    if (domain.endsWith(".onmicrosoft.com")) {
      fallback = fallback || domain;
      continue;
    }
    counts.set(domain, (counts.get(domain) || 0) + 1);
  }
  let best = null;
  for (const [domain, count] of counts) {
    if (!best || count > best.count) best = { domain, count };
  }
  return { primary: best?.domain || fallback, domains: counts.size + (fallback ? 1 : 0) };
}

/* ------------------------------------------------------------------ */
/* Méthodes MFA                                                        */
/* ------------------------------------------------------------------ */

export const STRONG_METHODS = new Set([
  "authenticator",
  "fido2",
  "windowsHello",
  "softwareOath",
  "hardwareOath",
  "platformCredential",
  "certificate",
]);

/** Ramène un nom de méthode Graph (type ou methodsRegistered) à une famille stable. */
export function methodFamily(raw) {
  const key = lower(raw)
    .replace(/^#microsoft\.graph\./, "")
    .replace(/authenticationmethod$/, "");
  if (!key) return null;
  if (key.includes("password") && !key.includes("passwordless")) return "password";
  if (key.includes("authenticator") || key.includes("push") || key.includes("passwordless")) {
    return "authenticator";
  }
  if (key.includes("fido") || key.includes("passkey")) return "fido2";
  if (key.includes("windowshello")) return "windowsHello";
  if (key.includes("hardwareoath") || key.includes("hardwareonetime")) return "hardwareOath";
  if (key.includes("softwareoath") || key.includes("onetimepasscode")) return "softwareOath";
  if (key.includes("temporaryaccesspass")) return "tap";
  if (key.includes("platformcredential")) return "platformCredential";
  if (key.includes("x509") || key.includes("certificate")) return "certificate";
  if (key.includes("phone") || key.includes("sms") || key.includes("voice")) return "phone";
  if (key.includes("email")) return "email";
  return "other";
}

function methodFamilies(methods) {
  const set = new Set();
  for (const method of methods || []) {
    const family = methodFamily(method);
    if (family && family !== "password") set.add(family);
  }
  return [...set];
}

/* ------------------------------------------------------------------ */
/* Utilisateurs                                                        */
/* ------------------------------------------------------------------ */

function buildAdminIndex(administrators = []) {
  const byKey = new Map();
  for (const admin of Array.isArray(administrators) ? administrators : []) {
    const roles = splitList(admin.role || admin.roles);
    for (const key of [admin.id, lower(admin.email), lower(admin.userPrincipalName)]) {
      if (key) byKey.set(String(key), { ...admin, roles });
    }
  }
  return byKey;
}

function findAdmin(index, user) {
  for (const key of [user.id, lower(user.userPrincipalName), lower(user.email)]) {
    if (key && index.has(String(key))) return index.get(String(key));
  }
  return null;
}

/**
 * Lignes « utilisateur » croisant l'annuaire, les licences, les rôles d'administration
 * et l'enregistrement MFA.
 */
export function buildUserRows({
  users = [],
  mfaDetails = [],
  administrators = [],
  now = Date.now(),
}) {
  const mfaIndex = buildMfaLookupIndex(mfaDetails);
  const hasMfaData = mfaIndex.list.length > 0;
  const adminIndex = buildAdminIndex(administrators);

  const base = users.map((user, index) => {
    const upn = user.userPrincipalName || user.email || "";
    const enabled = user.accountEnabled !== false;
    const isGuest = lower(upn).includes("#ext#");
    const isService = Boolean(user.isServiceAccount);
    const licenses = splitList(user.licenses).map((sku) => ({
      sku,
      name: getLicenseDisplayName(sku),
    }));
    const mfaEntry = hasMfaData ? getMfaUserFromIndex(user, mfaIndex) : null;
    const families = mfaEntry ? methodFamilies(mfaEntry.mfaMethods) : [];
    const admin = findAdmin(adminIndex, user);
    const roles = admin?.roles?.length
      ? admin.roles
      : splitList(mfaEntry?.adminRole || mfaEntry?.admin_role);
    const isAdmin = Boolean(admin || mfaEntry?.isAdmin);
    return {
      key: user.id || upn || `${user.name}-${index}`,
      id: user.id || null,
      name: user.name || user.displayName || upn || "–",
      upn,
      email: user.email || upn,
      department: user.department || "",
      jobTitle: user.title || user.jobTitle || "",
      enabled,
      isGuest,
      isService,
      licenses,
      licensed: licenses.length > 0,
      lastSignIn: user.lastLoginDate || null,
      signInDays: daysBetween(user.lastLoginDate, now),
      createdAt: user.createdDate || null,
      createdDays: daysBetween(user.createdDate, now),
      isAdmin,
      roles,
      isGlobalAdmin: roles.some(isGlobalAdminRole),
      mfa: mfaEntry
        ? {
            has: Boolean(mfaEntry.hasMfa),
            strong: families.some((family) => STRONG_METHODS.has(family)),
            methods: families,
            registeredAt: mfaEntry.latestMfaRegistrationDate || null,
          }
        : null,
    };
  });

  // Sans aucune date de connexion (licence Entra P1 absente), on ne juge pas l'inactivité.
  const signInAvailable = base.some((row) => row.lastSignIn);

  return base.map((row) => {
    const scope = row.enabled && !row.isService;
    const flags = {
      disabled: !row.enabled,
      guest: row.isGuest,
      service: row.isService,
      admin: row.isAdmin,
      adminNoMfa: row.isAdmin && row.enabled && row.mfa != null && !row.mfa.has,
      noMfa: scope && !row.isGuest && row.mfa != null && !row.mfa.has,
      weakMfa: row.enabled && Boolean(row.mfa?.has) && !row.mfa.strong,
      mfaUnknown: scope && !row.isGuest && hasMfaData && row.mfa == null,
      inactive:
        scope && signInAvailable && row.signInDays != null && row.signInDays >= INACTIVE_DAYS,
      neverSignedIn:
        scope &&
        signInAvailable &&
        !row.lastSignIn &&
        (row.createdDays == null || row.createdDays >= NO_SIGN_IN_GRACE_DAYS),
      disabledLicensed: !row.enabled && row.licensed,
      unlicensed: scope && !row.isGuest && !row.licensed,
    };
    flags.idleLicensed = row.licensed && (flags.inactive || flags.neverSignedIn);
    const issues = [
      "adminNoMfa",
      "noMfa",
      "disabledLicensed",
      "idleLicensed",
      "weakMfa",
      "inactive",
      "neverSignedIn",
    ].filter((key) => flags[key] && !(key === "noMfa" && flags.adminNoMfa));
    let status = "good";
    if (flags.adminNoMfa) status = "danger";
    else if (flags.noMfa || flags.disabledLicensed || flags.idleLicensed) status = "warn";
    else if (!row.enabled) status = "neutral";
    return { ...row, flags, issues, status };
  });
}

export function summarizeUsers(rows = []) {
  const count = (predicate) => rows.filter(predicate).length;
  const mfaScope = rows.filter((r) => r.enabled && !r.isService && !r.isGuest);
  const mfaKnown = mfaScope.filter((r) => r.mfa != null);
  const covered = mfaKnown.filter((r) => r.mfa.has).length;
  const admins = rows.filter((r) => r.isAdmin && r.enabled);
  const adminsKnown = admins.filter((r) => r.mfa != null);
  const methods = {};
  for (const row of mfaKnown) {
    for (const family of row.mfa.methods) methods[family] = (methods[family] || 0) + 1;
  }
  return {
    total: rows.length,
    enabled: count((r) => r.enabled),
    disabled: count((r) => !r.enabled),
    members: mfaScope.length,
    guests: count((r) => r.isGuest),
    service: count((r) => r.isService),
    licensed: count((r) => r.enabled && r.licensed),
    activeRecently: count((r) => r.enabled && r.signInDays != null && r.signInDays <= 30),
    signInAvailable: rows.some((r) => r.lastSignIn),
    mfaScope: mfaScope.length,
    mfaKnown: mfaKnown.length,
    mfaCovered: covered,
    mfaRate: mfaKnown.length ? Math.round((covered / mfaKnown.length) * 1000) / 10 : null,
    strongCovered: mfaKnown.filter((r) => r.mfa.strong).length,
    admins: admins.length,
    adminsCovered: adminsKnown.filter((r) => r.mfa.has).length,
    adminsKnown: adminsKnown.length,
    globalAdmins: count((r) => r.enabled && r.isGlobalAdmin),
    adminNoMfa: count((r) => r.flags.adminNoMfa),
    noMfa: count((r) => r.flags.noMfa),
    weakMfa: count((r) => r.flags.weakMfa),
    inactive: count((r) => r.flags.inactive),
    neverSignedIn: count((r) => r.flags.neverSignedIn),
    idleLicensed: count((r) => r.flags.idleLicensed),
    disabledLicensed: count((r) => r.flags.disabledLicensed),
    unlicensed: count((r) => r.flags.unlicensed),
    methods,
  };
}

/** Répartition des comptes membres actifs selon l'ancienneté de leur dernière connexion. */
export function buildSignInBuckets(rows = []) {
  const buckets = { week: 0, month: 0, quarter: 0, older: 0, never: 0 };
  for (const row of rows) {
    if (!row.enabled || row.isService || row.isGuest) continue;
    const days = row.signInDays;
    if (days == null) buckets.never += 1;
    else if (days <= 7) buckets.week += 1;
    else if (days <= 30) buckets.month += 1;
    else if (days < INACTIVE_DAYS) buckets.quarter += 1;
    else buckets.older += 1;
  }
  return buckets;
}

/**
 * Couverture MFA : calculée sur les comptes membres actifs quand le détail MFA est
 * disponible, sinon reprise des statistiques de l'instantané.
 */
export function resolveMfaCoverage(userSummary, security) {
  if (userSummary?.mfaKnown) {
    return {
      rate: userSummary.mfaRate,
      covered: userSummary.mfaCovered,
      total: userSummary.mfaKnown,
      source: "users",
    };
  }
  const stats = security?.mfa;
  if (stats && toNumber(stats.totalUsers) > 0) {
    return {
      rate: toNumber(stats.mfaRate),
      covered: toNumber(stats.usersWithMFA),
      total: toNumber(stats.totalUsers),
      source: "snapshot",
    };
  }
  return { rate: null, covered: 0, total: 0, source: null };
}

/* ------------------------------------------------------------------ */
/* Licences                                                            */
/* ------------------------------------------------------------------ */

export function buildLicenseRows(licences = [], userRows = []) {
  const assignments = new Map();
  for (const row of userRows) {
    for (const license of row.licenses) {
      const key = lower(license.sku);
      if (!assignments.has(key)) assignments.set(key, []);
      assignments.get(key).push(row);
    }
  }
  return licences
    .map((lic, index) => {
      const sku = lic.nom || lic.skuPartNumber || lic.displayName || lic.skuId || `sku-${index}`;
      const total = toNumber(lic.total);
      const used = toNumber(lic.utilisees ?? lic.used);
      const available =
        lic.disponibles != null ? toNumber(lic.disponibles) : Math.max(0, total - used);
      const free = isFreeLicense(lic) || total >= VIRAL_SKU_UNITS;
      const holders = assignments.get(lower(sku)) || [];
      const disabledHolders = holders.filter((r) => r.flags.disabledLicensed).length;
      const idleHolders = holders.filter((r) => r.flags.idleLicensed).length;
      const plans = Array.isArray(lic.servicePlans) ? lic.servicePlans : [];
      const overAllocated = total > 0 && used > total;
      const row = {
        key: lic.skuId || sku,
        sku,
        skuId: lic.skuId || null,
        name: getLicenseDisplayName(lic.displayName || sku),
        total,
        used,
        available,
        usageRate: total > 0 ? Math.round((used / total) * 1000) / 10 : null,
        free,
        holders,
        disabledHolders,
        idleHolders,
        plans: plans.map((plan) => ({
          id: plan.servicePlanId || plan.servicePlanName,
          name: plan.servicePlanName || plan.servicePlanId,
          enabled: lower(plan.provisioningStatus) === "success",
          status: plan.provisioningStatus || null,
          appliesTo: plan.appliesTo || null,
        })),
        flags: {
          paid: !free,
          free,
          overAllocated,
          unused: !free && available > 0,
          full: !free && total > 0 && available <= 0 && !overAllocated,
          idle: !free && disabledHolders + idleHolders > 0,
        },
      };
      row.status = overAllocated ? "danger" : row.flags.idle || row.flags.unused ? "warn" : "good";
      if (free) row.status = "neutral";
      return row;
    })
    .sort((a, b) => Number(a.free) - Number(b.free) || b.total - a.total);
}

export function summarizeLicenses(rows = []) {
  const paid = rows.filter((r) => !r.free);
  const sum = (list, key) => list.reduce((acc, r) => acc + r[key], 0);
  const total = sum(paid, "total");
  const used = sum(paid, "used");
  return {
    skus: rows.length,
    paidSkus: paid.length,
    freeSkus: rows.length - paid.length,
    total,
    used,
    available: paid.reduce((acc, r) => acc + Math.max(0, r.available), 0),
    usageRate: total > 0 ? Math.round((used / total) * 1000) / 10 : null,
    overAllocated: paid.filter((r) => r.flags.overAllocated).length,
    unusedSkus: paid.filter((r) => r.flags.unused).length,
    idleSeats: sum(paid, "disabledHolders") + sum(paid, "idleHolders"),
    disabledSeats: sum(paid, "disabledHolders"),
  };
}

/* ------------------------------------------------------------------ */
/* Sécurité                                                            */
/* ------------------------------------------------------------------ */

export function resolveSecureScore(security) {
  const score = security?.secureScore;
  const max = toNumber(score?.maxScore);
  if (!score || max <= 0) return null;
  const current = toNumber(score.currentScore);
  return {
    current: Math.round(current * 10) / 10,
    max: Math.round(max * 10) / 10,
    pct: Math.round((current / max) * 1000) / 10,
  };
}

export function scoreTone(pct) {
  if (pct == null) return "neutral";
  if (pct >= 70) return "good";
  if (pct >= 50) return "warn";
  return "danger";
}

/** Comptes à privilèges : liste Graph des administrateurs, croisée avec le MFA. */
export function buildAdminRows(security, userRows = []) {
  const byKey = new Map();
  for (const row of userRows) {
    for (const key of [row.id, lower(row.upn), lower(row.email)]) {
      if (key) byKey.set(String(key), row);
    }
  }
  const source = Array.isArray(security?.administrators) ? security.administrators : [];
  const rows = source.map((admin, index) => {
    const user =
      byKey.get(String(admin.id)) ||
      byKey.get(lower(admin.email)) ||
      byKey.get(lower(admin.userPrincipalName)) ||
      null;
    const roles = splitList(admin.role || admin.roles);
    return {
      key: admin.id || admin.email || `admin-${index}`,
      name: admin.name || admin.displayName || user?.name || admin.email || "–",
      email: admin.email || user?.upn || "",
      roles,
      isGlobalAdmin: roles.some(isGlobalAdminRole),
      enabled: user ? user.enabled : true,
      mfa: user?.mfa ?? null,
      user,
    };
  });
  if (rows.length) return rows;
  // Repli : rôles portés par le détail MFA.
  return userRows
    .filter((row) => row.isAdmin)
    .map((row) => ({
      key: row.key,
      name: row.name,
      email: row.upn,
      roles: row.roles,
      isGlobalAdmin: row.isGlobalAdmin,
      enabled: row.enabled,
      mfa: row.mfa,
      user: row,
    }));
}

const DONE_STATES = new Set(["completed", "resolved", "done"]);
const ACCEPTED_STATES = new Set([
  "riskaccepted",
  "ignored",
  "thirdparty",
  "alternatemitigation",
  "postponed",
  "acknowledged",
  "planned",
]);

export function normalizeRecommendationState(state, current, max) {
  const key = lower(state).replace(/[\s_-]/g, "");
  if (DONE_STATES.has(key)) return "done";
  if (key === "inprogress") return "inProgress";
  if (ACCEPTED_STATES.has(key)) return "accepted";
  if (max > 0 && current >= max) return "done";
  return "todo";
}

/**
 * Actions d'amélioration : recommandations Secure Score (API) ou, à défaut, les contrôles
 * non atteints enregistrés dans l'instantané.
 */
export function buildRecommendationRows(items = [], locale = "fr") {
  const fr = locale !== "en";
  return (Array.isArray(items) ? items : [])
    .map((rec, index) => {
      const max = toNumber(rec.maxScore);
      const current = toNumber(rec.currentScore ?? rec.score);
      const priority =
        rec.priorityLevel != null
          ? toNumber(rec.priorityLevel)
          : max >= 15
            ? 3
            : max >= 8
              ? 2
              : max > 0
                ? 1
                : 0;
      return {
        key: rec.id || rec.controlName || `rec-${index}`,
        title: (fr ? rec.titleFr : null) || rec.title || rec.controlName || rec.id || "–",
        category: (fr ? rec.categoryFr : null) || rec.category || null,
        priority,
        state: normalizeRecommendationState(rec.state, current, max),
        current: Math.round(current * 100) / 100,
        max: Math.round(max * 100) / 100,
        gap: Math.max(0, Math.round((max - current) * 100) / 100),
        remediation: (fr ? rec.remediationFr : null) || rec.remediation || "",
        userImpact: (fr ? rec.userImpactFr : null) || rec.userImpact || "",
        licenseRequirement:
          rec.licenseRequirement && rec.licenseRequirement !== "Unspecified"
            ? rec.licenseRequirement
            : null,
        service: rec.service || null,
        threats: Array.isArray(rec.threats) ? rec.threats : [],
        tier: rec.tier || null,
      };
    })
    .sort((a, b) => b.priority - a.priority || b.gap - a.gap);
}

/* ------------------------------------------------------------------ */
/* Messagerie & collaboration                                          */
/* ------------------------------------------------------------------ */

/** Lundi → dimanche (getDay() renvoie 0 pour dimanche). */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function sortByDate(list) {
  return [...list]
    .map((day) => ({ ...day, ms: toMs(day.date) }))
    .filter((day) => day.ms != null)
    .sort((a, b) => a.ms - b.ms);
}

export function buildMailSummary(exchange) {
  if (!exchange) return null;
  const activity = exchange.emailActivity || {};
  const daily = sortByDate(Array.isArray(activity.dailyActivity) ? activity.dailyActivity : []).map(
    (day) => ({
      date: day.date,
      ms: day.ms,
      sent: toNumber(day.sent),
      received: toNumber(day.received),
      read: toNumber(day.read),
    }),
  );
  const weekdays = WEEKDAY_ORDER.map((weekday) => {
    const days = daily.filter((day) => new Date(day.ms).getDay() === weekday);
    const avg = (key) =>
      days.length ? Math.round(days.reduce((acc, d) => acc + d[key], 0) / days.length) : 0;
    return { weekday, sent: avg("sent"), received: avg("received"), days: days.length };
  });
  const mailboxes = exchange.mailboxes || {};
  const quotas = Array.isArray(mailboxes.quotas) ? mailboxes.quotas : [];
  const sent = toNumber(activity.sent);
  const received = toNumber(activity.received);
  const read = toNumber(activity.read);
  return {
    sent,
    received,
    read,
    readRate:
      activity.readRate != null
        ? toNumber(activity.readRate)
        : received > 0
          ? Math.round((read / received) * 1000) / 10
          : null,
    daily,
    from: daily[0]?.date || null,
    to: daily[daily.length - 1]?.date || null,
    weekdays,
    mailboxCount: toNumber(mailboxes.total) || quotas.length,
    totalSize: mailboxes.totalSize || null,
    averageSize: mailboxes.averageSize || null,
    totalItems: toNumber(mailboxes.totalItems),
    mailboxes: quotas.map((box, index) => ({
      key: box.email || `${box.displayName}-${index}`,
      name: box.displayName || box.user || box.email || "–",
      email: box.email || "",
      bytes: toNumber(box.storageUsed),
      items: toNumber(box.itemCount),
    })),
    topUsers: (Array.isArray(exchange.topUsers) ? exchange.topUsers : []).map((user, index) => ({
      key: user.email || `${user.name}-${index}`,
      name: user.name || user.email || "–",
      email: user.email || "",
      sent: toNumber(user.sent),
      received: toNumber(user.received),
      read: toNumber(user.read),
      total: toNumber(user.total) || toNumber(user.sent) + toNumber(user.received),
    })),
  };
}

export function buildCollabSummary({ teams, onedrive, sharepoint }, now = Date.now()) {
  const teamsInfo = teams?.teams || {};
  const activity = teams?.activity || {};
  const messages = activity.messages || {};
  const meetings = activity.meetings || {};
  const calls = teams?.calls || activity.calls || {};
  const teamsList = Array.isArray(teamsInfo.teamsList) ? teamsInfo.teamsList : [];
  const daily = sortByDate(teams?.licensedActivity?.dailyActivity || []).map((day) => ({
    date: day.date,
    ms: day.ms,
    messages: toNumber(day.channelMessages) + toNumber(day.chatMessages),
    meetings: toNumber(day.totalMeetings),
    calls: toNumber(day.oneOnOneCalls),
  }));
  const storage = onedrive?.storage || {};
  const sites = Array.isArray(sharepoint?.sites) ? sharepoint.sites : [];
  const siteRows = sites.map((site, index) => {
    const lastActivity = site.lastActivityDate || site.lastModifiedDateTime || null;
    const idleDays = daysBetween(lastActivity, now);
    return {
      key: site.id || site.webUrl || `site-${index}`,
      name: site.name || site.displayName || site.webUrl || "–",
      url: site.webUrl || "",
      createdAt: site.createdDateTime || null,
      lastActivity,
      idleDays,
      dormant: idleDays != null && idleDays >= DORMANT_SITE_DAYS,
    };
  });
  return {
    hasTeams: Boolean(teams),
    hasOneDrive: Boolean(onedrive),
    hasSharePoint: Boolean(sharepoint),
    teams: {
      total: toNumber(teamsInfo.total) || teamsList.length,
      activeUsers: toNumber(teamsInfo.activeUsers ?? activity.activeUsers),
      listTruncated: toNumber(teamsInfo.total) > teamsList.length,
      list: teamsList.map((team, index) => ({
        key: team.id || `team-${index}`,
        name: team.displayName || "–",
        description: team.description || "",
        members: toNumber(team.memberCount),
        channels: toNumber(team.channelCount),
        empty: toNumber(team.memberCount) === 0,
      })),
      messages: toNumber(messages.total ?? activity.totalMessages),
      channelMessages: toNumber(messages.teamChat),
      chatMessages: toNumber(messages.privateChat),
      meetings: toNumber(meetings.total ?? activity.totalMeetings),
      meetingsOrganized: toNumber(meetings.organized),
      calls: toNumber(calls.total),
      callDuration: calls.totalDuration || null,
      callAverage: calls.averageDuration || null,
      daily,
    },
    onedrive: {
      totalUsed: storage.totalUsed || null,
      totalFiles: toNumber(storage.totalFiles),
      averagePerUser: storage.averagePerUser || null,
      nearQuota: (Array.isArray(onedrive?.usersNearQuota) ? onedrive.usersNearQuota : []).map(
        (user, index) => ({
          key: user.email || `${user.name}-${index}`,
          name: user.name || user.email || "–",
          email: user.email || "",
          usagePercent: toNumber(user.usagePercent),
          used: user.used || null,
          files: toNumber(user.files),
        }),
      ),
    },
    sharepoint: {
      total: toNumber(sharepoint?.stats?.totalSites) || siteRows.length,
      dormant: siteRows.filter((site) => site.dormant).length,
      sites: siteRows,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Points d'attention                                                  */
/* ------------------------------------------------------------------ */

const TONE_RANK = { danger: 0, warn: 1, info: 2 };

/**
 * Points d'attention triés par gravité. `target` = [onglet, filtre] pour le lien profond.
 */
export function buildInsights({ users, mfa, licenses, secureScore, secret, snapshotAge, collab }) {
  const list = [];
  const push = (id, tone, params = {}, target = null) => list.push({ id, tone, target, ...params });

  if (users?.adminNoMfa) {
    push("adminNoMfa", "danger", { count: users.adminNoMfa }, ["users", "adminNoMfa"]);
  }
  if (secret?.daysLeft != null && secret.daysLeft <= SECRET_WARN_DAYS) {
    push(
      secret.daysLeft < 0 ? "secretExpired" : "secretExpiring",
      secret.daysLeft <= 7 ? "danger" : "warn",
      {
        count: Math.abs(secret.daysLeft),
      },
    );
  }
  if (licenses?.overAllocated) {
    push("overAllocated", "danger", { count: licenses.overAllocated }, [
      "licenses",
      "overAllocated",
    ]);
  }
  if (users?.noMfa) {
    const tone = mfa?.rate != null && mfa.rate < 80 ? "danger" : "warn";
    push("noMfa", tone, { count: users.noMfa, rate: mfa?.rate ?? "–" }, ["users", "noMfa"]);
  }
  if (secureScore && secureScore.pct < 70) {
    push(
      "secureScoreLow",
      secureScore.pct < 50 ? "danger" : "warn",
      {
        pct: Math.round(secureScore.pct),
      },
      ["security", null],
    );
  }
  if (users?.globalAdmins > GLOBAL_ADMIN_MAX) {
    push("tooManyGlobalAdmins", "warn", { count: users.globalAdmins, max: GLOBAL_ADMIN_MAX }, [
      "users",
      "admins",
    ]);
  }
  if (users?.disabledLicensed) {
    push("disabledLicensed", "warn", { count: users.disabledLicensed }, [
      "users",
      "disabledLicensed",
    ]);
  }
  if (users?.idleLicensed) {
    push("idleLicensed", "warn", { count: users.idleLicensed, days: INACTIVE_DAYS }, [
      "users",
      "idleLicensed",
    ]);
  }
  if (snapshotAge != null && snapshotAge >= STALE_SNAPSHOT_DAYS) {
    push("staleSnapshot", "warn", { count: snapshotAge });
  }
  if (users?.weakMfa) {
    push("weakMfa", "info", { count: users.weakMfa }, ["users", "weakMfa"]);
  }
  if (licenses?.available > 0 && licenses.unusedSkus) {
    push("unusedSeats", "info", { count: licenses.available }, ["licenses", "unused"]);
  }
  if (users?.globalAdmins === 1) {
    push("singleGlobalAdmin", "info", {}, ["users", "admins"]);
  }
  if (collab?.onedrive?.nearQuota?.length) {
    push("onedriveNearQuota", "info", { count: collab.onedrive.nearQuota.length }, [
      "collab",
      null,
    ]);
  }
  if (collab?.sharepoint?.dormant) {
    push("dormantSites", "info", { count: collab.sharepoint.dormant, days: DORMANT_SITE_DAYS }, [
      "collab",
      null,
    ]);
  }
  return list.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]);
}

/* ------------------------------------------------------------------ */
/* Formatage                                                           */
/* ------------------------------------------------------------------ */

const BYTE_UNITS = ["o", "Ko", "Mo", "Go", "To"];
const BYTE_UNITS_EN = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes, locale = "fr") {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return locale === "en" ? "0 B" : "0 o";
  const units = locale === "en" ? BYTE_UNITS_EN : BYTE_UNITS;
  const exp = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** exp;
  const digits = value >= 100 || exp === 0 ? 0 : 1;
  return `${value.toFixed(digits).replace(/\.0$/, "")} ${units[exp]}`;
}

export function shortTenantId(tenantId) {
  if (!tenantId) return null;
  const id = String(tenantId);
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}
