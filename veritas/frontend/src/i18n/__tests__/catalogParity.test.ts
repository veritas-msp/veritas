import { describe, expect, it } from "vitest";
import { getFormModalsRoot as getAdminFormModalsRoot } from "../../components/AdminPage/adminFormModalsI18n";
import { getCheckmkIntegrationModalCopy } from "../../components/AdminPage/integrations/adminIntegrationModalsI18n";
import { getAdminMailCollectCopy } from "../../components/AdminPage/mail/adminMailCollectI18n";
import { getMailFilteringCopy } from "../../components/AdminPage/mail/mailFilteringI18n";
import { getAdminNotificationCenterCopy } from "../../components/AdminPage/notifications/adminNotificationCenterI18n";
import { getAdminPagesExtra } from "../../components/AdminPage/adminPagesI18nExtra";
import { getAdminPanelCopy } from "../../components/AdminPage/adminPanelI18n";
import { getAdminPermissionsCopy } from "../../components/AdminPage/users/adminPermissionsI18n";
import { getServiceCategoriesCopy } from "../../components/AdminPage/tickets/adminServiceCategoriesI18n";
import { getMacroEditorCopy } from "../../components/AdminPage/tickets/macroEditorI18n";
import { NOTIFICATION_SOURCE_OPTIONS } from "../../components/AdminPage/notifications/notificationEventConstants";
import { getNotificationEventCopy } from "../../components/AdminPage/notifications/notificationEventI18n";
import { getAntispamModalCopy } from "../../components/EnterprisesPage/solutions/antispamConfigModalI18n";
import { getAntivirusModalCopy } from "../../components/EnterprisesPage/solutions/antivirusConfigModalI18n";
import { getBackupModalCopy } from "../../components/EnterprisesPage/solutions/backupConfigModalI18n";
import { getClientTagModalCopy } from "../../components/EnterprisesPage/clientTagModalI18n";
import { getDomainsModalCopy } from "../../components/EnterprisesPage/solutions/domainsConfigModalI18n";
import { getEnterpriseDetailCopy } from "../../components/EnterprisesPage/enterpriseDetailI18n";
import { getThemeAppearanceCopy } from "../../components/Misc/ThemeAppearance/themeAppearanceI18n";
import { getProjectsCopy } from "../../components/ProjectsPage/projectsI18n";
import { getPlanningTourCopy } from "../../components/PlanningPage/tours/planningTourI18n";
import { getSupervisionAlertSourceRulesCopy } from "../../components/EquipmentPage/supervision/supervisionAlertSourceRulesI18n";
import { getTabLabelsCopy } from "../tabLabelsI18n";

const LOCALES = ["en", "de", "it", "es"] as const;

/** Clés « chemin » d'un catalogue. Un point dans un nom de clé reste distinct d'une imbrication. */
function keyPaths(value: unknown, prefix = "", out: string[] = []): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const safe = key.replace(/\./g, "·");
      keyPaths(child, prefix ? `${prefix}.${safe}` : safe, out);
    }
  } else {
    out.push(prefix);
  }
  return out;
}

const CATALOGS: Record<string, (locale: string) => unknown> = {
  adminFormModals: getAdminFormModalsRoot,
  adminMailCollect: getAdminMailCollectCopy,
  mailFiltering: getMailFilteringCopy,
  adminNotificationCenter: getAdminNotificationCenterCopy,
  adminPagesExtra: getAdminPagesExtra,
  adminPanel: getAdminPanelCopy,
  adminPermissions: getAdminPermissionsCopy,
  antispamModal: getAntispamModalCopy,
  antivirusModal: getAntivirusModalCopy,
  backupModal: getBackupModalCopy,
  checkmkIntegrationModal: getCheckmkIntegrationModalCopy,
  clientTagModal: getClientTagModalCopy,
  domainsModal: getDomainsModalCopy,
  enterpriseDetail: getEnterpriseDetailCopy,
  macroEditor: getMacroEditorCopy,
  notificationEvent: getNotificationEventCopy,
  planningTour: getPlanningTourCopy,
  projects: getProjectsCopy,
  serviceCategories: getServiceCategoriesCopy,
  supervisionAlertSourceRules: getSupervisionAlertSourceRulesCopy,
  tabLabels: getTabLabelsCopy,
  themeAppearance: getThemeAppearanceCopy,
};

describe("traductions des écrans d'administration, rapports et fiches entreprise", () => {
  for (const [name, getCopy] of Object.entries(CATALOGS)) {
    it(`${name} : chaque clé française existe dans les autres langues`, () => {
      const fr = getCopy("fr");
      const frKeys = keyPaths(fr);
      for (const locale of LOCALES) {
        const copy = getCopy(locale);
        expect(copy, `${name} ${locale} retombe sur le français`).not.toBe(fr);
        const keys = new Set(keyPaths(copy));
        const missing = frKeys.filter((key) => !keys.has(key));
        expect(missing, `${name} ${locale}`).toEqual([]);
      }
    });
  }

  it("chaque source et évènement de notification a un libellé traduit", () => {
    const copy = getNotificationEventCopy("fr") as {
      sources: Record<string, string>;
      elements: Record<string, string>;
    };
    for (const source of NOTIFICATION_SOURCE_OPTIONS) {
      expect(copy.sources[source.key], source.key).toBeTruthy();
      for (const element of source.elements) {
        const key = `${source.key}.${element.key}`;
        expect(copy.elements[key], key).toBeTruthy();
      }
    }
  });
});
