import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Alertes Checkmk d'un matériel supprimé : fermées (sans avis « résolue »), jamais celles
 * d'un matériel qui existe encore.
 */
type Row = Record<string, unknown>;

const state = {
  alerts: [] as Row[],
  tables: ["v_b_clients_m_servers"] as string[],
  existing: {} as Record<string, string[]>,
  failTable: null as string | null,
};
const updates: Array<{ id: unknown; closedReason: unknown }> = [];
const broadcasts: Array<{ action: string }> = [];
const events: Array<{ action: unknown; note: unknown }> = [];

function activeAlerts() {
  return state.alerts.filter((a) => ["open", "acked", "linked"].includes(String(a.status)));
}

const poolQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
  if (sql.includes("SELECT DISTINCT equipment_id")) {
    const ids = [
      ...new Set(
        activeAlerts()
          .filter((a) => /^(mk:|device-)/.test(String(a.queue_item_id)))
          .map((a) => a.equipment_id),
      ),
    ];
    return { rows: ids.map((equipment_id) => ({ equipment_id })) };
  }
  if (sql.includes("information_schema.columns")) {
    return { rows: state.tables.map((t) => ({ t })) };
  }
  const tableHit = sql.match(/SELECT id::text AS id FROM (\w+)/);
  if (tableHit) {
    if (tableHit[1] === state.failTable) throw new Error("boom");
    const wanted = params[0] as string[];
    const rows = (state.existing[String(tableHit[1])] || []).filter((id: string) =>
      wanted.includes(id),
    );
    return { rows: rows.map((id: string) => ({ id })) };
  }
  if (sql.includes("SELECT queue_item_id FROM v_b_supervision_alerts")) {
    const ids = params[0] as string[];
    return {
      rows: activeAlerts()
        .filter((a) => ids.includes(String(a.equipment_id)))
        .map((a) => ({ queue_item_id: a.queue_item_id })),
    };
  }
  return { rows: [] };
});

const clientQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
  if (sql.startsWith("SELECT * FROM v_b_supervision_alerts")) {
    const qids = params[0] as string[];
    return { rows: activeAlerts().filter((a) => qids.includes(String(a.queue_item_id))) };
  }
  if (sql.includes("SET status = 'closed'")) {
    const alert = state.alerts.find((a) => a.id === params[0]);
    if (!alert) return { rows: [] };
    alert.status = "closed";
    alert.closed_reason = params[3];
    updates.push({ id: params[0], closedReason: params[3] });
    return { rows: [{ ...alert }] };
  }
  if (sql.includes("INSERT INTO v_b_supervision_alert_events")) {
    events.push({ action: params[1], note: params[5] });
    return { rows: [{ id: `ev-${events.length}` }] };
  }
  return { rows: [] };
});

vi.mock("../database/db.js", () => ({
  pool: {
    query: (sql: string, params?: unknown[]) => poolQuery(sql, params),
    connect: async () => ({
      query: (sql: string, params?: unknown[]) => clientQuery(sql, params),
      release: () => {},
    }),
  },
}));
vi.mock("../services/schema/ensureSupervisionAlertsSchema.js", () => ({
  ensureSupervisionAlertsSchema: async () => {},
}));
vi.mock("../utils/supervision/supervisionAlertStream.js", () => ({
  broadcastSupervisionAlertUpdate: (payload: { action: string }) => broadcasts.push(payload),
}));
vi.mock("../utils/supervision/supervisionAlertDedup.js", () => ({
  dedupeSupervisionAlertsForEquipment: async () => 0,
}));

const { closeAlertsOfMissingEquipment, closeSupervisionAlertsOfDeletedEquipment } =
  await import("../utils/supervision/supervisionAlerts.js");

const GONE = "11111111-1111-4111-8111-111111111111";
const KEPT = "22222222-2222-4222-8222-222222222222";

function alert(id: string, queueItemId: string, equipmentId: string): Row {
  return { id, queue_item_id: queueItemId, equipment_id: equipmentId, status: "open", meta: {} };
}

