import { lazy, Suspense, useEffect, useRef, useState } from "react";
import AppBootSkeleton from "./components/Misc/Skeleton/AppBootSkeleton";
import PageSkeleton from "./components/Misc/Skeleton/PageSkeleton";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import "./App.css";
import "./styles/common/toastifyOverrides.css";
import { AuthProvider } from "./contexts/AuthContext";
import { PermissionsProvider } from "./contexts/PermissionsContext";
import { ThemeProvider } from "./components/ThemeProvider";
import { getMaintenanceStatus } from "./api/platform/maintenance";
import AuthPage from "./components/Authentication/AuthPage";
import ProtectedRoute from "./components/ProtectedRoute";
import PortalProRoute from "./components/ClientPortal/PortalProRoute";
import SetupGate from "./components/Setup/SetupGate";
import { AppGeneralSettingsProvider } from "./hooks/useAppGeneralSettings";
import { useCommonCopy } from "./hooks/useCommonCopy";
import { getToastPosition, subscribeToastPosition } from "./utils/toastPosition";

const MainApp = lazy(() => import("./components/MainApp"));
const ResetPassword = lazy(() => import("./components/Authentication/ResetPassword"));
const PortalSignupPage = lazy(() => import("./components/Authentication/PortalSignupPage"));
const ClientDashboard = lazy(() => import("./components/ClientPortal/ClientDashboard"));
const ClientPortalLayout = lazy(() => import("./components/ClientPortal/ClientPortalLayout"));
const ClientTicketListPage = lazy(() => import("./components/ClientPortal/ClientTicketListPage"));
const ClientTicketDetailPage = lazy(
  () => import("./components/ClientPortal/ClientTicketDetailPage"),
);
const ClientProfilePage = lazy(() => import("./components/ClientPortal/ClientProfilePage"));
const ClientTicketCreatePage = lazy(
  () => import("./components/ClientPortal/ClientTicketCreatePage"),
);
const ClientVaultPage = lazy(() => import("./components/ClientPortal/ClientVaultPage"));
const ClientKnowledgeBasePage = lazy(
  () => import("./components/ClientPortal/ClientKnowledgeBasePage"),
);
const ClientKnowledgeArticlePage = lazy(
  () => import("./components/ClientPortal/ClientKnowledgeArticlePage"),
);
const PublicKnowledgeArticlePage = lazy(
  () => import("./components/KnowledgeBase/PublicKnowledgeArticlePage"),
);
const PublicSupportFormPage = lazy(() => import("./components/TicketPage/PublicSupportFormPage"));
const ClientDevicesPage = lazy(() => import("./components/ClientPortal/ClientDevicesPage"));
const ClientSupervisionPage = lazy(() => import("./components/ClientPortal/ClientSupervisionPage"));
const ClientServicesPage = lazy(() => import("./components/ClientPortal/ClientServicesPage"));
const ClientCybersecurityPage = lazy(
  () => import("./components/ClientPortal/ClientCybersecurityPage"),
);
const ClientContractPage = lazy(() => import("./components/ClientPortal/ClientContractPage"));
const ClientProjectsPage = lazy(() => import("./components/ClientPortal/ClientProjectsPage"));
const ClientProjectDetailPage = lazy(
  () => import("./components/ClientPortal/ClientProjectDetailPage"),
);
const SetupPage = lazy(() => import("./components/Setup/SetupPage"));

function normalizeTickerGap(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return 3;
  return Math.min(100, Math.max(1, parsed));
}

