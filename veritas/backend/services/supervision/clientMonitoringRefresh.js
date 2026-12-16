import { listMappedCheckmkTargets } from "../integrations/checkmkFleetSync.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { runEquipmentMonitoringAlertScan } from "./equipmentMonitoringAlertScan.js";
import {
  buildSystemCheckmkReq,
  runEquipmentMonitoringSync,
} from "../../routes/integrations/checkmk/equipmentMonitoringSync.js";

const inFlight = new Set();
/** One re-check at a time per device: a double click waits for the running one. */
const equipmentInFlight = new Map();

/**
 * Re-check every Checkmk host of a client right away. Used when its alerts come out of
 * mute: a problem that is still there must alert now, not at the next fleet sync.
 * Checkmk is a Pro integration: in Community only the alert scan runs.
 * @param {number} clientId
 * @returns {Promise<{ hosts: number }>}
 */
export async function refreshClientMonitoring(clientId) {
  const id = Number(clientId);
  if (!id || inFlight.has(id)) return { hosts: 0 };
  inFlight.add(id);
  try {
    const targets = isCommunity()
      ? []
      : (await listMappedCheckmkTargets()).filter((target) => Number(target.clientId) === id);
    const req = buildSystemCheckmkReq();
    for (const target of targets) {
      await runEquipmentMonitoringSync(req, {
        equipmentId: target.equipmentId,
        clientId: target.clientId,
        family: target.family,
        hostName: target.hostName,
        site: target.site,
        force: true,
        syncMode: "fleet",
      }).catch((err) =>
        console.warn(`[client-unmute] sync ${target.hostName}:`, err?.message || err),
      );
    }
    await runEquipmentMonitoringAlertScan({ clientId: id });
    return { hosts: targets.length };
  } finally {
    inFlight.delete(id);
  }
}

/**
 * Re-check one device in Checkmk right away (« Rafraîchir le statut » on an alert of the
 * supervision centre), without waiting for the sync of the whole park. Unlike the background
 * paths, a Checkmk error is thrown: it says why the device's data has gone stale.
 * @param {{ equipmentId: string, clientId?: number | null }} params
 * @returns {Promise<{ equipmentId: string, clientId: number, hostName: string } | null>}
 *   null when the device is no longer linked to a Checkmk host.
 */
export function refreshEquipmentMonitoring({ equipmentId, clientId = null }) {
  const key = String(equipmentId || "").trim();
  if (!key) return Promise.resolve(null);
  const running = equipmentInFlight.get(key);
  if (running) return running;
  const promise = (async () => {
    const target = (await listMappedCheckmkTargets()).find(
      (t) =>
        String(t.equipmentId) === key &&
        (clientId == null || Number(t.clientId) === Number(clientId)),
    );
    if (!target) return null;
    await runEquipmentMonitoringSync(buildSystemCheckmkReq(), {
      equipmentId: target.equipmentId,
      clientId: target.clientId,
      family: target.family,
      hostName: target.hostName,
      site: target.site,
      force: true,
      syncMode: "fleet",
    });
    await runEquipmentMonitoringAlertScan({
      clientId: target.clientId,
      equipmentIds: [target.equipmentId],
    });
    return {
      equipmentId: target.equipmentId,
      clientId: target.clientId,
      hostName: target.hostName,
    };
  })().finally(() => equipmentInFlight.delete(key));
  equipmentInFlight.set(key, promise);
  return promise;
}
