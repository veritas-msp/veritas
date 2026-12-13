/**
 * Campagnes MFA : relevé complet d'un tenant Microsoft 365 via Microsoft Graph.
 *
 * Un relevé = la liste des comptes (type, licence, rôles, méthodes enregistrées, dernière
 * connexion) + la posture du tenant (security defaults, accès conditionnel, stratégie des
 * méthodes, Secure Score, connexions des 7 derniers jours). Chaque appel de posture est
 * isolé : une permission manquante ne fait jamais échouer le relevé, elle est signalée.
 */
import {
  asGraphBool,
  callMicrosoftGraph,
  fetchDirectoryAdministrators,
  getClientOffice365Credentials,
  getMicrosoftGraphToken,
  isLikelyServiceAccount,
  mapInBatches,
} from "../../routes/integrations/office365.js";
import {
  SNAPSHOT_VERSION,
  isPrivilegedRole,
  levelFromMethods,
  normalizeMethod,
  normalizeMethods,
} from "./mfaCampaignModel.js";

const USER_FIELDS =
  "id,displayName,userPrincipalName,mail,userType,accountEnabled,assignedLicenses,createdDateTime,department,jobTitle,onPremisesSyncEnabled";
const MODERN_CLIENT_APPS = new Set(["browser", "mobile apps and desktop clients"]);
const SIGN_IN_WINDOW_DAYS = 7;
const PASSWORDLESS_METHODS = new Set([
  "fido2",
  "windowsHello",
  "platformCredential",
  "authenticatorPasswordless",
]);

export class CampaignCaptureError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

export function graphErrorCode(err) {
  const message = String(err?.message || err || "");
  if (
    /403|insufficient privileges|authorization_requestdenied|forbidden|accessdenied|does not have permission/i.test(
      message,
    )
  ) {
    return "forbidden";
  }
  if (/premium|not licensed|license|tenant is not/i.test(message)) return "license";
  if (/timeout|timed out|aborted/i.test(message)) return "timeout";
  return "error";
}

async function safe(task) {
  try {
    return { available: true, ...(await task()) };
  } catch (err) {
    return {
      available: false,
      error: graphErrorCode(err),
      message: String(err?.message || err || "").slice(0, 300),
    };
  }
}

async function fetchUsers(token) {
  try {
    // signInActivity impose une page de 120 au plus (et une licence Entra ID P1).
    const result = await callMicrosoftGraph(
      `/users?$select=${USER_FIELDS},signInActivity&$top=120`,
      token,
      { getAllPages: true },
    );
    return { users: result?.value || [], signInKnown: true };
  } catch {
    const result = await callMicrosoftGraph(`/users?$select=${USER_FIELDS}&$top=999`, token, {
      getAllPages: true,
    });
    return { users: result?.value || [], signInKnown: false };
  }
}

async function fetchRegistrationRows(token) {
  let lastError = null;
  for (const useBeta of [false, true]) {
    try {
      const result = await callMicrosoftGraph(
        "/reports/authenticationMethods/userRegistrationDetails?$top=999",
        token,
        { getAllPages: true, useBeta },
      );
      if (Array.isArray(result?.value) && result.value.length) return { rows: result.value };
    } catch (err) {
      lastError = err;
    }
  }
  return { rows: null, error: lastError ? graphErrorCode(lastError) : "empty" };
}

/** Repli quand le rapport d'enregistrement est indisponible : méthodes lues compte par compte. */
async function fetchMethodsPerUser(token, users) {
  const results = await mapInBatches(users, 8, async (user) => {
    try {
      const result = await callMicrosoftGraph(`/users/${user.id}/authentication/methods`, token);
      const raw = (result?.value || []).map((method) => method["@odata.type"]);
      return { id: user.id, methods: normalizeMethods(raw), ok: true };
    } catch {
      return { id: user.id, methods: [], ok: false };
    }
  });
  return new Map(results.map((entry) => [entry.id, entry]));
}