function GlobalMaintenanceTicker({ maintenanceStatus, isTickerHoverZone }) {
  const copy = useCommonCopy();
  const bannerRef = useRef(null);
  const maintenanceMessage = maintenanceStatus?.message?.trim() || copy.maintenanceDefault;
  const tickerDuration = Number.isFinite(Number(maintenanceStatus?.tickerSpeed))
    ? Math.max(5, Math.min(60, Number(maintenanceStatus.tickerSpeed)))
    : 22;
  const tickerDirection = maintenanceStatus?.tickerDirection === "right" ? "right" : "left";
  const tickerColor = /^#([0-9a-fA-F]{6})$/.test(maintenanceStatus?.tickerColor || "")
    ? maintenanceStatus.tickerColor
    : "#d97706";
  const tickerGap = normalizeTickerGap(maintenanceStatus?.tickerGap);
  const tickerText = `${copy.maintenancePrefix} - ${maintenanceMessage}`;

  useEffect(() => {
    const el = bannerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const syncWidth = () => {
      el.style.setProperty("--ticker-width", `${Math.max(1, el.clientWidth)}px`);
    };
    syncWidth();
    const observer = new ResizeObserver(syncWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={bannerRef}
      className={`globalMaintenanceTicker ${isTickerHoverZone ? "hoverTransparent" : ""}`}
      role="status"
      aria-live="polite"
      style={{
        "--maintenance-ticker-color": tickerColor,
        "--maintenance-ticker-gap": `${tickerGap}rem`,
        "--maintenance-ticker-duration": `${tickerDuration}s`,
      }}
    >
      <div
        className={`globalMaintenanceTickerTrack ${tickerDirection === "right" ? "reverseDirection" : ""} ${isTickerHoverZone ? "paused" : ""}`}
      >
        <div className="globalMaintenanceTickerSegment">{tickerText}</div>
        <div className="globalMaintenanceTickerSegment" aria-hidden="true">
          {tickerText}
        </div>
      </div>
    </div>
  );
}

/** Pages de l'agent : silhouette de l'appli. Connexion, portail client, pages publiques : panneaux. */
const NON_AGENT_PREFIXES = [
  "/login",
  "/portail",
  "/reset-password",
  "/setup",
  "/client",
  "/kb/",
  "/public/",
];
function RouteLoadingFallback() {
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  const isAgentPage = !NON_AGENT_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(prefix),
  );
  return isAgentPage ? <AppBootSkeleton /> : <PageSkeleton variant="panels" />;
}

export default function App() {
  const [maintenanceStatus, setMaintenanceStatus] = useState({
    enabled: false,
    message: "",
    tickerSpeed: 22,
    tickerDirection: "left",
    tickerColor: "#d97706",
    tickerGap: 3,
  });
  const [isTickerHoverZone, setIsTickerHoverZone] = useState(false);
  const [toastPosition, setToastPosition] = useState(getToastPosition);
  useEffect(() => {
    let mounted = true;
    const loadStatus = async () => {
      try {
        const status = await getMaintenanceStatus();
        if (!mounted) return;
        setMaintenanceStatus({
          enabled: Boolean(status?.enabled || status?.maintenanceMode),
          message: status?.message || "",
          tickerSpeed: Number.isFinite(Number(status?.tickerSpeed))
            ? Number(status.tickerSpeed)
            : 22,
          tickerDirection: status?.tickerDirection === "right" ? "right" : "left",
          tickerColor: /^#([0-9a-fA-F]{6})$/.test(status?.tickerColor || "")
            ? status.tickerColor
            : "#d97706",
          tickerGap: normalizeTickerGap(status?.tickerGap),
        });
      } catch {
        if (!mounted) return;
        setMaintenanceStatus((prev) => ({
          ...prev,
          enabled: false,
        }));
      }
    };
    loadStatus();
    const intervalId = setInterval(loadStatus, 15000);
    const handleMaintenanceStatusUpdated = (event) => {
      const payload = event?.detail || {};
      setMaintenanceStatus({
        enabled: Boolean(payload?.enabled),
        message: payload?.message || "",
        tickerSpeed: Number.isFinite(Number(payload?.tickerSpeed))
          ? Number(payload.tickerSpeed)
          : 22,
        tickerDirection: payload?.tickerDirection === "right" ? "right" : "left",
        tickerColor: /^#([0-9a-fA-F]{6})$/.test(payload?.tickerColor || "")
          ? payload.tickerColor
          : "#d97706",
        tickerGap: normalizeTickerGap(payload?.tickerGap),
      });
    };
    window.addEventListener("maintenanceStatusUpdated", handleMaintenanceStatusUpdated);
    return () => {
      mounted = false;
      clearInterval(intervalId);
      window.removeEventListener("maintenanceStatusUpdated", handleMaintenanceStatusUpdated);
    };
  }, []);
  useEffect(() => {
    const handleMouseMove = (event) => {
      setIsTickerHoverZone(event.clientY <= 34);
    };
    window.addEventListener("mousemove", handleMouseMove);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, []);
  useEffect(() => subscribeToastPosition(setToastPosition), []);
  return (
    <ThemeProvider>
      <AppGeneralSettingsProvider>
        <AuthProvider>
          <PermissionsProvider>
            {maintenanceStatus?.enabled && (
              <GlobalMaintenanceTicker
                maintenanceStatus={maintenanceStatus}
                isTickerHoverZone={isTickerHoverZone}
              />
            )}
            <Router>
              <SetupGate>
                <Suspense fallback={<RouteLoadingFallback />}>
                  <Routes>
                    <Route path="/setup" element={<SetupPage />} />
                    <Route path="/kb/:token" element={<PublicKnowledgeArticlePage />} />
                    <Route path="/public/support/:slug" element={<PublicSupportFormPage />} />
                    <Route
                      path="/client"
                      element={
                        <ProtectedRoute requiredRole="client">
                          <ClientPortalLayout />
                        </ProtectedRoute>
                      }
                    >
                      <Route index element={<ClientDashboard />} />
                      <Route path="tickets" element={<ClientTicketListPage />} />
                      <Route path="tickets/new" element={<ClientTicketCreatePage />} />
                      <Route path="tickets/:ticketId" element={<ClientTicketDetailPage />} />
                      <Route path="supervision" element={<ClientSupervisionPage />} />
                      <Route path="devices" element={<ClientDevicesPage />} />
                      <Route path="services" element={<ClientServicesPage />} />
                      <Route path="cybersecurity" element={<ClientCybersecurityPage />} />
                      <Route path="contract" element={<ClientContractPage />} />
                      <Route
                        path="projects"
                        element={
                          <PortalProRoute>
                            <ClientProjectsPage />
                          </PortalProRoute>
                        }
                      />
                      <Route
                        path="projects/:projectId"
                        element={
                          <PortalProRoute>
                            <ClientProjectDetailPage />
                          </PortalProRoute>
                        }
                      />
                      <Route path="knowledge-base" element={<ClientKnowledgeBasePage />} />
                      <Route
                        path="knowledge-base/:articleId"
                        element={<ClientKnowledgeArticlePage />}
                      />
                      <Route
                        path="documents"
                        element={
                          <PortalProRoute>
                            <ClientVaultPage />
                          </PortalProRoute>
                        }
                      />
                      <Route path="profile" element={<ClientProfilePage />} />
                    </Route>
                    <Route
                      path="/*"
                      element={
                        <ProtectedRoute>
                          <MainApp />
                        </ProtectedRoute>
                      }
                    />
                    <Route path="/login" element={<AuthPage />} />
                    <Route path="/portail" element={<AuthPage />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/portail/activation" element={<ResetPassword mode="activate" />} />
                    <Route path="/portail/inscription" element={<PortalSignupPage />} />
                  </Routes>
                </Suspense>
              </SetupGate>
            </Router>
            <ToastContainer
              position={toastPosition}
              autoClose={4000}
              hideProgressBar={false}
              newestOnTop
              closeOnClick
              rtl={false}
              pauseOnFocusLoss
              draggable
              pauseOnHover
              style={{
                zIndex: "var(--toast-z-index, 15000000)",
              }}
            />
          </PermissionsProvider>
        </AuthProvider>
      </AppGeneralSettingsProvider>
    </ThemeProvider>
  );
}
