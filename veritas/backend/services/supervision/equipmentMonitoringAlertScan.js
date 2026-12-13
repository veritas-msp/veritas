import { getMonitoringAutomationConfig } from "../../utils/supervision/monitoringAutomationConfig.js";
import {
  getEvaluationThresholdsFromRules,
  getOfflineAlertThresholdMinutesFromRules,
  getSupervisionAlertRules,
} from "../../utils/supervision/supervisionAlertRules.js";
import { getCheckmkMonitoringSettings } from "../../utils/integrations/checkmkMonitoringSettings.js";
import { loadSupervisionEquipmentInventory } from "../../utils/equipment/equipmentInventoryScan.js";
import { evaluateInventoryItem } from "./equipmentMonitoringAlertDispatcher.js";
/**
 * Evaluate supervision criteria on the stored inventory.
 * `clientId` + `equipmentIds` limit the scan (webhook: only the host that changed).
 */
export async function runEquipmentMonitoringAlertScan({
  clientId = null,
  equipmentIds = null,
} = {}) {
  const mkSettings = await getCheckmkMonitoringSettings();
  if (mkSettings.surveillanceSuspended) {
    return {
      evaluated: 0,
      created: 0,
      resolved: 0,
      skipped: true,
      reason: "surveillance_suspended",
    };
  }
  await getMonitoringAutomationConfig();
  const rules = await getSupervisionAlertRules();
  const offlineAlertThresholdMinutes = getOfflineAlertThresholdMinutesFromRules(rules);
  const only =
    Array.isArray(equipmentIds) && equipmentIds.length
      ? new Set(equipmentIds.map((id) => String(id)))
      : null;
  const inventory = (
    await loadSupervisionEquipmentInventory({ clientId, equipmentIds: only ? [...only] : null })
  ).filter((item) => !only || only.has(String(item.equipmentId)));
  let evaluated = 0;
  let created = 0;
  let resolved = 0;
  for (const item of inventory) {
    evaluated += 1;
    const thresholds = getEvaluationThresholdsFromRules(item.equipmentFamily, rules);
    const result = await evaluateInventoryItem(item, {
      offlineAlertThresholdMinutes,
      thresholds,
      rules,
    });
    created += result?.created || 0;
    resolved += Array.isArray(result?.resolved) ? result.resolved.length : 0;
  }
  return {
    evaluated,
    created,
    resolved,
  };
}
