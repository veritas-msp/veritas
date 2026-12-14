import {
  getDnsIntegrations,
  getIntegrationById,
  isIntegrationConfigured,
} from "../../AdminPage/integrations/integrationsCatalog";
const DNS_MANUAL_PROVIDER = {
  id: "manual",
  integrationId: null,
  label: "Autre registrar",
  icon: "mdi:web-plus",
  description: "Saisie manuelle sans synchronisation API (nom de domaine, expiration).",
  status: "available",
  isManual: true,
  supportsGlobal: false,
};
function catalogIntegrationToDnsProvider(integration) {
  return {
    id: integration.id,
    integrationId: integration.id,
    label: integration.name,
    icon: integration.icon || "mdi:web",
    iconColor: integration.iconColor,
    image: integration.image,
    description: integration.description,
    status: integration.status === "comingSoon" ? "comingSoon" : "available",
    proOnly: Boolean(integration.proOnly),
    supportsGlobal: integration.status === "available",
    catalogIntegration: integration,
  };
}
export function getDnsProviderOptions() {
  return [...getDnsIntegrations().map(catalogIntegrationToDnsProvider), DNS_MANUAL_PROVIDER];
}
export function getDnsProvider(providerId) {
  return getDnsProviderOptions().find((provider) => provider.id === providerId) || null;
}
export function resolveProviderGlobalConfigured(
  providerId,
  settingsMap = {},
  apiGlobalStatus = {},
) {
  if (!providerId) return false;
  if (providerId === "ovh") {
    return Boolean(apiGlobalStatus.ovh);
  }
  const integration = getIntegrationById(providerId);
  return isIntegrationConfigured(integration, settingsMap);
}
export function inferProviderIdFromDomain(domain) {
  if (!domain) return null;
  if (domain.providerId === "manual" || domain.isManual) return "manual";
  if (domain.providerId) return domain.providerId;
  const registrar = (domain.registrar || "").toLowerCase();
  if (registrar.includes("ovh")) return "ovh";
  if (registrar.includes("autre")) return "manual";
  const match = getDnsIntegrations().find(
    (integration) =>
      registrar.includes(integration.id) || registrar.includes(integration.name.toLowerCase()),
  );
  return match?.id || null;
}
