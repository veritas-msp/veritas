import { describe, expect, it } from "vitest";

import { buildAlertTicketPrefill, queueItemIdOf } from "./supervisionTicketPrefill";

const queueItem = {
  queueItemId: "mk:42",
  title: "Critical - Host DOWN",
  clientId: 7,
  clientName: "Acme",
  equipmentId: 314,
  serviceName: "PING",
  createdAt: "2026-12-16T08:30:00.000Z",
  equipment: { id: 314, name: "SRV-AD01" },
  alertState: { meta: { pluginOutput: "CRIT - 10.0.0.4 rta nan, lost 100%" } },
};

describe("buildAlertTicketPrefill", () => {
  it("takes the company, the device and the alert details from a queue alert", () => {
    const draft = buildAlertTicketPrefill([queueItem], { locale: "fr", localeTag: "fr-FR" });
    expect(draft).toMatchObject({
      clientId: "7",
      clientName: "Acme",
      equipmentId: "314",
      equipmentName: "SRV-AD01",
      title: "SRV-AD01 — PING",
      queueItemIds: ["mk:42"],
    });
    expect(draft.description).toContain("Alerte de supervision : Critical - Host DOWN");
    expect(draft.description).toContain("Périphérique : SRV-AD01");
    expect(draft.description).toContain("Entreprise : Acme");
    expect(draft.description).toContain("Message de la supervision : CRIT - 10.0.0.4");
    expect(draft.description).toContain("Levée le : 16/12/2026");
    expect(draft.description.endsWith("Créé depuis le centre de supervision de Veritas.")).toBe(
      true,
    );
  });

  it("reads the raw alerts of a follow-up, keeps one block per alert and the follow-up title", () => {
    const followAlerts = [
      { id: 1, queueItemId: "mk:1", clientId: 7, equipmentId: 9, title: "Disk C:", meta: {} },
      { id: 2, queueItemId: "mk:2", clientId: 7, equipmentId: 9, title: "CPU load", meta: {} },
      { id: 3, queueItemId: "mk:1", clientId: 7, equipmentId: 9, title: "Disk C:", meta: {} },
    ];
    const draft = buildAlertTicketPrefill(followAlerts, { locale: "en", title: "Suivi SRV-01" });
    expect(draft.title).toBe("Suivi SRV-01");
    expect(draft.queueItemIds).toEqual(["mk:1", "mk:2"]);
    expect(draft.description).toContain("Monitoring alert : CPU load");
    expect(draft.description.split("Monitoring alert :")).toHaveLength(4);
  });

  it("stays usable without company or device", () => {
    const draft = buildAlertTicketPrefill({ queueItemId: "pve:1:x", title: "Backup failed" });
    expect(draft.clientId).toBeNull();
    expect(draft.equipmentId).toBeNull();
    expect(draft.title).toBe("Backup failed");
    expect(queueItemIdOf({ alertState: { queueItemId: "a:b" } })).toBe("a:b");
  });
});
