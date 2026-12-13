import {
  getCheckmkMonitoringSettings,
  isCheckmkSyncStale,
} from "../integrations/checkmkMonitoringSettings.js";
import { pool } from "../../database/db.js";
import { computeMonitoringSummary } from "../../routes/integrations/checkmk/equipmentMonitoringSync.js";
import { isEquipmentMonitoredInventoryItem } from "../supervision/equipmentSupervisionEvaluator.js";
export const SUPERVISION_SCAN_FAMILIES = [
  {
    family: "servers",
    table: "v_b_clients_m_servers",
    hasAgent: true,
  },
  {
    family: "stockage",
    table: "v_b_clients_m_stockage",
    hasAgent: false,
  },
  {
    family: "firewall",
    table: "v_b_clients_m_firewall",
    hasAgent: false,
  },
  {
    family: "switch",
    table: "v_b_clients_m_switch",
    hasAgent: false,
  },
  {
    family: "wifi",
    table: "v_b_clients_m_wifi",
    hasAgent: false,
  },
  {
    family: "routeur",
    table: "v_b_clients_m_routeur",
    hasAgent: false,
  },
  {
    family: "internet",
    table: "v_b_clients_m_internet",
    hasAgent: false,
  },
  {
    family: "toip",
    table: "v_b_clients_m_toip",
    hasAgent: false,
  },
  {
    family: "alimentation",
    table: "v_b_clients_m_alimentation",
    hasAgent: false,
  },
  {
    family: "ordinateurs",
    table: "v_b_clients_m_ordinateurs",
    hasAgent: true,
  },
];
async function tableExists(tableName) {
  const result = await pool.query(`SELECT to_regclass($1) AS reg`, [`public.${tableName}`]);
  return Boolean(result.rows[0]?.reg);
}
async function columnExists(tableName, columnName) {
  const result = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [tableName, columnName],
  );
  return result.rows.length > 0;
}
/** Valid UUID strings only, so a stray id never breaks the `::uuid[]` cast. */
function uuidList(ids) {
  if (!Array.isArray(ids) || !ids.length) return null;
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return [...new Set(ids.map((id) => String(id).trim()).filter((id) => re.test(id)))];
}

async function loadCheckmkMonitoringMap({ clientId = null, equipmentIds = null } = {}) {
  const where = [];
  const values = [];
  if (clientId != null) {
    values.push(Number(clientId));
    where.push(`client_id = $${values.length}`);
  }
  if (equipmentIds) {
    values.push(equipmentIds);
    where.push(`equipment_id = ANY($${values.length}::uuid[])`);
  }
  const result = await pool.query(
    `SELECT equipment_id::text, client_id, equipment_family, monitoring_data, host_details, last_synced_at
     FROM v_b_equipment_checkmk_monitoring
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`,
    values,
  );
  const map = new Map();
  for (const row of result.rows) {
    const equipmentId = String(row.equipment_id);
    const clientId = String(row.client_id);
    const family = String(row.equipment_family || "").toLowerCase();
    map.set(`${clientId}:${equipmentId}:${family}`, row);
    // Secondary index without family for fallback lookups.
    const byIdKey = `${clientId}:${equipmentId}`;
    if (!map.has(byIdKey)) map.set(byIdKey, row);
  }
  return map;
}
async function loadAgentLastSeenMap() {
  const result = await pool.query(
    `SELECT id::text AS agent_id, last_seen_at FROM v_b_rmm_agents WHERE status = 'active'`,
  );
  return new Map(result.rows.map((r) => [r.agent_id, r.last_seen_at]));
}
/**
 * `equipmentIds` narrows every query to those rows (webhook: the one host that changed),
 * instead of reading the whole fleet's monitoring snapshots.
 */
