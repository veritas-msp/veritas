import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({ pool: { query: (...args: unknown[]) => query(...args) } }));

const sync = vi.fn(async (..._args: unknown[]) => ({}));
const scan = vi.fn(async (..._args: unknown[]) => ({}));
vi.mock("../services/integrations/checkmkFleetSync.js", () => ({
  listMappedCheckmkTargets: async () => [
    { equipmentId: "eq-1", clientId: 7, family: "servers", hostName: "srv-a", site: "s" },
    { equipmentId: "eq-2", clientId: 8, family: "servers", hostName: "srv-b", site: "s" },
    { equipmentId: "eq-3", clientId: 7, family: "switch", hostName: "sw-a", site: "s" },
  ],
}));
vi.mock("../services/supervision/equipmentMonitoringAlertScan.js", () => ({
  runEquipmentMonitoringAlertScan: (...args: unknown[]) => scan(...args),
}));
vi.mock("../routes/integrations/checkmk/equipmentMonitoringSync.js", () => ({
  buildSystemCheckmkReq: () => ({}),
  runEquipmentMonitoringSync: (...args: unknown[]) => sync(...args),
}));

const { listMutedClients } = await import("../utils/supervision/clientMonitoringAlerts.js");
const { refreshClientMonitoring } =
  await import("../services/supervision/clientMonitoringRefresh.js");

describe("Company mute", () => {
  beforeEach(() => {
    query.mockReset();
    sync.mockClear();
    scan.mockClear();
  });

  it("lists only companies whose mute is still running", async () => {
    query.mockResolvedValueOnce({
      rows: [
        {
          id: 7,
          name: "Acme",
          monitoring_alerts_suspension_type: "temporary",
          monitoring_alerts_suspended_until: "2099-01-01T00:00:00Z",
          monitoring_alerts_suspension_reason: "Maintenance sur site",
        },
      ],
    });
    const rows = await listMutedClients();
    expect(String(query.mock.calls[0]?.[0])).toContain("monitoring_alerts_suspended_until > NOW()");
    expect(rows).toEqual([
      expect.objectContaining({
        clientId: 7,
        clientName: "Acme",
        suspensionType: "temporary",
        suspensionReason: "Maintenance sur site",
        suspended: true,
      }),
    ]);
  });

  it("re-checks every host of the company, and only those, when it is unmuted", async () => {
    const result = await refreshClientMonitoring(7);
    expect(result).toEqual({ hosts: 2 });
    expect(sync.mock.calls.map((call) => (call[1] as { hostName: string }).hostName)).toEqual([
      "srv-a",
      "sw-a",
    ]);
    expect(scan).toHaveBeenCalledWith({ clientId: 7 });
  });
});
