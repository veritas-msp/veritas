import {
  getEmailSecurityIntegrations,
  getIntegrationById,
  isIntegrationConfigured,
} from "../../AdminPage/integrations/integrationsCatalog";
const ANTISPAM_MANUAL_PROVIDER = {
  id: "manual",
  integrationId: null,
  label: "Autre solution",
  solutionName: null,
  icon: "mdi:email-plus-outline",
  description: "Saisie manuelle sans synchronisation API (utilisateurs, domaines, expiration).",
  status: "available",
  isManual: true,
  supportsGlobal: false,
  supportsDedicated: false,
};
function catalogIntegrationToAntispamProvider(integration) {
  return {
    id: integration.id,
    integrationId: integration.id,
    label: integration.name,
    solutionName: integration.name,
    icon: integration.icon || "mdi:email-secure-outline",
    iconColor: integration.iconColor,
    image: integration.image || (integration.id === "mailinblack" ? "mailinblack.png" : null),
    description: integration.description,
    status: integration.status === "comingSoon" ? "comingSoon" : "available",
    proOnly: Boolean(integration.proOnly),
    supportsGlobal: integration.status === "available",
    supportsDedicated: integration.status === "available",
    catalogIntegration: integration,
  };
}
export function getAntispamProviderOptions() {
  return getEmailSecurityIntegrations().map(catalogIntegrationToAntispamProvider);
}
export function getAntispamProvider(providerId) {
  if (providerId === "manual") return ANTISPAM_MANUAL_PROVIDER;
  return getAntispamProviderOptions().find((provider) => provider.id === providerId) || null;
}
export function resolveProviderGlobalConfigured(
  providerId,
  settingsMap = {},
  apiGlobalStatus = {},
) {
  if (!providerId) return false;
  if (providerId === "mailinblack") {
    return Boolean(apiGlobalStatus.mailinblack);
  }
  const integration = getIntegrationById(providerId);
  return isIntegrationConfigured(integration, settingsMap);
}
export function inferProviderIdFromSolution(solution) {
  if (!solution) return null;
  if (solution.providerId && solution.providerId !== "manual") return solution.providerId;
  if (solution.mailinblackTenantId) return "mailinblack";
  const rawName =
    `${solution.solution || solution.logiciel || solution.nom || solution.name || ""}`.toLowerCase();
  if (solution.customerId || rawName.includes("mailinblack") || rawName.includes("mail in black")) {
    return "mailinblack";
  }
  const name = rawName;
  const match = getEmailSecurityIntegrations().find(
    (integration) => name.includes(integration.id) || name.includes(integration.name.toLowerCase()),
  );
  return match?.id || null;
}
