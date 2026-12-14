const IGNORED_MFA_METHODS = new Set([
  "passwordauthenticationmethod",
  "password",
  "windowshelloforbusinessauthenticationmethod",
]);

export function parseMfaMethods(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((item) =>
        String(item || "")
          .toLowerCase()
          .trim(),
      )
      .filter(Boolean);
  }
  if (raw && typeof raw === "object") {
    return Object.values(raw)
      .map((item) =>
        String(item || "")
          .toLowerCase()
          .trim(),
      )
      .filter(Boolean);
  }
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    return parseMfaMethods(JSON.parse(trimmed));
  } catch {
    return trimmed
      .split(",")
      .map((item) => item.toLowerCase().trim())
      .filter(Boolean);
  }
}

export function asMfaBool(value) {
  if (value === true || value === 1 || value === "1") return true;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "true" || normalized === "t" || normalized === "yes" || normalized === "oui"
    );
  }
  return false;
}

function addIdentityKey(set, value) {
  const key = String(value || "")
    .toLowerCase()
    .trim();
  if (key) set.add(key);
}

export function collectMfaIdentityKeys(entry) {
  const keys = new Set();
  if (!entry) return keys;
  addIdentityKey(keys, entry.userPrincipalName);
  addIdentityKey(keys, entry.user_principal_name);
  addIdentityKey(keys, entry.upn);
  addIdentityKey(keys, entry.email);
  addIdentityKey(keys, entry.mail);
  return keys;
}

export function normalizeMfaRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const methods = parseMfaMethods(raw.mfa_methods || raw.mfaMethods || raw.methods);
  const hasMfa =
    asMfaBool(raw.has_mfa ?? raw.hasMfa ?? raw.hasMFA ?? raw.mfaEnabled) ||
    methods.some((method) => !IGNORED_MFA_METHODS.has(method));
  const isAdmin = asMfaBool(raw.is_admin ?? raw.isAdmin);
  const adminRole = raw.admin_role || raw.adminRole || null;
  const upn = raw.userPrincipalName || raw.user_principal_name || raw.email || raw.mail || "";
  return {
    ...raw,
    id: raw.id || raw.userId || raw.user_id || null,
    displayName: raw.displayName || raw.display_name || raw.name || upn,
    userPrincipalName: upn,
    email: raw.email || raw.mail || upn,
    has_mfa: hasMfa,
    hasMfa,
    hasMFA: hasMfa,
    mfa_methods: methods,
    mfaMethods: methods,
    is_admin: isAdmin,
    isAdmin,
    admin_role: adminRole,
    adminRole,
  };
}

export function normalizeMfaList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeMfaRecord).filter(Boolean);
}

/** O(1) MFA lookups for large tenant user tables. */
export function buildMfaLookupIndex(mfaDetails) {
  const list = normalizeMfaList(mfaDetails);
  const byId = new Map();
  const byKey = new Map();
  for (const entry of list) {
    const entryId =
      entry?.id != null ? String(entry.id) : entry?.user_id != null ? String(entry.user_id) : "";
    if (entryId && !byId.has(entryId)) byId.set(entryId, entry);
    for (const key of collectMfaIdentityKeys(entry)) {
      if (!byKey.has(key)) byKey.set(key, entry);
    }
  }
  return { byId, byKey, list };
}

export function getMfaUserFromIndex(user, mfaIndex) {
  if (!user) return null;
  if (mfaIndex?.byId || mfaIndex?.byKey) {
    const userId =
      user.id != null ? String(user.id) : user.userId != null ? String(user.userId) : "";
    if (userId && mfaIndex.byId?.has(userId)) return mfaIndex.byId.get(userId);
    for (const key of collectMfaIdentityKeys(user)) {
      if (mfaIndex.byKey?.has(key)) return mfaIndex.byKey.get(key);
    }
  } else if (Array.isArray(mfaIndex)) {
    return getMfaUserForUser(user, mfaIndex);
  }
  if (
    user.has_mfa != null ||
    user.hasMfa != null ||
    user.hasMFA != null ||
    user.mfaMethods ||
    user.mfa_methods ||
    user.is_admin != null ||
    user.isAdmin != null ||
    user.admin_role ||
    user.adminRole
  ) {
    return normalizeMfaRecord(user);
  }
  return null;
}

