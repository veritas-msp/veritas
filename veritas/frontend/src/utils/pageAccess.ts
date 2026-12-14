/** "View" permission each page needs on top of its page access flag. */
/** Page key → shown or not (from the profile's "Accès pages"). */
export type PageAccess = Record<string, boolean>;

export const PAGE_VIEW_PERMISSION: Record<string, string> = {
  Dashboard: "dashboard.view",
  Hardware: "infrastructure.view",
  Campaigns: "campaigns.view",
  Projects: "projects.view",
  EquipmentInventory: "equipment_inventory.view",
  KnowledgeBase: "knowledge_base.view",
  Cybersecurite: "cybersecurite.view",
  Planning: "planning.view",
  Ticket: "tickets.view",
  TicketSales: "sales.view",
  Service: "services.view",
  Contrat: "clients.view",
  Contact: "contacts.view",
  Prestataire: "prestataires.view",
  DocumentsHub: "documents.view",
  Mon: "monitoring.view",
};

/** A page shows only when its page access is on AND the profile can view the module. */
export function boundPageAccessByPermissions(
  access: PageAccess,
  can: (permission: string) => boolean,
): PageAccess {
  const bounded = { ...access };
  for (const [key, viewPermission] of Object.entries(PAGE_VIEW_PERMISSION)) {
    if (bounded[key] !== false && !can(viewPermission)) bounded[key] = false;
  }
  return bounded;
}
