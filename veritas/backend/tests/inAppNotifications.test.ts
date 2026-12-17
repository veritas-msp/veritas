import { beforeEach, describe, expect, it, vi } from "vitest";

/* ——— Base simulée : chaque requête est reconnue à un morceau de son SQL ——— */
type Row = Record<string, unknown>;
const db = {
  ticket: null as Row | null,
  assignees: [] as string[],
  watchers: [] as string[],
  users: {} as Record<string, { name: string; role?: string; client_id?: string | null }>,
  team: [] as string[],
  prefs: {} as Record<string, unknown>,
  inserted: [] as Array<{ userId: string; type: string; title: string; body: string | null }>,
};

const query = vi.fn(async (sql: string, params: unknown[] = []) => {
  if (sql.includes("FROM v_b_tickets t")) return { rows: db.ticket ? [db.ticket] : [] };
  if (sql.includes("v_b_ticket_assignees")) {
    return { rows: db.assignees.map((user_id) => ({ user_id })) };
  }
  if (sql.includes("v_b_ticket_watchers")) {
    return { rows: db.watchers.map((user_id) => ({ user_id })) };
  }
  if (sql.includes("AS display_name")) {
    const user = db.users[String(params[0])];
    return {
      rows: user
        ? [
            {
              display_name: user.name,
              role: user.role || "user",
              client_id: user.client_id ?? null,
            },
          ]
        : [],
    };
  }
  if (sql.includes("LEFT JOIN v_b_users_settings")) {
    const ids = params[1] as string[];
    return { rows: ids.map((id) => ({ user_id: id, setting_value: db.prefs[id] ?? null })) };
  }
  if (sql.includes("client_id IS NULL")) {
    return { rows: db.team.map((id) => ({ id, role: "user", profile: null })) };
  }
  if (sql.includes("INSERT INTO v_b_user_notifications")) {
    const [userIds, types, titles, bodies] = params as [
      string[],
      string[],
      string[],
      Array<string | null>,
    ];
    userIds.forEach((userId, index) =>
      db.inserted.push({
        userId,
        type: types[index] ?? "",
        title: titles[index] ?? "",
        body: bodies[index] ?? null,
      }),
    );
    return { rows: userIds.map((user_id, index) => ({ id: `n-${index}`, user_id })) };
  }
  return { rows: [] };
});
vi.mock("../database/db.js", () => ({
  pool: { query: (sql: string, params?: unknown[]) => query(sql, params) },
}));

let storedInAppSettings: unknown = undefined;
vi.mock("../services/tickets/ticketAutomationConfigStore.js", () => ({
  loadNotificationEventsConfigRaw: async () => ({ inAppSettings: storedInAppSettings }),
  saveInAppSettingsRaw: async (next: unknown) => {
    storedInAppSettings = next;
  },
}));
vi.mock("../utils/auth/userSettingsStore.js", () => ({ upsertUserSetting: async () => {} }));
vi.mock("../utils/platform/settingsHelper.js", () => ({ decryptSetting: () => "fr" }));
vi.mock("../services/notifications/entitySubscriptionService.js", () => ({
  listTicketSubscriberUserIds: async () => [],
}));
// Seuls « a-1 », « a-2 » et « a-3 » voient les tickets ; « sales-1 » n'a pas le droit.
vi.mock("../services/auth/permissionService.ts", () => ({
  userHasAnyPermission: async (user: { id: string }) => user.id !== "sales-1",
}));
const broadcasts: string[][] = [];
vi.mock("../utils/notifications/userNotificationStream.js", () => ({
  broadcastUserNotificationsChanged: (ids: string[]) => {
    broadcasts.push([...ids]);
  },
}));

// Modules JavaScript : on donne ici la forme de ce qu'ils renvoient.
type Flags = Record<string, boolean | undefined>;
type InAppSettings = {
  version: number;
  enabled: boolean;
  events: Record<string, Flags | undefined>;
  delivery: Flags;
};
type EffectiveSettings = { events: Record<string, Flags | undefined> };
type Notify = (input: Record<string, unknown>) => Promise<{ notified: number }>;
type NotificationService = Record<
  "notifyInAppTicketCommented" | "notifyInAppTicketCreated" | "notifyInAppSideConversation",
  Notify
>;