export function pickMfaDetailsFromSnapshot(data) {
  if (!data || typeof data !== "object") return [];
  const candidates = [
    data.mfaDetails,
    data.userMfaDetails,
    data.securityData?.mfaDetails,
    data.securityData?.userMfaDetails,
    data.security?.mfaDetails,
    data.security?.userMfaDetails,
  ];
  for (const candidate of candidates) {
    const list = normalizeMfaList(candidate);
    if (list.length) return list;
  }
  return [];
}

export function getMfaUserForUser(user, mfaDetails) {
  if (!user) return null;
  const list = Array.isArray(mfaDetails) ? mfaDetails : [];
  if (list.length) {
    const userId =
      user.id != null ? String(user.id) : user.userId != null ? String(user.userId) : "";
    const userKeys = collectMfaIdentityKeys(user);
    const found = list.find((entry) => {
      const entryId =
        entry?.id != null ? String(entry.id) : entry?.user_id != null ? String(entry.user_id) : "";
      if (userId && entryId && userId === entryId) return true;
      const entryKeys = collectMfaIdentityKeys(entry);
      for (const key of userKeys) {
        if (entryKeys.has(key)) return true;
      }
      return false;
    });
    if (found) return normalizeMfaRecord(found);
  }
  if (
    user.has_mfa != null ||
    user.hasMfa != null ||
    user.hasMFA != null ||
    user.mfaMethods ||
    user.mfa_methods ||
    user.is_admin != null ||
    user.isAdmin != null ||
    user.admin_role ||
    user.adminRole
  ) {
    return normalizeMfaRecord(user);
  }
  return null;
}

export function userHasMfa(mfaUser) {
  if (!mfaUser) return false;
  const normalized = normalizeMfaRecord(mfaUser);
  return Boolean(normalized?.has_mfa);
}

export function userIsAdmin(mfaUser) {
  return Boolean(normalizeMfaRecord(mfaUser)?.is_admin);
}

export function getMfaMethods(mfaUser) {
  return normalizeMfaRecord(mfaUser)?.mfaMethods || [];
}

export function userHasMethod(mfaUser, methodKey) {
  if (!methodKey) return false;
  return getMfaMethods(mfaUser).includes(String(methodKey).toLowerCase());
}

/** Méthodes MFA affichables : icône et libellé (mot de passe / Windows Hello ne comptent pas). */
export const MFA_METHOD_META = {
  microsoftauthenticatorauthenticationmethod: {
    icon: "mdi:cellphone-key",
    label: "Microsoft Authenticator",
  },
  phoneauthenticationmethod: { icon: "mdi:phone-message-outline", label: "Téléphone / SMS" },
  fido2authenticationmethod: { icon: "mdi:usb-flash-drive-outline", label: "Clé FIDO2" },
  softwareoathauthenticationmethod: {
    icon: "mdi:shield-key-outline",
    label: "Application OATH (TOTP)",
  },
  temporaryaccesspassauthenticationmethod: {
    icon: "mdi:timer-lock-outline",
    label: "Passe d'accès temporaire",
  },
  emailauthenticationmethod: { icon: "mdi:email-lock-outline", label: "E-mail" },
};

/** Méthodes MFA connues d'un utilisateur, sans doublon, avec icône et libellé. */
export function describeMfaMethods(mfaUser) {
  const seen = new Set();
  const out = [];
  for (const key of getMfaMethods(mfaUser)) {
    if (IGNORED_MFA_METHODS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, ...(MFA_METHOD_META[key] || { icon: "mdi:help-circle-outline", label: key }) });
  }
  return out;
}

/**
 * Rôles d'administration Entra ID : icône et libellé. Ordre = priorité d'affichage
 * (Global Administrator d'abord). Un rôle inconnu garde son nom Microsoft.
 */