function licenseTier(skus) {
  const plans = new Set();
  for (const sku of skus || []) {
    if (sku.capabilityStatus && sku.capabilityStatus !== "Enabled") continue;
    for (const plan of sku.servicePlans || []) plans.add(String(plan.servicePlanName || ""));
  }
  if (plans.has("AAD_PREMIUM_P2")) return "P2";
  if (plans.has("AAD_PREMIUM")) return "P1";
  return "free";
}

function mapConditionalAccessPolicy(policy) {
  const users = policy.conditions?.users || {};
  const grant = policy.grantControls || {};
  const builtIn = (grant.builtInControls || []).map((c) => String(c).toLowerCase());
  const clientApps = (policy.conditions?.clientAppTypes || []).map((c) => String(c).toLowerCase());
  const includeUsers = users.includeUsers || [];
  const apps = policy.conditions?.applications || {};
  return {
    id: policy.id,
    name: policy.displayName || policy.id,
    state: policy.state,
    requiresMfa: builtIn.includes("mfa") || Boolean(grant.authenticationStrength),
    strength: grant.authenticationStrength?.displayName || null,
    block: builtIn.includes("block"),
    allUsers: includeUsers.includes("All"),
    roleCount: (users.includeRoles || []).length,
    groupCount: (users.includeGroups || []).length,
    userCount: includeUsers.filter((id) => id !== "All" && id !== "None").length,
    excludedCount:
      (users.excludeUsers || []).length +
      (users.excludeGroups || []).length +
      (users.excludeRoles || []).length,
    allApps: (apps.includeApplications || []).includes("All"),
    blocksLegacyAuth:
      builtIn.includes("block") &&
      clientApps.some((app) => app === "exchangeactivesync" || app === "other"),
    modifiedAt: policy.modifiedDateTime || policy.createdDateTime || null,
  };
}