export async function loadSupervisionEquipmentInventory({
  clientId = null,
  equipmentIds = null,
} = {}) {
  const onlyIds = uuidList(equipmentIds);
  if (onlyIds && !onlyIds.length) return [];
  const [checkmkMap, agentMap, mkSettings] = await Promise.all([
    loadCheckmkMonitoringMap({ clientId, equipmentIds: onlyIds }),
    loadAgentLastSeenMap(),
    getCheckmkMonitoringSettings(),
  ]);
  const items = [];
  for (const spec of SUPERVISION_SCAN_FAMILIES) {
    if (!(await tableExists(spec.table))) continue;
    const hasAgentCol = spec.hasAgent && (await columnExists(spec.table, "agent_id"));
    const hasIpCol = await columnExists(spec.table, "ip");
    const agentSelect = hasAgentCol ? ", agent_id" : ", NULL::uuid AS agent_id";
    const ipSelect = hasIpCol ? ", ip" : ", NULL::text AS ip";
    const values = [];
    let where = "is_active IS DISTINCT FROM false";
    if (clientId != null) {
      values.push(Number(clientId));
      where += ` AND client_id = $${values.length}`;
    }
    if (onlyIds) {
      values.push(onlyIds);
      where += ` AND id = ANY($${values.length}::uuid[])`;
    }
    const result = await pool.query(
      `SELECT id, client_id, name, data${agentSelect}${ipSelect}
       FROM ${spec.table}
       WHERE ${where}`,
      values,
    );
    for (const row of result.rows) {
      const data = row.data && typeof row.data === "object" ? row.data : {};
      const equipmentId = String(row.id);
      const clientKey = String(row.client_id);
      const familyAliases =
        spec.family === "stockage"
          ? ["stockage", "nas"]
          : spec.family === "firewall"
            ? ["firewall", "firewalls"]
            : [spec.family];
      let mkRow = null;
      for (const alias of familyAliases) {
        mkRow = checkmkMap.get(`${clientKey}:${equipmentId}:${alias}`);
        if (mkRow) break;
      }
      if (!mkRow) mkRow = checkmkMap.get(`${clientKey}:${equipmentId}`) || null;
      const checkmkSummaryRaw = mkRow
        ? computeMonitoringSummary(
            mkRow.monitoring_data,
            mkRow.last_synced_at,
            mkRow.host_details || null,
            // Feeds the alert scan (tickets): Checkmk downtimes are planned maintenance.
            { liveOnly: true, ignoreDowntime: true },
          )
        : null;
      const syncStale = isCheckmkSyncStale(mkRow?.last_synced_at, mkSettings.staleAfterMs);
      const checkmkSummary =
        !checkmkSummaryRaw ||
        (syncStale && (!checkmkSummaryRaw.status || checkmkSummaryRaw.status === "ok"))
          ? {
              ...(checkmkSummaryRaw || {}),
              status: "no_data",
              stale: true,
              lastSyncedAt: mkRow?.last_synced_at || null,
            }
          : checkmkSummaryRaw;
      const isMkMapped = Boolean(mkRow || data.checkmk_host_name || data.checkmkHostName);
      const agentId = row.agent_id ? String(row.agent_id) : null;
      const lastSeenAt = agentId ? agentMap.get(agentId) || null : null;
      items.push({
        clientId: row.client_id,
        equipmentId,
        equipmentFamily: spec.family,
        equipmentName: row.name || data.nom || data.hostname || "Device",
        data,
        ip: row.ip || null,
        agentId,
        lastSeenAt,
        checkmkSummary,
        isMkMapped,
        isMonitored: isEquipmentMonitoredInventoryItem({
          agentId,
          data,
          isMkMapped,
        }),
        source: spec.family === "ordinateurs" || agentId ? "rmm" : "checkmk",
      });
    }
  }
  return items;
}
export async function enableMonitoringAlertsForClient(clientId, { equipmentFamilies = null } = {}) {
  const inventory = await loadSupervisionEquipmentInventory({
    clientId,
  });
  let enabled = 0;
  let skipped = 0;
  for (const item of inventory) {
    if (equipmentFamilies?.length && !equipmentFamilies.includes(item.equipmentFamily)) continue;
    if (!item.isMonitored) {
      skipped += 1;
      continue;
    }
    await pool.query(
      `INSERT INTO v_b_equipment_monitoring_alerts
         (client_id, equipment_id, equipment_family, equipment_name, alerts_enabled, updated_at)
       VALUES ($1, $2::uuid, $3, $4, true, NOW())
       ON CONFLICT (client_id, equipment_id, equipment_family) DO UPDATE SET
         equipment_name = COALESCE(EXCLUDED.equipment_name, v_b_equipment_monitoring_alerts.equipment_name),
         alerts_enabled = true,
         updated_at = NOW()`,
      [clientId, item.equipmentId, item.equipmentFamily, item.equipmentName],
    );
    enabled += 1;
  }
  return {
    enabled,
    skipped,
    total: inventory.length,
  };
}
export async function enableMonitoringAlertsForEquipment({
  clientId,
  equipmentId,
  equipmentFamily,
  equipmentName,
}) {
  await pool.query(
    `INSERT INTO v_b_equipment_monitoring_alerts
       (client_id, equipment_id, equipment_family, equipment_name, alerts_enabled, updated_at)
     VALUES ($1, $2::uuid, $3, $4, true, NOW())
     ON CONFLICT (client_id, equipment_id, equipment_family) DO UPDATE SET
       equipment_name = COALESCE(EXCLUDED.equipment_name, v_b_equipment_monitoring_alerts.equipment_name),
       alerts_enabled = true,
       updated_at = NOW()`,
    [clientId, equipmentId, equipmentFamily, equipmentName || null],
  );
}
export async function isEquipmentMonitoredInDb(clientId, equipmentId, equipmentFamily) {
  const family = String(equipmentFamily || "").toLowerCase();
  const spec = SUPERVISION_SCAN_FAMILIES.find((s) => s.family === family);
  if (!spec) return false;
  if (!(await tableExists(spec.table))) return false;
  const hasAgentCol = spec.hasAgent && (await columnExists(spec.table, "agent_id"));
  const agentSelect = hasAgentCol ? ", agent_id" : ", NULL::uuid AS agent_id";
  const result = await pool.query(
    `SELECT data${agentSelect}
     FROM ${spec.table}
     WHERE id = $1::uuid AND client_id = $2
     LIMIT 1`,
    [equipmentId, clientId],
  );
  const row = result.rows[0];
  if (!row) return false;
  const data = row.data && typeof row.data === "object" ? row.data : {};
  const agentId = row.agent_id ? String(row.agent_id) : null;
  const mkResult = await pool.query(
    `SELECT 1 FROM v_b_equipment_checkmk_monitoring
     WHERE client_id = $1 AND equipment_id = $2::uuid AND equipment_family = $3
     LIMIT 1`,
    [clientId, equipmentId, family],
  );
  const isMkMapped = Boolean(
    mkResult.rows.length || data.checkmk_host_name || data.checkmkHostName,
  );
  return isEquipmentMonitoredInventoryItem({
    agentId,
    data,
    isMkMapped,
  });
}
