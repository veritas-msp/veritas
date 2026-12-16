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
// Checkmk is a Pro integration: these tests run as Pro unless they say otherwise.
const edition = vi.hoisted(() => ({ community: false }));
vi.mock("../utils/platform/edition.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isCommunity: () => edition.community,
  isPro: () => !edition.community,
}));
vi.mock("../services/supervision/equipmentMonitoringAlertScan.js", () => ({
  runEquipmentMonitoringAlertScan: (...args: unknown[]) => scan(...args),
}));
vi.mock("../routes/integrations/checkmk/equipmentMonitoringSync.js", () => ({
  buildSystemCheckmkReq: () => ({}),
  runEquipmentMonitoringSync: (...args: unknown[]) => sync(...args),
}));

const { listMutedClients } = await import("../utils/supervision/clientMonitoringAlerts.js");
const { refreshClientMonitoring, refreshEquipmentMonitoring } =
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

  it("in Community, skips Checkmk and only scans the company's alerts", async () => {
    edition.community = true;
    try {
      const result = await refreshClientMonitoring(7);
      expect(result).toEqual({ hosts: 0 });
      expect(sync).not.toHaveBeenCalled();
      expect(scan).toHaveBeenCalledWith({ clientId: 7 });
    } finally {
      edition.community = false;
    }
  });
});

describe("Refresh one alert's device", () => {
  beforeEach(() => {
    sync.mockReset();
    sync.mockImplementation(async () => ({}));
    scan.mockClear();
  });

  it("re-checks only that device, forced, then scans it", async () => {
    const result = await refreshEquipmentMonitoring({ equipmentId: "eq-3", clientId: 7 });
    expect(result).toEqual({ equipmentId: "eq-3", clientId: 7, hostName: "sw-a" });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync.mock.calls[0]?.[1]).toMatchObject({
      equipmentId: "eq-3",
      hostName: "sw-a",
      force: true,
    });
    expect(scan).toHaveBeenCalledWith({ clientId: 7, equipmentIds: ["eq-3"] });
  });

  it("answers null for a device no longer linked to Checkmk, without syncing", async () => {
    expect(await refreshEquipmentMonitoring({ equipmentId: "eq-9", clientId: 7 })).toBeNull();
    expect(await refreshEquipmentMonitoring({ equipmentId: "eq-1", clientId: 8 })).toBeNull();
    expect(sync).not.toHaveBeenCalled();
  });

  it("lets a Checkmk error through, so the user sees why", async () => {
    const err = Object.assign(new Error("Host not found in CheckMK (host)"), {
      code: "host_not_found",
    });
    sync.mockRejectedValueOnce(err);
    await expect(refreshEquipmentMonitoring({ equipmentId: "eq-1" })).rejects.toBe(err);
    expect(scan).not.toHaveBeenCalled();
  });

  it("runs one re-check for a double click", async () => {
    const [a, b] = await Promise.all([
      refreshEquipmentMonitoring({ equipmentId: "eq-2" }),
      refreshEquipmentMonitoring({ equipmentId: "eq-2" }),
    ]);
    expect(a).toEqual(b);
    expect(sync).toHaveBeenCalledTimes(1);
  });
});