async function fetchPosture(token) {
  const since = new Date(Date.now() - SIGN_IN_WINDOW_DAYS * 86400000).toISOString();
  const [license, securityDefaults, conditionalAccess, methodsPolicy, secureScore, signIns] =
    await Promise.all([
      safe(async () => {
        const result = await callMicrosoftGraph("/subscribedSkus", token);
        const skus = result?.value || [];
        return {
          tier: licenseTier(skus),
          skus: skus
            .filter((sku) => (sku.prepaidUnits?.enabled || 0) > 0)
            .map((sku) => sku.skuPartNumber)
            .filter(Boolean),
        };
      }),
      safe(async () => {
        const result = await callMicrosoftGraph(
          "/policies/identitySecurityDefaultsEnforcementPolicy",
          token,
        );
        return { enabled: Boolean(result?.isEnabled) };
      }),
      safe(async () => {
        const result = await callMicrosoftGraph("/identity/conditionalAccess/policies", token, {
          getAllPages: true,
        });
        return { policies: (result?.value || []).map(mapConditionalAccessPolicy) };
      }),
      safe(async () => {
        const result = await callMicrosoftGraph("/policies/authenticationMethodsPolicy", token);
        const campaign =
          result?.registrationEnforcement?.authenticationMethodsRegistrationCampaign || null;
        return {
          migrationState: result?.policyMigrationState || null,
          methods: (result?.authenticationMethodConfigurations || []).map((entry) => ({
            id: String(entry.id || "").toLowerCase(),
            state: entry.state || null,
          })),
          registrationCampaign: campaign
            ? { state: campaign.state || null, snoozeDays: campaign.snoozeDurationInDays ?? null }
            : null,
        };
      }),
      safe(async () => {
        const result = await callMicrosoftGraph("/security/secureScores?$top=1", token);
        const latest = result?.value?.[0];
        if (!latest) throw new Error("empty secure score");
        const identity = (latest.controlScores || []).filter(
          (control) => String(control.controlCategory || "").toLowerCase() === "identity",
        );
        const profiles = await callMicrosoftGraph(
          "/security/secureScoreControlProfiles?$top=999",
          token,
          { getAllPages: true },
        ).catch(() => null);
        const profileById = new Map((profiles?.value || []).map((p) => [p.id, p]));
        return {
          current: Number(latest.currentScore) || 0,
          max: Number(latest.maxScore) || 0,
          date: latest.createdDateTime || null,
          controls: identity.map((control) => {
            const profile = profileById.get(control.controlName) || {};
            return {
              id: control.controlName,
              title: profile.title || control.controlName,
              score: Number(control.score) || 0,
              max: Number(profile.maxScore) || null,
              userImpact: profile.userImpact || null,
              cost: profile.implementationCost || null,
            };
          }),
        };
      }),
      safe(async () => {
        const result = await callMicrosoftGraph(
          `/auditLogs/signIns?$filter=createdDateTime ge ${since}&$top=1000`,
          token,
        );
        const events = result?.value || [];
        const successes = events.filter((event) => event.status?.errorCode === 0);
        const mfa = successes.filter(
          (event) => event.authenticationRequirement === "multiFactorAuthentication",
        );
        const legacy = new Map();
        for (const event of successes) {
          const app = String(event.clientAppUsed || "");
          if (!app || MODERN_CLIENT_APPS.has(app.toLowerCase())) continue;
          const key = String(event.userPrincipalName || event.userId || "").toLowerCase();
          if (!key) continue;
          const entry = legacy.get(key) || {
            upn: event.userPrincipalName || key,
            apps: [],
            count: 0,
            last: null,
          };
          entry.count += 1;
          if (!entry.apps.includes(app)) entry.apps.push(app);
          if (!entry.last || event.createdDateTime > entry.last) entry.last = event.createdDateTime;
          legacy.set(key, entry);
        }
        return {
          windowDays: SIGN_IN_WINDOW_DAYS,
          sampled: events.length,
          truncated: Boolean(result?.["@odata.nextLink"]),
          successes: successes.length,
          mfaCount: mfa.length,
          mfaRate: successes.length
            ? Math.round((mfa.length / successes.length) * 1000) / 10
            : null,
          legacyUsers: [...legacy.values()].sort((a, b) => b.count - a.count).slice(0, 50),
        };
      }),
    ]);
  return { license, securityDefaults, conditionalAccess, methodsPolicy, secureScore, signIns };
}

function mapRegistrationByUser(rows) {
  const byId = new Map();
  const byUpn = new Map();
  for (const row of rows || []) {
    if (row?.id) byId.set(String(row.id), row);
    const upn = String(row?.userPrincipalName || "")
      .toLowerCase()
      .trim();
    if (upn) byUpn.set(upn, row);
  }
  return (user) =>
    byId.get(String(user.id)) ||
    byUpn.get(
      String(user.userPrincipalName || "")
        .toLowerCase()
        .trim(),
    ) ||
    null;
}

function rolesByUser(administrators) {
  const map = new Map();
  for (const admin of administrators || []) {
    const roles = String(admin.role || "")
      .split(",")
      .map((role) => role.trim())
      .filter(Boolean);
    const key = String(admin.id || "");
    if (!key) continue;
    map.set(key, [...new Set([...(map.get(key) || []), ...roles])]);
  }
  return map;
}

function preferredMethod(registration) {
  if (!registration) return null;
  const candidates = [
    registration.defaultMfaMethod,
    registration.userPreferredMethodForSecondaryAuthentication,
    ...(registration.systemPreferredAuthenticationMethods || []),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate === "none" || candidate === "unknownFutureValue") continue;
    const key = normalizeMethod(candidate);
    if (key) return key;
  }
  return null;
}

/**
 * Relevé brut d'un tenant (snapshot v3). Lève CampaignCaptureError si le tenant est
 * injoignable (identifiants absents, jeton refusé, liste des comptes illisible).
 */