export const ADMIN_ROLE_META = [
  {
    pattern: /global\s*administrator/i,
    icon: "mdi:earth",
    label: "Administrateur général",
    name: "Global Administrator",
  },
  {
    pattern: /privileged\s*role/i,
    icon: "mdi:shield-key",
    label: "Administrateur de rôle privilégié",
    name: "Privileged Role Administrator",
  },
  {
    pattern: /security\s*administrator/i,
    icon: "mdi:shield-account",
    label: "Administrateur de la sécurité",
    name: "Security Administrator",
  },
  {
    pattern: /conditional\s*access/i,
    icon: "mdi:shield-lock",
    label: "Administrateur de l'accès conditionnel",
    name: "Conditional Access Administrator",
  },
  {
    pattern: /teams\s*administrator/i,
    icon: "mdi:microsoft-teams",
    label: "Administrateur Teams",
    name: "Teams Administrator",
  },
  {
    pattern: /exchange\s*administrator/i,
    icon: "mdi:email-outline",
    label: "Administrateur Exchange",
    name: "Exchange Administrator",
  },
  {
    pattern: /sharepoint\s*administrator/i,
    icon: "mdi:microsoft-sharepoint",
    label: "Administrateur SharePoint",
    name: "SharePoint Administrator",
  },
  {
    pattern: /user\s*administrator/i,
    icon: "mdi:account-cog",
    label: "Administrateur des utilisateurs",
    name: "User Administrator",
  },
  {
    pattern: /billing\s*administrator/i,
    icon: "mdi:credit-card-outline",
    label: "Administrateur de facturation",
    name: "Billing Administrator",
  },
  {
    pattern: /cloud\s*application/i,
    icon: "mdi:cloud-cog",
    label: "Administrateur d'applications cloud",
    name: "Cloud Application Administrator",
  },
  {
    pattern: /application\s*administrator/i,
    icon: "mdi:application-cog",
    label: "Administrateur d'applications",
    name: "Application Administrator",
  },
  {
    pattern: /helpdesk\s*administrator/i,
    icon: "mdi:headset",
    label: "Administrateur du support technique",
    name: "Helpdesk Administrator",
  },
  {
    pattern: /intune\s*administrator/i,
    icon: "mdi:cellphone-cog",
    label: "Administrateur Intune",
    name: "Intune Administrator",
  },
  {
    pattern: /compliance\s*administrator/i,
    icon: "mdi:gavel",
    label: "Administrateur de la conformité",
    name: "Compliance Administrator",
  },
  {
    pattern: /authentication\s*administrator/i,
    icon: "mdi:fingerprint",
    label: "Administrateur de l'authentification",
    name: "Authentication Administrator",
  },
  {
    pattern: /license\s*administrator/i,
    icon: "mdi:certificate-outline",
    label: "Administrateur de licences",
    name: "License Administrator",
  },
  {
    pattern: /groups\s*administrator/i,
    icon: "mdi:account-group",
    label: "Administrateur de groupes",
    name: "Groups Administrator",
  },
  {
    pattern: /password\s*administrator/i,
    icon: "mdi:form-textbox-password",
    label: "Administrateur de mots de passe",
    name: "Password Administrator",
  },
  {
    pattern: /power\s*platform/i,
    icon: "mdi:power",
    label: "Administrateur Power Platform",
    name: "Power Platform Administrator",
  },
  {
    pattern: /global\s*reader/i,
    icon: "mdi:book-open-variant",
    label: "Lecteur général",
    name: "Global Reader",
  },
  {
    pattern: /directory\s*readers/i,
    icon: "mdi:account-eye",
    label: "Lecteurs de répertoire",
    name: "Directory Readers",
  },
  {
    pattern: /reports\s*reader/i,
    icon: "mdi:chart-box-outline",
    label: "Lecteur de rapports",
    name: "Reports Reader",
  },
];

/**
 * Rôles d'un utilisateur (chaîne « Rôle A, Rôle B »), sans doublon, triés par importance.
 * @param {string | null | undefined} adminRoleString
 */
export function describeAdminRoles(adminRoleString) {
  if (adminRoleString == null || String(adminRoleString).trim() === "") return [];
  const roles = String(adminRoleString)
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const role of roles) {
    const index = ADMIN_ROLE_META.findIndex((e) => e.pattern.test(role));
    const entry = index >= 0 ? ADMIN_ROLE_META[index] : null;
    const label = entry?.label || role;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({
      key: entry?.name || role,
      icon: entry?.icon || "mdi:shield-account-outline",
      label,
      name: entry?.name || role,
      rank: index >= 0 ? index : ADMIN_ROLE_META.length,
    });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
