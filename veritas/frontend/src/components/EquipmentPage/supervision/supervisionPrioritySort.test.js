import { describe, expect, it } from "vitest";

import { buildQueueItemsFromSupervisionAlerts } from "./supervisionQueueUtils";

const alert = (id, severity, minutesAgo, extra = {}) => ({
  id,
  queueItemId: `q-${id}`,
  severity,
  status: "open",
  title: `Alerte ${id}`,
  clientId: extra.clientId ?? 1,
  clientName: "Client",
  createdAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
  ...extra,
});

describe("file de supervision — clients prioritaires", () => {
  it("met les alertes d'un client en période de priorité devant, même moins graves", () => {
    const items = buildQueueItemsFromSupervisionAlerts([
      alert("a", "critical", 30),
      alert("b", "warning", 10, {
        clientId: 2,
        clientPriority: { reason: "Vendanges", instructions: "Appeler", endsOn: "2026-10-15" },
      }),
      alert("c", "critical", 60),
    ]);
    expect(items.map((item) => item.id)).toEqual(["q-b", "q-c", "q-a"]);
    expect(items[0].clientPriority).toMatchObject({ reason: "Vendanges" });
  });

  it("garde l'ordre habituel sans client prioritaire", () => {
    const items = buildQueueItemsFromSupervisionAlerts([
      alert("a", "warning", 5),
      alert("b", "critical", 10),
    ]);
    expect(items.map((item) => item.id)).toEqual(["q-b", "q-a"]);
    expect(items[0].clientPriority).toBeNull();
  });
});
