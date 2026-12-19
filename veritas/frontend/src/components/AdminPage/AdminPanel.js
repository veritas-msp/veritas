import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "react-toastify";
import { usePermissions } from "../../contexts/PermissionsContext";
import { canAccessAdminPanel, canAccessAdminNavKey } from "../../utils/auth/adminPanelPermissions";
import { COMMUNITY_ADMIN_KEYS } from "../../config/edition";
import ProFeatureBadge from "../Misc/ProFeature/ProFeatureBadge";
import ProFeaturePromoModal from "../Misc/ProFeature/ProFeaturePromoModal";
import { setProFeaturePromoHandler } from "../Misc/ProFeature/proFeatureUtils";
import { UiKitAdminNav, UiKitAdminShell, uiKitAdminStyles } from "../UiKit";
import layout from "./AdminPanelLayout.module.css";
import AdminAccessDenied from "./AdminAccessDenied";
import AdminGeneralSettings from "./platform/AdminGeneralSettings";
import AdminLoginBranding from "./platform/AdminLoginBranding";
import AdminReports from "./reports/AdminReports";
import AdminTechNewsFeeds from "./techNews/AdminTechNewsFeeds";
import AdminFicheConfigPage from "./clients/AdminFicheConfigPage";
import AdminPlanning from "./planning/AdminPlanning";
import AdminUsers from "./users/AdminUsers";
import AdminProfilesRights from "./users/AdminProfilesRights";
import AdminClients from "./clients/AdminClients";
import AdminTickets from "./tickets/AdminTickets";
import AdminInterconnections from "./integrations/AdminInterconnections";
import AdminRmm from "./rmm/AdminRmm";
import AdminMaintenance from "./platform/AdminMaintenance";
import AdminServerSettings from "./platform/AdminServerSettings";
import AdminSmtpSettings from "./notifications/AdminSmtpSettings";
import AdminClientPortal from "./clients/AdminClientPortal";
import AdminLicense from "./platform/AdminLicense";
import AdminAuditLog from "./platform/AdminAuditLog";
import UpdatePage from "../UpdatePage/UpdatePage";
import AdminEmailsHub from "./notifications/AdminEmailsHub";
import { useUpdateAvailable } from "../../hooks/useUpdateAvailable";
import AdminTeams from "./users/AdminTeams";
import AdminSlaSettings from "./tickets/AdminSlaSettings";
import AdminSupervisionAlertRules from "./supervision/AdminSupervisionAlertRules";
import AdminNotificationSounds from "./notifications/AdminNotificationSounds";
import AdminSupportCreditsPage from "./tickets/AdminSupportCreditsPage";
import AdminServiceSettingsPage from "./tickets/AdminServiceSettingsPage";
import AdminNotificationsHub from "./notifications/AdminNotificationsHub";
import AdminMailCollectPage from "./mail/AdminMailCollectPage";
import AdminInjection from "./injection/AdminInjection";
import AdminEquipmentPurge from "./equipment/AdminEquipmentPurge";
import {
  buildAdminNavSections,
  findParentGroupKey,
  flattenNavItems,
  getAdminPanelCopy,
} from "./adminPanelI18n";
import { getAdminInjectionCopy } from "./injection/adminInjectionI18n";
import { interpolate } from "../../i18n/translate";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { disableAdminToastPosition, enableAdminToastPosition } from "../../utils/toastPosition";
const TAB_COMPONENTS = {
  general: AdminGeneralSettings,
  "login-branding": AdminLoginBranding,
  reports: AdminReports,
  "tech-news-feeds": AdminTechNewsFeeds,
  "fiche-config": AdminFicheConfigPage,
  planning: AdminPlanning,
  users: AdminUsers,
  permissions: AdminProfilesRights,
  teams: AdminTeams,
  "client-portal": AdminClientPortal,
  clients: AdminClients,
  "support-credits": AdminSupportCreditsPage,
  tickets: AdminTickets,
  sla: AdminSlaSettings,
  "service-settings": AdminServiceSettingsPage,
  smtp: AdminSmtpSettings,
  "mail-collect": AdminMailCollectPage,
  "notifications-inapp": AdminNotificationsHub,
  notifications: AdminNotificationsHub,
  emails: AdminEmailsHub,
  integrations: AdminInterconnections,
  rmm: AdminRmm,
  injection: AdminInjection,
  "equipment-purge": AdminEquipmentPurge,
  maintenance: AdminMaintenance,
  server: AdminServerSettings,
  "supervision-alerts": AdminSupervisionAlertRules,
  "notification-sounds": AdminNotificationSounds,
  license: AdminLicense,
  "audit-log": AdminAuditLog,
  updates: UpdatePage,
};
const ADMIN_PANEL_PRO_PROMO = {
  "login-branding": "adminLoginBranding",
  reports: "adminReports",
  "tech-news-feeds": "adminTechNewsFeeds",
  teams: "adminTeams",
  "fiche-config": "adminContractModules",
  planning: "planning",
  "support-credits": "credits",
  sla: "sla",
  "service-settings": "prestations",
  integrations: "adminIntegrations",
  "supervision-alerts": "adminSupervisionAlerts",
  "notification-sounds": "adminNotificationSounds",
};
function normalizeAdminNavSearch(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
function navItemMatchesSearch(item, sectionTitle, tokens) {
  const haystack = normalizeAdminNavSearch(
    [sectionTitle, item.label, item.description, item.key.replace(/-/g, " ")].join(" "),
  );
  return tokens.every((token) => haystack.includes(token));
}
function resolveLegacyNavigation(parsed) {
  const fromTickets = (view) => parsed?.tab === "tickets" && parsed?.ticketView === view;
  if (fromTickets("support-credits"))
    return {
      tab: "support-credits",
    };
  if (fromTickets("sales-forms"))
    return {
      tab: "service-settings",
      serviceView: "sales-forms",
    };
  if (parsed?.tab === "sales-forms")
    return {
      tab: "service-settings",
      serviceView: "sales-forms",
    };
  if (parsed?.tab === "sales-ticket-views")
    return {
      tab: "service-settings",
      serviceView: "sales-ticket-views",
    };
  if (fromTickets("notifications")) {
    return {
      tab: "emails",
      hub: {
        hub: "emails",
        view: "templates",
      },
    };
  }
  if (fromTickets("webhooks")) {
    return {
      tab: "notifications",
      hub: {
        hub: "notifications",
        view: "connectors",
      },
    };
  }
  if (fromTickets("collectors")) {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "collectors",
      },
    };
  }
  if (fromTickets("email-ingestion")) {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "email-ingestion",
      },
    };
  }
  if (fromTickets("mail-collect-options")) {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "mail-collect-options",
      },
    };
  }
  const tab = parsed?.tab;
  if (tab === "webhooks") {
    return {
      tab: "notifications",
      hub: {
        hub: "notifications",
        view: "connectors",
      },
    };
  }
  if (tab === "collectors") {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "collectors",
      },
    };
  }
  if (tab === "email-ingestion") {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "email-ingestion",
      },
    };
  }
  if (tab === "mail-collect-options") {
    return {
      tab: "mail-collect",
      hub: {
        hub: "mail-collect",
        view: "mail-collect-options",
      },
    };
  }
  if (tab === "notifications-inapp") {
    return {
      tab: "emails",
      hub: {
        hub: "emails",
        view: "templates",
      },
    };
  }
  if (tab === "teams" || tab === "planning") {
    return {
      tab: "users",
      agentView: tab,
    };
  }
  if (tab === "profiles" || tab === "access") {
    return {
      tab: "permissions",
      agentView: tab,
    };
  }
  return {
    tab,
  };
}
export default function AdminPanel({
  isCommunity = false,
  routeTab = null,
  onRouteTabChange,
  onInjectionRunningChange,
  onOpenPage,
}) {
  const { can, canAny, isAdmin } = usePermissions();
  const hasAdminAccess = canAccessAdminPanel(canAny, isAdmin);
  const locale = useAppLocale();
  const panelCopy = useMemo(() => getAdminPanelCopy(locale), [locale]);
  const injectionCopy = useMemo(() => getAdminInjectionCopy(locale), [locale]);
  const [activeTab, setActiveTab] = useState("general");
  const [ficheConfigView, setFicheConfigView] = useState("contract-modules");
  const [agentView, setAgentView] = useState(null);
  const [proPromoFeature, setProPromoFeature] = useState(null);
  const [navSearch, setNavSearch] = useState("");
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  const [injectionRunning, setInjectionRunning] = useState(false);
  const handleInjectionRunningChange = useCallback(
    (running) => {
      const next = Boolean(running);
      setInjectionRunning(next);
      onInjectionRunningChange?.(next);
    },
    [onInjectionRunningChange],
  );
  useEffect(() => {
    setProFeaturePromoHandler((featureKey) => setProPromoFeature(featureKey));
    return () => setProFeaturePromoHandler(null);
  }, []);
  useEffect(() => {
    enableAdminToastPosition();
    return () => disableAdminToastPosition();
  }, []);
  useEffect(() => () => onInjectionRunningChange?.(false), [onInjectionRunningChange]);
  // Même détection que la pastille du bouton compte : on la retrouve sur « Mise à jour ».
  const updateAvailable = useUpdateAvailable(canAccessAdminNavKey(can, "updates", isAdmin));
  const navSections = useMemo(() => {
    const markUpdate = (item) =>
      item.key === "updates" && updateAvailable
        ? { ...item, badgeLabel: panelCopy.updateAvailable || "Mise à jour disponible" }
        : item;
    const applyProOnly = (item) => {
      if (item.children) {
        return {
          ...item,
          children: item.children.map((child) => ({
            ...child,
            proOnly: !COMMUNITY_ADMIN_KEYS.has(child.key),
          })),
        };
      }
      return {
        ...item,
        proOnly: !COMMUNITY_ADMIN_KEYS.has(item.key),
      };
    };
    const filterByPermission = (item) => {
      if (item.children) {
        const children = item.children.filter((child) =>
          canAccessAdminNavKey(can, child.key, isAdmin),
        );
        if (children.length === 0) return null;
        return {
          ...item,
          children,
        };
      }
      if (item.key === "users") {
        const canOrg =
          canAccessAdminNavKey(can, "users", isAdmin) ||
          canAccessAdminNavKey(can, "teams", isAdmin) ||
          canAccessAdminNavKey(can, "planning", isAdmin);
        if (!canOrg) return null;
        return item;
      }
      if (!canAccessAdminNavKey(can, item.key, isAdmin)) return null;
      return item;
    };
    const base = !isCommunity
      ? buildAdminNavSections(locale)
      : buildAdminNavSections(locale).map((section) => ({
          ...section,
          items: section.items.map(applyProOnly),
        }));
    return base
      .map((section) => ({
        ...section,
        items: section.items
          .map(filterByPermission)
          .filter(Boolean)
          .map((item) =>
            item.children ? { ...item, children: item.children.map(markUpdate) } : markUpdate(item),
          ),
      }))
      .filter((section) => section.items.length > 0);
  }, [isCommunity, locale, can, isAdmin, updateAvailable, panelCopy.updateAvailable]);
  const visibleItems = useMemo(
    () => navSections.flatMap((section) => flattenNavItems(section.items)),
    [navSections],
  );
  const allowedNavKeys = useMemo(
    () => visibleItems.filter((item) => !item.proOnly).map((item) => item.key),
    [visibleItems],
  );
  const navSearchTokens = useMemo(() => {
    const query = normalizeAdminNavSearch(navSearch);
    return query ? query.split(/\s+/).filter(Boolean) : [];
  }, [navSearch]);
  const filteredNavSections = useMemo(() => {
    if (navSearchTokens.length === 0) return navSections;
    return navSections
      .map((section) => ({
        ...section,
        items: section.items.flatMap((item) => {
          if (!item.children) {
            return navItemMatchesSearch(item, section.title, navSearchTokens) ? [item] : [];
          }
          const groupMatches = navItemMatchesSearch(item, section.title, navSearchTokens);
          const matchingChildren = item.children.filter((child) =>
            navItemMatchesSearch(
              child,
              [section.title, item.label].filter(Boolean).join(" "),
              navSearchTokens,
            ),
          );
          if (groupMatches)
            return [
              {
                ...item,
                children: item.children,
              },
            ];
          if (matchingChildren.length > 0)
            return [
              {
                ...item,
                children: matchingChildren,
              },
            ];
          return [];
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [navSections, navSearchTokens]);
  const isGroupExpanded = (groupKey) => expandedGroups.has(groupKey) || navSearchTokens.length > 0;
  const toggleNavGroup = (groupKey) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };
  const handleNavClick = (item) => {
    if (injectionRunning && item.key !== "injection") {
      toast.warn(injectionCopy.navBlocked);
      return;
    }
    if (isCommunity && item.proOnly) {
      const promoKey = ADMIN_PANEL_PRO_PROMO[item.key];
      if (promoKey) setProPromoFeature(promoKey);
      return;
    }
    setActiveTab(item.key);
    onRouteTabChange?.(item.key);
  };
  useEffect(() => {
    const parentGroup = findParentGroupKey(activeTab);
    if (!parentGroup) return;
    setExpandedGroups((prev) => {
      if (prev.has(parentGroup)) return prev;
      const next = new Set(prev);
      next.add(parentGroup);
      return next;
    });
  }, [activeTab]);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("veritas_admin_nav");
      if (!raw) return;
      sessionStorage.removeItem("veritas_admin_nav");
      const parsed = JSON.parse(raw);
      const { tab: resolvedTab, hub, serviceView, agentView } = resolveLegacyNavigation(parsed);
      if (hub) {
        sessionStorage.setItem("veritas_admin_hub_view", JSON.stringify(hub));
      }
      if (agentView === "profiles" || agentView === "access") {
        try {
          sessionStorage.setItem("veritas_admin_agent_view", agentView);
        } catch {}
      }
      if (agentView === "teams" || agentView === "planning") {
        setAgentView(agentView);
        try {
          sessionStorage.setItem("veritas_admin_agent_view", agentView);
        } catch {}
      }
      if (resolvedTab && allowedNavKeys.includes(resolvedTab)) {
        setActiveTab(resolvedTab);
        if (
          resolvedTab === "service-settings" &&
          (serviceView === "sales-forms" ||
            serviceView === "sales-ticket-views" ||
            parsed?.serviceView === "sales-forms" ||
            parsed?.serviceView === "sales-ticket-views")
        ) {
          sessionStorage.setItem("veritas_admin_service_view", serviceView || parsed.serviceView);
        }
      } else if (resolvedTab && isCommunity && ADMIN_PANEL_PRO_PROMO[resolvedTab]) {
        setProPromoFeature(ADMIN_PANEL_PRO_PROMO[resolvedTab]);
      }
      if (parsed?.ticketView && parsed?.tab === "tickets") {
        const migrated = resolveLegacyNavigation(parsed);
        const ticketSubViews = new Set([
          "templates",
          "macros",
          "solution-catalog",
          "support-forms",
          "categories",
          "ticket-views",
        ]);
        if (ticketSubViews.has(parsed.ticketView)) {
          sessionStorage.setItem("veritas_admin_ticket_view", parsed.ticketView);
        } else if (!migrated.hub && migrated.tab === "tickets") {
          sessionStorage.setItem("veritas_admin_ticket_view", parsed.ticketView);
        }
      }
    } catch {}
  }, [allowedNavKeys, isCommunity]);
  useEffect(() => {
    if (!allowedNavKeys.includes(activeTab)) {
      if (injectionRunning && activeTab === "injection") return;
      setActiveTab(allowedNavKeys[0] || "general");
    }
  }, [activeTab, allowedNavKeys, injectionRunning]);
  useEffect(() => {
    if (routeTab === "teams" || routeTab === "planning") {
      setAgentView(routeTab);
      try {
        sessionStorage.setItem("veritas_admin_agent_view", routeTab);
      } catch {}
      setActiveTab("users");
      onRouteTabChange?.("users");
      return;
    }
    if (routeTab === "profiles" || routeTab === "access") {
      try {
        sessionStorage.setItem("veritas_admin_agent_view", routeTab);
      } catch {}
      setActiveTab("permissions");
      onRouteTabChange?.("permissions");
      return;
    }
    // Anciens liens vers les onglets de Serveur & sauvegardes. « smtp » est désormais
    // une page à part entière (Messagerie & notifications) et se résout directement.
    if (routeTab === "backups" || routeTab === "database") {
      try {
        sessionStorage.setItem("veritas_admin_server_view", routeTab);
      } catch {}
      setActiveTab("server");
      onRouteTabChange?.("server");
      return;
    }
    if (
      routeTab === "contract-modules" ||
      routeTab === "equipment-families" ||
      routeTab === "infrastructure-map" ||
      routeTab === "nav-client-config"
    ) {
      setFicheConfigView(
        routeTab === "equipment-families" ? "equipment-families" : "contract-modules",
      );
      if (allowedNavKeys.includes("fiche-config")) {
        setActiveTab("fiche-config");
        onRouteTabChange?.("fiche-config");
      }
      return;
    }
    if (routeTab === "supervision-alert-rules" || routeTab === "ai") {
      const fallback = allowedNavKeys.includes("integrations")
        ? "integrations"
        : allowedNavKeys[0] || "general";
      setActiveTab(fallback);
      onRouteTabChange?.(fallback);
      return;
    }
    if (!routeTab || !allowedNavKeys.includes(routeTab)) return;
    setActiveTab((prev) => {
      if (prev === routeTab) return prev;
      if (injectionRunning && routeTab !== "injection" && prev === "injection") return prev;
      return routeTab;
    });
  }, [routeTab, allowedNavKeys, injectionRunning, onRouteTabChange]);
  if (!hasAdminAccess) {
    return <AdminAccessDenied />;
  }
  const ActiveComponent = TAB_COMPONENTS[activeTab];
  const handleNavigate = (tab) => {
    if (injectionRunning && tab !== "injection") {
      toast.warn(injectionCopy.navBlocked);
      return;
    }
    if (allowedNavKeys.includes(tab)) {
      setActiveTab(tab);
      onRouteTabChange?.(tab);
    }
  };
  return (
    <UiKitAdminShell
      sidebarAriaLabel="Navigation administration"
      sidebar={
        <UiKitAdminNav
          sections={filteredNavSections}
          activeKey={activeTab}
          searchValue={navSearch}
          onSearchChange={setNavSearch}
          onSearchClear={() => setNavSearch("")}
          searchPlaceholder={panelCopy.searchPlaceholder}
          clearSearchLabel={panelCopy.clearSearch}
          noResultsLabel={interpolate(panelCopy.noResults, {
            query: navSearch.trim(),
          })}
          onItemClick={handleNavClick}
          isGroupExpanded={isGroupExpanded}
          onToggleGroup={toggleNavGroup}
          renderProBadge={() => (
            <ProFeatureBadge variant="inline" className={uiKitAdminStyles.adminNavItemProBadge} />
          )}
        />
      }
    >
      <div className={layout.content}>
        <div className={layout.contentPane} key={activeTab}>
          {ActiveComponent ? (
            <ActiveComponent
              isCommunity={isCommunity}
              {...(activeTab === "injection"
                ? {
                    onRunningChange: handleInjectionRunningChange,
                  }
                : null)}
              {...(activeTab === "users"
                ? {
                    agentView,
                    onAgentViewConsumed: () => setAgentView(null),
                  }
                : null)}
              {...(activeTab === "fiche-config"
                ? {
                    initialView: ficheConfigView,
                  }
                : null)}
              onOpenPage={onOpenPage}
              onNavigate={handleNavigate}
            />
          ) : null}
        </div>
      </div>

      <ProFeaturePromoModal
        open={Boolean(proPromoFeature)}
        featureKey={proPromoFeature}
        onClose={() => setProPromoFeature(null)}
      />
    </UiKitAdminShell>
  );
}
