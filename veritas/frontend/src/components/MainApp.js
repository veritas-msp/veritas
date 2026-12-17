import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from "react";
import PageSkeleton from "./Misc/Skeleton/PageSkeleton";
import { useNavigate, useLocation } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import Sidebar from "../components/Misc/Sidebar/Sidebar";
import TabsBar from "../components/Misc/TabsBar/TabsBar";
import { generateTabTitle, isPlaceholderDetailTabTitle } from "../utils/tabLabels";
import { sortTabsByType } from "../utils/tabSort";
import ComingSoonPage from "../components/Misc/ComingSoonPage/ComingSoonPage";
import {
  createListTabData,
  findTenantDetailTab,
  generateTenantDetailTabId,
  isListTabDocType,
} from "../navigation/tabTypes";
import { isNewTabLinkClick, resolveInAppLink } from "../navigation/inAppLinks";
import { abortInFlightPageLoads } from "../utils/pageLoadAbort";
import { persistTabs, persistActiveTabId } from "../utils/persistTabsStorage";
import { EphemeralMonitoringProvider } from "../contexts/MonitoringContext";
import { useAuthContext } from "../contexts/AuthContext";
import { usePermissions } from "../contexts/PermissionsContext";
import { useTheme } from "../hooks/useTheme";
import { useDrafts } from "../hooks/useDrafts";
import { useProfileAccess } from "../hooks/useProfileAccess";
import { useVeritasEdition } from "../hooks/useVeritasEdition";
import { useSidebarLayout } from "../hooks/useSidebarLayout";
import { filterAccessForEdition, isProOnlyDocType } from "../config/edition";
import { useAppLocale } from "../hooks/useAppGeneralSettings";
import API_BASE_URL from "../config";
import { useOnboarding } from "../hooks/useOnboarding";
import OnboardingWizard from "../components/Onboarding/OnboardingWizard";
import OnboardingResumeFab from "../components/Onboarding/OnboardingResumeFab";
import {
  buildAgentPath,
  parseAgentPath,
  routeToMainAppState,
  isAgentPathAllowed,
} from "../navigation/agentRoutes";
import { canAccessAdminPanel } from "../utils/auth/adminPanelPermissions";
import { getEquipmentListKey } from "../utils/equipment/equipmentIdentity";
import { toast } from "react-toastify";
import { getAdminInjectionCopy } from "./AdminPage/injection/adminInjectionI18n";
import ConfirmModal from "./Misc/ConfirmModal/ConfirmModal";
import { getRapportPageCopy } from "./ReportsPage/reportsPageI18n";
import ProfilePreviewBanner from "./Misc/ProfilePreviewBanner/ProfilePreviewBanner";
import AgentImpersonationBanner from "./Misc/AgentImpersonationBanner/AgentImpersonationBanner";
import { boundPageAccessByPermissions } from "../utils/auth/pageAccess";
import { recordRecentItem } from "../utils/recentItemsStorage";

