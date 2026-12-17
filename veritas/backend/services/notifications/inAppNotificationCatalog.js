/**
 * Catalogue unique des notifications de la cloche (centre de notifications).
 *
 * Une seule source de vérité pour :
 *  - les événements qui peuvent prévenir un agent dans l'appli, leur famille et leurs réglages
 *    par défaut (Administration › Notifications › Centre de notifications) ;
 *  - les préférences de chaque utilisateur (Mon profil › Notifications) ;
 *  - l'état effectif (réglage de l'administrateur ET choix de l'utilisateur).
 *
 * Le frontend en garde le miroir dans utils/notifications/inAppNotificationSettings.js :
 * les deux doivent rester alignés (mêmes clés, mêmes valeurs par défaut).
 */

/** Champs d'audience qu'un événement de ticket peut proposer à l'administrateur. */
export const IN_APP_AUDIENCE_FIELDS = [
  "notifyAssignees",
  "notifyWatchers",
  "notifyTeamWhenUnassigned",
  "excludeInternalComments",
];

export const IN_APP_EVENT_CATALOG = [
  {
    key: "ticket_mentioned",
    category: "tickets",
    defaults: { enabled: true, excludeInternalComments: false },
  },
  {
    key: "ticket_assigned",
    category: "tickets",
    defaults: { enabled: true },
  },
  {
    key: "ticket_commented",
    category: "tickets",
    defaults: {
      enabled: true,
      notifyAssignees: true,
      notifyWatchers: true,
      // Réponse d'un client sur un ticket sans assigné : sans ce relais, personne ne la voit.
      notifyTeamWhenUnassigned: true,
      excludeInternalComments: false,
    },
  },
  {
    key: "ticket_created",
    category: "tickets",
    defaults: {
      enabled: true,
      notifyAssignees: true,
      notifyWatchers: false,
      // Ticket arrivé sans assigné (e-mail, portail, supervision) : toute l'équipe support.
      notifyTeamWhenUnassigned: true,
    },
  },
  {
    key: "ticket_updated",
    category: "tickets",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: false },
  },
  {
    key: "ticket_resolved",
    category: "tickets",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: true },
  },
  {
    key: "ticket_satisfaction",
    category: "tickets",
    defaults: { enabled: true, notifyAssignees: true, notifyWatchers: false },
  },
  {
    key: "ticket_validation_requested",
    category: "tickets",
    defaults: { enabled: true },
  },
  {
    key: "ticket_validation_responded",
    category: "tickets",
    defaults: { enabled: true },
  },
  {
    key: "ticket_side_conversation",
    category: "tickets",
    defaults: { enabled: true },
  },
  {
    key: "planning_event_assigned",
    category: "planning",
    defaults: { enabled: true },
  },
  {
    key: "planning_tour_published",
    category: "planning",
    defaults: { enabled: true },
  },
  {
    key: "supervision_priority_alert",
    category: "supervision",
    defaults: { enabled: true },
  },
];

export const IN_APP_EVENT_KEYS = IN_APP_EVENT_CATALOG.map((item) => item.key);
const CATALOG_BY_KEY = new Map(IN_APP_EVENT_CATALOG.map((item) => [item.key, item]));

/** Événements que connaissait l'ancien format (avant la version 2 des réglages). */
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

export const ADMIN_SETTINGS_VERSION = 2;
export const USER_PREFERENCES_VERSION = 2;

export const DEFAULT_USER_DELIVERY = {
  /** Petite fenêtre en bas de l'écran à l'arrivée d'une notification. */
  toast: true,
  /** Son court à l'arrivée. */
  sound: false,
  /** Notification du système (navigateur) quand l'onglet Veritas n'est pas au premier plan. */
  desktop: false,
};

export function getInAppEventDef(key) {
  return CATALOG_BY_KEY.get(String(key || "")) || null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pickBool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

/**
 * Réglages de l'administrateur, au format version 2.
 *
 * Reprise de l'ancien format : son interrupteur général valait `false` par défaut et aucun
 * écran ne permettait de le remettre à `false` (il passait seulement à `true` en activant un
 * événement). `false` voulait donc dire « jamais configuré » : on applique alors les nouveaux
 * défauts, tout en gardant les audiences choisies (elles servent aussi aux e-mails). Quand il
 * valait `true`, chaque choix explicite d'événement est conservé.
 */
export function normalizeAdminInAppSettings(raw = {}) {
  const source = isPlainObject(raw) ? raw : {};
  const sourceEvents = isPlainObject(source.events) ? source.events : {};
  const isCurrent = source.version === ADMIN_SETTINGS_VERSION;
  const legacyConfigured = !isCurrent && source.enabled === true;
  const events = {};
  for (const def of IN_APP_EVENT_CATALOG) {
    const stored = isPlainObject(sourceEvents[def.key]) ? sourceEvents[def.key] : {};
    const keepStoredEnabled = isCurrent || (legacyConfigured && LEGACY_EVENT_KEYS.has(def.key));
    const event = {};
    for (const [field, fallback] of Object.entries(def.defaults)) {
      if (field === "enabled") {
        event.enabled = keepStoredEnabled ? pickBool(stored.enabled, fallback) : fallback;
      } else {
        event[field] = pickBool(stored[field], fallback);
      }
    }
    events[def.key] = event;
  }
  return {
    version: ADMIN_SETTINGS_VERSION,
    enabled: isCurrent ? pickBool(source.enabled, true) : true,
    events,
  };
}

/** Préférences d'un utilisateur, au format version 2 (l'ancien format se lit tel quel). */
export function normalizeUserInAppPreferences(raw = {}) {
  const source = isPlainObject(raw) ? raw : {};
  const sourceEvents = isPlainObject(source.events) ? source.events : {};
  const sourceDelivery = isPlainObject(source.delivery) ? source.delivery : {};
  return {
    version: USER_PREFERENCES_VERSION,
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

/** Un utilisateur reçoit-il cet événement ? (réglage admin ET préférence personnelle) */
export function isInAppEventDelivered(adminSettings, userPreferences, eventKey) {
  const admin = adminSettings?.version === ADMIN_SETTINGS_VERSION ? adminSettings : null;
  const effectiveAdmin = admin || normalizeAdminInAppSettings(adminSettings);
  const user =
    userPreferences?.version === USER_PREFERENCES_VERSION
      ? userPreferences
      : normalizeUserInAppPreferences(userPreferences);
  if (!getInAppEventDef(eventKey)) return false;
  if (!effectiveAdmin.enabled || effectiveAdmin.events[eventKey]?.enabled === false) return false;
  if (!user.enabled || user.events[eventKey]?.enabled === false) return false;
  return true;
}

/** État effectif par événement, affiché dans les préférences de l'utilisateur. */
export function resolveEffectiveInAppPreferences(adminSettings, userPreferences) {
  const admin = normalizeAdminInAppSettings(adminSettings);
  const user = normalizeUserInAppPreferences(userPreferences);
  return {
    enabled: admin.enabled && user.enabled,
    lockedByAdmin: !admin.enabled,
    events: Object.fromEntries(
      IN_APP_EVENT_KEYS.map((key) => {
        const adminEnabled = admin.enabled && admin.events[key]?.enabled !== false;
        const userEnabled = user.events[key]?.enabled !== false;
        return [
          key,
          {
            enabled: adminEnabled && user.enabled && userEnabled,
            lockedByAdmin: !adminEnabled,
            adminEnabled,
            userEnabled,
          },
        ];
      }),
    ),
  };
}
