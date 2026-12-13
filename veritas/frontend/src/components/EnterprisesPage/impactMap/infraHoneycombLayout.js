export const HARDWARE_TYPE_ORDER = [
  "Internet",
  "Firewalls",
  "Routeur",
  "Servers",
  "Storage",
  "Ordinateurs",
  "Switch",
  "BorneWifi",
  "TOIP",
  "Alimentation",
];
const HONEYCOMB_TABLE_TYPE_ORDER = HARDWARE_TYPE_ORDER.filter((type) => type !== "Ordinateurs");
const DEFAULT_HONEYCOMB_SLOTS = [
  {
    type: "Firewalls",
    q: 0,
    r: -1,
  },
  {
    type: "Internet",
    q: 0,
    r: 0,
  },
  {
    type: "Routeur",
    q: 1,
    r: -1,
  },
  {
    type: "Servers",
    q: 3,
    r: -1,
  },
  {
    type: "Storage",
    q: 3,
    r: 0,
  },
  {
    type: "Ordinateurs",
    q: 4,
    r: -1,
  },
  {
    type: "Alimentation",
    q: 4,
    r: 0,
  },
  {
    type: "Switch",
    q: 6,
    r: -1,
  },
  {
    type: "BorneWifi",
    q: 6,
    r: 0,
  },
  {
    type: "TOIP",
    q: 7,
    r: -1,
  },
];
const HONEYCOMB_THEME_GROUPS = [
  {
    id: "edge",
    types: ["Internet", "Firewalls", "Routeur"],
    slots: DEFAULT_HONEYCOMB_SLOTS.filter((slot) =>
      ["Internet", "Firewalls", "Routeur"].includes(slot.type),
    ),
  },
  {
    id: "compute",
    types: ["Servers", "Storage", "Ordinateurs", "Alimentation"],
    slots: DEFAULT_HONEYCOMB_SLOTS.filter((slot) =>
      ["Servers", "Storage", "Ordinateurs", "Alimentation"].includes(slot.type),
    ),
  },
  {
    id: "lan",
    types: ["Switch", "BorneWifi", "TOIP"],
    slots: DEFAULT_HONEYCOMB_SLOTS.filter((slot) =>
      ["Switch", "BorneWifi", "TOIP"].includes(slot.type),
    ),
  },
];
export function getDefaultHoneycombSlot(type) {
  return (
    DEFAULT_HONEYCOMB_SLOTS.find((slot) => slot.type === type) || {
      type,
      q: 0,
      r: 0,
    }
  );
}
export const INFRA_BRICK_GROUPS = [
  {
    id: "cybersecurity",
    label: "Cybersecurity",
    icon: "mdi:shield-lock-outline",
    types: ["Antivirus", "Antispam"],
  },
  {
    id: "services",
    label: "Services",
    icon: "mdi:cloud-outline",
    types: ["TenantMicrosoft", "GoogleWorkspace", "NDD", "CertificatsSSL", "LicensesAbonnements"],
  },
];