describe("alertes d'un matériel supprimé", () => {
  beforeEach(() => {
    state.alerts = [
      alert("a1", `mk:5:${GONE}:check-mk`, GONE),
      alert("a2", `mk:5:${GONE}:cpu`, GONE),
      alert("a3", `mk:5:${KEPT}:disk`, KEPT),
      // Ancienne forme d'id : jamais prise pour un matériel disparu.
      alert("a4", "mk:5:legacy:disk", "5-Serveurs-SRV"),
    ];
    state.tables = ["v_b_clients_m_servers"];
    state.existing = { v_b_clients_m_servers: [KEPT] };
    state.failTable = null;
    updates.length = 0;
    broadcasts.length = 0;
    events.length = 0;
  });

  it("ferme les alertes Checkmk du matériel disparu, sans toucher aux autres", async () => {
    const closed = await closeAlertsOfMissingEquipment({ force: true });
    expect(closed).toBe(2);
    expect(updates.map((u) => u.id).sort()).toEqual(["a1", "a2"]);
    expect(updates.every((u) => u.closedReason === "equipment_deleted")).toBe(true);
    expect(state.alerts.find((a) => a.id === "a3")?.status).toBe("open");
    expect(state.alerts.find((a) => a.id === "a4")?.status).toBe("open");
  });

  it("ferme aussi l'ancienne forme « device- » des alertes Checkmk", async () => {
    state.alerts = [alert("a7", `device-5-${GONE}-cpu`, GONE)];
    expect(await closeAlertsOfMissingEquipment({ force: true })).toBe(1);
    expect(updates.map((u) => u.id)).toEqual(["a7"]);
  });

  it("laisse ouverte l'alerte d'un matériel rangé dans une autre table du parc", async () => {
    state.tables = ["v_b_clients_m_servers", "v_b_clients_m_cameras"];
    state.existing = { v_b_clients_m_servers: [KEPT], v_b_clients_m_cameras: [GONE] };
    expect(await closeAlertsOfMissingEquipment({ force: true })).toBe(0);
    expect(updates).toEqual([]);
  });

  it("ne ferme rien si la liste des tables du parc est incomplète", async () => {
    state.tables = [];
    await expect(closeAlertsOfMissingEquipment({ force: true })).rejects.toThrow();
    expect(updates).toEqual([]);
  });

  it("note « équipement supprimé » dans le journal de l'alerte", async () => {
    await closeAlertsOfMissingEquipment({ force: true });
    expect(events.length).toBe(2);
    expect(events.every((e) => e.action === "equipment_deleted")).toBe(true);
    expect(String(events[0]?.note)).toMatch(/équipement supprimé/);
  });

  it("ne déclenche pas l'avis « Alerte résolue »", async () => {
    await closeAlertsOfMissingEquipment({ force: true });
    expect(broadcasts.length).toBe(2);
    expect(broadcasts.every((b) => b.action === "dismissed")).toBe(true);
  });

  it("compare les ids sans tenir compte de la casse", async () => {
    state.alerts = [alert("a5", `mk:5:${KEPT}:disk`, KEPT.toUpperCase())];
    const closed = await closeAlertsOfMissingEquipment({ force: true });
    expect(closed).toBe(0);
    expect(updates).toEqual([]);
  });

  it("ne ferme rien si le parc ne peut pas être lu", async () => {
    state.failTable = "v_b_clients_m_servers";
    await expect(closeAlertsOfMissingEquipment({ force: true })).rejects.toThrow("boom");
    expect(updates).toEqual([]);
  });

  it("à la suppression d'une fiche, ferme toutes ses alertes", async () => {
    state.alerts.push(alert("a6", `life:5:${GONE}:warranty_expired`, GONE));
    const closed = await closeSupervisionAlertsOfDeletedEquipment([GONE]);
    expect(closed).toBe(3);
    expect(updates.map((u) => u.id).sort()).toEqual(["a1", "a2", "a6"]);
  });
});
