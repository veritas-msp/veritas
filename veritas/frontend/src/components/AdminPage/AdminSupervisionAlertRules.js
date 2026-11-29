import MonitoringAlertRulesPanel from "../EquipementPage/SupervisionAlertRulesPanel";
import { useSupervisionAlertRules } from "../../hooks/useSupervisionAlertRules";

/**
 * Règles d'alerte du centre de supervision : réglage ponctuel, donc rangé dans
 * l'administration plutôt qu'à côté de la file de travail des techniciens.
 */
export default function AdminSupervisionAlertRules() {
  const { rules, catalog, applyRules } = useSupervisionAlertRules();
  return (
    <MonitoringAlertRulesPanel
      catalog={catalog}
      rules={rules}
      isAdmin
      onSaved={applyRules}
      scope="centre"
    />
  );
}
