/**
 * Miroir du catalogue serveur (backend/services/notifications/inAppNotificationCatalog.js) :
 * mêmes clés, mêmes valeurs par défaut, même reprise de l'ancien format. Les libellés vivent
 * dans components/Notifications/notificationCenterI18n.js.
 */

export const IN_APP_CATEGORIES = [
  { key: "tickets", icon: "mdi:ticket-confirmation-outline" },
  { key: "planning", icon: "mdi:calendar-clock-outline" },
  { key: "supervision", icon: "mdi:monitor-eye" },
];

export const IN_APP_EVENT_CATALOG = [
  {
    key: "ticket_mentioned",
    category: "tickets",
    icon: "mdi:at",
    tone: "violet",
    defaults: { enabled: true, excludeInternalComments: false },
  },
  {
    key: "ticket_assigned",
    category: "tickets",
    icon: "mdi:account-arrow-right-outline",
    tone: "blue",
    defaults: { enabled: true },
  },
  {
    key: "ticket_commented",
    category: "tickets",
    icon: "mdi:comment-text-outline",
    tone: "teal",
    defaults: {
      enabled: true,
      notifyAssignees: true,
      notifyWatchers: true,
      notifyTeamWhenUnassigned: true,
      excludeInternalComments: false,
    },
  },
  {
    key: "ticket_created",
    category: "tickets",
    icon: "mdi:ticket-confirmation-outline",
    tone: "blue",
    defaults: {
      enabled: true,
      notifyAssignees: true,
      notifyWatchers: false,
      notifyTeamWhenUnassigned: true,
    },
  },
  {
    key: "ticket_updated",
    category: "tickets",
    icon: "mdi:swap-horizontal",
    tone: "slate",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: false },
  },
  {
    key: "ticket_resolved",
    category: "tickets",
    icon: "mdi:check-circle-outline",
    tone: "green",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: true },
  },
  {
    key: "ticket_satisfaction",
    category: "tickets",
    icon: "mdi:star-outline",
    tone: "amber",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: false },
  },
  {
    key: "ticket_validation_requested",
    category: "tickets",
    icon: "mdi:clipboard-check-outline",
    tone: "amber",
    defaults: { enabled: true },
  },
  {
    key: "ticket_validation_responded",
    category: "tickets",
    icon: "mdi:clipboard-text-outline",
    tone: "green",
    defaults: { enabled: true },
  },
  {
    key: "ticket_side_conversation",
    category: "tickets",
    icon: "mdi:forum-outline",
    tone: "teal",
    defaults: { enabled: true },
  },
  {
    key: "planning_event_assigned",
    category: "planning",
    icon: "mdi:calendar-account-outline",
    tone: "blue",
    defaults: { enabled: true },
  },
  {
    key: "planning_tour_published",
    category: "planning",
    icon: "mdi:map-marker-path",
    tone: "blue",
    defaults: { enabled: true },
  },
  {
    key: "supervision_priority_alert",
    category: "supervision",
    icon: "mdi:alert-decagram-outline",
    tone: "red",
    defaults: { enabled: true },
  },
];

export const IN_APP_EVENT_KEYS = IN_APP_EVENT_CATALOG.map((item) => item.key);
const CATALOG_BY_KEY = new Map(IN_APP_EVENT_CATALOG.map((item) => [item.key, item]));

/** Champs d'audience (réglage administrateur), dans l'ordre d'affichage. */
export const IN_APP_AUDIENCE_FIELDS = [
  "notifyAssignees",
  "notifyWatchers",
  "notifyTeamWhenUnassigned",
  "excludeInternalComments",
];

export const DEFAULT_USER_DELIVERY = { toast: true, sound: false, desktop: false };

const LEGACY_EVENT_KEYS = new Set([
  "ticket_commented",
  "ticket_assigned",
  "ticket_created",
  "ticket_updated",
  "ticket_resolved",
  "ticket_satisfaction",
  "ticket_validation_requested",
  "ticket_validation_responded",
  "ticket_mentioned",
]);

export function getInAppEventDef(key) {
  return CATALOG_BY_KEY.get(String(key || "")) || null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickBool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/** Réglages de l'administrateur (version 2) ; reprise de l'ancien format comme le serveur. */
export function normalizeInAppSettings(raw = {}) {
  const source = isPlainObject(raw) ? raw : {};
  const sourceEvents = isPlainObject(source.events) ? source.events : {};
  const isCurrent = source.version === 2;
  const legacyConfigured = !isCurrent && source.enabled === true;
  const events = {};
  for (const def of IN_APP_EVENT_CATALOG) {
    const stored = isPlainObject(sourceEvents[def.key]) ? sourceEvents[def.key] : {};
    const keepStoredEnabled = isCurrent || (legacyConfigured && LEGACY_EVENT_KEYS.has(def.key));
    const event = {};
    for (const [field, fallback] of Object.entries(def.defaults)) {
      event[field] =
        field === "enabled" && !keepStoredEnabled ? fallback : pickBool(stored[field], fallback);
    }
    events[def.key] = event;
  }
  return { version: 2, enabled: isCurrent ? pickBool(source.enabled, true) : true, events };
}

export const DEFAULT_IN_APP_SETTINGS = normalizeInAppSettings({ version: 2 });

/** Préférences d'un utilisateur (version 2). */
export function normalizeUserInAppPreferences(raw = {}) {
  const source = isPlainObject(raw) ? raw : {};
  const sourceEvents = isPlainObject(source.events) ? source.events : {};
  const sourceDelivery = isPlainObject(source.delivery) ? source.delivery : {};
  return {
    version: 2,
    enabled: source.enabled !== false,
    delivery: Object.fromEntries(
      Object.entries(DEFAULT_USER_DELIVERY).map(([field, fallback]) => [
        field,
        pickBool(sourceDelivery[field], fallback),
      ]),
    ),
    events: Object.fromEntries(
      IN_APP_EVENT_KEYS.map((key) => {
        const stored = sourceEvents[key];
        return [key, { enabled: !(isPlainObject(stored) && stored.enabled === false) }];
      }),
    ),
  };
}

export const DEFAULT_USER_IN_APP_PREFERENCES = normalizeUserInAppPreferences();
