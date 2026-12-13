import { buildEmptyFilterRoot } from "../../../utils/tickets/ticketViewFilterTree";
export const RULE_ACTION_OPTIONS = [
  {
    value: "create_ticket_support",
    label: "Create a support ticket",
  },
  {
    value: "create_ticket_services",
    label: "Create a services / professional services ticket",
    proOnly: true,
  },
  {
    value: "attach_comment",
    label: "Attach to an existing ticket (reply)",
  },
  {
    value: "ignore_mail",
    label: "Ignore",
  },
];
export const INGESTION_RULE_FORM_SECTIONS = [
  {
    id: "general",
    label: "Settings",
    description: "Name, action and status",
    icon: "mdi:tune-variant",
  },
  {
    id: "criteria",
    label: "Criteria",
    description: "Matching conditions",
    icon: "mdi:filter-outline",
  },
];
export const buildDefaultExclusionRule = () => ({
  id: `exclude-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  name: "",
  collectorId: "",
  filterRoot: buildEmptyFilterRoot(),
  criteria: [],
  action: "create_ticket_support",
  actionTemplate: "",
  archiveOnMatch: true,
  enabled: true,
});
export { normalizeIngestionAction } from "../../../utils/tickets/mailIngestionRules";
