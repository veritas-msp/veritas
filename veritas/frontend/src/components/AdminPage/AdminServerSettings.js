import { useEffect, useMemo, useState } from "react";
import { usePermissions } from "../../contexts/PermissionsContext";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { createLocaleGetter } from "../../i18n/translate";
import AdminPlatformShell from "./AdminPlatformShell";
import AdminGeneralSettingsDatabase from "./AdminGeneralSettingsDatabase";
import AdminGeneralSettingsSmtp from "./AdminGeneralSettingsSmtp";
import AdminBackups from "./AdminBackups";

const SERVER_SETTINGS_COPY = {
  fr: {
    tabs: { database: "Base de données", backups: "Sauvegardes", smtp: "Envoi des e-mails" },
  },
  en: {
    tabs: { database: "Database", backups: "Backups", smtp: "Outgoing email" },
  },
  de: {
    tabs: { database: "Datenbank", backups: "Sicherungen", smtp: "E-Mail-Versand" },
  },
  it: {
    tabs: { database: "Database", backups: "Backup", smtp: "Invio email" },
  },
  es: {
    tabs: { database: "Base de datos", backups: "Copias de seguridad", smtp: "Envío de correos" },
  },
};

export const getServerSettingsCopy = createLocaleGetter(SERVER_SETTINGS_COPY);

const SERVER_TABS = [
  { key: "database", icon: "mdi:database-outline", permission: "admin_panel.general" },
  { key: "backups", icon: "mdi:backup-restore", permission: "admin_panel.maintenance" },
  { key: "smtp", icon: "mdi:email-fast-outline", permission: "admin_panel.general" },
];

/** Administration → Plateforme → Serveur & sauvegardes : base, sauvegardes, envoi SMTP. */
export default function AdminServerSettings() {
  const locale = useAppLocale();
  const copy = useMemo(() => getServerSettingsCopy(locale), [locale]);
  const { can, isAdmin } = usePermissions();
  const tabs = useMemo(
    () =>
      SERVER_TABS.filter((tab) => isAdmin || can?.(tab.permission)).map((tab) => ({
        key: tab.key,
        icon: tab.icon,
        label: copy.tabs[tab.key],
      })),
    [can, isAdmin, copy],
  );
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const stored = sessionStorage.getItem("veritas_admin_server_view");
      if (stored) {
        sessionStorage.removeItem("veritas_admin_server_view");
        return stored;
      }
    } catch {}
    return "database";
  });

  useEffect(() => {
    if (tabs.length && !tabs.some((tab) => tab.key === activeTab)) setActiveTab(tabs[0].key);
  }, [tabs, activeTab]);

  return (
    <AdminPlatformShell tabs={tabs} activeTab={activeTab} onTabChange={setActiveTab}>
      {(tab) => {
        if (tab === "backups") return <AdminBackups />;
        if (tab === "smtp") return <AdminGeneralSettingsSmtp />;
        return <AdminGeneralSettingsDatabase />;
      }}
    </AdminPlatformShell>
  );
}