const INFRA_BRICK_GROUP_ICONS = Object.fromEntries(
  INFRA_BRICK_GROUPS.map((group) => [group.id, group.icon]),
);
const BRICK_TYPE_META = {
  Antivirus: {
    id: "antivirus",
    label: "Antivirus",
  },
  Antispam: {
    id: "antispam",
    label: "Antispam",
  },
  Backup: {
    id: "sauvegarde",
    label: "Sauvegarde",
  },
  TenantMicrosoft: {
    id: "tenant",
    label: "Tenant Microsoft",
  },
  GoogleWorkspace: {
    id: "google-workspace",
    label: "Google Workspace",
  },
  NDD: {
    id: "ndd",
    label: "Domain name",
  },
  CertificatsSSL: {
    id: "ssl",
    label: "Certificats SSL",
  },
  LicensesAbonnements: {
    id: "licences",
    label: "Licenses & abonnements",
  },
  Campagne: {
    id: "campagne",
    label: "Campagne",
  },
};
const COMING_SOON_BRICK_TYPES = new Set(["GoogleWorkspace"]);
const PRO_ONLY_BRICK_TYPES = new Set(["TenantMicrosoft", "Campagne"]);
const ALWAYS_CLICKABLE_BRICK_TYPES = new Set([
  "Antivirus",
  "Antispam",
  "NDD",
  "CertificatsSSL",
  "LicensesAbonnements",
  "Backup",
  "Campagne",
]);
function applyBrickAccessFlags(brick) {
  if (!brick) return brick;
  let next = {
    ...brick,
  };
  if (COMING_SOON_BRICK_TYPES.has(brick.type)) {
    next = {
      ...next,
      comingSoon: true,
      alwaysClickable: true,
    };
  }
  if (ALWAYS_CLICKABLE_BRICK_TYPES.has(brick.type)) {
    next = {
      ...next,
      alwaysClickable: true,
      comingSoon: false,
    };
  }
  if (PRO_ONLY_BRICK_TYPES.has(brick.type)) {
    next = {
      ...next,
      proOnly: true,
      alwaysClickable: true,
    };
  }
  return next;
}
const INFRA_BRICK_TYPES = INFRA_BRICK_GROUPS.flatMap((group) =>
  group.types.map((type) => ({
    id: BRICK_TYPE_META[type]?.id || type.toLowerCase(),
    type,
    label: BRICK_TYPE_META[type]?.label || type,
  })),
);
function buildSecurityBrick(type, label, items = []) {
  const list = Array.isArray(items) ? items : [];
  const primary = list[0];
  let status = "unmonitored";
  if (list.length > 0) {
    status = primary?.actif === false ? "neutral" : "ok";
  }
  return {
    id: type.toLowerCase(),
    type,
    label,
    name: label,
    status,
    count: list.length,
    items: list,
  };
}
function getSslItemStatus(item) {
  if (item?.error) return "critical";
  const expiration = item?.expiration || item?.validTo;
  if (!expiration) return "neutral";
  const expiry = new Date(expiration);
  if (Number.isNaN(expiry.getTime())) return "neutral";
  const now = new Date();
  if (expiry < now) return "critical";
  const warnDate = new Date(now);
  warnDate.setDate(warnDate.getDate() + 30);
  if (expiry <= warnDate) return "warning";
  return "ok";
}
function buildSslBrick(items = [], label = "Certificats SSL") {
  const list = Array.isArray(items) ? items : [];
  let status = "unmonitored";
  if (list.length > 0) {
    const statuses = list.map(getSslItemStatus);
    if (statuses.includes("critical")) status = "critical";
    else if (statuses.includes("warning")) status = "warning";
    else if (statuses.includes("ok")) status = "ok";
    else status = "neutral";
  }
  return {
    id: "ssl",
    type: "CertificatsSSL",
    label,
    name: label,
    status,
    count: list.length,
    items: list,
  };
}
function buildDomainBrick(items = [], { integrationReady = false, label = "Domain name" } = {}) {
  const list = Array.isArray(items) ? items : [];
  const hasDomains = list.length > 0;
  return {
    id: "ndd",
    type: "NDD",
    label,
    name: label,
    status: hasDomains ? "ok" : "unmonitored",
    count: list.length,
    items: list,
  };
}
function buildLicensesBrick(items = [], label = "Licenses & abonnements") {
  const list = Array.isArray(items) ? items : [];
  let status = "unmonitored";
  if (list.length > 0) {
    const statuses = list.map(getSslItemStatus);
    if (statuses.includes("critical")) status = "critical";
    else if (statuses.includes("warning")) status = "warning";
    else if (statuses.includes("ok")) status = "ok";
    else status = "neutral";
  }
  return {
    id: "licences",
    type: "LicensesAbonnements",
    label,
    name: label,
    status,
    count: list.length,
    items: list,
  };
}
function buildTenantBrick(tenantInfo = {}, label = "Tenant Microsoft") {
  const items =
    Array.isArray(tenantInfo.items) && tenantInfo.items.length > 0
      ? tenantInfo.items
      : tenantInfo.configured
        ? [tenantInfo]
        : [];
  const count = items.length;
  let status = "unmonitored";
  if (count > 0) {
    status = tenantInfo.status === "inactive" ? "neutral" : "ok";
  }
  return {
    id: "tenant",
    type: "TenantMicrosoft",
    label,
    name: label,
    status,
    count,
    items,
    meta: tenantInfo,
  };
}
function buildGoogleWorkspaceBrick(workspaceInfo = {}, label = "Google Workspace") {
  const configured = Boolean(workspaceInfo.configured);
  let status = "unmonitored";
  if (configured) {
    status = workspaceInfo.status === "inactive" ? "neutral" : "ok";
  }
  return {
    id: "google-workspace",
    type: "GoogleWorkspace",
    label,
    name: label,
    status,
    count: configured ? 1 : 0,
    items: configured ? [workspaceInfo] : [],
    meta: workspaceInfo,
  };
}
function buildBackupBrick(instances = [], label = "Sauvegarde") {
  const list = Array.isArray(instances) ? instances : [];
  const jobsCount = list.reduce((sum, instance) => {
    if (Number.isFinite(Number(instance?.jobsCount))) return sum + Number(instance.jobsCount);
    return sum + (Array.isArray(instance?.jobs) ? instance.jobs.length : 0);
  }, 0);
  let status = "unmonitored";
  if (list.length > 0) {
    const hasUnmapped = list.some(
      (instance) => instance.jobsCount > 0 && instance.mappedJobsCount === 0,
    );
    const hasMapped = list.some(
      (instance) => instance.jobsCount > 0 && instance.mappedJobsCount > 0,
    );
    if (hasUnmapped && !hasMapped) status = "unmonitored";
    else if (hasMapped) status = "ok";
    else status = "neutral";
  }
  return {
    id: "sauvegarde",
    type: "Backup",
    label,
    name: label,
    status,
    count: list.length,
    jobsCount,
    countLabel: list.length > 0 ? `${list.length} | ${jobsCount}` : null,
    items: list,
  };
}
function buildCampaignBrick(items = [], label = "Campagne") {
  const list = Array.isArray(items) ? items : [];
  let status = "unmonitored";
  if (list.length > 0) {
    const hasActive = list.some(
      (campaign) => campaign.status === "en_cours" || campaign.status === "active",
    );
    status = hasActive ? "ok" : "neutral";
  }
  return {
    id: "campagne",
    type: "Campagne",
    label,
    name: label,
    status,
    count: list.length,
    items: list,
  };
}
function buildAllInfraBricks({
  empty = false,
  antivirusItems = [],
  antispamItems = [],
  domainItems = [],
  domainIntegrationReady = false,
  sslItems = [],
  licenceItems = [],
  backupInstances = [],
  tenantInfo = {},
  googleWorkspaceInfo = {},
  campaignItems = [],
  getBrickTypeLabel = (type, fallback) => fallback || type,
} = {}) {
  if (empty) {
    return INFRA_BRICK_TYPES.map(({ id, type, label }) =>
      applyBrickAccessFlags({
        id,
        type,
        label: getBrickTypeLabel(type, label),
        name: getBrickTypeLabel(type, label),
        status: "unmonitored",
        count: 0,
        items: [],
      }),
    );
  }
  return [
    buildSecurityBrick("Antivirus", getBrickTypeLabel("Antivirus", "Antivirus"), antivirusItems),
    buildSecurityBrick("Antispam", getBrickTypeLabel("Antispam", "Antispam"), antispamItems),
    buildBackupBrick(backupInstances, getBrickTypeLabel("Backup", "Sauvegarde")),
    buildTenantBrick(tenantInfo, getBrickTypeLabel("TenantMicrosoft", "Tenant Microsoft")),
    buildGoogleWorkspaceBrick(
      googleWorkspaceInfo,
      getBrickTypeLabel("GoogleWorkspace", "Google Workspace"),
    ),
    buildDomainBrick(domainItems, {
      integrationReady: domainIntegrationReady,
      label: getBrickTypeLabel("NDD", "Domain name"),
    }),
    buildSslBrick(sslItems, getBrickTypeLabel("CertificatsSSL", "Certificats SSL")),
    buildLicensesBrick(
      licenceItems,
      getBrickTypeLabel("LicensesAbonnements", "Licenses & abonnements"),
    ),
    buildCampaignBrick(campaignItems, getBrickTypeLabel("Campagne", "Campagne")),
  ].map(applyBrickAccessFlags);
}
export function buildInfraBrickGroups(options = {}) {
  const { getBrickGroupLabel, getBrickTypeLabel, ...brickOptions } = options;
  const resolveGroupLabel = getBrickGroupLabel || ((_, fallback) => fallback);
  const resolveBrickLabel = getBrickTypeLabel || ((_, fallback) => fallback);
  const bricksByType = Object.fromEntries(
    buildAllInfraBricks({
      ...brickOptions,
      getBrickTypeLabel: resolveBrickLabel,
    }).map((brick) => [brick.type, brick]),
  );
  return INFRA_BRICK_GROUPS.map((group) => ({
    id: group.id,
    label: resolveGroupLabel(group.id, group.label),
    icon: group.icon,
    bricks: group.types.map((type) => bricksByType[type]).filter(Boolean),
  }));
}
const SECURITY_BRICK_TYPES = INFRA_BRICK_TYPES.map((brick) => brick.type);
