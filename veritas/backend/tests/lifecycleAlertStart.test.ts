import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({
  pool: { query: (...args: unknown[]) => query(...args), connect: vi.fn() },
}));

vi.mock("../services/schema/ensureSupervisionAlertsSchema.js", () => ({
  ensureSupervisionAlertsSchema: vi.fn(() => Promise.resolve()),
}));

const seen = vi.fn();
const autoResolve = vi.fn();
vi.mock("../utils/supervision/supervisionAlerts.js", () => ({
  ensureSupervisionAlertsSeen: (...args: unknown[]) => seen(...args),
  autoResolveSupervisionAlertsByQueueItemIds: (...args: unknown[]) => autoResolve(...args),
}));

vi.mock("../utils/supervision/supervisionAlertRules.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../utils/supervision/supervisionAlertRules.js")>();
  return {
    ...original,
    getSupervisionAlertRules: () => Promise.resolve(original.buildDefaultSupervisionAlertRules()),
  };
});

const fleet = vi.fn();
vi.mock("../utils/equipment/equipmentFleetList.js", () => ({
  fetchEquipmentFleetList: () => fleet(),
}));

const { reconcileEquipmentLifecycleSupervisionAlerts } =
  await import("../utils/supervision/equipmentLifecycleSupervisionReconcile.js");

/** An inverter whose battery date has passed: one "Batterie à remplacer" alert. */
const ups = (id: string) => ({
  id,
  clientId: 7,
  clientName: "Client",
  name: id.toUpperCase(),
  type: "Alimentation",
  dateBatterie: "2023-05-26",
});
const queueId = (id: string) => `life:7:${id}:battery-expired`;
const openAlert = (id: string, startedAt: Date) => ({
  queue_item_id: queueId(id),
  title: "Batterie à remplacer depuis le 26/05/2023",
  label: null,
  meta: { criterionKey: "battery_expired", source: "lifecycle_reconcile" },
  started_at: startedAt,
});

type SeenItem = { queueItemId: string; raisedAt: string };
const raisedAtOf = (id: string) =>
  (seen.mock.calls.at(-1)?.[0] as SeenItem[]).find((item) => item.queueItemId === queueId(id))
    ?.raisedAt;

describe("inventory alerts (battery, warranty, maintenance license) in the supervision centre", () => {
  beforeEach(() => {
    query.mockReset();
    seen.mockReset().mockResolvedValue([]);
    autoResolve.mockReset().mockResolvedValue(0);
    fleet.mockReset();
  });

  it("keeps the start of an alert that is still active, pass after pass", async () => {
    const start = new Date("2026-12-07T14:26:58.418Z");
    fleet.mockResolvedValue([ups("ups-1")]);
    query.mockResolvedValue({ rows: [openAlert("ups-1", start)] });

    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
    expect(raisedAtOf("ups-1")).toBe(start.toISOString());

    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
    expect(raisedAtOf("ups-1")).toBe(start.toISOString());
  });

  it("reads that start from the alert's last opening or reopening", async () => {
    fleet.mockResolvedValue([]);
    query.mockResolvedValue({ rows: [] });
    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
    const sql = String(query.mock.calls[0]?.[0]);
    expect(sql).toContain("v_b_supervision_alert_events");
    expect(sql).toMatch(/'opened',\s*'reopened'/);
  });

  it("starts a new alert, or one coming back after it was closed, from now", async () => {
    fleet.mockResolvedValue([ups("ups-2")]);
    query.mockResolvedValue({ rows: [] });
    const before = Date.now();
    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
    const raisedAt = Date.parse(raisedAtOf("ups-2") ?? "");
    expect(raisedAt).toBeGreaterThanOrEqual(before);
    expect(raisedAt).toBeLessThanOrEqual(Date.now());
  });

  it("still closes the active alerts whose problem is gone", async () => {
    fleet.mockResolvedValue([ups("ups-1")]);
    query.mockResolvedValue({
      rows: [
        openAlert("ups-1", new Date("2026-12-07T14:26:58.418Z")),
        openAlert("ups-3", new Date("2026-12-01T08:00:00.000Z")),
      ],
    });
    await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
    expect(autoResolve).toHaveBeenCalledWith(
      [queueId("ups-3")],
      expect.objectContaining({ reason: "lifecycle_ok" }),
    );
  });
});