const catalogModule = await import("../services/notifications/inAppNotificationCatalog.js");
const catalog = {
  IN_APP_EVENT_KEYS: catalogModule.IN_APP_EVENT_KEYS as string[],
  normalizeAdminInAppSettings: (raw?: unknown) =>
    catalogModule.normalizeAdminInAppSettings(raw as never) as unknown as InAppSettings,
  normalizeUserInAppPreferences: (raw?: unknown) =>
    catalogModule.normalizeUserInAppPreferences(raw as never) as unknown as InAppSettings,
  isInAppEventDelivered: (admin: unknown, user: unknown, key: string) =>
    catalogModule.isInAppEventDelivered(admin as never, user as never, key) as boolean,
  resolveEffectiveInAppPreferences: (admin: unknown, user: unknown) =>
    catalogModule.resolveEffectiveInAppPreferences(
      admin as never,
      user as never,
    ) as unknown as EffectiveSettings,
};

async function loadService(): Promise<NotificationService> {
  // Les réglages et l'équipe sont mis en cache dans le module : un module neuf par test.
  vi.resetModules();
  const service = await import("../services/notifications/userNotificationService.js");
  return service as unknown as NotificationService;
}

const notifiedIds = () => db.inserted.map((row) => row.userId).sort();

beforeEach(() => {
  db.ticket = {
    id: "t-1",
    ticket_number: 16,
    title: "Imprimante en panne",
    status: "open",
    type: "incident",
    category: "",
    client_id: 7,
    assigned_user_id: null,
    client_name: "Domaine des Coteaux",
  };
  db.assignees = [];
  db.watchers = [];
  db.users = {
    "a-1": { name: "Alice" },
    "a-2": { name: "Bastien" },
    "c-1": { name: "Camille (client)", role: "client", client_id: "7" },
  };
  db.team = ["a-1", "a-2", "a-3", "sales-1"];
  db.prefs = {};
  db.inserted = [];
  broadcasts.length = 0;
  storedInAppSettings = undefined;
  query.mockClear();
});

describe("réglages de la cloche (administration)", () => {
  it("active tout par défaut, interrupteur général compris", () => {
    const settings = catalog.normalizeAdminInAppSettings(undefined);
    expect(settings.version).toBe(2);
    expect(settings.enabled).toBe(true);
    for (const key of catalog.IN_APP_EVENT_KEYS) {
      expect(settings.events[key]?.enabled).toBe(true);
    }
    expect(settings.events.ticket_created).toMatchObject({
      notifyAssignees: true,
      notifyWatchers: false,
      notifyTeamWhenUnassigned: true,
    });
  });

  it("reprend un ancien réglage jamais configuré avec les nouveaux défauts et garde les audiences", () => {
    // Ancien format : l'interrupteur général à false voulait dire « jamais réglé ».
    const settings = catalog.normalizeAdminInAppSettings({
      enabled: false,
      events: {
        ticket_commented: { enabled: false, notifyWatchers: false, excludeInternalComments: true },
      },
    });
    expect(settings.enabled).toBe(true);
    expect(settings.events.ticket_commented).toMatchObject({
      enabled: true,
      notifyWatchers: false,
      excludeInternalComments: true,
    });
  });

  it("garde les choix d'un ancien réglage configuré et active les nouveaux événements", () => {
    const settings = catalog.normalizeAdminInAppSettings({
      enabled: true,
      events: { ticket_validation_requested: { enabled: false } },
    });
    expect(settings.events.ticket_validation_requested?.enabled).toBe(false);
    expect(settings.events.ticket_side_conversation?.enabled).toBe(true);
    expect(settings.events.planning_tour_published?.enabled).toBe(true);
  });

  it("respecte l'interrupteur général coupé au format actuel", () => {
    const settings = catalog.normalizeAdminInAppSettings({ version: 2, enabled: false });
    expect(settings.enabled).toBe(false);
  });
});