const HomePage = lazy(() => import("../components/HomePage/HomePage"));
const EquipmentPage = lazy(() => import("./EquipmentPage/EquipmentPage"));
const EquipmentDetailPage = lazy(() => import("./EquipmentPage/detail/EquipmentDetailPage"));
const JobDetailPage = lazy(() => import("./EquipmentPage/supervision/JobDetailPage"));
const CybersecuritePage = lazy(() => import("./CybersecurityPage/CybersecuritePage"));
const CampaignsPage = lazy(() => import("../components/CampaignsPage/CampaignsPage"));
const CampaignDetailPage = lazy(() => import("./CampaignsPage/campaignDetail/CampaignDetailPage"));
const ProjectsPage = lazy(() => import("./ProjectsPage/ProjectsPage"));
const ProjectDetailPage = lazy(() => import("./ProjectsPage/ProjectDetailPage"));
const AntivirusDetailPage = lazy(
  () => import("./CybersecurityPage/antivirusDetail/AntivirusDetailPage"),
);
const AntispamDetailPage = lazy(
  () => import("./CybersecurityPage/antispamDetail/AntispamDetailPage"),
);
const InstanceDetailPage = lazy(() => import("./CybersecurityPage/InstanceDetailPage"));
const TenantDetailPage = lazy(() => import("./ServicePage/tenantDetail/TenantDetailPage"));
const ServicePage = lazy(() => import("../components/ServicePage/ServicePage"));
const PlanningPage = lazy(() => import("../components/PlanningPage/PlanningPage"));
const TicketPage = lazy(() => import("../components/TicketPage/TicketPage"));
const TicketCreatePage = lazy(() => import("./TicketPage/create/TicketCreatePage"));
const TicketSalesPage = lazy(() => import("./TicketPage/sales/TicketSalesPage"));
const TicketSalesCreatePage = lazy(() => import("./TicketPage/sales/TicketSalesCreatePage"));
const TicketSalesDetailPage = lazy(() => import("./TicketPage/sales/TicketSalesDetailPage"));
const TicketDetailPage = lazy(() => import("./TicketPage/detail/TicketDetailPage"));
const EnterprisesPage = lazy(() => import("../components/EnterprisesPage/EnterprisesPage"));
const EnterpriseDetailPage = lazy(
  () => import("../components/EnterprisesPage/EnterpriseDetailPage"),
);
const ComputerFleetStatsPage = lazy(() => import("./EnterprisesPage/stats/ComputerFleetStatsPage"));
const ContactPage = lazy(() => import("../components/ContactsPage/ContactPage"));
const ContactDetailPage = lazy(() => import("../components/ContactsPage/ContactDetailPage"));
const PrestatairePage = lazy(() => import("../components/PrestatairesPage/PrestatairePage"));
const PrestataireDetailPage = lazy(
  () => import("../components/PrestatairesPage/PrestataireDetailPage"),
);
const RapportPage = lazy(() => import("./ReportsPage/ReportsPage"));
const AdminPanel = lazy(() => import("../components/AdminPage/AdminPanel"));
const ReportBugForm = lazy(() => import("../components/Misc/ReportBugForm/ReportBugForm"));
const UserProfile = lazy(() => import("../components/Misc/UserProfile/UserProfile"));
const PatchNotesPage = lazy(() => import("../components/PatchNotesPage/PatchNotesPage"));
const UpdatePage = lazy(() => import("../components/UpdatePage/UpdatePage"));
const UiKitPage = lazy(() => import("../components/UiKit/UiKitPage"));
const DashboardPage = lazy(() => import("../components/DashboardPage/DashboardPage"));
const DocumentsHubPage = lazy(() => import("../components/DocumentsHubPage/DocumentsHubPage"));
const KnowledgeBasePage = lazy(() => import("../components/KnowledgeBase/KnowledgeWorkspace"));
const EquipmentInventoryPage = lazy(
  () => import("./EquipmentPage/inventory/EquipmentInventoryPage"),
);
const TabLauncherPage = lazy(() => import("../components/TabLauncher/TabLauncherPage"));
const MonitoringRenderContent = lazy(
  () => import("../components/Monitoring/MonitoringRenderContent"),
);
export default function MainApp() {
  const { user, userRole, loading, handleLogout, impersonating } = useAuthContext();
  const {
    can,
    canAny,
    isAdmin,
    isPreviewing,
    previewProfile,
    stopProfilePreview,
    loading: permissionsLoading,
  } = usePermissions();
  const canOpenRestrictedTabs = can("tabs.open_restricted");
  const canAccessAdmin = canAccessAdminPanel(canAny, isAdmin);
  const { theme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const urlSyncRef = useRef(false);
  const handleDocSelectRef = useRef(null);
  const [profile, setProfile] = useState(null);
  const [assignedProfiles, setAssignedProfiles] = useState([]);

  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const { isCommunity } = useVeritasEdition();
  const appLocale = useAppLocale();
  const effectiveProfile = isPreviewing && previewProfile ? previewProfile : profile;
  const rawAccess = useProfileAccess(effectiveProfile, refreshTrigger);
  const access = useMemo(() => {
    const byEdition = filterAccessForEdition(rawAccess, isCommunity ? "community" : "pro");
    if (permissionsLoading) return byEdition;
    return boundPageAccessByPermissions(byEdition, can);
  }, [rawAccess, isCommunity, permissionsLoading, can]);
  const accessRef = useRef(access);
  accessRef.current = access;
  const rawAccessRef = useRef(rawAccess);
  rawAccessRef.current = rawAccess;
  const userRoleRef = useRef(userRole);
  userRoleRef.current = userRole;
  const isCommunityRef = useRef(isCommunity);
  isCommunityRef.current = isCommunity;
  const canAccessAdminRef = useRef(canAccessAdmin);
  canAccessAdminRef.current = canAccessAdmin;
  const {
    ready: onboardingReady,
    completed: onboardingCompleted,
    showWizard: showOnboardingWizard,
    showResumeFab: showOnboardingResumeFab,
    step: onboardingStep,
    setStep: setOnboardingStep,
    complete: completeOnboarding,
    pauseAtStep: pauseOnboarding,
    resume: resumeOnboarding,
  } = useOnboarding(user, userRole, {
    impersonating,
  });
  const sidebarGuideAutoStart = !impersonating && onboardingReady && onboardingCompleted;
  const { drafts, refreshDraftStatus } = useDrafts();
  const [currentDocType, setCurrentDocType] = useState("Home");
  const currentDocTypeRef = useRef(currentDocType);
  currentDocTypeRef.current = currentDocType;
  const activeTabIdRef = useRef(null);
  const [contratDetailData, setContratDetailData] = useState(null);
  const [contratPageParams, setContratPageParams] = useState(null);
  const [reportPageParams, setReportPageParams] = useState(null);
  const [contactPageParams, setContactPageParams] = useState(null);
  const [prestatairePageParams, setPrestatairePageParams] = useState(null);
  const [campaignDetailData, setCampaignDetailData] = useState(null);
  const [projectDetailData, setProjectDetailData] = useState(null);
  const [antivirusDetailData, setAntivirusDetailData] = useState(null);
  const [instanceDetailData, setInstanceDetailData] = useState(null);
  const [antispamDetailData, setAntispamDetailData] = useState(null);
  const [tenantDetailData, setTenantDetailData] = useState(null);
  const [ticketDetailData, setTicketDetailData] = useState(null);
  const [ticketDetailNavFamily, setTicketDetailNavFamily] = useState(null);
  const [ticketCreateData, setTicketCreateData] = useState(null);
  const [ticketSalesCreateData, setTicketSalesCreateData] = useState(null);
  const [contactDetailData, setContactDetailData] = useState(null);
  const [prestataireDetailData, setPrestataireDetailData] = useState(null);
  const [equipmentFilterParams, setEquipmentFilterParams] = useState(null);
  const [equipmentDetailData, setEquipmentDetailData] = useState(null);
  const [jobDetailData, setJobDetailData] = useState(null);
  const [computerFleetStatsData, setComputerFleetStatsData] = useState(null);
  const [cybersecuriteParams, setCybersecuriteParams] = useState(null);
  const [campaignsParams, setCampaignsParams] = useState(null);
  const [projectsParams, setProjectsParams] = useState(null);
  const [serviceParams, setServiceParams] = useState(null);
  const [planningParams, setPlanningParams] = useState(null);
  const [ticketPageParams, setTicketPageParams] = useState(null);
  const [ticketSalesPageParams, setTicketSalesPageParams] = useState(null);
  const [adminTab, setAdminTab] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { layout: sidebarLayout } = useSidebarLayout();
  const monitoringReportGuardActiveRef = useRef(false);
  const [reportLeaveModalOpen, setReportLeaveModalOpen] = useState(false);
  const pendingReportLeaveRef = useRef(null);
  const [injectionNavLocked, setInjectionNavLocked] = useState(false);
  const injectionNavLockedRef = useRef(false);
  const injectionCopy = useMemo(() => getAdminInjectionCopy(appLocale), [appLocale]);
  const reportLeaveCopy = useMemo(
    () => getRapportPageCopy(appLocale).supervisionBuilder || {},
    [appLocale],
  );
  const handleMonitoringReportGuardChange = useCallback((active) => {
    monitoringReportGuardActiveRef.current = Boolean(active);
  }, []);
  const handleInjectionRunningChange = useCallback((active) => {
    const next = Boolean(active);
    injectionNavLockedRef.current = next;
    setInjectionNavLocked(next);
  }, []);
  const warnInjectionNavLocked = useCallback(() => {
    toast.warn(injectionCopy.navBlocked);
  }, [injectionCopy.navBlocked]);
  const shouldBlockMonitoringReportLeave = useCallback((nextDocType) => {
    if (!monitoringReportGuardActiveRef.current) return false;
    const current = currentDocTypeRef.current;
    if (current === "Report" && nextDocType !== "Report") return true;
    if (current === "MonitoringDetail" && nextDocType !== "MonitoringDetail") return true;
    return false;
  }, []);
  const clearReportLeaveGuard = useCallback(() => {
    monitoringReportGuardActiveRef.current = false;
  }, []);
  const requestReportLeave = useCallback((action) => {
    if (typeof action !== "function") return;
    if (!monitoringReportGuardActiveRef.current) {
      action();
      return;
    }
    pendingReportLeaveRef.current = action;
    setReportLeaveModalOpen(true);
  }, []);
  const handleReportLeaveCancel = useCallback(() => {
    pendingReportLeaveRef.current = null;
    setReportLeaveModalOpen(false);
  }, []);
  const handleReportLeaveConfirm = useCallback(() => {
    const action = pendingReportLeaveRef.current;
    pendingReportLeaveRef.current = null;
    setReportLeaveModalOpen(false);
    clearReportLeaveGuard();
    action?.();
  }, [clearReportLeaveGuard]);
  const handleLogoutGuarded = useCallback(() => {
    if (injectionNavLocked) {
      warnInjectionNavLocked();
      return;
    }
    requestReportLeave(handleLogout);
  }, [injectionNavLocked, warnInjectionNavLocked, requestReportLeave, handleLogout]);
  const [tabs, setTabs] = useState(() => {
    try {
      const savedTabs = localStorage.getItem("veritas_tabs");
      if (!savedTabs) return [];
      const parsed = JSON.parse(savedTabs);
      // Share parse with activeTabId initializer via module-free boot cache on window.
      if (typeof window !== "undefined") {
        window.__veritasBootTabs = Array.isArray(parsed) ? parsed : [];
      }
      return Array.isArray(parsed) ? parsed.filter((tab) => tab.type !== "Mon") : [];
    } catch (error) {
      console.error("Error lors de la restauration des onglets:", error);
      return [];
    }
  });
  const [activeTabId, setActiveTabId] = useState(() => {
    try {
      const savedActiveTabId = localStorage.getItem("veritas_activeTabId");
      if (!savedActiveTabId) return null;
      const parsed =
        typeof window !== "undefined" && Array.isArray(window.__veritasBootTabs)
          ? window.__veritasBootTabs
          : (() => {
              const raw = localStorage.getItem("veritas_tabs");
              return raw ? JSON.parse(raw) : [];
            })();
      if (typeof window !== "undefined") delete window.__veritasBootTabs;
      const activeTab = Array.isArray(parsed)
        ? parsed.find((tab) => tab.id === savedActiveTabId)
        : null;
      if (activeTab && activeTab.type !== "Mon") return savedActiveTabId;
    } catch (error) {
      console.error("Error lors de la restauration de l'onglet actif:", error);
      return null;
    }
    return null;
  });
  activeTabIdRef.current = activeTabId;
  const generateTabId = useCallback((type, data) => {
    if (data?.tabInstanceId) {
      return String(data.tabInstanceId);
    }
    if (type === "ContratDetail") {
      const clientId = data?.clientId || data?.id;
      if (clientId) {
        return `contrat-${clientId}`;
      }
    }
    if (type === "ContactDetail") {
      const contactId = data?.contactId || data?.id;
      if (contactId) {
        return `contact-${contactId}`;
      }
    }
    if (type === "PrestataireDetail") {
      const prestataireId = data?.prestataireId || data?.id;
      if (prestataireId) {
        return `prestataire-${prestataireId}`;
      }
    }
    if (type === "Equipment" && data?.clientId && data?.equipmentType) {
      return `equipment-${data.clientId}-${data.equipmentType}`;
    }
    if (type === "CampaignDetail") {
      const campaignId = data?.campaignId || data?.id;
      if (campaignId) {
        return `campaign-${campaignId}`;
      }
    }
    if (type === "ProjectDetail") {
      const projectId = data?.projectId || data?.id;
      if (projectId) {
        return `project-${projectId}`;
      }
    }
    if (type === "AntivirusDetail") {
      if (data?.clientId && data?.companyId) {
        return `antivirus-${data.clientId}-${data.companyId}-${data.mappingMode || "reseller"}-${data.bitdefenderTenantId || ""}`;
      }
      if (data?.clientId && data?.productName) {
        return `antivirus-${data.clientId}-${data.productName}`;
      }
      if (data?.antivirusId) {
        return `antivirus-${data.antivirusId}`;
      }
      if (data?.clientId) {
        return `antivirus-${data.clientId}`;
      }
    }
    if (type === "AntispamDetail") {
      if (data?.clientId && data?.customerId) {
        return `antispam-${data.clientId}-${data.customerId}`;
      }
      if (data?.clientId && data?.mailinblackTenantId) {
        return `antispam-${data.clientId}-tenant-${data.mailinblackTenantId}`;
      }
      if (data?.clientId && data?.productName) {
        return `antispam-${data.clientId}-${(data.productName || data.logiciel || data.solution || "").replace(/\s+/g, "-")}`;
      }
      if (data?.clientId) {
        return `antispam-${data.clientId}`;
      }
    }
    if (type === "TenantDetail") {
      return generateTenantDetailTabId(data);
    }
    if (type === "EquipmentDetail" && data) {
      if (data.id) return `equipment-detail-${data.id}`;
      if (data.clientId && data.type && data.name) {
        return `equipment-detail-${data.clientId}-${data.type}-${String(data.name).replace(/\s+/g, "-")}`;
      }
    }
    if (type === "JobDetail" && data) {
      if (data.id && data.clientId) return `job-detail-${data.clientId}-${data.id}`;
      if (data.id) return `job-detail-${data.id}`;
      if (data.clientId && (data.nom || data.name)) {
        return `job-detail-${data.clientId}-${String(data.nom || data.name).replace(/\s+/g, "-")}`;
      }
    }
    if (type === "InstanceDetail" && data) {
      const instanceId = data.instanceId || data.id;
      if (data.clientId && instanceId) return `instance-detail-${data.clientId}-${instanceId}`;
      if (instanceId) return `instance-detail-${instanceId}`;
      if (data.clientId && (data.instanceName || data.logiciel)) {
        return `instance-detail-${data.clientId}-${String(data.instanceName || data.logiciel).replace(/\s+/g, "-")}`;
      }
    }
    if (type === "ComputerFleetStats" && data?.clientId) {
      const equipmentType = data.equipmentType || "Ordinateurs";
      const siteKey = String(data.siteFilter || "all")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-");
      return `computer-fleet-${data.clientId}-${equipmentType}-${siteKey}`;
    }
    if (type === "TicketDetail" && data) {
      const ticketNumber = data.ticketNumber ?? data.ticket_number;
      if (ticketNumber != null && String(ticketNumber).trim() !== "") {
        return `ticket-n-${String(ticketNumber).trim().replace(/^#/, "")}`;
      }
      if (data.ticketId) return `ticket-${data.ticketId}`;
      if (data.id) return `ticket-${data.id}`;
    }
    if (type === "TicketSalesDetail" && data) {
      const ticketNumber = data.ticketNumber ?? data.ticket_number;
      if (ticketNumber != null && String(ticketNumber).trim() !== "") {
        return `ticket-sales-n-${String(ticketNumber).trim().replace(/^#/, "")}`;
      }
      if (data.ticketId) return `ticket-sales-${data.ticketId}`;
      if (data.id) return `ticket-sales-${data.id}`;
    }
    if (type === "MonitoringDetail") {
      const clientId = data?.client?.id || data?.clientId;
      if (clientId) {
        return `monitoring-${clientId}`;
      }
      const clientName = data?.client?.name || data?.client?.nom || "CLIENT";
      return `monitoring-${clientName}`.replace(/\s+/g, "-");
    }
    if (type === "KnowledgeBaseArticle" && data?.articleId) {
      return `kb-${data.mode === "edit" ? "edit" : "read"}-${data.articleId}`;
    }
    // Stable fallback: Date.now() caused infinite tab creation when URL sync
    // re-ran applyRouteState without enough identity fields in parsed.data.
    return `${type}-unknown`;
  }, []);
  const updateTabTitle = (tabId, newTitle) => {
    setTabs((prevTabs) =>
      prevTabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              title: newTitle,
            }
          : tab,
      ),
    );
  };
  const hydrateDetailStateFromTab = useCallback((tab) => {
    if (!tab) return;
    if (tab.type === "Equipment" || tab.type === "Hardware") {
      setEquipmentFilterParams(tab.data || null);
      setEquipmentDetailData(null);
      return;
    }
    if (tab.type === "EquipmentDetail" && tab.data) {
      setEquipmentDetailData(tab.data);
      setEquipmentFilterParams(null);
      return;
    }
    if (tab.type === "JobDetail" && tab.data) {
      setJobDetailData(tab.data);
      return;
    }
    if (tab.type === "InstanceDetail" && tab.data) {
      setInstanceDetailData(tab.data);
      return;
    }
    if (tab.type === "ComputerFleetStats" && tab.data) {
      setComputerFleetStatsData(tab.data);
      return;
    }
    if (tab.type === "ContratDetail" && tab.data) {
      setContratDetailData(tab.data);
      return;
    }
    if (tab.type === "ContactDetail" && tab.data) {
      setContactDetailData(tab.data);
      return;
    }
    if (tab.type === "PrestataireDetail" && tab.data) {
      setPrestataireDetailData(tab.data);
      return;
    }
    if (tab.type === "CampaignDetail" && tab.data) {
      setCampaignDetailData(tab.data);
      return;
    }
    if (tab.type === "ProjectDetail" && tab.data) {
      setProjectDetailData(tab.data);
      return;
    }
    if (tab.type === "AntivirusDetail" && tab.data) {
      setAntivirusDetailData(tab.data);
      return;
    }
    if (tab.type === "AntispamDetail" && tab.data) {
      setAntispamDetailData(tab.data);
      return;
    }
    if (tab.type === "TenantDetail" && tab.data) {
      setTenantDetailData(tab.data);
      return;
    }
    if (tab.type === "TicketDetail" && tab.data) {
      setTicketDetailData(tab.data);
    }
    if (tab.type === "TicketSalesDetail" && tab.data) {
      setTicketDetailData(tab.data);
    }
  }, []);
  const applyRouteState = useCallback(
    (pathname, search) => {
      const parsed = parseAgentPath(pathname, search);
      if (!parsed) {
        if (currentDocTypeRef.current !== "Home") {
          abortInFlightPageLoads();
        }
        setCurrentDocType("Home");
        setAdminTab(null);
        if (`${pathname}${search}` !== "/") {
          navigate("/", {
            replace: true,
          });
        }
        return;
      }
      const accessLoaded = Object.keys(rawAccessRef.current || {}).length > 0;
      if (
        accessLoaded &&
        !isAgentPathAllowed(parsed.docType, {
          userRole: userRoleRef.current,
          access: accessRef.current,
          isCommunity: isCommunityRef.current,
          canAccessAdmin: canAccessAdminRef.current,
        })
      ) {
        navigate("/", {
          replace: true,
        });
        return;
      }
      const routeState = routeToMainAppState(parsed);
      const tabTypes = [
        "ContratDetail",
        "ContactDetail",
        "PrestataireDetail",
        "Equipment",
        "EquipmentDetail",
        "JobDetail",
        "InstanceDetail",
        "ComputerFleetStats",
        "MonitoringDetail",
        "CampaignDetail",
        "ProjectDetail",
        "AntivirusDetail",
        "AntispamDetail",
        "TenantDetail",
        "TicketDetail",
        "TicketSalesDetail",
        "KnowledgeBaseArticle",
      ];
      const nextTabId =
        tabTypes.includes(routeState.docType) && parsed.data
          ? generateTabId(routeState.docType, parsed.data)
          : null;
      if (
        routeState.docType !== currentDocTypeRef.current ||
        (nextTabId && nextTabId !== activeTabIdRef.current)
      ) {
        abortInFlightPageLoads();
      }
      setCurrentDocType(routeState.docType);
      setAdminTab(routeState.adminTab);
      setContratDetailData(routeState.contratDetailData);
      setContratPageParams(routeState.contratPageParams);
      setContactPageParams(routeState.contactPageParams);
      setPrestatairePageParams(routeState.prestatairePageParams);
      setCampaignDetailData(routeState.campaignDetailData);
      setProjectDetailData(routeState.projectDetailData);
      setAntivirusDetailData(routeState.antivirusDetailData);
      setAntispamDetailData(routeState.antispamDetailData);
      setInstanceDetailData(routeState.instanceDetailData);
      setTenantDetailData(routeState.tenantDetailData);
      setTicketDetailData(routeState.ticketDetailData);
      setTicketCreateData((prev) => {
        // La query /tickets/new ne sérialise que clientId/contactId : ne pas écraser un préremplissage
        // supervision (formulaire + objet/description) lors d'une re-sync URL.
        if (routeState.docType !== "TicketCreate") return null;
        const fromRoute = routeState.ticketCreateData;
        if (!fromRoute) return prev;
        const prevHasPrefill = Boolean(
          prev?.prefillSource === "supervision" ||
          prev?.supportFormId ||
          prev?.lockSupportForm ||
          (prev?.supportFormValues &&
            typeof prev.supportFormValues === "object" &&
            Object.keys(prev.supportFormValues).length > 0) ||
          prev?.title ||
          prev?.description,
        );
        if (!prevHasPrefill) return fromRoute;
        return {
          ...fromRoute,
          ...prev,
          clientId: fromRoute.clientId || prev.clientId,
          contactId: fromRoute.contactId || prev.contactId,
        };
      });
      setTicketSalesCreateData((prev) => {
        // La query ne sérialise que kind/category : garder le préremplissage du centre de
        // supervision (entreprise, périphérique, alertes à relier) lors d'une re-sync URL.
        if (routeState.docType !== "TicketSalesCreate") return routeState.ticketSalesCreateData;
        const fromRoute = routeState.ticketSalesCreateData;
        if (!prev?.supervisionLink) return fromRoute;
        const routeValues = Object.fromEntries(
          Object.entries(fromRoute || {}).filter(([, value]) => value != null && value !== ""),
        );
        return { ...prev, ...routeValues };
      });
      setContactDetailData(routeState.contactDetailData);
      setPrestataireDetailData(routeState.prestataireDetailData);
      setEquipmentFilterParams(routeState.equipmentFilterParams);
      setEquipmentDetailData(routeState.equipmentDetailData);
      setJobDetailData(routeState.jobDetailData);
      setComputerFleetStatsData(routeState.computerFleetStatsData);
      setCybersecuriteParams(routeState.cybersecuriteParams);
      setCampaignsParams(routeState.campaignsParams);
      setProjectsParams(routeState.projectsParams);
      setServiceParams(routeState.serviceParams);
      setPlanningParams(routeState.planningParams);
      if (tabTypes.includes(routeState.docType) && parsed.data) {
        const tabId = nextTabId || generateTabId(routeState.docType, parsed.data);
        setTabs((prevTabs) => {
          let existing = prevTabs.find((t) => t.id === tabId);
          if (!existing && routeState.docType === "TenantDetail") {
            existing = findTenantDetailTab(prevTabs, parsed.data);
          }
          if (existing) {
            setActiveTabId(existing.id);
            hydrateDetailStateFromTab({
              ...existing,
              data: {
                ...existing.data,
                ...parsed.data,
              },
            });
            const dataChanged =
              parsed.data &&
              Object.keys(parsed.data).some((key) => existing.data?.[key] !== parsed.data[key]);
            if (!dataChanged) {
              return prevTabs;
            }
            return prevTabs.map((t) =>
              t.id === existing.id
                ? {
                    ...t,
                    data: {
                      ...t.data,
                      ...parsed.data,
                    },
                  }
                : t,
            );
          }
          const newTab = {
            id: tabId,
            type: routeState.docType,
            title: generateTabTitle(routeState.docType, parsed.data, appLocale),
            data: parsed.data,
          };
          setActiveTabId(tabId);
          const newTabs = [...prevTabs, newTab];
          persistTabs(newTabs, { immediate: true });
          persistActiveTabId(tabId, { immediate: true });
          return newTabs;
        });
      } else if (!tabTypes.includes(routeState.docType)) {
        setActiveTabId(null);
      }
    },
    [navigate, generateTabId, hydrateDetailStateFromTab, appLocale],
  );
  const pushAgentUrl = useCallback(
    (type, data, options = {}) => {
      if (options.background) return;
      const path = buildAgentPath(type, data, {
        adminTab: options.adminTab || data?.adminTab || data?.tab,
      });
      if (!path) return;
      const current = `${location.pathname}${location.search}`;
      if (current === path) return;
      urlSyncRef.current = true;
      navigate(path, {
        replace: Boolean(options.replaceUrl),
      });
    },
    [location.pathname, location.search, navigate],
  );
  const handleReturnToPermissions = useCallback(() => {
    // Exit preview first so Collaborateur access no longer blocks Admin.
    stopProfilePreview();
    abortInFlightPageLoads();
    setCurrentDocType("Admin");
    try {
      sessionStorage.setItem("veritas_admin_agent_view", "actions");
    } catch {}
    setAdminTab("permissions");
    pushAgentUrl("Admin", null, {
      adminTab: "permissions",
      replaceUrl: true,
    });
  }, [stopProfilePreview, pushAgentUrl]);
  const handleDocSelect = (type, data, options = {}) => {
    if (type === "Admin" && !canAccessAdmin) {
      return;
    }
    if (type === "Mon" || type === "Rapport") {
      type = "Report";
    }
    if (
      !canOpenRestrictedTabs &&
      !isAgentPathAllowed(type, {
        userRole,
        access,
        isCommunity,
        canAccessAdmin,
      })
    ) {
      return;
    }
    if (injectionNavLocked && !options.background) {
      const stayingOnAdmin = currentDocType === "Admin" && type === "Admin";
      if (!stayingOnAdmin) {
        warnInjectionNavLocked();
        return;
      }
    }
    // Re-clic sidebar « Rapport » alors qu’on est déjà sur Report : retour à l’accueil
    // (avec alerte builder si une session est en cours).
    const isReportHomeReentry =
      type === "Report" &&
      currentDocTypeRef.current === "Report" &&
      !options.background &&
      !data?.editDocumentId &&
      !data?.documentId &&
      !data?.document &&
      !data?.goHome;
    if (isReportHomeReentry) {
      const homeData = {
        goHome: true,
        _nonce: Date.now(),
      };
      if (monitoringReportGuardActiveRef.current && !options.skipReportLeaveGuard) {
        requestReportLeave(() =>
          handleDocSelect(type, homeData, {
            ...options,
            skipReportLeaveGuard: true,
          }),
        );
        return;
      }
      data = homeData;
    } else if (
      type === "Report" &&
      data?.goHome &&
      monitoringReportGuardActiveRef.current &&
      !options.background &&
      !options.skipReportLeaveGuard
    ) {
      requestReportLeave(() =>
        handleDocSelect(type, data, {
          ...options,
          skipReportLeaveGuard: true,
        }),
      );
      return;
    }
    if (
      shouldBlockMonitoringReportLeave(type) &&
      !options.background &&
      !options.skipReportLeaveGuard
    ) {
      requestReportLeave(() =>
        handleDocSelect(type, data, {
          ...options,
          skipReportLeaveGuard: true,
        }),
      );
      return;
    }
    if (!options.background) {
      if (type !== currentDocType) {
        abortInFlightPageLoads();
      }
      setCurrentDocType(type);
      // Page d'administration demandée (lien « Règles d'alerte »…) : l'URL poussée par
      // l'app elle-même n'est pas relue, on transmet donc l'onglet directement.
      if (type === "Admin" && (data?.adminTab || data?.tab)) {
        setAdminTab(data.adminTab || data.tab);
      }
    }
    if (options.openAsTab && isListTabDocType(type)) {
      const normalizedData = data?._listTab
        ? {
            ...data,
          }
        : createListTabData(type);
      const tabId = generateTabId(type, normalizedData);
      const tabTitle = generateTabTitle(type, normalizedData, appLocale);
      setTabs((prevTabs) => {
        const newTab = {
          id: tabId,
          type,
          title: tabTitle,
          data: normalizedData,
        };
        const newTabs = [...prevTabs, newTab];
        persistTabs(newTabs, { immediate: true });
        persistActiveTabId(tabId, { immediate: true });
        return newTabs;
      });
      setActiveTabId(tabId);
      setContratDetailData(null);
      setContactDetailData(null);
      setPrestataireDetailData(null);
      setTicketDetailData(null);
      setEquipmentDetailData(null);
      setJobDetailData(null);
      setInstanceDetailData(null);
      if (type === "Contrat") {
        setContratPageParams(null);
      } else if (type === "Contact") {
        setContactPageParams(null);
      } else if (type === "Prestataire") {
        setPrestatairePageParams(null);
      } else if (type === "Hardware") {
        setEquipmentFilterParams(null);
      }
      pushAgentUrl(type, normalizedData, options);
      return;
    }
    if (options.closeCurrent && activeTabId) {
      setTabs((prevTabs) => {
        const newTabs = prevTabs.filter((t) => t.id !== activeTabId);
        persistTabs(newTabs, { immediate: true });
        return newTabs;
      });
      setActiveTabId(null);
      persistActiveTabId(null, { immediate: true });
    }
    const tabTypes = [
      "ContratDetail",
      "ContactDetail",
      "PrestataireDetail",
      "Equipment",
      "EquipmentDetail",
      "JobDetail",
      "InstanceDetail",
      "ComputerFleetStats",
      "MonitoringDetail",
      "CampaignDetail",
      "ProjectDetail",
      "AntivirusDetail",
      "AntispamDetail",
      "TenantDetail",
      "TicketDetail",
      "TicketSalesDetail",
      "KnowledgeBaseArticle",
    ];
    if (tabTypes.includes(type) && data) {
      const normalizedData = {
        ...data,
      };
      if (type === "CampaignDetail" && normalizedData.id && !normalizedData.campaignId) {
        normalizedData.campaignId = normalizedData.id;
      }
      if (type === "ProjectDetail" && normalizedData.id && !normalizedData.projectId) {
        normalizedData.projectId = String(normalizedData.id);
      }
      let tabId = generateTabId(type, normalizedData);
      if (type === "MonitoringDetail") {
        const existingMonitoringTab = tabs.find((t) => t.type === "MonitoringDetail");
        if (existingMonitoringTab && existingMonitoringTab.id !== tabId) {
          toast.info(
            (document.documentElement.lang || "fr").startsWith("fr")
              ? "Un rapport de monitoring est déjà en cours : fermez son onglet avant d'en créer un nouveau."
              : "A monitoring report is already in progress: close its tab before creating a new one.",
          );
          setActiveTabId(existingMonitoringTab.id);
          setCurrentDocType("MonitoringDetail");
          persistActiveTabId(existingMonitoringTab.id, { immediate: true });
          pushAgentUrl("MonitoringDetail", existingMonitoringTab.data, options);
          return;
        }
      }
      const tabTitle = generateTabTitle(type, normalizedData, appLocale);
      const inBackground = options.background;
      setTabs((prevTabs) => {
        let existingTab = prevTabs.find((t) => t.id === tabId);
        if (!existingTab && type === "TenantDetail") {
          existingTab = findTenantDetailTab(prevTabs, normalizedData);
          if (existingTab) {
            tabId = existingTab.id;
          }
        }
        let newTabs;
        if (existingTab) {
          if (!inBackground) {
            setActiveTabId(tabId);
          }
          newTabs = prevTabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  title: tabTitle || t.title,
                  data: {
                    ...t.data,
                    ...normalizedData,
                  },
                }
              : t,
          );
        } else {
          const newTab = {
            id: tabId,
            type: type,
            title: tabTitle,
            data: normalizedData,
          };
          if (!inBackground) {
            setActiveTabId(tabId);
          }
          newTabs = [...prevTabs, newTab];
        }
        persistTabs(newTabs, { immediate: true });
        if (!inBackground) {
          persistActiveTabId(tabId, { immediate: true });
        }
        return newTabs;
      });
    } else if (!options.background) {
      setActiveTabId(null);
    }
    if (!options.background && type === "ContratDetail" && data) {
      setContratDetailData(data);
    } else if (!options.background && type === "CampaignDetail" && data) {
      setCampaignDetailData(data.campaign || data);
    } else if (!options.background && type === "ProjectDetail" && data) {
      setProjectDetailData(data);
    } else if (!options.background && type === "AntivirusDetail" && data) {
      setAntivirusDetailData(data);
    } else if (!options.background && type === "InstanceDetail" && data) {
      setInstanceDetailData(data);
    } else if (!options.background && type === "AntispamDetail" && data) {
      setAntispamDetailData(data);
    } else if (!options.background && type === "TenantDetail" && data) {
      setTenantDetailData(data);
    } else if (!options.background && type === "TicketDetail" && data) {
      setTicketDetailData(data);
    } else if (!options.background && type === "TicketSalesDetail" && data) {
      setTicketDetailData(data);
    } else if (!options.background && type === "TicketCreate") {
      setTicketCreateData(data || null);
    } else if (!options.background && type === "TicketSalesCreate") {
      setTicketSalesCreateData(data || null);
    } else if (!options.background && type === "ContactDetail" && data) {
      setContactDetailData(data);
    } else if (!options.background && type === "PrestataireDetail" && data) {
      setPrestataireDetailData(data);
    } else if (!options.background && type === "Contrat") {
      setContratPageParams(data || null);
    } else if (!options.background && type === "Report") {
      setReportPageParams(data || null);
    } else if (!options.background && type === "Contact") {
      setContactPageParams(data || null);
    } else if (!options.background && type === "Prestataire") {
      setPrestatairePageParams(data || null);
    } else if (!options.background && (type === "Equipment" || type === "Hardware") && data) {
      setEquipmentFilterParams(data);
    } else if (!options.background && type === "EquipmentDetail" && data) {
      setEquipmentDetailData(data);
    } else if (!options.background && type === "JobDetail" && data) {
      setJobDetailData(data);
    } else if (!options.background && type === "ComputerFleetStats" && data) {
      setComputerFleetStatsData(data);
    } else if (!options.background && type === "Cybersecurite" && data) {
      setCybersecuriteParams(data);
    } else if (!options.background && type === "Campaigns" && data) {
      setCampaignsParams(data);
    } else if (!options.background && type === "Projects" && data) {
      setProjectsParams(data);
    } else if (!options.background && type === "Service" && data) {
      setServiceParams(data);
    } else if (!options.background && type === "Planning" && data) {
      setPlanningParams(data);
    } else if (!options.background && type === "Ticket") {
      setTicketPageParams(data || null);
    } else if (!options.background && type === "TicketSales") {
      setTicketSalesPageParams(data || null);
    } else if (
      type !== "ContratDetail" &&
      type !== "ContactDetail" &&
      type !== "PrestataireDetail" &&
      type !== "Equipment" &&
      type !== "EquipmentDetail" &&
      type !== "JobDetail" &&
      type !== "InstanceDetail" &&
      type !== "ComputerFleetStats" &&
      type !== "MonitoringDetail" &&
      type !== "Cybersecurite" &&
      type !== "Service" &&
      type !== "Planning"
    ) {
      setContratDetailData(null);
      setContactDetailData(null);
      setPrestataireDetailData(null);
      setEquipmentFilterParams(null);
      setEquipmentDetailData(null);
      setJobDetailData(null);
      setComputerFleetStatsData(null);
      setCybersecuriteParams(null);
    }
    if (type !== "CampaignDetail") {
      setCampaignDetailData(null);
    }
    if (type !== "ProjectDetail") {
      setProjectDetailData(null);
    }
    if (type !== "AntivirusDetail") {
      setAntivirusDetailData(null);
    }
    if (type !== "InstanceDetail") {
      setInstanceDetailData(null);
    }
    if (type !== "AntispamDetail") {
      setAntispamDetailData(null);
    }
    if (type !== "TenantDetail") {
      setTenantDetailData(null);
    }
    if (type !== "TicketDetail" && type !== "TicketSalesDetail") {
      setTicketDetailData(null);
      setTicketDetailNavFamily(null);
    }
    if (type !== "TicketCreate") {
      setTicketCreateData(null);
    }
    if (type !== "TicketSalesCreate") {
      setTicketSalesCreateData(null);
    }
    if (type !== "Contrat") {
      setContratPageParams(null);
    }
    if (type !== "Report") {
      setReportPageParams(null);
    }
    if (type !== "Contact") {
      setContactPageParams(null);
    }
    if (type !== "Prestataire") {
      setPrestatairePageParams(null);
    }
    if (type !== "Equipment" && type !== "Hardware") {
      setEquipmentFilterParams(null);
    }
    if (type !== "EquipmentDetail") {
      setEquipmentDetailData(null);
    }
    if (type !== "JobDetail") {
      setJobDetailData(null);
    }
    if (type !== "ComputerFleetStats") {
      setComputerFleetStatsData(null);
    }
    if (type !== "Cybersecurite") {
      setCybersecuriteParams(null);
    }
    if (type !== "Campaigns") {
      setCampaignsParams(null);
    }
    if (type !== "Projects") {
      setProjectsParams(null);
    }
    if (type !== "Service") {
      setServiceParams(null);
    }
    if (type !== "Planning") {
      setPlanningParams(null);
    }
    if (type !== "Ticket") {
      setTicketPageParams(null);
    }
    if (type !== "TicketSales") {
      setTicketSalesPageParams(null);
    }
    const urlData =
      type === "ContratDetail"
        ? data
        : type === "ContactDetail"
          ? data
          : type === "PrestataireDetail"
            ? data
            : type === "TicketDetail" || type === "TicketSalesDetail"
              ? data
              : type === "CampaignDetail"
                ? data?.campaign || data
                : type === "MonitoringDetail"
                  ? data
                  : type === "Equipment" || type === "Hardware"
                    ? data
                    : type === "EquipmentDetail"
                      ? data
                      : type === "JobDetail"
                        ? data
                        : type === "InstanceDetail"
                          ? data
                          : type === "ComputerFleetStats"
                            ? data
                            : type === "AntivirusDetail"
                              ? data
                              : type === "AntispamDetail"
                                ? data
                                : type === "TenantDetail"
                                  ? data
                                  : type === "TicketCreate"
                                    ? data || ticketCreateData
                                    : type === "TicketSalesCreate"
                                      ? data || ticketSalesCreateData
                                      : type === "Contrat"
                                        ? data || contratPageParams
                                        : type === "Contact"
                                          ? data || contactPageParams
                                          : type === "Prestataire"
                                            ? data || prestatairePageParams
                                            : type === "Cybersecurite"
                                              ? data || cybersecuriteParams
                                              : type === "Campaigns"
                                                ? data || campaignsParams
                                                : type === "Service"
                                                  ? data || serviceParams
                                                  : type === "Planning"
                                                    ? data || planningParams
                                                    : type === "Ticket"
                                                      ? data || ticketPageParams
                                                      : type === "TicketSales"
                                                        ? data || ticketSalesPageParams
                                                        : data;
    pushAgentUrl(type, urlData, options);
  };
  handleDocSelectRef.current = handleDocSelect;
  // A link to a Veritas page that would open a browser tab (target="_blank") opens a
  // Veritas tab instead: in front on a click, behind on a middle click. Ctrl, Cmd and
  // Shift+click keep the browser's own new tab or window.
  useEffect(() => {
    const onLinkClick = (event) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!isNewTabLinkClick(event, anchor)) return;
      const link = resolveInAppLink(anchor.getAttribute("href"), window.location.href);
      if (!link) return;
      const background = event.button === 1;
      if (link.opensTab) {
        event.preventDefault();
        handleDocSelectRef.current?.(link.docType, link.data, { background });
      } else if (!background) {
        event.preventDefault();
        navigate(link.path);
      }
    };
    document.addEventListener("click", onLinkClick);
    document.addEventListener("auxclick", onLinkClick);
    return () => {
      document.removeEventListener("click", onLinkClick);
      document.removeEventListener("auxclick", onLinkClick);
    };
  }, [navigate]);
  const handleTabClick = (tab) => {
    if (injectionNavLocked) {
      warnInjectionNavLocked();
      return;
    }
    const leavingReport =
      monitoringReportGuardActiveRef.current &&
      currentDocTypeRef.current === "Report" &&
      tab.type !== "Report";
    const leavingMonitoring =
      monitoringReportGuardActiveRef.current &&
      currentDocTypeRef.current === "MonitoringDetail" &&
      tab.id !== activeTabId;
    if ((leavingReport || leavingMonitoring) && !tab._skipReportLeaveGuard) {
      requestReportLeave(() =>
        handleTabClick({
          ...tab,
          _skipReportLeaveGuard: true,
        }),
      );
      return;
    }
    const resolvedTab = tabs.find((entry) => entry.id === tab.id) || tab;
    if (
      !canOpenRestrictedTabs &&
      !isAgentPathAllowed(resolvedTab.type, {
        userRole,
        access,
        isCommunity,
        canAccessAdmin,
      })
    ) {
      return;
    }
    setActiveTabId(resolvedTab.id);
    if (resolvedTab.id !== activeTabId || resolvedTab.type !== currentDocType) {
      abortInFlightPageLoads();
    }
    setCurrentDocType(resolvedTab.type);
    if (resolvedTab.type === "Contrat") {
      setContratPageParams(resolvedTab.data || null);
      setContratDetailData(null);
    } else if (resolvedTab.type === "Contact") {
      setContactPageParams(resolvedTab.data || null);
      setContactDetailData(null);
    } else if (resolvedTab.type === "Prestataire") {
      setPrestatairePageParams(resolvedTab.data || null);
      setPrestataireDetailData(null);
    } else if (resolvedTab.type === "Ticket") {
      setTicketDetailData(null);
    } else {
      hydrateDetailStateFromTab(resolvedTab);
    }
    persistActiveTabId(resolvedTab.id, { immediate: true });
    pushAgentUrl(resolvedTab.type, resolvedTab.data);
  };
  const handleOpenTabLauncher = useCallback(() => {
    if (injectionNavLocked) {
      warnInjectionNavLocked();
      return;
    }
    const openLauncher = () => {
      abortInFlightPageLoads();
      setCurrentDocType("TabLauncher");
      setActiveTabId(null);
      pushAgentUrl("TabLauncher", null);
    };
    if (shouldBlockMonitoringReportLeave("TabLauncher")) {
      requestReportLeave(openLauncher);
      return;
    }
    openLauncher();
  }, [
    injectionNavLocked,
    warnInjectionNavLocked,
    shouldBlockMonitoringReportLeave,
    requestReportLeave,
    pushAgentUrl,
  ]);
  const handleTabClose = (tabId, skipReportLeaveGuard = false) => {
    if (injectionNavLocked) {
      warnInjectionNavLocked();
      return;
    }
    const isClosingActiveTab = tabId === activeTabId;
    const closingBuilderTab =
      monitoringReportGuardActiveRef.current &&
      isClosingActiveTab &&
      (currentDocTypeRef.current === "Report" || currentDocTypeRef.current === "MonitoringDetail");
    if (closingBuilderTab && !skipReportLeaveGuard) {
      requestReportLeave(() => handleTabClose(tabId, true));
      return;
    }
    setTabs((prevTabs) => {
      const newTabs = prevTabs.filter((t) => t.id !== tabId);
      if (tabId === activeTabId) {
        if (newTabs.length > 0) {
          const lastTab = newTabs[newTabs.length - 1];
          setActiveTabId(lastTab.id);
          persistActiveTabId(lastTab.id, { immediate: true });
          handleDocSelect(lastTab.type, lastTab.data);
        } else {
          setActiveTabId(null);
          if (currentDocType !== "TabLauncher") {
            abortInFlightPageLoads();
            setCurrentDocType("Home");
            pushAgentUrl("Home", null);
          }
          persistActiveTabId(null, { immediate: true });
        }
      }
      persistTabs(newTabs, { immediate: true });
      return newTabs;
    });
  };
  const handleTabReorder = (newTabs) => {
    setTabs(newTabs);
    persistTabs(newTabs, { immediate: true });
  };
  const handleTabSort = useCallback(() => {
    setTabs((prevTabs) => {
      const sorted = sortTabsByType(prevTabs, appLocale);
      persistTabs(sorted, { immediate: true });
      return sorted;
    });
  }, [appLocale]);
  // Historique « Récents » de la page Ouvrir un onglet : on note la fiche active
  // dès que son titre réel est connu (pas le libellé provisoire « Ticket… »).
  useEffect(() => {
    if (!activeTabId) return;
    const activeTab = tabs.find((tab) => tab.id === activeTabId);
    if (!activeTab || isPlaceholderDetailTabTitle(activeTab.type, activeTab.title, appLocale)) {
      return;
    }
    recordRecentItem(activeTab);
  }, [activeTabId, tabs, appLocale]);
  useEffect(() => {
    window.refreshDraftStatus = refreshDraftStatus;
  }, [refreshDraftStatus]);
  useEffect(() => {
    const handleBeforeUnload = (event) => {
      if (!monitoringReportGuardActiveRef.current && !injectionNavLockedRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);
  useEffect(() => {
    const triggerRefresh = () => setRefreshTrigger((c) => c + 1);
    window.addEventListener("refreshProfileAccess", triggerRefresh);
    return () => {
      window.removeEventListener("refreshProfileAccess", triggerRefresh);
    };
  }, []);
  useEffect(() => {
    if (loading || !user) return;
    if (urlSyncRef.current) {
      urlSyncRef.current = false;
      return;
    }
    if (injectionNavLockedRef.current) {
      const parsed = parseAgentPath(location.pathname, location.search);
      const routeState = parsed ? routeToMainAppState(parsed) : null;
      const stayingOnInjection =
        routeState?.docType === "Admin" &&
        (routeState.adminTab == null || routeState.adminTab === "injection");
      if (!stayingOnInjection) {
        warnInjectionNavLocked();
        pushAgentUrl("Admin", null, {
          adminTab: "injection",
          replaceUrl: true,
        });
        return;
      }
    }
    applyRouteState(location.pathname, location.search);
  }, [
    location.pathname,
    location.search,
    loading,
    user,
    applyRouteState,
    warnInjectionNavLocked,
    pushAgentUrl,
  ]);
  // Permission-only check: do not re-run full applyRouteState when access refreshes.
  useEffect(() => {
    if (loading || !user) return;
    const accessLoaded = Object.keys(rawAccess || {}).length > 0;
    if (!accessLoaded) return;
    const parsed = parseAgentPath(location.pathname, location.search);
    if (!parsed) return;
    if (
      !isAgentPathAllowed(parsed.docType, {
        userRole,
        access,
        isCommunity,
        canAccessAdmin,
      })
    ) {
      navigate("/", {
        replace: true,
      });
    }
  }, [
    loading,
    user,
    rawAccess,
    access,
    userRole,
    isCommunity,
    canAccessAdmin,
    location.pathname,
    location.search,
    navigate,
  ]);
  const fetchProfile = () => {
    if (!user) return;
    fetch(`${API_BASE_URL}/users/me`, {
      credentials: "include",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.profile) return;
        setProfile(data.profile);
        const list =
          Array.isArray(data.profiles) && data.profiles.length
            ? data.profiles.map((p) => String(p || "").trim()).filter(Boolean)
            : data.profile
              ? [String(data.profile)]
              : [];
        setAssignedProfiles(list);
        setRefreshTrigger((c) => c + 1);
      })
      .catch((error) => {
        console.log("Error lors de la récupération du profil");
      });
  };
  useEffect(() => {
    if (user) {
      fetchProfile();
      window.refreshProfile = fetchProfile;
    } else {
      setProfile(null);
      setAssignedProfiles([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch the profile only when user changes; fetchProfile is not memoized
  }, [user]);
  useEffect(() => {
    window.updateTabTitle = (type, data, title) => {
      setTabs((prevTabs) => {
        const tabId = generateTabId(type, data);
        let targetTab = prevTabs.find((tab) => tab.id === tabId);
        if (!targetTab && type === "TenantDetail") {
          targetTab = findTenantDetailTab(prevTabs, data);
        }
        if (!targetTab) return prevTabs;
        const mergedData = {
          ...(targetTab.data || {}),
          ...(data || {}),
        };
        const newTitle = title || generateTabTitle(type, mergedData, appLocale);
        // Ne jamais écraser un vrai nom par un titre provisoire (Contact #… / Entreprise / …)
        if (
          isPlaceholderDetailTabTitle(type, newTitle, appLocale) &&
          !isPlaceholderDetailTabTitle(type, targetTab.title, appLocale)
        ) {
          return prevTabs;
        }
        const newTabs = prevTabs.map((tab) =>
          tab.id === targetTab.id
            ? {
                ...tab,
                title: newTitle,
                data: mergedData,
              }
            : tab,
        );
        persistTabs(newTabs);
        return newTabs;
      });
    };
    return () => {
      delete window.updateTabTitle;
    };
  }, [generateTabId, appLocale]);
  useEffect(() => {
    if (currentDocType !== "ContratDetail" || !contratDetailData) return;
    const newTitle = generateTabTitle("ContratDetail", contratDetailData, appLocale);
    if (isPlaceholderDetailTabTitle("ContratDetail", newTitle, appLocale)) return;
    const tabId = generateTabId("ContratDetail", contratDetailData);
    updateTabTitle(tabId, newTitle);
  }, [contratDetailData, appLocale, currentDocType, generateTabId]);
  useEffect(() => {
    if (currentDocType !== "ContactDetail" || !contactDetailData) return;
    const newTitle = generateTabTitle("ContactDetail", contactDetailData, appLocale);
    if (isPlaceholderDetailTabTitle("ContactDetail", newTitle, appLocale)) return;
    const tabId = generateTabId("ContactDetail", contactDetailData);
    updateTabTitle(tabId, newTitle);
  }, [contactDetailData, appLocale, currentDocType, generateTabId]);
  useEffect(() => {
    if (currentDocType !== "PrestataireDetail" || !prestataireDetailData) return;
    const newTitle = generateTabTitle("PrestataireDetail", prestataireDetailData, appLocale);
    if (isPlaceholderDetailTabTitle("PrestataireDetail", newTitle, appLocale)) return;
    const tabId = generateTabId("PrestataireDetail", prestataireDetailData);
    updateTabTitle(tabId, newTitle);
  }, [prestataireDetailData, appLocale, currentDocType, generateTabId]);
  const renderCurrentPage = () => {
    if (isCommunity && isProOnlyDocType(currentDocType)) {
      return (
        <ComingSoonPage
          title="Veritas Pro"
          description="This module is reserved for the Pro edition. See pricing to unlock all features."
          showProPricing
        />
      );
    }
    switch (currentDocType) {
      case "Home":
        return <HomePage onNavigate={handleDocSelect} isCommunity={isCommunity} />;
      case "Hardware":
        return (
          <EquipmentPage
            equipmentFilterParams={equipmentFilterParams}
            onNavigate={handleDocSelect}
            onFilterParamsConsumed={() => setEquipmentFilterParams(null)}
          />
        );
      case "Equipment":
        return (
          <EquipmentPage
            equipmentFilterParams={equipmentFilterParams}
            onNavigate={handleDocSelect}
            onFilterParamsConsumed={() => setEquipmentFilterParams(null)}
          />
        );
      case "EquipmentDetail": {
        const activeEquipmentTab = tabs.find(
          (tab) => tab.id === activeTabId && tab.type === "EquipmentDetail",
        );
        const equipmentForDetail = activeEquipmentTab?.data ?? equipmentDetailData;
        const equipmentDetailKey =
          activeEquipmentTab?.id || getEquipmentListKey(equipmentForDetail) || "equipment-detail";
        return (
          <EquipmentDetailPage
            key={equipmentDetailKey}
            equipment={equipmentForDetail}
            onNavigate={handleDocSelect}
            onBack={() => {
              setCurrentDocType("Equipment");
              setActiveTabId(null);
            }}
            onUpdate={async (updatedEquipment) => {
              if (!updatedEquipment) {
                const tabIdToClose =
                  activeEquipmentTab?.id || generateTabId("EquipmentDetail", equipmentForDetail);
                handleTabClose(tabIdToClose);
                setCurrentDocType("Equipment");
                setActiveTabId(null);
                return;
              }
              setEquipmentDetailData(updatedEquipment);
              const tabId = generateTabId("EquipmentDetail", updatedEquipment);
              const newTitle = generateTabTitle("EquipmentDetail", updatedEquipment, appLocale);
              updateTabTitle(tabId, newTitle);
              setTabs((prevTabs) => {
                const newTabs = prevTabs.map((tab) =>
                  tab.id === tabId
                    ? {
                        ...tab,
                        data: updatedEquipment,
                        title: newTitle,
                      }
                    : tab,
                );
                persistTabs(newTabs, { immediate: true });
                return newTabs;
              });
            }}
          />
        );
      }
      case "JobDetail": {
        const activeJobTab = tabs.find((tab) => tab.id === activeTabId && tab.type === "JobDetail");
        const jobForDetail = activeJobTab?.data ?? jobDetailData;
        const jobDetailKey = activeJobTab?.id || jobForDetail?.id || "job-detail";
        return (
          <JobDetailPage
            key={jobDetailKey}
            jobData={jobForDetail}
            onNavigate={handleDocSelect}
            onUpdate={(updatedJob) => {
              if (!updatedJob) return;
              setJobDetailData(updatedJob);
              const tabId = generateTabId("JobDetail", updatedJob);
              const newTitle = generateTabTitle("JobDetail", updatedJob, appLocale);
              updateTabTitle(tabId, newTitle);
              setTabs((prevTabs) => {
                const newTabs = prevTabs.map((tab) =>
                  tab.id === tabId
                    ? {
                        ...tab,
                        data: updatedJob,
                        title: newTitle,
                      }
                    : tab,
                );
                persistTabs(newTabs, { immediate: true });
                return newTabs;
              });
            }}
          />
        );
      }
      case "Cybersecurite":
        return (
          <CybersecuritePage
            onNavigate={handleDocSelect}
            cybersecuriteParams={cybersecuriteParams}
          />
        );
      case "Campaigns":
        return <CampaignsPage onNavigate={handleDocSelect} pageParams={campaignsParams} />;
      case "CampaignDetail":
        return (
          <CampaignDetailPage onNavigate={handleDocSelect} campaignData={campaignDetailData} />
        );
      case "Projects":
        return <ProjectsPage onNavigate={handleDocSelect} pageParams={projectsParams} />;
      case "ProjectDetail":
        return <ProjectDetailPage onNavigate={handleDocSelect} projectData={projectDetailData} />;
      case "AntivirusDetail":
        return (
          <AntivirusDetailPage onNavigate={handleDocSelect} antivirusData={antivirusDetailData} />
        );
      case "InstanceDetail": {
        const activeInstanceTab = tabs.find(
          (tab) => tab.id === activeTabId && tab.type === "InstanceDetail",
        );
        const instanceForDetail = activeInstanceTab?.data || instanceDetailData;
        const instanceDetailKey =
          generateTabId("InstanceDetail", instanceForDetail) || "instance-detail";
        return (
          <InstanceDetailPage
            key={instanceDetailKey}
            instanceData={instanceForDetail}
            onNavigate={handleDocSelect}
            onUpdate={(updatedInstance) => {
              setInstanceDetailData(updatedInstance);
              const tabId = generateTabId("InstanceDetail", updatedInstance);
              const newTitle = generateTabTitle("InstanceDetail", updatedInstance, appLocale);
              setTabs((prev) =>
                prev.map((tab) =>
                  tab.id === tabId || (tab.id === activeTabId && tab.type === "InstanceDetail")
                    ? {
                        ...tab,
                        data: updatedInstance,
                        title: newTitle,
                      }
                    : tab,
                ),
              );
            }}
          />
        );
      }
      case "AntispamDetail":
        return (
          <AntispamDetailPage onNavigate={handleDocSelect} antispamData={antispamDetailData} />
        );
      case "TenantDetail":
        return <TenantDetailPage onNavigate={handleDocSelect} tenantData={tenantDetailData} />;
      case "Service":
        return <ServicePage onNavigate={handleDocSelect} serviceParams={serviceParams} />;
      case "Planning":
        return <PlanningPage onNavigate={handleDocSelect} planningParams={planningParams} />;
      case "Dashboard":
        return <DashboardPage />;
      case "Ticket":
        return (
          <TicketPage
            onNavigate={handleDocSelect}
            pageParams={ticketPageParams}
            onPageParamsConsumed={() => setTicketPageParams(null)}
          />
        );
      case "TicketCreate":
        return (
          <TicketCreatePage
            key={
              ticketCreateData?.prefillSource === "supervision"
                ? `supervision-${ticketCreateData?.supportFormId || "form"}-${ticketCreateData?.equipmentId || ""}-${String(ticketCreateData?.title || "").slice(0, 48)}`
                : "ticket-create"
            }
            onNavigate={handleDocSelect}
            initialData={ticketCreateData}
          />
        );
      case "TicketSales":
        return (
          <TicketSalesPage
            onNavigate={handleDocSelect}
            pageParams={ticketSalesPageParams}
            onPageParamsConsumed={() => setTicketSalesPageParams(null)}
          />
        );
      case "TicketSalesCreate":
        return (
          <TicketSalesCreatePage onNavigate={handleDocSelect} initialData={ticketSalesCreateData} />
        );
      case "TicketSalesDetail":
        return (
          <TicketSalesDetailPage
            onNavigate={handleDocSelect}
            ticketData={{
              ...(ticketDetailData || {}),
              fromPage: ticketDetailData?.fromPage || "TicketSales",
              ticketFamily: ticketDetailData?.ticketFamily || "sales",
            }}
          />
        );
      case "TicketDetail":
        return (
          <TicketDetailPage
            onNavigate={handleDocSelect}
            ticketData={ticketDetailData}
            onTicketNavFamilyChange={setTicketDetailNavFamily}
          />
        );
      case "Contrat":
        return (
          <EnterprisesPage
            onNavigate={handleDocSelect}
            pageParams={contratPageParams}
            onPageParamsConsumed={() => setContratPageParams(null)}
          />
        );
      case "ContratDetail":
        return <EnterpriseDetailPage onNavigate={handleDocSelect} clientData={contratDetailData} />;
      case "ComputerFleetStats":
        return (
          <ComputerFleetStatsPage onNavigate={handleDocSelect} statsData={computerFleetStatsData} />
        );
      case "Contact":
        return (
          <ContactPage
            onNavigate={handleDocSelect}
            pageParams={contactPageParams}
            onPageParamsConsumed={() => setContactPageParams(null)}
          />
        );
      case "ContactDetail":
        return <ContactDetailPage onNavigate={handleDocSelect} contactData={contactDetailData} />;
      case "Prestataire":
        return (
          <PrestatairePage
            onNavigate={handleDocSelect}
            pageParams={prestatairePageParams}
            onPageParamsConsumed={() => setPrestatairePageParams(null)}
          />
        );
      case "PrestataireDetail":
        return (
          <PrestataireDetailPage
            onNavigate={handleDocSelect}
            prestataireData={prestataireDetailData}
          />
        );
      case "Report":
        return (
          <RapportPage
            onNavigate={handleDocSelect}
            hasTabsBar={tabs.length > 0}
            onMonitoringReportGuardChange={handleMonitoringReportGuardChange}
            pageParams={reportPageParams}
            onPageParamsConsumed={() => setReportPageParams(null)}
          />
        );
      case "DocumentsHub":
        return <DocumentsHubPage />;
      case "KnowledgeBase":
      case "KnowledgeBaseArticle":
        return <KnowledgeBasePage onNavigate={handleDocSelect} />;
      case "EquipmentInventory":
        return <EquipmentInventoryPage onNavigate={handleDocSelect} />;
      case "MonitoringDetail": {
        const activeMonitoringTab = tabs.find(
          (tab) => tab.id === activeTabId && tab.type === "MonitoringDetail",
        );
        const monitoringTabData = activeMonitoringTab?.data || null;
        const initialStep = monitoringTabData?.step ?? 0;
        const initialScrollY =
          typeof monitoringTabData?.scrollY === "number" ? monitoringTabData.scrollY : 0;
        const initialConfig = monitoringTabData?.client
          ? {
              client: monitoringTabData.client,
              documentName: monitoringTabData.documentName,
            }
          : null;
        const initialData = monitoringTabData?.data || {};
        return (
          <EphemeralMonitoringProvider
            initialConfig={initialConfig}
            initialData={initialData}
            refreshDraftStatus={refreshDraftStatus}
          >
            <MonitoringRenderContent
              onNavigate={handleDocSelect}
              isFullscreen={false}
              initialGatePassed={monitoringTabData?.gatePassed || false}
              initialGoToSummary={monitoringTabData?.goToSummary || false}
              initialScrollY={initialScrollY}
              initialStep={initialStep}
              onMonitoringReportGuardChange={handleMonitoringReportGuardChange}
              onStateChange={(state) => {
                const tabId = activeTabIdRef.current;
                setTabs((prevTabs) => {
                  const idx = prevTabs.findIndex(
                    (tab) => tab.id === tabId && tab.type === "MonitoringDetail",
                  );
                  if (idx < 0) return prevTabs;
                  const prev = prevTabs[idx];
                  const nextData = {
                    ...prev.data,
                    ...state,
                  };
                  if (
                    prev.data?.step === nextData.step &&
                    prev.data?.scrollY === nextData.scrollY &&
                    prev.data?.gatePassed === nextData.gatePassed &&
                    prev.data?.documentName === nextData.documentName &&
                    prev.data?.client === nextData.client &&
                    prev.data?.data === nextData.data
                  ) {
                    return prevTabs;
                  }
                  const newTabs = prevTabs.slice();
                  newTabs[idx] = {
                    ...prev,
                    data: nextData,
                  };
                  // Debounced: Monitoring payloads are huge; sync stringify freezes UI.
                  persistTabs(newTabs);
                  return newTabs;
                });
              }}
            />
          </EphemeralMonitoringProvider>
        );
      }
      case "Admin":
        return (
          <AdminPanel
            isCommunity={isCommunity}
            routeTab={adminTab}
            onInjectionRunningChange={handleInjectionRunningChange}
            onOpenPage={handleDocSelect}
            onRouteTabChange={(tab) => {
              setAdminTab(tab);
              pushAgentUrl("Admin", null, {
                adminTab: tab,
                replaceUrl: true,
              });
            }}
          />
        );
      case "ReportBug":
        return <ReportBugForm />;
      case "User":
        return <UserProfile user={user} onNavigate={handleDocSelect} />;
      case "Update":
        return <UpdatePage onOpenPage={handleDocSelect} />;
      case "PatchNotes":
        return <PatchNotesPage />;
      case "UiKit":
        if (import.meta.env.MODE === "production") return null;
        return <UiKitPage />;
      case "TabLauncher":
        return (
          <TabLauncherPage
            onNavigate={handleDocSelect}
            access={access}
            isCommunity={isCommunity}
            userRole={userRole}
            openTabs={tabs}
          />
        );
      default:
        return null;
    }
  };
  const showTabsBar = tabs.length > 0 || currentDocType === "TabLauncher";

  const sidebarCurrent = useMemo(() => {
    // Detail pages highlight their parent menu entry.
    const SIDEBAR_PARENT = {
      KnowledgeBaseArticle: "KnowledgeBase",
      KnowledgeBaseEditor: "KnowledgeBase",
      EquipmentDetail: "Hardware",
      JobDetail: "Hardware",
      ComputerFleetStats: "Hardware",
      MonitoringDetail: "Report",
      Rapport: "Report",
      Mon: "Report",
    };
    if (SIDEBAR_PARENT[currentDocType]) return SIDEBAR_PARENT[currentDocType];
    if (currentDocType === "TicketSalesDetail") return "TicketSales";
    if (currentDocType !== "TicketDetail") return currentDocType;
    const family =
      ticketDetailNavFamily ||
      ticketDetailData?.ticketFamily ||
      (ticketDetailData?.fromPage === "TicketSales" ? "sales" : null);
    if (family === "sales" || family === "TicketSales") return "TicketSales";
    return "Ticket";
  }, [
    currentDocType,
    ticketDetailNavFamily,
    ticketDetailData?.ticketFamily,
    ticketDetailData?.fromPage,
  ]);
  return (
    <div className={theme === "dark" ? "dark" : "light"}>
      <AnimatePresence>
        {showOnboardingWizard && !loading && user && (
          <OnboardingWizard
            key="onboarding-wizard"
            step={onboardingStep}
            onStepChange={setOnboardingStep}
            onNavigate={handleDocSelect}
            onComplete={completeOnboarding}
            onPause={pauseOnboarding}
          />
        )}
      </AnimatePresence>

      {showOnboardingResumeFab && !loading && user && (
        <OnboardingResumeFab onClick={resumeOnboarding} />
      )}

      <ProfilePreviewBanner onReturnToPermissions={handleReturnToPermissions} />
      <AgentImpersonationBanner />

      <Sidebar
        current={sidebarCurrent}
        onSelect={handleDocSelect}
        onNavigate={handleDocSelect}
        onLogout={handleLogoutGuarded}
        user={user}
        userRole={userRole}
        profile={effectiveProfile}
        assignedProfiles={assignedProfiles}
        drafts={drafts}
        access={access}
        onCollapseChange={setSidebarCollapsed}
        sidebarGuideAutoStart={sidebarGuideAutoStart}
        layout={sidebarLayout}
      />

      <TabsBar
        tabs={tabs}
        activeTabId={activeTabId}
        onTabClick={handleTabClick}
        onTabClose={handleTabClose}
        onTabReorder={handleTabReorder}
        onSortTabs={tabs.length > 1 ? handleTabSort : undefined}
        onNewTab={showTabsBar ? handleOpenTabLauncher : undefined}
        launcherActive={currentDocType === "TabLauncher"}
        sidebarCollapsed={sidebarCollapsed}
        sidebarLayout={sidebarLayout}
      />

      <ConfirmModal
        open={reportLeaveModalOpen}
        title={reportLeaveCopy.unsavedTitle}
        message={reportLeaveCopy.unsavedMessage}
        confirmLabel={reportLeaveCopy.leaveConfirm}
        cancelLabel={reportLeaveCopy.leaveCancel}
        icon="mdi:content-save-alert-outline"
        onClose={handleReportLeaveCancel}
        onConfirm={handleReportLeaveConfirm}
      />

      <div
        className={`contentWrapper ${showTabsBar ? "withTabs" : ""} ${sidebarCollapsed && sidebarLayout !== "horizontal" ? "sidebarCollapsed" : ""} ${sidebarLayout === "horizontal" ? "sidebarTop" : ""}`}
      >
        {currentDocType !== "Synth" && (
          <Suspense fallback={<PageSkeleton />}>{renderCurrentPage()}</Suspense>
        )}
      </div>
    </div>
  );
}
