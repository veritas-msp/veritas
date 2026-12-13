import { getTicketTypeIcon } from "../../utils/tickets/ticketReminderEvent";
import { mapPlanningEventTypeToUi } from "../AdminPage/planning/planningEventTypeConstants";

export const PLANNING_EVENT_TYPES = [
  {
    value: "intervention",
    label: "Intervention",
    icon: "mdi:wrench",
    kpiTone: "blue",
  },
  {
    value: "presentation",
    label: "Presentation",
    icon: "mdi:presentation",
    kpiTone: "violet",
  },
  {
    value: "maintenance_preventive",
    label: "Preventive",
    icon: "mdi:shield-check",
    kpiTone: "amber",
  },
  {
    value: "maintenance",
    label: "Maintenance",
    icon: "mdi:cog",
    kpiTone: "orange",
  },
  {
    value: "mise_a_jour",
    label: "Update",
    icon: "mdi:update",
    kpiTone: "blue",
  },
  {
    value: "conge",
    label: "Leave",
    icon: "mdi:beach",
    kpiTone: "teal",
  },
  {
    value: "integration_monitoring",
    label: "Monitoring",
    icon: "mdi:chart-line-variant",
    kpiTone: "cyan",
  },
  {
    value: "campagne",
    label: "Campagne",
    icon: "mdi:shield-lock",
    kpiTone: "violet",
  },
  {
    value: "other",
    label: "Other",
    icon: "mdi:calendar-blank",
    kpiTone: "orange",
  },
];

let runtimePlanningTypes = null;

export function setPlanningEventTypesCache(types) {
  if (!Array.isArray(types) || types.length === 0) {
    runtimePlanningTypes = null;
    return;
  }
  runtimePlanningTypes = types.map((type) => (type.value ? type : mapPlanningEventTypeToUi(type)));
}

export function getPlanningEventTypesList() {
  return runtimePlanningTypes || PLANNING_EVENT_TYPES;
}

const PLANNING_TYPE_LABELS = Object.fromEntries(
  PLANNING_EVENT_TYPES.map((type) => [type.value, type.label]),
);

function getPlanningLegendItems(types = getPlanningEventTypesList()) {
  return Array.isArray(types) ? [...types] : [];
}

const PLANNING_LEGEND_ITEMS = getPlanningLegendItems(PLANNING_EVENT_TYPES);

export function getPlanningEventTypeKey(event) {
  if (event?.isTicketReminder || event?.ticketId) {
    return "support";
  }
  return event?.resource || event?.type || "other";
}

export function getPlanningEventTypeIcon(event, types = getPlanningEventTypesList()) {
  if (event?.isTicketReminder || event?.ticketId) {
    return getTicketTypeIcon(event.ticketType);
  }
  const key = getPlanningEventTypeKey(event);
  const match = types.find((type) => type.value === key);
  return match?.icon || "mdi:calendar-blank";
}
