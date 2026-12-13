import { listMappedCheckmkTargets } from "../integrations/checkmkFleetSync.js";
import { runEquipmentMonitoringAlertScan } from "./equipmentMonitoringAlertScan.js";
import {
  buildSystemCheckmkReq,
  runEquipmentMonitoringSync,
} from "../../routes/integrations/checkmk/equipmentMonitoringSync.js";

const inFlight = new Set();

/**
 * Re-check every Checkmk host of a client right away. Used when its alerts come out of
 * mute: a problem that is still there must alert now, not at the next fleet sync.
 * @param {number} clientId
 * @returns {Promise<{ hosts: number }>}
 */
export async function refreshClientMonitoring(clientId) {
  const id = Number(clientId);
  if (!id || inFlight.has(id)) return { hosts: 0 };
  inFlight.add(id);
  try {
    const targets = (await listMappedCheckmkTargets()).filter(
      (target) => Number(target.clientId) === id,
    );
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
