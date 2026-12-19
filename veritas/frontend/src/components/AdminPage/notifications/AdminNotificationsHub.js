import { useEffect, useMemo, useState } from "react";
import ProFeaturePromoModal from "../../Misc/ProFeature/ProFeaturePromoModal";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import AdminNotificationLogs from "./AdminNotificationLogs";
import AdminWebhooksSettings from "./AdminWebhooksSettings";
import AdminInAppNotifications from "./AdminInAppNotifications";
import { getNotificationCenterCopy } from "../../Notifications/notificationCenterI18n";
import { getAdminNotificationCenterCopy } from "./adminNotificationCenterI18n";
import AdminPlatformShell from "../AdminPlatformShell";
import hubStyles from "./AdminNotificationsHub.module.css";

// Les e-mails (modèles, règles, textes réutilisables) ont leur page : Administration › E-mails.
const HUB_VIEW_DEFS = [
  {
    // Cloche des agents : ce qu'elle annonce et à qui (édition Community comprise).
    key: "bell",
    icon: "mdi:bell-cog-outline",
    promoKey: "adminNotifications",
    proOnly: false,
  },
  {
    // Teams and HTTP webhooks are core notification features: Community too (EDITIONS.md §2.7).
    key: "connectors",
    icon: "mdi:link-variant",
    promoKey: "adminWebhooks",
    proOnly: false,
  },
  {
    key: "logs",
    icon: "mdi:clipboard-text-clock-outline",
    promoKey: "adminNotifications",
    proOnly: false,
  },
];

function normalizeHubView(view) {
  if (view === "logs" || view === "connectors") return view;
  return "bell";
}

export default function AdminNotificationsHub({ isCommunity = false }) {
  const locale = useAppLocale();
  const hubCopy = useMemo(() => getAdminNotificationCenterCopy(locale), [locale]);
  const centerCopy = useMemo(() => getNotificationCenterCopy(locale), [locale]);
  const [activeView, setActiveView] = useState("bell");
  const [proPromoFeature, setProPromoFeature] = useState(null);
  const views = useMemo(
    () =>
      HUB_VIEW_DEFS.map((view) => ({
        ...view,
        label: view.key === "bell" ? centerCopy.admin.title : hubCopy.tabs[view.key],
        proOnly: isCommunity && Boolean(view.proOnly),
      })),
    [hubCopy, centerCopy, isCommunity],
  );
  const tabs = useMemo(
    () =>
      views.map((view) => ({
        key: view.key,
        label: view.label,
        icon: view.icon,
      })),
    [views],
  );
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("veritas_admin_hub_view");
      if (!raw) return;
      sessionStorage.removeItem("veritas_admin_hub_view");
      const parsed = JSON.parse(raw);
      if (parsed?.hub !== "notifications" || !parsed?.view) return;
      setActiveView(normalizeHubView(parsed.view));
    } catch {}
  }, []);
  const handleViewChange = (key) => {
    const view = HUB_VIEW_DEFS.find((item) => item.key === key);
    if (isCommunity && view?.proOnly) {
      setProPromoFeature(view.promoKey);
      return;
    }
    setActiveView(key);
  };

  return (
    <>
      <AdminPlatformShell
        tabs={tabs}
        activeTab={activeView}
        onTabChange={handleViewChange}
        tabsAriaLabel={hubCopy.tabs.connectors}
        fill
      >
        <div className={hubStyles.panel} data-page-fill>
          {activeView === "bell" ? <AdminInAppNotifications /> : null}
          {activeView === "connectors" ? <AdminWebhooksSettings isCommunity={isCommunity} /> : null}
          {activeView === "logs" ? <AdminNotificationLogs /> : null}
        </div>
      </AdminPlatformShell>
      <ProFeaturePromoModal
        open={Boolean(proPromoFeature)}
        featureKey={proPromoFeature}
        onClose={() => setProPromoFeature(null)}
      />
    </>
  );
}
