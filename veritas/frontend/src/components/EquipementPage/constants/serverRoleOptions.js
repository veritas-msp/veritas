export const SERVER_ROLE_GROUPS = [
  {
    label: "Infrastructure",
    options: [
      "Hôte",
      "Hyperviseur",
      "Cluster",
      "Jump server / Bastion",
      "Équilibreur de charge",
      "Storage SAN/NAS",
    ],
  },
  {
    label: "Annuaire & réseau",
    options: [
      "Active Directory",
      "Contrôleur de domaine",
      "Azure AD Connect",
      "DNS",
      "DHCP",
      "NPS (Radius)",
      "PKI / Autorité de certification",
      "WDS / PXE",
      "NTP / Heure",
      "WSUS / Mises à jour",
    ],
  },
  {
    label: "Files & impression",
    options: ["Partage de fichiers", "DFS", "Impression"],
  },
  {
    label: "Bureau à distance & VDI",
    options: ["RDS", "VDI / Citrix", "RemoteApp"],
  },
  {
    label: "Applications",
    options: ["Application", "Web (IIS / Apache)", "ERP / Métier", "API", "Middleware / ESB"],
  },
  {
    label: "Bases de données",
    options: [
      "SQL Server",
      "Base de données",
      "PostgreSQL",
      "MySQL / MariaDB",
      "MongoDB",
      "Redis / Cache",
    ],
  },
  {
    label: "Backup & reprise",
    options: ["Backup", "Réplication", "Archivage", "PRA / Site de secours"],
  },
  {
    label: "Monitoring & sécurité",
    options: [
      "Monitoring",
      "Monitoring",
      "Syslog / SIEM",
      "Antivirus / EDR",
      "Proxy / Filtrage web",
      "VPN",
      "Firewalls applicatif (WAF)",
    ],
  },
  {
    label: "Messagerie & collaboration",
    options: ["Exchange", "Messagerie", "Teams / Collab", "SharePoint"],
  },
  {
    label: "Développement & DevOps",
    options: ["Git / CI-CD", "Conteneurs / Kubernetes", "Registry / Artefacts"],
  },
  {
    label: "Autre",
    options: ["Test", "Autres"],
  },
];
export const SERVER_ROLE_OPTIONS = SERVER_ROLE_GROUPS.flatMap((group) => group.options);
export const SERVER_ROLE_VALUE_ALIASES = {
  "Base de data": "Base de données",
  "Bases de data": "Bases de données",
};

/** Suggestions rapides — rôles les plus courants (valeur = clé catalogue FR). */
export const SERVER_ROLE_QUICK_PHYSICAL = [
  { value: "Hyperviseur", icon: "mdi:cube-outline" },
  { value: "Hôte", icon: "mdi:server" },
  { value: "Contrôleur de domaine", icon: "mdi:shield-account" },
  { value: "Active Directory", icon: "mdi:account-group" },
  { value: "SQL Server", icon: "mdi:database" },
  { value: "Partage de fichiers", icon: "mdi:folder-network" },
  { value: "Backup", icon: "mdi:backup-restore" },
  { value: "Jump server / Bastion", icon: "mdi:shield-key" },
  { value: "Monitoring", icon: "mdi:monitor-eye" },
  { value: "RDS", icon: "mdi:remote-desktop" },
];

export const SERVER_ROLE_QUICK_VIRTUAL = [
  { value: "Active Directory", icon: "mdi:account-group" },
  { value: "SQL Server", icon: "mdi:database" },
  { value: "Web (IIS / Apache)", icon: "mdi:web" },
  { value: "Application", icon: "mdi:application" },
  { value: "RDS", icon: "mdi:remote-desktop" },
  { value: "Exchange", icon: "mdi:email-outline" },
  { value: "DNS", icon: "mdi:dns" },
  { value: "DHCP", icon: "mdi:ip-network" },
  { value: "Conteneurs / Kubernetes", icon: "mdi:kubernetes" },
  { value: "Backup", icon: "mdi:backup-restore" },
];

export function getServerRoleQuickSuggestions(isVirtual = false) {
  return isVirtual ? SERVER_ROLE_QUICK_VIRTUAL : SERVER_ROLE_QUICK_PHYSICAL;
}
export function canonicalizeServerRole(role) {
  const raw = String(role || "").trim();
  return SERVER_ROLE_VALUE_ALIASES[raw] || raw;
}
const SERVER_ROLE_LOOKUP = new Set(SERVER_ROLE_OPTIONS.map((role) => role.trim().toLowerCase()));
export function isKnownServerRole(role) {
  const canonical = canonicalizeServerRole(role);
  return (
    SERVER_ROLE_LOOKUP.has(canonical.toLowerCase()) ||
    SERVER_ROLE_LOOKUP.has(
      String(role || "")
        .trim()
        .toLowerCase(),
    )
  );
}
export const normalizeServerRoles = (roles) => {
  const list = Array.isArray(roles) ? roles : roles ? [roles] : [];
  return list.map((role) => canonicalizeServerRole(role)).filter(Boolean);
};
