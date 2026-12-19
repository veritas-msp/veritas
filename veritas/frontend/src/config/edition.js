const envEdition = String(import.meta.env.REACT_APP_VERITAS_EDITION || "")
  .trim()
  .toLowerCase();
export function getEnvEdition() {
  return envEdition === "pro" ? "pro" : "community";
}
const COMMUNITY_SIDEBAR_KEYS = new Set([
  "Contrat",
  "Contact",
  // Providers directory, linked from the company record: a directory like companies and contacts.
  "Prestataire",
  "Ticket",
  "Hardware",
  "EquipmentInventory",
  "Mon",
  "Cybersecurite",
  "Service",
  "KnowledgeBase",
]);
/** Page keys that remain profile-gated in Community (not zeroed as Pro-only). */
const COMMUNITY_PRESERVED_ACCESS_KEYS = new Set(["Admin"]);
export const COMMUNITY_ADMIN_KEYS = new Set([
  "general",
  "users",
  "permissions",
  "clients",
  "tickets",
  "mail-collect",
  "notifications",
  "emails",
  "rmm",
  "maintenance",
  "injection",
  "equipment-purge",
  "client-portal",
  "license",
  "audit-log",
  "integrations",
  "server",
  "smtp",
]);
export function isCommunityEdition(edition) {
  return String(edition || getEnvEdition()).toLowerCase() !== "pro";
}
const COMMUNITY_SITES_PER_CLIENT = 3;
const COMMUNITY_TICKET_TEMPLATES_LIMIT = 3;
const COMMUNITY_TICKET_MACROS_LIMIT = 3;
const COMMUNITY_MSP_AGENTS_LIMIT = 3;
const COMMUNITY_CLIENT_PORTAL_LIMIT = 3;
export function getCommunityMspAgentsLimit(limits) {
  const fromApi = limits?.mspAgents;
  if (Number.isFinite(Number(fromApi)) && Number(fromApi) > 0) {
    return Number(fromApi);
  }
  return COMMUNITY_MSP_AGENTS_LIMIT;
}
export function getCommunityClientPortalLimit(limits) {
  const fromApi = limits?.clientPortalUsers;
  if (Number.isFinite(Number(fromApi)) && Number(fromApi) > 0) {
    return Number(fromApi);
  }
  return COMMUNITY_CLIENT_PORTAL_LIMIT;
}
export function getCommunitySitesLimit(limits) {
  const fromApi = limits?.sitesPerClient;
  if (Number.isFinite(Number(fromApi)) && Number(fromApi) > 0) {
    return Number(fromApi);
  }
  return COMMUNITY_SITES_PER_CLIENT;
}
export function getCommunityTicketTemplatesLimit(limits) {
  const fromApi = limits?.ticketTemplates;
  if (Number.isFinite(Number(fromApi)) && Number(fromApi) > 0) {
    return Number(fromApi);
  }
  return COMMUNITY_TICKET_TEMPLATES_LIMIT;
}
export function getCommunityTicketMacrosLimit(limits) {
  const fromApi = limits?.ticketMacros;
  if (Number.isFinite(Number(fromApi)) && Number(fromApi) > 0) {
    return Number(fromApi);
  }
  return COMMUNITY_TICKET_MACROS_LIMIT;
}
const PRO_ONLY_DOC_TYPES = new Set([
  "Campaigns",
  "CampaignDetail",
  "Projects",
  "ProjectDetail",
  "Planning",
  "Dashboard",
  "TicketSales",
  "TicketSalesCreate",
  "TicketSalesDetail",
  "Rapport",
  "Report",
  "DocumentsHub",
  // Microsoft 365 tenant and the old monitoring screens read Pro integrations (Graph, Checkmk).
  "TenantDetail",
  "MonitoringDetail",
]);
export function isProOnlyDocType(docType) {
  return PRO_ONLY_DOC_TYPES.has(String(docType || ""));
}
export function filterAccessForEdition(access, edition) {
  if (!isCommunityEdition(edition)) return access;
  const next = {};
  for (const key of Object.keys(access || {})) {
    if (COMMUNITY_SIDEBAR_KEYS.has(key) || COMMUNITY_PRESERVED_ACCESS_KEYS.has(key)) {
      next[key] = !!access[key];
    } else {
      next[key] = false;
    }
  }
  for (const key of COMMUNITY_SIDEBAR_KEYS) {
    if (next[key] === undefined && access[key] !== undefined) {
      next[key] = !!access[key];
    }
  }
  for (const key of COMMUNITY_PRESERVED_ACCESS_KEYS) {
    if (access[key] !== undefined) {
      next[key] = !!access[key];
    }
  }
  next.Hardware = true;
  next.Mon = true;
  return next;
}
