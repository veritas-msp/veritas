import { describe, expect, it, vi } from "vitest";
import { getNotificationCenterCopy } from "../../../components/Notifications/notificationCenterI18n";
import {
  DEFAULT_IN_APP_SETTINGS,
  IN_APP_EVENT_CATALOG,
  normalizeInAppSettings,
  normalizeUserInAppPreferences,
} from "../inAppNotificationSettings";
import {
  describeNotification,
  formatNotificationTime,
  groupNotificationsByDate,
  resolveNotificationTarget,
  ticketReference,
} from "../notificationPresentation";

const fr = getNotificationCenterCopy("fr");
const en = getNotificationCenterCopy("en");

const ticketItem = (type, payload = {}, extra = {}) => ({
  id: "n-1",
  type,
  title: "Titre enregistré",
  body: "Corps enregistré",
  ticketId: "t-1",
  createdAt: "2026-12-17T10:00:00.000Z",
  payload: {
    ticketFamily: "support",
    ticketNumber: 16,
    ticketTitle: "Imprimante en panne",
    clientName: "Domaine des Coteaux",
    ...payload,
  },
  ...extra,
});

describe("réglages de la cloche côté interface", () => {
  it("connaît chaque événement avec ses textes dans les 5 langues", () => {
    for (const locale of ["fr", "en", "de", "it", "es"]) {
      const copy = getNotificationCenterCopy(locale);
      for (const def of IN_APP_EVENT_CATALOG) {
        expect(copy.events[def.key]?.label, `${locale} ${def.key}`).toBeTruthy();
      }
    }
  });

  it("active tout par défaut et reprend l'ancien format jamais configuré", () => {
    expect(DEFAULT_IN_APP_SETTINGS.enabled).toBe(true);
    const migrated = normalizeInAppSettings({
      enabled: false,
      events: { ticket_resolved: { enabled: false, notifyWatchers: false } },
    });
    expect(migrated.enabled).toBe(true);
    expect(migrated.events.ticket_resolved).toMatchObject({ enabled: true, notifyWatchers: false });
  });

  it("garde la préférence « mentions » d'un agent (elle était perdue)", () => {
    const prefs = normalizeUserInAppPreferences({
      events: { ticket_mentioned: { enabled: false } },
      delivery: { sound: true },
    });
    expect(prefs.events.ticket_mentioned.enabled).toBe(false);
    expect(prefs.delivery).toEqual({ toast: true, sound: true, desktop: false });
  });
});

describe("rédaction d'une notification", () => {
  it("rédige dans la langue de l'agent à partir du payload", () => {
    const item = ticketItem("ticket_commented", {
      actorName: "Camille",
      actorKind: "client",
      preview: "Toujours bloqué",
    });
    expect(describeNotification(item, fr, "fr")).toMatchObject({
      headline: "Camille a répondu",
      subject: "#16 · Imprimante en panne",
      excerpt: "Toujours bloqué",
      meta: "Domaine des Coteaux",
    });
    expect(describeNotification(item, en, "en").headline).toBe("Camille replied");
  });

  it("distingue une note interne et un ticket sans assigné", () => {
    const note = ticketItem("ticket_commented", { actorName: "Alice", isInternal: true });
    expect(describeNotification(note, fr).headline).toBe("Alice a ajouté une note interne");
    const created = ticketItem("ticket_created", { unassigned: true, actorKind: "client" });
    expect(describeNotification(created, fr)).toMatchObject({
      headline: "Nouveau ticket non assigné",
      tone: "amber",
    });
  });

  it("traduit le statut et nomme un changement automatique", () => {
    const item = ticketItem("ticket_updated", { newStatus: "in_progress" });
    expect(describeNotification(item, fr).headline).toBe("Ticket passé « En cours »");
  });

  it("garde le texte enregistré pour un type inconnu", () => {
    const item = { id: "x", type: "legacy_type", title: "Ancien titre", body: "Ancien corps" };
    expect(describeNotification(item, fr)).toMatchObject({
      headline: "Ancien titre",
      excerpt: "Ancien corps",
    });
  });

  it("présente la référence du ticket", () => {
    expect(ticketReference(ticketItem("ticket_assigned"))).toBe("#16 · Imprimante en panne");
    expect(ticketReference({ payload: { ticketNumber: "#9" } })).toBe("#9");
    expect(ticketReference({ payload: {} })).toBe("");
  });
});

describe("classement et heure", () => {
  const now = new Date(2026, 11, 17, 15, 0, 0);
  const at = (days, hours = 9) => new Date(2026, 11, 17 - days, hours, 0, 0).toISOString();

  it("regroupe par jour dans l'ordre reçu", () => {
    const items = [
      { id: "a", createdAt: at(0) },
      { id: "b", createdAt: at(1) },
      { id: "c", createdAt: at(3) },
      { id: "d", createdAt: at(20) },
      { id: "e", createdAt: "pas une date" },
    ];
    const groups = groupNotificationsByDate(items, fr, now);
    expect(groups.map((group) => [group.label, group.items.map((item) => item.id)])).toEqual([
      ["Aujourd'hui", ["a"]],
      ["Hier", ["b"]],
      ["Cette semaine", ["c"]],
      ["Plus ancien", ["d", "e"]],
    ]);
  });

  it("donne une heure relative le jour même", () => {
    expect(formatNotificationTime(new Date(now.getTime() - 20000), fr, "fr", now)).toBe(
      "À l'instant",
    );
    expect(formatNotificationTime(new Date(now.getTime() - 5 * 60000), fr, "fr", now)).toBe(
      "5 min",
    );
    expect(formatNotificationTime(at(0, 12), fr, "fr", now)).toBe("3 h");
    expect(formatNotificationTime("", fr, "fr", now)).toBe("");
  });
});

describe("ouverture depuis la cloche", () => {
  it("ouvre une prestation dans la fiche prestation sans relire le ticket", async () => {
    const resolveTicketFamily = vi.fn();
    const target = await resolveNotificationTarget(
      ticketItem("ticket_commented", { ticketFamily: "sales" }),
      { resolveTicketFamily },
    );
    expect(resolveTicketFamily).not.toHaveBeenCalled();
    expect(target).toMatchObject({
      page: "TicketSalesDetail",
      params: { ticketId: "t-1", ticketNumber: "16", fromPage: "TicketSales" },
    });
  });

  it("vérifie la famille d'une ancienne notification « support »", async () => {
    const resolveTicketFamily = vi.fn(async () => ({ family: "sales" }));
    const target = await resolveNotificationTarget(ticketItem("ticket_commented"), {
      resolveTicketFamily,
    });
    expect(resolveTicketFamily).toHaveBeenCalledWith("t-1");
    expect(target.page).toBe("TicketSalesDetail");
  });

  it("mène au planning, à la supervision, ou nulle part pour un test", async () => {
    expect(
      await resolveNotificationTarget({
        type: "planning_tour_published",
        payload: { tourDate: "2026-12-18" },
      }),
    ).toEqual({ page: "Planning", params: { focusDate: "2026-12-18" } });
    expect(await resolveNotificationTarget({ type: "supervision_priority_alert" })).toEqual({
      page: "Hardware",
      params: {},
    });
    expect(
      await resolveNotificationTarget(ticketItem("ticket_commented", { isTest: true })),
    ).toBeNull();
  });
});
