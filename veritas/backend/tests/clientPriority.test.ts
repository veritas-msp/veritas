import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));

const hasPermission = vi.fn(async (..._args: unknown[]) => true);
vi.mock("../services/auth/permissionService.ts", () => ({
  userHasAnyPermission: (...args: unknown[]) => hasPermission(...args),
}));
vi.mock("../services/notifications/userNotificationService.js", () => ({
  loadUserInAppPreferences: async (userId: string) =>
    userId === "u-off" ? { events: { supervision_priority_alert: { enabled: false } } } : {},
}));

const { isPriorityActive, mapClientPriorityRow, parsePriorityInput, toAlertPriority } =
  await import("../utils/clients/clientPriority.js");
const { buildPriorityAlertNotification, notifyPriorityAlertsArrived } =
  await import("../services/supervision/supervisionPriorityNotifier.js");

const isoDay = (offsetDays: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// Période en cours, quel que soit le jour où le test tourne.
const priorityRow = {
  id: 12,
  name: "Domaine des Coteaux",
  priority_starts_on: isoDay(-3),
  priority_ends_on: isoDay(10),
  priority_reason: "Vendanges",
  priority_instructions: "Appeler M. Martin directement",
  priority_updated_at: null,
  priority_updated_by: null,
};

describe("période de priorité client", () => {
  it("est active du premier au dernier jour inclus", () => {
    const priority = { startsOn: "2026-09-01", endsOn: "2026-10-15" };
    expect(isPriorityActive(priority, "2026-08-31")).toBe(false);
    expect(isPriorityActive(priority, "2026-09-01")).toBe(true);
    expect(isPriorityActive(priority, "2026-10-15")).toBe(true);
    expect(isPriorityActive(priority, "2026-10-16")).toBe(false);
  });

  it("lit une fiche sans période comme non configurée", () => {
    expect(mapClientPriorityRow({ id: 3, name: "X" })).toMatchObject({
      clientId: "3",
      configured: false,
      active: false,
    });
  });

  it("refuse une saisie incomplète ou incohérente", () => {
    expect(parsePriorityInput({ startsOn: "2026-09-01", endsOn: "x", reason: "V" }).error).toBe(
      "invalid_dates",
    );
    expect(
      parsePriorityInput({ startsOn: "2026-09-10", endsOn: "2026-09-01", reason: "V" }).error,
    ).toBe("end_before_start");
    expect(
      parsePriorityInput({ startsOn: "2026-09-01", endsOn: "2026-09-10", reason: " " }).error,
    ).toBe("reason_required");
  });

  it("accepte une saisie valide, consigne facultative", () => {
    expect(
      parsePriorityInput({ startsOn: "2026-09-01", endsOn: "2026-09-10", reason: " Vendanges " }),
    ).toEqual({
      value: {
        startsOn: "2026-09-01",
        endsOn: "2026-09-10",
        reason: "Vendanges",
        instructions: null,
      },
    });
  });

  it("ne donne rien à l'alerte hors période", () => {
    expect(toAlertPriority({ active: false, reason: "V" })).toBeNull();
    expect(
      toAlertPriority({ active: true, reason: "V", instructions: null, endsOn: "2026-10-15" }),
    ).toEqual({ reason: "V", instructions: null, endsOn: "2026-10-15" });
  });
});

describe("notification d'une alerte de client prioritaire", () => {
  beforeEach(() => {
    query.mockReset();
    hasPermission.mockClear();
  });

  it("porte le motif, le client, l'équipement et la consigne", () => {
    const notification = buildPriorityAlertNotification(
      {
        id: "a1",
        clientId: 12,
        clientName: "Domaine des Coteaux",
        title: "Pompe hors ligne",
        severity: "critical",
        meta: { equipmentName: "SRV-CUVE" },
      },
      { reason: "Vendanges", instructions: "Appeler M. Martin directement" },
    );
    expect(notification.title).toBe("Client prioritaire (Vendanges) : Domaine des Coteaux");
    expect(notification.body).toBe(
      "SRV-CUVE · Pompe hors ligne\nConsigne : Appeler M. Martin directement",
    );
    expect(notification.payload).toMatchObject({ clientId: "12", href: "/supervision" });
  });

  it("prévient chaque membre de la supervision, sauf qui l'a coupée", async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM v_b_clients")) return { rows: [priorityRow] };
      if (sql.includes("FROM v_b_users")) {
        return {
          rows: [
            { id: "u-1", role: "user", profile: "N2" },
            { id: "u-off", role: "user", profile: "N2" },
          ],
        };
      }
      return { rows: [] };
    });
    const sent = await notifyPriorityAlertsArrived([
      { id: "a1", clientId: 12, severity: "critical", title: "Pompe hors ligne" },
      { id: "a2", clientId: 99, severity: "critical", title: "Autre client" },
      { id: "a3", clientId: 12, severity: "info", title: "Garantie" },
    ]);
    expect(sent).toBe(1);
    const inserts = query.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO"));
    expect(inserts).toHaveLength(1);
    expect((inserts[0]?.[1] as unknown[] | undefined)?.[0]).toBe("u-1");
  });

  it("ne fait rien sans client prioritaire", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(
      await notifyPriorityAlertsArrived([{ id: "a", clientId: 5, severity: "critical" }]),
    ).toBe(0);
    expect(hasPermission).not.toHaveBeenCalled();
  });
});
