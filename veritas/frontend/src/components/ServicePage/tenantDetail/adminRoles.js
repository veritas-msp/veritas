import { isGlobalAdminRole } from "./tenantDetailModel";

/**
 * Rôles d'administration Entra (noms Microsoft Graph, en anglais) regroupés par domaine :
 * une icône et un libellé court par domaine (copy.users.adminRoles), pour voir d'un coup
 * d'œil qui administre quoi. L'ordre fait le rang (le plus large d'abord) et la
 * correspondance : le premier motif qui convient l'emporte, les plus précis avant les
 * plus larges (téléphonie Teams avant Teams).
 */
export const ADMIN_ROLE_DOMAINS = [
  { key: "global", icon: "mdi:shield-crown-outline", test: isGlobalAdminRole },
  { key: "privileged", icon: "mdi:shield-key-outline", pattern: /privileged role/ },
  {
    key: "security",
    icon: "mdi:shield-lock-outline",
    pattern: /security (administrator|operator)/,
  },
  { key: "conditionalAccess", icon: "mdi:shield-sync-outline", pattern: /conditional access/ },
  {
    key: "authentication",
    icon: "mdi:two-factor-authentication",
    pattern: /authentication (policy )?administrator|privileged authentication/,
  },
  {
    key: "hybrid",
    icon: "mdi:sync",
    pattern: /hybrid identity|directory synchroni[sz]ation|on.?premises directory sync/,
  },
  { key: "users", icon: "mdi:account-cog-outline", pattern: /\buser (account )?administrator/ },
  { key: "exchange", icon: "mdi:microsoft-outlook", pattern: /exchange/ },
  { key: "sharepoint", icon: "mdi:microsoft-sharepoint", pattern: /sharepoint|onedrive/ },
  {
    key: "teamsVoice",
    icon: "mdi:phone-outline",
    pattern: /teams (communications|telephony|devices)/,
  },
  { key: "teams", icon: "mdi:microsoft-teams", pattern: /teams|skype for business|lync/ },
  { key: "intune", icon: "mdi:cellphone-cog", pattern: /intune/ },
  { key: "devices", icon: "mdi:laptop", pattern: /device|windows 365|cloud pc|windows update/ },
  { key: "apps", icon: "mdi:apps", pattern: /application (administrator|developer)/ },
  { key: "groups", icon: "mdi:account-group-outline", pattern: /groups administrator/ },
  {
    key: "helpdesk",
    icon: "mdi:lifebuoy",
    pattern: /helpdesk|password administrator|service support/,
  },
  { key: "billing", icon: "mdi:credit-card-outline", pattern: /billing/ },
  { key: "licenses", icon: "mdi:license", pattern: /license administrator/ },
  {
    key: "compliance",
    icon: "mdi:scale-balance",
    pattern: /compliance|ediscovery|information protection|insider risk/,
  },
  {
    key: "powerPlatform",
    icon: "mdi:lightning-bolt-outline",
    pattern: /power platform|dynamics|crm service/,
  },
  { key: "powerBi", icon: "mdi:chart-bar", pattern: /power ?bi|fabric/ },
  { key: "officeApps", icon: "mdi:microsoft-office", pattern: /office apps|\bedge administrator/ },
  { key: "printers", icon: "mdi:printer-outline", pattern: /printer/ },
  { key: "attackSimulation", icon: "mdi:hook", pattern: /attack (simulation|payload)/ },
  {
    key: "reports",
    icon: "mdi:file-chart-outline",
    pattern: /reports reader|usage summary|insights/,
  },
  { key: "reader", icon: "mdi:eye-outline", pattern: /reader/ },
];

const OTHER = { key: "other", icon: "mdi:shield-account-outline" };
const RANK = new Map(ADMIN_ROLE_DOMAINS.map((domain, index) => [domain.key, index]));
RANK.set(OTHER.key, ADMIN_ROLE_DOMAINS.length);

/** Domaine d'un rôle (« Exchange Administrator » → exchange), « other » s'il est inconnu. */
export function adminRoleDomain(role) {
  const name = String(role || "")
    .trim()
    .toLowerCase();
  if (!name) return OTHER;
  return (
    ADMIN_ROLE_DOMAINS.find((domain) =>
      domain.test ? domain.test(name) : domain.pattern.test(name),
    ) || OTHER
  );
}

/** Rang du rôle le plus large d'une liste (0 = administrateur général), pour trier. */
export function adminRolesRank(roles = []) {
  return (Array.isArray(roles) ? roles : []).reduce(
    (best, role) => Math.min(best, RANK.get(adminRoleDomain(role).key)),
    RANK.get(OTHER.key),
  );
}

/**
 * Rôles regroupés par domaine et triés du plus large au plus étroit :
 * `[{ key, icon, rank, roles: [noms Entra] }]`. Un rôle inconnu garde sa propre entrée.
 * Le rôle générique « Administrator » (rapport MFA sans détail) devient un domaine inconnu.
 */
export function groupAdminRoles(roles = []) {
  const byKey = new Map();
  for (const role of Array.isArray(roles) ? roles : []) {
    const name = String(role || "").trim();
    if (!name) continue;
    const domain = adminRoleDomain(name);
    const key = domain.key === OTHER.key ? `other:${name.toLowerCase()}` : domain.key;
    const entry = byKey.get(key);
    if (entry) {
      if (!entry.roles.includes(name)) entry.roles.push(name);
      continue;
    }
    byKey.set(key, {
      key,
      domain: domain.key,
      icon: domain.icon,
      rank: RANK.get(domain.key),
      roles: [name],
    });
  }
  return [...byKey.values()].sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
}

/** Libellé court d'un domaine ; un rôle inconnu garde son nom Entra. */
export function adminRoleLabel(group, labels = {}) {
  if (group.domain !== OTHER.key) return labels[group.domain] || group.roles[0];
  const name = group.roles[0];
  return /^administrator$/i.test(name) && labels.other ? labels.other : name;
}