export async function captureTenantMfaState({ clientId, credentialId = null, tenantId = null }) {
  const started = Date.now();
  const credentials = await getClientOffice365Credentials(clientId, {
    credentialId,
    tenantId,
  });
  if (!credentials) {
    throw new CampaignCaptureError("no_credentials", "Microsoft 365 credentials not configured");
  }
  let token;
  try {
    token = await getMicrosoftGraphToken(
      credentials.tenantId,
      credentials.clientId,
      credentials.clientSecret,
    );
  } catch (err) {
    throw new CampaignCaptureError("auth", String(err?.message || err));
  }

  let usersResult;
  try {
    usersResult = await fetchUsers(token);
  } catch (err) {
    throw new CampaignCaptureError(graphErrorCode(err), String(err?.message || err));
  }
  const rawUsers = usersResult.users;

  const [organization, registration, administrators, posture] = await Promise.all([
    callMicrosoftGraph(
      "/organization?$select=id,displayName,verifiedDomains,createdDateTime,countryLetterCode",
      token,
    ).catch(() => null),
    fetchRegistrationRows(token),
    fetchDirectoryAdministrators(token, rawUsers).catch(() => []),
    fetchPosture(token),
  ]);

  const findRegistration = mapRegistrationByUser(registration.rows);
  let perUser = null;
  if (!registration.rows) {
    const candidates = rawUsers.filter((user) => user.accountEnabled !== false);
    perUser = await fetchMethodsPerUser(token, candidates);
  }
  const adminRoles = rolesByUser(administrators);

  const users = rawUsers.map((user) => {
    const reg = findRegistration(user);
    const fallback = perUser?.get(user.id) || null;
    const methods = reg ? normalizeMethods(reg.methodsRegistered) : fallback?.methods || [];
    const roles = adminRoles.get(String(user.id)) || [];
    const admin = roles.some(isPrivilegedRole) || (reg ? asGraphBool(reg.isAdmin) : false);
    const lastSignIn =
      user.signInActivity?.lastSuccessfulSignInDateTime ||
      user.signInActivity?.lastSignInDateTime ||
      null;
    return {
      id: user.id,
      upn: user.userPrincipalName || "",
      name: user.displayName || user.userPrincipalName || "",
      mail: user.mail || null,
      type: String(user.userType || "").toLowerCase() === "guest" ? "guest" : "member",
      enabled: user.accountEnabled !== false,
      licensed: Array.isArray(user.assignedLicenses) && user.assignedLicenses.length > 0,
      admin,
      roles,
      service: isLikelyServiceAccount(user.displayName, user.userPrincipalName, user.mail),
      synced: Boolean(user.onPremisesSyncEnabled),
      department: user.department || null,
      jobTitle: user.jobTitle || null,
      methods,
      level: levelFromMethods(methods, reg ? asGraphBool(reg.isMfaRegistered) : false),
      defaultMethod: preferredMethod(reg),
      passwordless: reg
        ? asGraphBool(reg.isPasswordlessCapable)
        : methods.some((method) => PASSWORDLESS_METHODS.has(method)),
      ssprRegistered: reg ? asGraphBool(reg.isSsprRegistered) : null,
      methodsKnown: Boolean(reg) || Boolean(fallback?.ok),
      lastSignIn,
      lastSignInKnown: usersResult.signInKnown,
      created: user.createdDateTime || null,
    };
  });

  const org = organization?.value?.[0] || null;
  const domains = org?.verifiedDomains || [];
  return {
    version: SNAPSHOT_VERSION,
    capturedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    credentialId: credentials.id,
    tenant: {
      id: org?.id || credentials.tenantId,
      name: org?.displayName || null,
      defaultDomain: domains.find((d) => d.isDefault)?.name || domains[0]?.name || null,
      domainCount: domains.length,
      country: org?.countryLetterCode || null,
      createdAt: org?.createdDateTime || null,
    },
    sources: {
      registration: registration.rows ? "report" : "perUser",
      registrationError: registration.rows ? null : registration.error || null,
      signInActivity: usersResult.signInKnown,
      administrators: administrators.length > 0,
    },
    users,
    posture,
  };
}