describe("préférences d'un agent", () => {
  it("garde les mentions et les alertes de supervision coupées", () => {
    const prefs = catalog.normalizeUserInAppPreferences({
      events: {
        ticket_mentioned: { enabled: false },
        supervision_priority_alert: { enabled: false },
      },
    });
    expect(prefs.events.ticket_mentioned?.enabled).toBe(false);
    expect(prefs.events.supervision_priority_alert?.enabled).toBe(false);
    expect(prefs.events.ticket_commented?.enabled).toBe(true);
    expect(prefs.delivery).toEqual({ toast: true, sound: false, desktop: false });
  });

  it("ne livre que si l'administration ET l'agent l'acceptent", () => {
    const admin = catalog.normalizeAdminInAppSettings({ version: 2, enabled: true });
    const off = { events: { ticket_resolved: { enabled: false } } };
    expect(catalog.isInAppEventDelivered(admin, null, "ticket_resolved")).toBe(true);
    expect(catalog.isInAppEventDelivered(admin, off, "ticket_resolved")).toBe(false);
    expect(catalog.isInAppEventDelivered(admin, { enabled: false }, "ticket_assigned")).toBe(false);
    expect(catalog.isInAppEventDelivered(admin, null, "unknown_event")).toBe(false);
    const adminOff = catalog.normalizeAdminInAppSettings({
      version: 2,
      events: { ticket_resolved: { enabled: false } },
    });
    const effective = catalog.resolveEffectiveInAppPreferences(adminOff, null);
    expect(effective.events.ticket_resolved).toMatchObject({ enabled: false, lockedByAdmin: true });
  });
});

describe("envoi des notifications de ticket", () => {
  it("prévient l'équipe support quand un client écrit sur un ticket sans assigné", async () => {
    const service = await loadService();
    const result = await service.notifyInAppTicketCommented({
      ticketId: "t-1",
      commentId: "m-1",
      authorUserId: "c-1",
      contentPreview: "<p>Toujours <b>bloqué</b></p>",
    });
    // « sales-1 » ne voit pas les tickets : pas prévenu.
    expect(notifiedIds()).toEqual(["a-1", "a-2", "a-3"]);
    expect(result).toEqual({ notified: 3 });
    expect(db.inserted[0]?.title).toBe("Nouveau message · #16 Imprimante en panne");
    expect(db.inserted[0]?.body).toBe("Camille (client) : Toujours bloqué");
    expect(broadcasts).toEqual([["a-1", "a-2", "a-3"]]);
  });

  it("ne relaie pas à l'équipe la réponse d'un agent sur un ticket sans assigné", async () => {
    const service = await loadService();
    const result = await service.notifyInAppTicketCommented({
      ticketId: "t-1",
      authorUserId: "a-1",
      contentPreview: "Je regarde",
    });
    expect(result).toEqual({ notified: 0 });
    expect(db.inserted).toEqual([]);
  });

  it("prévient les assignés mais jamais l'auteur du message", async () => {
    db.ticket = { ...db.ticket, assigned_user_id: "a-1" };
    db.assignees = ["a-2"];
    const service = await loadService();
    await service.notifyInAppTicketCommented({ ticketId: "t-1", authorUserId: "a-1" });
    expect(notifiedIds()).toEqual(["a-2"]);
  });

  it("respecte la préférence personnelle de chaque agent", async () => {
    db.prefs = { "a-2": { events: { ticket_created: { enabled: false } } } };
    const service = await loadService();
    await service.notifyInAppTicketCreated({ ticketId: "t-1", createdByUserId: "c-1" });
    expect(notifiedIds()).toEqual(["a-1", "a-3"]);
    expect(db.inserted[0]?.body).toBe("Ticket non assigné · Domaine des Coteaux.");
  });

  it("n'envoie rien quand l'administration a coupé la cloche", async () => {
    storedInAppSettings = { version: 2, enabled: false };
    const service = await loadService();
    await service.notifyInAppTicketCreated({ ticketId: "t-1", createdByUserId: "c-1" });
    expect(db.inserted).toEqual([]);
    expect(broadcasts).toEqual([]);
  });

  it("ignore les notes internes quand l'administration l'a choisi", async () => {
    db.assignees = ["a-2"];
    storedInAppSettings = {
      version: 2,
      enabled: true,
      events: { ticket_commented: { enabled: true, excludeInternalComments: true } },
    };
    const service = await loadService();
    const result = await service.notifyInAppTicketCommented({
      ticketId: "t-1",
      authorUserId: "a-1",
      isInternal: true,
    });
    expect(result).toEqual({ notified: 0 });
  });

  it("livre enfin les messages des conversations annexes", async () => {
    const service = await loadService();
    await service.notifyInAppSideConversation({
      ticketId: "t-1",
      recipientUserIds: ["a-2", "a-1"],
      authorUserId: "a-1",
      subject: "Pièce à commander",
    });
    expect(db.inserted.map((row) => [row.userId, row.type])).toEqual([
      ["a-2", "ticket_side_conversation"],
    ]);
  });
});
