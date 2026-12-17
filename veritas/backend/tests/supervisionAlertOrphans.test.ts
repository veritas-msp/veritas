import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../database/db.js", () => ({
  pool: { query: (...args: unknown[]) => query(...args), connect: vi.fn() },
}));

const autoResolve = vi.fn();
vi.mock("../utils/supervision/supervisionAlerts.js", () => ({
  autoResolveSupervisionAlertsByQueueItemIds: (...args: unknown[]) => autoResolve(...args),
}));

const {
  closeOrphanSupervisionAlerts,
  closeSupervisionAlertsOfDeletedEquipment,
  isEquipmentBoundQueueItemId,
} = await import("../utils/supervision/supervisionAlertOrphans.js");

const GONE = "e6ac8b0f-327a-45e1-84f3-e41a44f6c048";
const KEPT = "116726d1-de6c-472f-a73e-c74d92c7c346";

/** Alertes ouvertes renvoyées par la base, puis les périphériques qui existent encore. */
function database({
  alerts,
  existing = [] as string[],
  failTable = null as string | null,
}: {
  alerts: Array<{ queue_item_id: string; equipment_id: string | null }>;
  existing?: string[];
  failTable?: string | null;
}) {
  query.mockImplementation(async (sql: string, params: unknown[]) => {
    if (sql.includes("FROM v_b_supervision_alerts")) return { rows: alerts };
    const table = /FROM (v_b_\w+)/.exec(sql)?.[1] || "";
    if (table === failTable) throw Object.assign(new Error("boom"), { code: "57014" });
    if (table === "v_b_clients_m_save")
      throw Object.assign(new Error("missing"), { code: "42P01" });
    const ids = (params[0] as string[]) || [];
    // Le périphérique gardé est un serveur : il n'existe que dans cette table.
    if (table !== "v_b_clients_m_servers") return { rows: [] };
    return { rows: ids.filter((id) => existing.includes(id)).map((id) => ({ id })) };
  });
}

describe("supervision: alerts of a deleted device", () => {
  beforeEach(() => {
    query.mockReset();
    autoResolve.mockReset();
    autoResolve.mockImplementation(async (ids: string[]) => ids.length);
  });

  it("knows which alerts are tied to a Veritas device", () => {
    expect(isEquipmentBoundQueueItemId(`mk:251:${GONE}:fs-c`)).toBe(true);
    expect(isEquipmentBoundQueueItemId(`life:251:${GONE}:warranty_expired`)).toBe(true);
    expect(isEquipmentBoundQueueItemId(`pve:demo:${GONE}:storage`)).toBe(true);
    // UniFi, OVH… : l'alerte suit l'outil, pas un périphérique de Veritas.
    expect(isEquipmentBoundQueueItemId("unifi:256:site-default:dev-ap-offline")).toBe(false);
    expect(isEquipmentBoundQueueItemId("ovh:255:example.fr:expiry")).toBe(false);
  });

  it("closes the alerts whose device is gone, right away", async () => {
    database({
      alerts: [
        { queue_item_id: `mk:251:${GONE}:fs-c`, equipment_id: GONE },
        { queue_item_id: `mk:251:${GONE}:ping`, equipment_id: GONE.toUpperCase() },
        { queue_item_id: `mk:253:${KEPT}:ping`, equipment_id: KEPT },
      ],
      existing: [KEPT],
    });
    const result = await closeOrphanSupervisionAlerts({ force: true });
    expect(autoResolve).toHaveBeenCalledTimes(1);
    const [ids, options] = autoResolve.mock.calls[0] ?? [];
    expect(ids).toEqual([`mk:251:${GONE}:fs-c`, `mk:251:${GONE}:ping`]);
    expect(options).toMatchObject({ reason: "equipment_deleted", immediate: true });
    expect(result).toMatchObject({ checked: 2, closed: 2 });
  });

  it("only looks at equipment-bound alerts with a real device id", async () => {
    database({ alerts: [{ queue_item_id: "device-212:legacy", equipment_id: "212" }] });
    const result = await closeOrphanSupervisionAlerts({ force: true });
    expect(autoResolve).not.toHaveBeenCalled();
    expect(result).toMatchObject({ checked: 0, closed: 0 });
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("LIKE ANY");
    expect(params[1]).toEqual(["mk:%", "life:%", "pve:%", "virt:%", "device-%"]);
  });

  it("closes nothing when a device table cannot be read", async () => {
    database({
      alerts: [{ queue_item_id: `mk:251:${GONE}:fs-c`, equipment_id: GONE }],
      failTable: "v_b_clients_m_switch",
    });
    await expect(closeOrphanSupervisionAlerts({ force: true })).rejects.toThrow("boom");
    expect(autoResolve).not.toHaveBeenCalled();
  });

  it("after a deletion, checks only that device", async () => {
    database({ alerts: [{ queue_item_id: `mk:251:${GONE}:fs-c`, equipment_id: GONE }] });
    await closeSupervisionAlertsOfDeletedEquipment([GONE.toUpperCase(), "not-a-uuid"]);
    const [sql, params] = query.mock.calls[0] ?? [];
    expect(sql).toContain("LOWER(TRIM(equipment_id)) = ANY");
    expect(params[2]).toEqual([GONE]);
    expect(autoResolve.mock.calls[0]?.[0]).toEqual([`mk:251:${GONE}:fs-c`]);
  });

  it("does nothing for an id that is not a device id", async () => {
    const result = await closeSupervisionAlertsOfDeletedEquipment(["42"]);
    expect(query).not.toHaveBeenCalled();
    expect(result).toEqual({ checked: 0, closed: 0 });
  });

  it("sweeps at most once a minute unless forced", async () => {
    database({ alerts: [] });
    await closeOrphanSupervisionAlerts({ force: true });
    const calls = query.mock.calls.length;
    const skipped = await closeOrphanSupervisionAlerts();
    expect(skipped).toMatchObject({ skipped: true });
    expect(query.mock.calls.length).toBe(calls);
  });
});
