import { useEffect, useMemo, useState } from "react";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import AdminEmailAppearance from "./AdminEmailAppearance";
import AdminSystemNotifications from "./AdminSystemNotifications";
import AdminNotificationCatalog from "./AdminNotificationCatalog";
import AdminNotificationTemplates from "./AdminNotificationTemplates";
import AdminPlatformShell from "../AdminPlatformShell";
import { getAdminEmailsCopy } from "./adminEmailsI18n";
import hubStyles from "./AdminNotificationsHub.module.css";

/**
 * Administration › E-mails : tout ce que Veritas envoie par e-mail, au même endroit.
 * Apparence (habillage commun) · Modèles (chaque e-mail, par thème) · Règles personnalisées
 * (envois en plus, à des destinataires choisis) · Textes réutilisables (pour ces règles).
 */
const VIEWS = [
  { key: "templates", icon: "mdi:email-edit-outline" },
  { key: "appearance", icon: "mdi:palette-swatch-outline" },
  { key: "rules", icon: "mdi:tune-variant" },
  { key: "snippets", icon: "mdi:file-document-edit-outline" },
];
const VIEW_KEYS = new Set(VIEWS.map((view) => view.key));

export default function AdminEmailsHub() {
  const locale = useAppLocale();
  const copy = useMemo(() => getAdminEmailsCopy(locale), [locale]);
  const [activeView, setActiveView] = useState("templates");

  // Arrivée ciblée (ex. depuis un lien « Configurer l'e-mail ») : onglet demandé.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("veritas_admin_hub_view");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.hub !== "emails") return;
      sessionStorage.removeItem("veritas_admin_hub_view");
      if (VIEW_KEYS.has(parsed.view)) setActiveView(parsed.view);
    } catch {
      /* stockage indisponible : premier onglet */
    }
  }, []);

  const tabs = useMemo(
    () => VIEWS.map((view) => ({ ...view, label: copy.tabs[view.key] })),
    [copy],
  );

  return (
    <AdminPlatformShell
      tabs={tabs}
      activeTab={activeView}
      onTabChange={setActiveView}
      tabsAriaLabel={copy.tabs.aria}
      fill
    >
      <div className={hubStyles.panel} data-page-fill>
        {activeView === "appearance" ? <AdminEmailAppearance /> : null}
        {activeView === "templates" ? <AdminSystemNotifications /> : null}
        {activeView === "rules" ? <AdminNotificationCatalog /> : null}
        {activeView === "snippets" ? <AdminNotificationTemplates /> : null}
      </div>
    </AdminPlatformShell>
  );
}
