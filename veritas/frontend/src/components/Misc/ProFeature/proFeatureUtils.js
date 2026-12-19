import { toast } from "react-toastify";
import { PRO_FEATURE_PROMOS } from "./proFeaturePromos";
const PRO_FEATURE_PROMO_KEYS = {
  "Carnets de crédits support": "credits",
  "Support credit packs": "credits",
  "SLA support": "sla",
  "Support SLA": "sla",
  "Planning entreprise": "planning",
  "Dossier de réversibilité": "reversibility",
  "Reversibility file": "reversibility",
  "Company schedule": "planning",
  "Demandes de prestations": "prestations",
  "Ticket de Prestations / Services": "prestations",
  "Tickets Prestations / Services": "prestations",
  "Services / delivery tickets": "prestations",
  Prestations: "prestations",
  Campagne: "cyberCampaigns",
  "Campagnes cybersécurité": "cyberCampaigns",
  "Cybersecurity campaigns": "cyberCampaigns",
  "Vault documentaire": "vault",
  "Document vault": "vault",
  "Microsoft tenant": "Tenant Microsoft",
  "Google Workspace": "Google Workspace",
  Backup: "backup",
  "Partage d'accès": "sharedAccess",
  "Access sharing": "sharedAccess",
  "New service": "customContractModules",
  "Custom services": "customContractModules",
  "Services personnalisés": "customContractModules",
  "Tenant Microsoft": "Tenant Microsoft",
  TenantMicrosoft: "Tenant Microsoft",
  GoogleWorkspace: "Google Workspace",
};
let proFeaturePromoHandler = null;
let defaultProFeaturePromoHandler = null;
/** Presentation of the page on screen (it may stack the modal over its own dialogs). */
export function setProFeaturePromoHandler(handler) {
  proFeaturePromoHandler = typeof handler === "function" ? handler : null;
}
/**
 * App-wide presentation, mounted with the sidebar: used when the page on screen registers none,
 * so a Pro lock always opens the Veritas Pro presentation instead of a bare toast.
 */
export function setDefaultProFeaturePromoHandler(handler) {
  defaultProFeaturePromoHandler = typeof handler === "function" ? handler : null;
}
export function notifyProFeature(featureLabel, featureKey) {
  const label = String(featureLabel || "This feature").trim();
  const keyFromArg = featureKey && PRO_FEATURE_PROMOS[featureKey] ? featureKey : null;
  const mappedKey = keyFromArg || PRO_FEATURE_PROMO_KEYS[label];
  const handler = proFeaturePromoHandler || defaultProFeaturePromoHandler;
  if (handler) {
    if (mappedKey) {
      handler(mappedKey);
      return;
    }
    if (PRO_FEATURE_PROMOS[label]) {
      handler(label);
      return;
    }
  }
  toast.info(`${label} · available with Veritas Pro`);
}
