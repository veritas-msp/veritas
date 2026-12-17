/**
 * Alertes orphelines du centre de supervision.
 *
 * Une alerte tenue pour un périphérique de Veritas (Checkmk « mk: », échéances « life: »,
 * Proxmox « pve: », virtualisation « virt: », anciennes « device- ») se ferme quand sa
 * synchro relit ce périphérique et le trouve en bon état. Un périphérique supprimé n'est
 * plus relu par personne : ses alertes resteraient ouvertes pour toujours. On les ferme donc
 * à la suppression, et un balayage régulier rattrape celles d'avant (suppression d'une
 * entreprise, import, base restaurée…).
 */
import { pool } from "../../database/db.js";
import { CHECKMK_MAPPING_TABLES } from "./checkmkMappableFamilies.js";
import { autoResolveSupervisionAlertsByQueueItemIds } from "./supervisionAlerts.js";

/** Préfixes des alertes dont l'identité contient un périphérique de Veritas. */
export const EQUIPMENT_BOUND_PREFIXES = Object.freeze(["mk:", "life:", "pve:", "virt:", "device-"]);
/** Toutes les tables où vit un périphérique (matériel, familles personnalisées, sauvegardes). */
const EQUIPMENT_TABLES = Object.freeze([...new Set(Object.values(CHECKMK_MAPPING_TABLES))]);
const ACTIVE_STATUSES = ["open", "acked", "linked"];
const SWEEP_MIN_INTERVAL_MS = 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EQUIPMENT_DELETED_REASON = "equipment_deleted";

let lastSweepAt = 0;
let sweepInFlight = null;

export function isEquipmentBoundQueueItemId(queueItemId) {
  const id = String(queueItemId || "");
  return EQUIPMENT_BOUND_PREFIXES.some((prefix) => id.startsWith(prefix));
}

function normalizeEquipmentId(value) {
  const id = String(value || "")
    .trim()
    .toLowerCase();
  return UUID_RE.test(id) ? id : null;
}

async function listOpenEquipmentBoundAlerts(equipmentIds) {
  const params = [ACTIVE_STATUSES, EQUIPMENT_BOUND_PREFIXES.map((prefix) => `${prefix}%`)];
  let filter = "";
  if (equipmentIds) {
    params.push(equipmentIds);
    filter = `AND LOWER(TRIM(equipment_id)) = ANY($${params.length}::text[])`;
  }
  const result = await pool.query(
    `SELECT queue_item_id, equipment_id
       FROM v_b_supervision_alerts
      WHERE status = ANY($1::text[])
        AND deleted_at IS NULL
        AND equipment_id IS NOT NULL
        AND queue_item_id LIKE ANY($2::text[])
        ${filter}`,
    params,
  );
  return result.rows;
}

/**
 * Identifiants (parmi `ids`) qui existent encore dans une table de périphériques. Une table
 * absente de cette installation est ignorée ; toute autre erreur remonte, et le balayage ne
 * ferme alors rien plutôt que de fermer à tort.
 */
async function findExistingEquipmentIds(ids) {
  const existing = new Set();
  for (const table of EQUIPMENT_TABLES) {
    try {
      const result = await pool.query(
        `SELECT id::text AS id FROM ${table} WHERE id::text = ANY($1::text[])`,
        [ids],
      );
      for (const row of result.rows) existing.add(String(row.id).toLowerCase());
    } catch (err) {
      if (err?.code === "42P01") continue;
      throw err;
    }
  }
  return existing;
}

async function closeOrphans(equipmentIds) {
  const rows = await listOpenEquipmentBoundAlerts(equipmentIds);
  const byEquipment = new Map();
  for (const row of rows) {
    const id = normalizeEquipmentId(row.equipment_id);
    if (!id) continue;
    if (!byEquipment.has(id)) byEquipment.set(id, []);
    byEquipment.get(id).push(row.queue_item_id);
  }
  if (!byEquipment.size) return { checked: 0, closed: 0 };
  const existing = await findExistingEquipmentIds([...byEquipment.keys()]);
  const orphanQueueIds = [];
  for (const [id, queueIds] of byEquipment) {
    if (!existing.has(id)) orphanQueueIds.push(...queueIds);
  }
  if (!orphanQueueIds.length) return { checked: byEquipment.size, closed: 0 };
  // Rien à observer : le périphérique n'existe plus, l'alerte ne peut plus revenir.
  const closed = await autoResolveSupervisionAlertsByQueueItemIds(orphanQueueIds, {
    reason: EQUIPMENT_DELETED_REASON,
    immediate: true,
    meta: { source: EQUIPMENT_DELETED_REASON, equipmentDeleted: true },
  });
  return { checked: byEquipment.size, closed };
}

/**
 * Ferme les alertes encore ouvertes des périphériques qui viennent d'être supprimés.
 * À appeler après la suppression (la ligne doit déjà avoir disparu).
 */
export async function closeSupervisionAlertsOfDeletedEquipment(equipmentIds = []) {
  const ids = [
    ...new Set(
      (Array.isArray(equipmentIds) ? equipmentIds : [equipmentIds]).map(normalizeEquipmentId),
    ),
  ].filter(Boolean);
  if (!ids.length) return { checked: 0, closed: 0 };
  return closeOrphans(ids);
}

/**
 * Balayage de tout le centre : ferme les alertes dont le périphérique n'existe plus.
 * Une fois par minute au plus (file du centre, poller), sauf `force`.
 */
export async function closeOrphanSupervisionAlerts({ force = false } = {}) {
  if (!force && Date.now() - lastSweepAt < SWEEP_MIN_INTERVAL_MS) {
    return { skipped: true, checked: 0, closed: 0 };
  }
  if (sweepInFlight) return sweepInFlight;
  sweepInFlight = (async () => {
    try {
      const result = await closeOrphans(null);
      lastSweepAt = Date.now();
      if (result.closed) {
        console.log(
          `[supervision-alerts] ${result.closed} alert(s) closed: their device no longer exists.`,
        );
      }
      return { skipped: false, ...result };
    } finally {
      sweepInFlight = null;
    }
  })();
  return sweepInFlight;
}
