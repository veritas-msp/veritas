import { createPortal } from "react-dom";
import { useSupervisionAlertRules } from "../../hooks/useSupervisionAlertRules";
import MspEmptyState from "../Misc/MspEmptyState/MspEmptyState";
import PageGuideTour from "../PageGuide/PageGuideTour";
import SupervisionCenterPageSkeleton from "./SupervisionCenterPageSkeleton";
import { getSupervisionCenterGuideSteps } from "../PageGuide/supervisionCenterGuideSteps";
import { useRegisterPageGuide } from "../../hooks/useRegisterPageGuide";
import { useAuthContext } from "../../contexts/AuthContext";
import { usePermissions } from "../../contexts/PermissionsContext";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getLocaleTag } from "../../i18n/locales";
import { isAdminOrSuperAdminProfile } from "../../utils/profileProtection";
import { getSupervisionCenterCopy } from "./supervisionCenterPageI18n";
import {
  buildQueueItemsFromSupervisionAlerts,
  filterSupervisionQueue,
  expandMergeBranches,
  matchesSupervisionAlertSearch,
  countQueueBySeverity,
  createSupervisionSupportTicket,
} from "./supervisionQueueUtils";
import { interpolate } from "../../i18n/translate";
import SupervisionOpsQueue from "./SupervisionOpsQueue";
import SupervisionMaintenanceSidebar from "./SupervisionMaintenanceSidebar";
import SupervisionAlertHistory from "./SupervisionAlertHistory";
import SupervisionAlertDiagnosticModal from "./SupervisionAlertDiagnosticModal";
import SupervisionIgnoreModal from "./SupervisionIgnoreModal";
import SupervisionPauseModal from "./SupervisionPauseModal";
import { syncEquipmentCheckMKMonitoring } from "../../api/equipment";
import {
  updateClientAlertPolicy,
  updateEquipmentAlertSuspension,
} from "../../api/equipmentMonitoringAlerts";
import {
  ackSupervisionAlert,
  unackSupervisionAlert,
  createSupervisionExclusion,
  deleteSupervisionExclusion,
  dismissSupervisionAlert,
  fetchSupervisionAlertsActive,
  fetchSupervisionAlertsHistory,
  fetchSupervisionExclusions,
  fetchMutedClients,
  mergeSupervisionAlerts,
  reopenSupervisionAlert,
  resolveSupervisionAlert,
  subscribeSupervisionAlertStream,
  unmergeSupervisionAlert,
} from "../../api/supervisionAlerts";
import { toast } from "react-toastify";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";
import { useCheckMKIntegrationEnabled } from "../../hooks/useCheckMKIntegrationEnabled";
import { Icon } from "@iconify/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SmartTooltip from "../SmartTooltip";
import { uiKitLayoutsStyles as kit } from "../UiKit";
import cyberStyles from "../CybersecuritePage/CybersecuritePage.module.css";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import dashStyles from "../CybersecuritePage/AntivirusMspDashboard.module.css";
import styles from "./SupervisionCenterPage.module.css";
import SupervisionFleetSyncModal, { getFleetSyncProgress } from "./SupervisionFleetSyncModal";
import { consumeSupervisionFocus } from "../EnterprisesPage/supervisionFocus";
import {
  cancelCheckmkFleetSync,
  fetchActiveCheckmkSyncRun,
  fetchCheckmkSyncStatus,
} from "../../api/checkmkSyncLogs";
import SupervisionAlertDetailPanel from "./SupervisionAlertDetailPanel";
import { getSupervisionN2Copy } from "./supervisionN2I18n";
import {
  countViews,
  detectNewArrivals,
  filterByView,
  formatAge,
  syncFreshness,
} from "./supervisionViews";
import SupervisionNewAlertPopup from "./SupervisionNewAlertPopup";
import { useSupervisionAlertSound } from "./useSupervisionAlertSound";

/** Préfixe des alertes de démonstration : jamais envoyées au serveur. */
const TEST_ALERT_PREFIX = "test:demo:";
const TEST_ALERT_MS = 20000;
const LINE_BREAK = String.fromCharCode(10);

/**
 * Rechargement complet (Ctrl + Maj + R) pour l'écran TV, sans clavier : vide le cache de
 * l'application (service worker + caches) puis recharge depuis le serveur.
 */
async function hardReloadPage() {
  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.update()));
    }
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    /* rien à vider : on recharge quand même */
  }
  window.location.reload();
}

/** File rafraîchie toutes les 30 s en plus du flux temps réel (écran TV sans interaction). */
const QUEUE_REFRESH_MS = 30000;

export default function MonitoringCenterPage({
  loading: parentLoading = false,
  error: parentError = null,
  statsItems = [],
  resolveMonitorStatus,
  onEquipmentOpen,
  onNavigate,
  checkmkIntegrationEnabled: checkmkProp,
  isMkMapped = () => false,
}) {
  const [activeTab, setActiveTab] = useState("operations");
  const [activeAlerts, setActiveAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [alertsError, setAlertsError] = useState(null);
  const [opsSeverityFilter, setOpsSeverityFilter] = useState("all");
  const [opsSearchQuery, setOpsSearchQuery] = useState(
    () => consumeSupervisionFocus()?.query || "",
  );
  const [triageView, setTriageView] = useState("todo");
  const [selectedItemId, setSelectedItemId] = useState(null);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [undoHolds, setUndoHolds] = useState([]);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  // Le volet reste monté le temps de son animation de fermeture.
  const [historyDrawerRendered, setHistoryDrawerRendered] = useState(false);
  useEffect(() => {
    if (historyDrawerOpen) {
      setHistoryDrawerRendered(true);
      return undefined;
    }
    const timer = setTimeout(() => setHistoryDrawerRendered(false), 260);
    return () => clearTimeout(timer);
  }, [historyDrawerOpen]);
  const [historyDrawerSearch, setHistoryDrawerSearch] = useState("");
  const [historyDrawerStatus, setHistoryDrawerStatus] = useState("all");
  const [historyDrawerTrash, setHistoryDrawerTrash] = useState(false);
  const [historyDrawerAlerts, setHistoryDrawerAlerts] = useState([]);
  const [historyDrawerLoading, setHistoryDrawerLoading] = useState(false);
  const [exclusions, setExclusions] = useState([]);
  const [mutedClients, setMutedClients] = useState([]);
  const [resyncBusyId, setResyncBusyId] = useState(null);
  const [diagnoseAlertId, setDiagnoseAlertId] = useState(null);
  const [ignoreItem, setIgnoreItem] = useState(null);
  const [maintenanceItem, setMaintenanceItem] = useState(null);
  const [triageModalBusy, setTriageModalBusy] = useState(false);
  const [alertActionBusyId, setAlertActionBusyId] = useState(null);
  const [mergeBusy, setMergeBusy] = useState(false);
  const [historyAlerts, setHistoryAlerts] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState("all");
  const [historyTrashMode, setHistoryTrashMode] = useState(false);
  const [pageGuideOpen, setPageGuideOpen] = useState(false);
  const [fleetSyncActive, setFleetSyncActive] = useState(false);
  const [fleetSyncExpanded, setFleetSyncExpanded] = useState(false);
  const [fleetSyncStartKey, setFleetSyncStartKey] = useState(0);
  const [fleetSyncProgress, setFleetSyncProgress] = useState(null);
  const [fleetSyncCancelling, setFleetSyncCancelling] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const [arrivals, setArrivals] = useState([]);
  // Alertes de démonstration (« Lancer une alerte test ») : locales, jamais envoyées au serveur.
  const [testAlerts, setTestAlerts] = useState([]);
  const {
    enabled: soundEnabled,
    blocked: soundBlocked,
    play: playAlertSound,
    toggle: toggleAlertSound,
    preview: previewAlertSound,
    animation: alertAnimation,
  } = useSupervisionAlertSound();
  // Le flux temps réel ne se réabonne pas quand on coupe ou remet le son.
  const playSoundRef = useRef(playAlertSound);
  playSoundRef.current = playAlertSound;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const knownQueueIdsRef = useRef(null);
  const queueLoadedRef = useRef(false);
  const historyLoadedRef = useRef(false);
  const fleetSyncRefreshAtRef = useRef(0);
  const undoTimersRef = useRef(new Map());
  const undoHoldsRef = useRef([]);
  const visibleQueueRef = useRef([]);
  const openPageGuide = useCallback(() => setPageGuideOpen(true), []);
  useRegisterPageGuide(openPageGuide);
  const { user } = useAuthContext();
  const { isAdmin, realIsAdmin, can } = usePermissions();
  const canManageAlertRules =
    Boolean(realIsAdmin) ||
    Boolean(isAdmin) ||
    isAdminOrSuperAdminProfile(user?.profile) ||
    can("supervision.manage") ||
    can("admin_panel.supervision_alerts");
  const locale = useAppLocale();
  const localeTag = getLocaleTag(locale);
  const pageCopy = useMemo(() => getSupervisionCenterCopy(locale), [locale]);
  const n2 = useMemo(() => getSupervisionN2Copy(locale), [locale]);
  const guideSteps = useMemo(
    () =>
      getSupervisionCenterGuideSteps(
        {
          showOperations: () => setActiveTab("operations"),
          showHistory: () => setActiveTab("history"),
        },
        locale,
      ),
    [locale],
  );
  const { rules: alertRules } = useSupervisionAlertRules();
  const { enabled: checkmkFromHook } = useCheckMKIntegrationEnabled();
  const checkmkIntegrationEnabled = checkmkProp ?? checkmkFromHook;
  const loading = alertsLoading || parentLoading;
  const error = alertsError || parentError;
  const enrichedQueue = useMemo(
    () =>
      buildQueueItemsFromSupervisionAlerts([...testAlerts, ...activeAlerts], {
        noName: pageCopy.priority?.noName || "-",
      }).map((item) =>
        String(item.queueItemId).startsWith(TEST_ALERT_PREFIX) ? { ...item, isTest: true } : item,
      ),
    [activeAlerts, testAlerts, pageCopy.priority?.noName],
  );
  const visibleQueue = useMemo(() => enrichedQueue.filter((item) => !item.muted), [enrichedQueue]);
  const currentUserId = user?.id ?? null;
  const viewCounts = useMemo(
    () => countViews(visibleQueue, currentUserId),
    [visibleQueue, currentUserId],
  );
  const filteredQueue = useMemo(() => {
    const matched = filterSupervisionQueue(visibleQueue, {
      severity: opsSeverityFilter,
      query: "",
      workflowStatus: "active",
    });
    const inView = filterByView(matched, visibleQueue, triageView, currentUserId);
    const expanded = expandMergeBranches(inView, visibleQueue, "all", {
      includeFamilyFromChild: opsSeverityFilter !== "all",
    });
    const query = String(opsSearchQuery || "").trim();
    if (!query) return expanded;
    const byAlertId = new Map(
      visibleQueue.filter((item) => item?.alertId).map((item) => [String(item.alertId), item]),
    );
    const rootKeyOf = (item) => {
      if (item?.isMergeChild && item.parentAlertId && byAlertId.has(String(item.parentAlertId))) {
        return String(item.parentAlertId);
      }
      return String(item?.alertId || item?.id || "");
    };
    const matchingRoots = new Set(
      expanded.filter((item) => matchesSupervisionAlertSearch(item, query)).map(rootKeyOf),
    );
    return expanded.filter((item) => matchingRoots.has(rootKeyOf(item)));
  }, [visibleQueue, opsSeverityFilter, opsSearchQuery, triageView, currentUserId]);
  const severityCounts = useMemo(() => countQueueBySeverity(visibleQueue), [visibleQueue]);
  visibleQueueRef.current = visibleQueue;
  undoHoldsRef.current = undoHolds;
  // Après le premier chargement, tout rechargement est silencieux : pas de squelette,
  // pas d'écran d'erreur, la file reste à l'écran (écran TV, aucune interaction).
  const lastAlertsJsonRef = useRef("");
  const loadActiveAlerts = useCallback(async (signal) => {
    const silent = queueLoadedRef.current;
    if (!silent) {
      setAlertsLoading(true);
      setAlertsError(null);
    }
    try {
      const alerts = await fetchSupervisionAlertsActive({ signal });
      if (signal?.aborted) return;
      const next = Array.isArray(alerts) ? alerts : [];
      const json = JSON.stringify(next);
      queueLoadedRef.current = true;
      setAlertsError(null);
      // Rien n'a changé : pas de nouveau rendu.
      if (json === lastAlertsJsonRef.current) return;
      lastAlertsJsonRef.current = json;
      setActiveAlerts(next);
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.error("Error loading supervision alerts:", err);
      if (!silent) {
        setActiveAlerts([]);
        setAlertsError(err?.message || "Error loading alerts");
      }
    } finally {
      if (!signal?.aborted && !silent) setAlertsLoading(false);
    }
  }, []);
  const loadExclusions = useCallback(async (signal) => {
    fetchMutedClients({ signal })
      .then((rows) => {
        if (!signal?.aborted) setMutedClients(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {});
    try {
      const rows = await fetchSupervisionExclusions({ signal });
      if (signal?.aborted) return;
      setExclusions(Array.isArray(rows) ? rows : []);
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.error("Error loading supervision exclusions:", err);
      if (!signal?.aborted) setExclusions([]);
    }
  }, []);

  useEffect(() => {
    const controller = createTrackedAbortController();
    loadActiveAlerts(controller.signal);
    loadExclusions(controller.signal);
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (controller.signal.aborted) return;
      loadActiveAlerts(controller.signal);
      loadExclusions(controller.signal);
    }, QUEUE_REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [loadActiveAlerts, loadExclusions]);

  // Horloge de l'en-tête : « Synchro il y a X min » reste juste sans interaction.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  // « Nouvelle alerte ! » : toute alerte ouverte qui apparaît dans la file, que ce soit
  // par le flux temps réel ou par le rafraîchissement périodique.
  useEffect(() => {
    if (!queueLoadedRef.current) return;
    const { known, arrived } = detectNewArrivals(knownQueueIdsRef.current, visibleQueue);
    knownQueueIdsRef.current = known;
    if (!arrived.length) return;
    const at = Date.now();
    setArrivals((prev) => [
      ...arrived.map((item) => ({ key: `${item.id}:${at}`, item, at })),
      ...prev,
    ]);
    // Le son accompagne la popup (réglé par usage dans l'administration) ; une rafale ne le
    // joue qu'une fois, avec le son « critique » s'il y en a une dans le lot.
    playAlertSound(
      arrived.some((item) => item.severity === "critical")
        ? "supervision_new_critical"
        : "supervision_new_warning",
    );
  }, [visibleQueue, playAlertSound]);
  /**
   * « Lancer une alerte test » : une fausse alerte critique arrive dans la file comme une
   * vraie (popup, son, ligne animée), puis repart seule. Rien n'est écrit en base.
   */
  const launchTestAlert = useCallback(() => {
    const at = Date.now();
    const id = `${TEST_ALERT_PREFIX}${at}`;
    const copy = n2.testAlert || {};
    setTestAlerts((prev) => [
      {
        id,
        queueItemId: id,
        domain: "devices",
        severity: "critical",
        status: "open",
        title: copy.title || "Critical - Filesystem C:/",
        subtitle: copy.device || "SRV-DEMO",
        createdAt: new Date(at).toISOString(),
        meta: {
          equipmentName: copy.device || "SRV-DEMO",
          serviceName: copy.service || "Filesystem C:/",
          clientName: copy.client || "Alerte de test",
          pluginOutput: copy.output || "CRIT - 97.4% used (195 of 200 GiB)",
          checkmkAlertAt: new Date(at).toISOString(),
        },
      },
      ...prev,
    ]);
    setTimeout(() => setTestAlerts((prev) => prev.filter((a) => a.id !== id)), TEST_ALERT_MS);
  }, [n2.testAlert]);

  // La carte joue son animation de sortie avant d'être retirée.
  const dismissArrival = useCallback((key) => {
    setArrivals((prev) =>
      prev.map((entry) => (entry.key === key ? { ...entry, leaving: true } : entry)),
    );
    setTimeout(() => setArrivals((prev) => prev.filter((entry) => entry.key !== key)), 380);
  }, []);

  const refreshLiveQueue = useCallback(async () => {
    const controller = createTrackedAbortController();
    try {
      await Promise.all([loadActiveAlerts(controller.signal), loadExclusions(controller.signal)]);
    } catch (err) {
      if (err?.name !== "AbortError") {
        console.error("Error refreshing supervision queue during sync:", err);
      }
    }
  }, [loadActiveAlerts, loadExclusions]);

  const handleFleetSyncProgress = useCallback(
    (progress) => {
      setFleetSyncProgress(progress);
      if (progress?.cancelling) setFleetSyncCancelling(true);
      const running = Boolean(progress?.starting || progress?.run?.status === "running");
      if (!running) return;
      const now = Date.now();
      if (now - fleetSyncRefreshAtRef.current < 2500) return;
      fleetSyncRefreshAtRef.current = now;
      refreshLiveQueue();
    },
    [refreshLiveQueue],
  );

  const startFleetSync = useCallback(() => {
    setFleetSyncStartKey((key) => key + 1);
    setFleetSyncActive(true);
    setFleetSyncExpanded(true);
    setFleetSyncProgress(null);
    setFleetSyncCancelling(false);
    fleetSyncRefreshAtRef.current = 0;
    setActiveTab("operations");
  }, []);

  const attachFleetSync = useCallback(
    (run, { expand = false } = {}) => {
      if (!run?.id) return;
      setFleetSyncActive(true);
      if (expand) setFleetSyncExpanded(true);
      setFleetSyncCancelling(Boolean(run?.details?.cancelRequested));
      const progress = getFleetSyncProgress(run);
      setFleetSyncProgress({
        run,
        starting: false,
        error: null,
        statusLabel: pageCopy.fleetSync?.status?.[run.status] || run.status,
        ...progress,
        currentHost: run?.details?.currentHost || null,
        startedBy: run?.details?.startedBy || null,
        isTerminal: run.status !== "running",
      });
    },
    [pageCopy.fleetSync],
  );

  const refreshSyncStatus = useCallback(async () => {
    if (!checkmkIntegrationEnabled) {
      setSyncStatus(null);
      return;
    }
    try {
      const data = await fetchCheckmkSyncStatus();
      setSyncStatus(data);
    } catch {
      /* ignore */
    }
  }, [checkmkIntegrationEnabled]);

  const dismissFleetSync = useCallback(() => {
    setFleetSyncActive(false);
    setFleetSyncExpanded(false);
    setFleetSyncProgress(null);
    setFleetSyncCancelling(false);
    refreshSyncStatus();
  }, [refreshSyncStatus]);

  const stopFleetSync = useCallback(async () => {
    const runId = fleetSyncProgress?.run?.id;
    if (!runId || fleetSyncCancelling) return;
    setFleetSyncCancelling(true);
    try {
      await cancelCheckmkFleetSync(runId, {
        cancelledBy: user?.username || user?.email || undefined,
      });
    } catch (err) {
      setFleetSyncCancelling(false);
      toast.error(
        err?.message ||
          pageCopy.fleetSync?.cancelError ||
          "Impossible d'arreter la synchronisation.",
      );
    }
  }, [
    fleetSyncProgress?.run?.id,
    fleetSyncCancelling,
    user?.username,
    user?.email,
    pageCopy.fleetSync?.cancelError,
  ]);

  useEffect(() => {
    if (!checkmkIntegrationEnabled) return undefined;
    let cancelled = false;
    const pollActive = async () => {
      try {
        const data = await fetchActiveCheckmkSyncRun();
        if (cancelled) return;
        const run = data?.run;
        if (run?.status === "running") {
          if (!fleetSyncActive) {
            attachFleetSync(run, { expand: false });
          } else if (!fleetSyncProgress?.run?.id || fleetSyncProgress.run.id === run.id) {
            // Keep header fresh when modal is minimized / another agent views the page.
            if (!fleetSyncExpanded) {
              const progress = getFleetSyncProgress(run);
              setFleetSyncProgress((prev) => ({
                ...(prev || {}),
                run,
                starting: false,
                error: null,
                statusLabel: pageCopy.fleetSync?.status?.running || "Synchronisation en cours...",
                ...progress,
                currentHost: run?.details?.currentHost || null,
                startedBy: run?.details?.startedBy || prev?.startedBy || null,
                cancelling: Boolean(run?.details?.cancelRequested) || prev?.cancelling,
                isTerminal: false,
              }));
              if (run?.details?.cancelRequested) setFleetSyncCancelling(true);
            }
          }
        }
      } catch {
        /* ignore poll errors */
      }
    };
    pollActive();
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      pollActive();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [
    checkmkIntegrationEnabled,
    fleetSyncActive,
    fleetSyncExpanded,
    fleetSyncProgress?.run?.id,
    attachFleetSync,
    pageCopy.fleetSync?.status?.running,
  ]);

  useEffect(() => {
    if (!checkmkIntegrationEnabled) {
      setSyncStatus(null);
      return undefined;
    }
    refreshSyncStatus();
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      refreshSyncStatus();
    }, 30000);
    return () => clearInterval(interval);
  }, [checkmkIntegrationEnabled, refreshSyncStatus]);

  useEffect(() => {
    if (!fleetSyncProgress?.isTerminal) return;
    refreshSyncStatus();
  }, [fleetSyncProgress?.isTerminal, refreshSyncStatus]);

  const refreshHistory = useCallback(
    async (signal) => {
      // Squelette seulement au premier chargement ; ensuite la liste se met à jour en place.
      if (!signal?.aborted && !historyLoadedRef.current) setHistoryLoading(true);
      try {
        const alerts = await fetchSupervisionAlertsHistory({
          domain: "devices",
          status: historyTrashMode || historyStatus === "all" ? undefined : historyStatus,
          q: historySearch || undefined,
          trash: historyTrashMode ? "1" : undefined,
          limit: 150,
          signal,
        });
        if (signal?.aborted) return;
        historyLoadedRef.current = true;
        setHistoryAlerts(Array.isArray(alerts) ? alerts : []);
      } catch (err) {
        if (err?.name === "AbortError") return;
        console.error("Error loading supervision alert history:", err);
        if (!signal?.aborted && !historyLoadedRef.current) setHistoryAlerts([]);
      } finally {
        if (!signal?.aborted) setHistoryLoading(false);
      }
    },
    [historyStatus, historySearch, historyTrashMode],
  );

  const handleFleetSyncFinished = useCallback(
    (run, meta = {}) => {
      refreshLiveQueue();
      refreshHistory();
      setFleetSyncCancelling(false);
      const copy = pageCopy.fleetSync || {};
      if (meta?.error) {
        toast.error(meta.error);
        return;
      }
      const status = run?.status;
      const failures = Array.isArray(run?.details?.failures) ? run.details.failures : [];
      const failureHint = failures
        .slice(0, 3)
        .map((item) => item?.hostName || item?.error)
        .filter(Boolean)
        .join(", ");
      if (status === "success") toast.success(copy.status?.success || "Synchronisation terminee");
      else if (status === "partial") {
        const base = copy.status?.partial || "Terminee avec des erreurs partielles";
        toast.warn(failureHint ? `${base} · ${failureHint}` : base);
      } else if (status === "cancelled")
        toast.info(copy.status?.cancelled || "Synchronisation arretee");
      else if (status === "error") {
        const base = copy.status?.error || "Echec de la synchronisation";
        toast.error(failureHint ? `${base} · ${failureHint}` : base);
      }
    },
    [refreshLiveQueue, refreshHistory, pageCopy.fleetSync],
  );
  useEffect(() => {
    const controller = createTrackedAbortController();
    refreshHistory(controller.signal);
    return () => controller.abort();
  }, [refreshHistory]);
  const applyAlertResult = useCallback(
    (result) => {
      const alert = result?.alert || result;
      if (!alert?.queueItemId) {
        loadActiveAlerts();
        return;
      }
      // La file locale diverge du dernier instantané serveur : le prochain rechargement s'applique.
      lastAlertsJsonRef.current = "";
      setActiveAlerts((prev) => {
        const next = Array.isArray(prev) ? [...prev] : [];
        const idx = next.findIndex((a) => a.queueItemId === alert.queueItemId);
        if (alert.status === "closed" || alert.deletedAt) {
          if (idx >= 0) next.splice(idx, 1);
          return next;
        }
        if (idx >= 0) next[idx] = alert;
        else next.unshift(alert);
        return next;
      });
    },
    [loadActiveAlerts],
  );
  useEffect(() => {
    const unsubscribe = subscribeSupervisionAlertStream({
      onEvent: (payload) => {
        // Entreprise mise en sourdine ou réactivée : ses alertes disparaissent ou reviennent.
        if (payload?.type === "client_mute") {
          loadActiveAlerts();
          loadExclusions();
          return;
        }
        if (payload?.type !== "alert" || !payload.alert) return;
        applyAlertResult(payload);
        // Retour à la normale constaté par la supervision (pas un clic d'un technicien).
        if (payload.action === "resolved" && !payload.actorUserId) {
          playSoundRef.current?.("supervision_resolved");
        }
        if (
          payload.alert.status === "closed" ||
          payload.action === "reopen" ||
          payload.action === "resolved" ||
          payload.action === "dismissed"
        ) {
          refreshHistory();
        }
        if (
          payload.action === "reopen" ||
          payload.action === "opened" ||
          payload.action === "merged" ||
          payload.action === "unmerged" ||
          payload.action === "merge_parent"
        ) {
          loadActiveAlerts();
        }
      },
      onError: (err) => {
        console.warn("[supervision-alerts] stream:", err?.message || err);
      },
      // Coupure réseau ou redémarrage du serveur : on rattrape sans recharger la page.
      onReconnect: () => {
        loadActiveAlerts();
        loadExclusions();
      },
    });
    return unsubscribe;
  }, [applyAlertResult, refreshHistory, loadActiveAlerts, loadExclusions]);
  const dropUndoHold = useCallback((id) => {
    const key = String(id || "");
    const timer = undoTimersRef.current.get(key);
    if (timer) clearTimeout(timer);
    undoTimersRef.current.delete(key);
    setUndoHolds((prev) => prev.filter((hold) => String(hold.id) !== key));
  }, []);
  const collectUndoFamily = useCallback((item) => {
    if (!item?.id) return [];
    const id = String(item.id);
    const alertId = item.alertId ? String(item.alertId) : "";
    const family = [item];
    if (alertId) {
      (visibleQueueRef.current || []).forEach((row) => {
        if (row?.isMergeChild && String(row.parentAlertId) === alertId && String(row.id) !== id) {
          family.push(row);
        }
      });
    }
    return family;
  }, []);
  const scheduleUndoHold = useCallback((item, kind, family) => {
    if (!item?.id) return;
    const id = String(item.id);
    const previous = undoTimersRef.current.get(id);
    if (previous) clearTimeout(previous);
    const members = Array.isArray(family) && family.length ? family : [item];
    const timer = setTimeout(() => {
      undoTimersRef.current.delete(id);
      setUndoHolds((prev) => prev.filter((hold) => String(hold.id) !== id));
    }, 6000);
    undoTimersRef.current.set(id, timer);
    setUndoHolds((prev) => [
      ...prev.filter((hold) => String(hold.id) !== id),
      { id, item, kind, family: members },
    ]);
  }, []);
  useEffect(
    () => () => {
      undoTimersRef.current.forEach((timer) => clearTimeout(timer));
      undoTimersRef.current.clear();
    },
    [],
  );
  const handleUndoHold = useCallback(
    async (item) => {
      const id = String(item?.id || "");
      const hold = undoHoldsRef.current.find((row) => String(row.id) === id);
      dropUndoHold(id);
      const family = hold?.family?.length ? hold.family : item ? [item] : [];
      if (!family.length) return;
      try {
        for (let index = 0; index < family.length; index += 1) {
          try {
            const result = await reopenSupervisionAlert(family[index]);
            applyAlertResult(result);
          } catch (err) {
            if (index === 0) throw err;
          }
        }
        toast.success(pageCopy.ops?.toasts?.reopened || "Alerte rétablie dans la file");
        refreshHistory();
        loadActiveAlerts();
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
        loadActiveAlerts();
      }
    },
    [applyAlertResult, dropUndoHold, loadActiveAlerts, pageCopy.ops?.toasts, refreshHistory],
  );
  const runAlertAction = useCallback(
    async (item, actionFn, successKey) => {
      if (!item?.id) return;
      setAlertActionBusyId(item.id);
      const undoFamily =
        successKey === "resolved" || successKey === "dismissed" ? collectUndoFamily(item) : null;
      try {
        const result = await actionFn(item);
        if (undoFamily) {
          scheduleUndoHold(item, successKey === "resolved" ? "resolved" : "dismissed", undoFamily);
        }
        applyAlertResult(result);
        const msg = pageCopy.ops?.toasts?.[successKey];
        if (msg) toast.success(msg);
        if (successKey === "resolved" || successKey === "dismissed") {
          refreshHistory();
        }
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      } finally {
        setAlertActionBusyId(null);
      }
    },
    [applyAlertResult, collectUndoFamily, pageCopy.ops, refreshHistory, scheduleUndoHold],
  );
  const handleAckAlert = useCallback(
    (item) => runAlertAction(item, (i) => ackSupervisionAlert(i), "acked"),
    [runAlertAction],
  );
  const handleUnackAlert = useCallback(
    (item) => runAlertAction(item, (i) => unackSupervisionAlert(i), "unacked"),
    [runAlertAction],
  );

  const resolveMuteFamily = useCallback((item) => {
    return item?.family || item?.alertState?.meta?.family || item?.equipment?.family || null;
  }, []);

  const applyEquipmentMute = useCallback(
    async (item, payload = {}) => {
      const equipmentId = item?.equipmentId || item?.equipment?.id;
      const clientId = item?.clientId;
      const family = resolveMuteFamily(item);
      if (!equipmentId || !clientId || !family) {
        const err = new Error(pageCopy.ops?.toasts?.muteFail || "Mute impossible");
        throw err;
      }
      const body =
        payload.mode === "disabled"
          ? {
              family,
              equipmentName: item?.equipment?.name || item?.subtitle,
              suspensionType: "none",
              alertsEnabled: false,
            }
          : {
              family,
              equipmentName: item?.equipment?.name || item?.subtitle,
              suspensionType: "temporary",
              alertsEnabled: true,
              ...(payload.suspendedUntil
                ? { suspendedUntil: payload.suspendedUntil }
                : { durationMinutes: payload.durationMinutes || 120 }),
              reason: payload.reason || "Mute depuis le centre de supervision",
            };
      await updateEquipmentAlertSuspension(clientId, equipmentId, body);
    },
    [pageCopy.ops?.toasts?.muteFail, resolveMuteFamily],
  );

  const handleResolveAlert = useCallback(
    (item) => {
      const wf = item?.workflowStatus || "open";
      if (wf === "open") {
        toast.info(
          pageCopy.ops?.toasts?.ackRequiredResolve || "Prenez d’abord l’alerte en charge.",
        );
        return;
      }
      return runAlertAction(item, (i) => resolveSupervisionAlert(i), "resolved");
    },
    [pageCopy.ops?.toasts, runAlertAction],
  );

  const upsertExclusionFromPayload = useCallback(
    async (exclusion) => {
      if (!exclusion) return null;
      const family = exclusion.family || exclusion.equipmentFamily;
      if (!exclusion.clientId || !exclusion.equipmentId || !family) {
        throw new Error(pageCopy.ops?.toasts?.exclusionFail || "Exclusion impossible");
      }
      if (exclusion.scope === "device") {
        await applyEquipmentMute(
          {
            clientId: exclusion.clientId,
            equipmentId: exclusion.equipmentId,
            family,
            equipment: { name: exclusion.equipmentName },
            subtitle: exclusion.equipmentName,
          },
          exclusion.excludedUntil
            ? {
                mode: "temporary",
                suspendedUntil: exclusion.excludedUntil,
                reason: exclusion.reason || "Maintenance supervision",
              }
            : {
                mode: "disabled",
                reason: exclusion.reason || "Maintenance supervision",
              },
        );
      }
      return createSupervisionExclusion({
        clientId: exclusion.clientId,
        equipmentId: exclusion.equipmentId,
        family,
        equipmentName: exclusion.equipmentName,
        scope: exclusion.scope || "service",
        kind: exclusion.kind || "maintenance",
        serviceKey: exclusion.serviceKey,
        serviceName: exclusion.serviceName,
        reason: exclusion.reason,
        excludedUntil: exclusion.excludedUntil,
      });
    },
    [applyEquipmentMute, pageCopy.ops?.toasts?.exclusionFail],
  );

  const handleConfirmIgnore = useCallback(
    async (payload) => {
      const item = ignoreItem;
      if (!item) return;
      setTriageModalBusy(true);
      setAlertActionBusyId(item.id);
      const undoFamily = collectUndoFamily(item);
      try {
        if (payload?.exclusion) {
          await upsertExclusionFromPayload(payload.exclusion);
        }
        const result = await dismissSupervisionAlert(item, {
          ignoreReason: payload?.ignoreReason,
          closureDetail: payload?.closureDetail,
        });
        scheduleUndoHold(item, "dismissed", undoFamily);
        applyAlertResult(result);
        toast.success(
          pageCopy.ops?.toasts?.ignored || pageCopy.ops?.toasts?.dismissed || "Ignored",
        );
        refreshHistory();
        await loadExclusions();
        setIgnoreItem(null);
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      } finally {
        setTriageModalBusy(false);
        setAlertActionBusyId(null);
      }
    },
    [
      applyAlertResult,
      collectUndoFamily,
      ignoreItem,
      loadExclusions,
      pageCopy.ops?.toasts,
      refreshHistory,
      scheduleUndoHold,
      upsertExclusionFromPayload,
    ],
  );

  const handleConfirmMaintenance = useCallback(
    async (payload) => {
      const item = maintenanceItem;
      if (!item) return;
      setTriageModalBusy(true);
      setAlertActionBusyId(item.id);
      try {
        await upsertExclusionFromPayload(payload?.exclusion);
        if (payload?.dismissAlert) {
          // Fermée pendant la pause ; le serveur la rouvre si le problème est toujours là à la fin.
          const result = await dismissSupervisionAlert(item, {
            ignoreReason: payload?.ignoreReason || "maintenance",
            closureDetail: payload?.exclusion?.reason || null,
            meta: {
              maintenance: true,
              pausedUntil: payload?.exclusion?.excludedUntil || null,
            },
          });
          applyAlertResult(result);
          refreshHistory();
        }
        toast.success(pageCopy.ops?.toasts?.maintenanceOk || "Maintenance recorded");
        await loadExclusions();
        setMaintenanceItem(null);
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      } finally {
        setTriageModalBusy(false);
        setAlertActionBusyId(null);
      }
    },
    [
      applyAlertResult,
      loadExclusions,
      maintenanceItem,
      pageCopy.ops?.toasts,
      refreshHistory,
      upsertExclusionFromPayload,
    ],
  );

  const handleEndExclusion = useCallback(
    async (row) => {
      if (!row?.id) return;
      try {
        await deleteSupervisionExclusion(row.id);
        if (row.scope === "device" && row.clientId && row.equipmentId && row.equipmentFamily) {
          await updateEquipmentAlertSuspension(row.clientId, row.equipmentId, {
            family: row.equipmentFamily,
            equipmentName: row.equipmentName,
            suspensionType: "none",
            alertsEnabled: true,
          });
        }
        toast.success(pageCopy.ops?.toasts?.exclusionEnded || "Maintenance ended");
        await loadExclusions();
        await loadActiveAlerts();
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      }
    },
    [loadActiveAlerts, loadExclusions, pageCopy.ops?.toasts],
  );

  const handleUnmuteClient = useCallback(
    async (row) => {
      if (!row?.clientId) return;
      try {
        await updateClientAlertPolicy(row.clientId, { suspensionType: "none" });
        toast.success(pageCopy.ops?.toasts?.clientUnmuted || "Alertes réactivées");
        await loadExclusions();
        await loadActiveAlerts();
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      }
    },
    [loadActiveAlerts, loadExclusions, pageCopy.ops?.toasts],
  );

  const handleResyncHost = useCallback(
    async (item) => {
      const equipmentId = item?.equipmentId || item?.equipment?.id;
      const clientId = item?.clientId;
      const family = resolveMuteFamily(item);
      const hostName = item?.hostName || item?.alertState?.meta?.hostName;
      if (!equipmentId || !clientId || !family || !hostName) {
        toast.error(pageCopy.ops?.toasts?.resyncFail || "Resync impossible");
        return;
      }
      setResyncBusyId(item.id);
      try {
        await syncEquipmentCheckMKMonitoring({
          equipmentId,
          clientId,
          family,
          hostName,
          force: true,
        });
        await loadActiveAlerts();
        toast.success(pageCopy.ops?.toasts?.resyncOk || "OK");
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.resyncFail || "Resync impossible");
      } finally {
        setResyncBusyId(null);
      }
    },
    [loadActiveAlerts, pageCopy.ops?.toasts, resolveMuteFamily],
  );

  const handleTicketSupport = useCallback(
    async (item) => {
      if (!item?.id) return;
      // Créer le ticket vaut prise en charge : le lien pose aussi acked_at côté serveur.
      setAlertActionBusyId(item.id);
      try {
        const result = await createSupervisionSupportTicket(item, alertRules);
        if (result?.needsManual) {
          if (
            result.reason === "support_form_required" ||
            result.reason === "support_form_unavailable"
          ) {
            toast.error(
              pageCopy.ops?.toasts?.supportFormRequired ||
                "Configure a support form in the alert rule before creating a ticket.",
            );
            return;
          }
          if (result.reason === "required_fields") {
            toast.info(
              pageCopy.ops?.toasts?.ticketNeedsForm ||
                "Complétez le formulaire pour créer le ticket.",
            );
            onNavigate?.("TicketCreate", result.prefill);
            return;
          }
          onNavigate?.("TicketCreate", result.prefill);
          return;
        }
        if (result?.alert) applyAlertResult(result);
        const ticket = result?.ticket;
        const ticketId = ticket?.id || ticket?.ticketId;
        const ticketNumber = ticket?.ticketNumber || ticket?.ticket_number || ticket?.number;
        const title = ticket?.title || item?.title || "";
        const createdMsg = interpolate(
          pageCopy.ops?.toasts?.ticketCreated || "Ticket #{number} créé",
          {
            number: ticketNumber || "—",
          },
        );
        const openLabel = pageCopy.ops?.toasts?.openTicket || "Ouvrir";
        toast.success(
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <span>{createdMsg}</span>
            {ticketId ? (
              <button
                type="button"
                onClick={() => onNavigate?.("TicketDetail", { ticketId, ticketNumber, title })}
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "inherit",
                  textDecoration: "underline",
                  cursor: "pointer",
                  fontWeight: 700,
                }}
              >
                {ticketNumber ? `#${ticketNumber}` : openLabel}
              </button>
            ) : null}
          </span>,
          { autoClose: 8000 },
        );
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
      } finally {
        setAlertActionBusyId(null);
      }
    },
    [alertRules, applyAlertResult, onNavigate, pageCopy.ops?.toasts],
  );

  const handleMergeAlerts = useCallback(
    async ({ parent, children }) => {
      if (!parent || !Array.isArray(children) || !children.length || mergeBusy) return;
      setMergeBusy(true);
      try {
        const result = await mergeSupervisionAlerts({
          parentAlertId: parent.alertId || null,
          parentQueueItemId: parent.queueItemId || parent.id || null,
          childAlertIds: children.map((item) => item.alertId).filter(Boolean),
          childQueueItemIds: children.map((item) => item.queueItemId || item.id).filter(Boolean),
        });
        if (result?.parent) applyAlertResult({ alert: result.parent });
        (result?.children || []).forEach((alert) => applyAlertResult({ alert }));
        await loadActiveAlerts();
        toast.success(
          interpolate(pageCopy.ops?.toasts?.merged || "{count} alert(s) merged", {
            count: String(result?.children?.length || children.length),
          }),
        );
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.mergeFailed || "Merge failed");
      } finally {
        setMergeBusy(false);
      }
    },
    [applyAlertResult, loadActiveAlerts, mergeBusy, pageCopy.ops?.toasts],
  );

  const handleUnmergeAlert = useCallback(
    async (item) => {
      if (!item?.alertId && !item?.queueItemId && !item?.id) return;
      setAlertActionBusyId(item.id);
      try {
        const result = await unmergeSupervisionAlert({
          alertId: item.alertId || null,
          queueItemId: item.queueItemId || item.id || null,
        });
        if (result?.alert) applyAlertResult(result);
        await loadActiveAlerts();
        toast.success(pageCopy.ops?.toasts?.unmerged || "Unmerged");
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.unmergeFailed || "Unmerge failed");
      } finally {
        setAlertActionBusyId(null);
      }
    },
    [applyAlertResult, loadActiveAlerts, pageCopy.ops?.toasts],
  );

  const handleOpenQueueItem = useCallback(
    (item, options = {}) => {
      const equipment =
        item?.equipment ||
        (item?.equipmentId
          ? {
              id: item.equipmentId,
              dbId: item.equipmentId,
              clientId: item.clientId ?? null,
              name: item.equipmentName || item.name || item.title || null,
            }
          : null);
      if (!equipment) return;
      onEquipmentOpen?.(equipment, options);
    },
    [onEquipmentOpen],
  );
  const refreshHistoryDrawer = useCallback(
    async (signal) => {
      setHistoryDrawerLoading(true);
      try {
        const alerts = await fetchSupervisionAlertsHistory({
          domain: "devices",
          status:
            historyDrawerTrash || historyDrawerStatus === "all" ? undefined : historyDrawerStatus,
          q: historyDrawerSearch || undefined,
          trash: historyDrawerTrash ? "1" : undefined,
          limit: 150,
          signal,
        });
        if (signal?.aborted) return;
        setHistoryDrawerAlerts(Array.isArray(alerts) ? alerts : []);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setHistoryDrawerAlerts([]);
      } finally {
        if (!signal?.aborted) setHistoryDrawerLoading(false);
      }
    },
    [historyDrawerSearch, historyDrawerStatus, historyDrawerTrash],
  );
  useEffect(() => {
    if (!historyDrawerOpen) return undefined;
    const controller = createTrackedAbortController();
    const timer = setTimeout(() => refreshHistoryDrawer(controller.signal), 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [historyDrawerOpen, refreshHistoryDrawer]);
  useEffect(() => {
    if (activeTab !== "operations") setHistoryDrawerOpen(false);
  }, [activeTab]);
  const openHistoryDrawer = useCallback((query) => {
    setHistoryDrawerSearch(typeof query === "string" ? query : "");
    setHistoryDrawerStatus("all");
    setHistoryDrawerTrash(false);
    setHistoryDrawerOpen(true);
  }, []);
  const handleOpenLinkedTicket = useCallback(
    (item, payload = {}) => {
      const ticketId = payload.ticketId || item?.linkedTicketId || item?.alertState?.linkedTicketId;
      if (!ticketId) return;
      const ticketNumber =
        payload.ticketNumber ||
        item?.linkedTicketNumber ||
        item?.alertState?.linkedTicketNumber ||
        item?.alertState?.meta?.linkedTicketNumber ||
        null;
      const kind = String(
        payload.kind || item?.linkedTicketKind || item?.alertState?.linkedTicketKind || "support",
      ).toLowerCase();
      const isSales = kind === "prestation" || kind === "presta" || kind === "sales";
      const navOptions = payload.background ? { background: true } : undefined;
      onNavigate?.(
        isSales ? "TicketSalesDetail" : "TicketDetail",
        {
          ticketId,
          ticketNumber,
          title: item?.title || "",
          ticketFamily: isSales ? "sales" : "support",
          fromPage: isSales ? "TicketSales" : "Ticket",
        },
        navOptions,
      );
    },
    [onNavigate],
  );
  const visibleTabs = useMemo(() => {
    // Alert rules live in Administration (Operations > Alert rules).
    return (pageCopy.tabs || []).filter((tab) => tab.id !== "settings");
  }, [pageCopy.tabs]);
  const tabBadges = {
    operations: viewCounts.todo,
    history: historyAlerts.length,
    settings: 0,
  };
  const pollerTooltip = useMemo(() => {
    if (!checkmkIntegrationEnabled || !syncStatus) return "";
    const poller = pageCopy.fleetSync?.poller || {};
    const fmt = (value) =>
      value
        ? new Date(value).toLocaleString(localeTag, {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : poller.never || "Jamais";
    const state = syncStatus.pollerActive
      ? poller.active || "Actif"
      : poller.suspended || "Suspendu";
    const interval =
      syncStatus.pollerActive && syncStatus.syncIntervalMinutes
        ? (poller.interval || "toutes les {minutes} min").replace(
            "{minutes}",
            String(syncStatus.syncIntervalMinutes),
          )
        : null;
    return [
      `${poller.label || "Sync auto"} · ${state}${interval ? ` · ${interval}` : ""}`,
      `${poller.lastAuto || "Dernière auto"} · ${fmt(syncStatus.lastPollerAt)}`,
      `${poller.lastManual || "Dernière manuelle"} · ${fmt(syncStatus.lastManualAt)}`,
    ].join("\n");
  }, [checkmkIntegrationEnabled, syncStatus, pageCopy.fleetSync?.poller, localeTag]);
  const freshness = useMemo(() => syncFreshness(syncStatus, nowMs), [syncStatus, nowMs]);
  const syncLabel = useMemo(() => {
    const s = n2.sync || {};
    const age = formatAge(freshness.minutes, n2.age);
    if (freshness.state === "suspended") return s.suspended || "Sync suspended";
    if (freshness.state === "never") return s.never || "Never synced";
    if (freshness.state === "late") return interpolate(s.late || "{age}", { age });
    if (freshness.minutes != null && freshness.minutes < 1) return s.justNow || "";
    return interpolate(s.ago || "{age}", { age });
  }, [freshness, n2]);

  const selectedItem = useMemo(
    () =>
      selectedItemId == null
        ? null
        : visibleQueue.find((item) => String(item.id) === String(selectedItemId)) || null,
    [visibleQueue, selectedItemId],
  );
  const sidePanel = selectedItem ? "detail" : maintenanceOpen ? "maintenance" : null;
  const detailHandlers = {
    onAck: handleAckAlert,
    onResolve: handleResolveAlert,
    onUnack: handleUnackAlert,
    onTicketSupport: handleTicketSupport,
    onOpenTicket: (item) => handleOpenLinkedTicket(item),
    onOpenDevice: (item) => handleOpenQueueItem(item),
    onOpenHistory: openHistoryDrawer,
    onResync: handleResyncHost,
    onUnmerge: handleUnmergeAlert,
    onMaintenance: (item) => setMaintenanceItem(item),
    onIgnore: (item) => setIgnoreItem(item),
  };

  const tb = n2.toolbar || {};
  const syncRunning = Boolean(
    fleetSyncActive && !fleetSyncProgress?.isTerminal && !fleetSyncProgress?.error,
  );
  const syncFinished = Boolean(fleetSyncActive && !syncRunning);
  const goToAdmin = (tab) => {
    // Lu par AdminPanel à l'ouverture : arrive directement sur la bonne page.
    try {
      sessionStorage.setItem("veritas_admin_nav", JSON.stringify({ tab }));
    } catch {
      /* stockage indisponible : l'administration s'ouvre sur sa première section */
    }
    onNavigate?.("Admin");
  };
  const toolbarMenuItems = [
    {
      key: "hard-reload",
      icon: "mdi:refresh",
      label: tb.hardReload || "Recharger la page",
      onClick: hardReloadPage,
    },
    {
      key: "test-alert",
      icon: "mdi:bell-ring-outline",
      label: tb.testAlert || "Lancer une alerte test",
      onClick: launchTestAlert,
    },
    {
      key: "rules",
      icon: "mdi:bell-cog-outline",
      label: n2.rulesLink,
      hidden: !canManageAlertRules,
      onClick: () => goToAdmin("supervision-alerts"),
    },
    {
      key: "sounds",
      icon: "mdi:music-note-outline",
      label: tb.sounds || "Paramètres des alertes",
      hidden: !canManageAlertRules,
      onClick: () => goToAdmin("notification-sounds"),
    },
  ];

  /*
   * Actions de droite, toutes au même gabarit : historique · une seule pastille de synchro
   * (dernière synchro, progression, ou fin) · son. Le reste est dans le menu ⋯.
   */
  const pageToolbarActions = (
    <div className={styles.toolbarCluster} data-guide="supervision-hero">
      <SmartTooltip
        content={
          activeTab === "history" ? tb.backToAlerts || "Alertes" : tb.history || "Historique"
        }
      >
        <button
          type="button"
          className={`${kit.btnSquare} ${kit.btnSquareSecondary} ${activeTab === "history" ? styles.squareActive : ""}`}
          aria-pressed={activeTab === "history"}
          aria-label={
            activeTab === "history" ? tb.backToAlerts || "Alertes" : tb.history || "Historique"
          }
          onClick={() => setActiveTab(activeTab === "history" ? "operations" : "history")}
          data-guide="supervision-tabs"
        >
          <Icon
            icon={activeTab === "history" ? "mdi:format-list-bulleted" : "mdi:history"}
            aria-hidden
          />
        </button>
      </SmartTooltip>

      {checkmkIntegrationEnabled ? (
        <SmartTooltip
          content={
            syncRunning
              ? tb.syncRunningHint || ""
              : syncFinished
                ? tb.syncDoneHint || ""
                : [pollerTooltip, tb.syncNowHint].filter(Boolean).join(LINE_BREAK)
          }
        >
          <button
            type="button"
            className={`${styles.syncChip} ${
              syncRunning
                ? styles.syncChipRunning
                : syncFinished
                  ? fleetSyncProgress?.error || fleetSyncProgress?.tone === "err"
                    ? styles.syncChipLate
                    : styles.syncChipFresh
                  : freshness.state === "fresh"
                    ? styles.syncChipFresh
                    : freshness.state === "late"
                      ? styles.syncChipLate
                      : styles.syncChipIdle
            }`}
            aria-label={syncRunning ? tb.syncRunningHint : syncLabel}
            onClick={() => {
              if (syncRunning) setFleetSyncExpanded(true);
              else if (syncFinished) dismissFleetSync();
              else startFleetSync();
            }}
          >
            <Icon
              icon={
                syncRunning
                  ? "mdi:sync"
                  : syncFinished
                    ? fleetSyncProgress?.error || fleetSyncProgress?.tone === "err"
                      ? "mdi:alert-circle-outline"
                      : "mdi:check-circle-outline"
                    : freshness.state === "late"
                      ? "mdi:cloud-alert"
                      : "mdi:cloud-check-outline"
              }
              className={syncRunning ? styles.fleetSyncSpin : ""}
              aria-hidden
            />
            <span className={`${styles.syncChipLabel} ${styles.syncChipLong}`}>
              {syncRunning
                ? interpolate(tb.syncRunning || "{pct} %", {
                    pct: String(Math.round(fleetSyncProgress?.pct || 0)),
                  })
                : syncFinished
                  ? tb.syncDone || "OK"
                  : syncStatus
                    ? syncLabel
                    : tb.syncNow || "Synchroniser"}
            </span>
            <span className={`${styles.syncChipLabel} ${styles.syncChipShort}`}>
              {syncRunning
                ? `${Math.round(fleetSyncProgress?.pct || 0)} %`
                : syncFinished
                  ? "OK"
                  : freshness.minutes != null
                    ? formatAge(freshness.minutes, n2.age)
                    : tb.syncNow || "Sync"}
            </span>
          </button>
        </SmartTooltip>
      ) : null}

      <SmartTooltip
        content={
          soundEnabled && soundBlocked
            ? n2.sound?.unlock
            : soundEnabled
              ? n2.sound?.on
              : n2.sound?.off
        }
      >
        <button
          type="button"
          className={`${kit.btnSquare} ${kit.btnSquareSecondary} ${styles.soundBtn} ${soundEnabled && soundBlocked ? styles.soundBtnBlocked : ""}`}
          onClick={soundEnabled && soundBlocked ? previewAlertSound : toggleAlertSound}
          aria-pressed={soundEnabled}
          aria-label={
            soundEnabled && soundBlocked
              ? n2.sound?.unlock
              : soundEnabled
                ? n2.sound?.on
                : n2.sound?.off
          }
        >
          <Icon
            icon={soundEnabled && !soundBlocked ? "mdi:volume-high" : "mdi:volume-off"}
            aria-hidden
          />
        </button>
      </SmartTooltip>
    </div>
  );

  const showBootLoader = loading && !queueLoadedRef.current;
  if (showBootLoader) {
    return <SupervisionCenterPageSkeleton label={pageCopy.loading} />;
  }
  return (
    <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={cyberStyles.mspLayout}>
        <div className={`${cyberStyles.mspMain} ${styles.pageColumn}`}>
          <main
            className={`${cyberStyles.mspContent} ${cyberStyles.mspContentList} ${layout.contentNoHero}`}
          >
            <h1 className={layout.srOnly}>{pageCopy.pageTitle}</h1>
            <div
              className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${styles.contentShell}`}
            >
              {(activeTab === "operations" || activeTab === "history") && !error ? (
                <div
                  className={`${dashStyles.dashboard} ${styles.dashboard}`}
                  data-guide={
                    activeTab === "operations" ? "supervision-ops" : "supervision-history"
                  }
                >
                  <div className={`${cyberStyles.tabContent} ${styles.content}`}>
                    <div
                      className={`${styles.opsSplit} ${activeTab === "history" || !sidePanel ? styles.opsSplitCollapsed : ""}`}
                    >
                      <div className={styles.opsMain}>
                        {activeTab === "operations" ? (
                          <SupervisionOpsQueue
                            items={filteredQueue}
                            selectionItems={visibleQueue}
                            undoHolds={undoHolds}
                            kpi={severityCounts}
                            severityFilter={opsSeverityFilter}
                            view={triageView}
                            viewCounts={viewCounts}
                            onView={setTriageView}
                            maintenanceCount={exclusions.length + mutedClients.length}
                            maintenanceOpen={sidePanel === "maintenance"}
                            onToggleMaintenance={() => {
                              setSelectedItemId(null);
                              setMaintenanceOpen((open) => !open);
                            }}
                            selectedId={selectedItem?.id ?? null}
                            onSelectItem={(item) => {
                              setMaintenanceOpen(false);
                              setSelectedItemId((id) =>
                                String(id) === String(item.id) ? null : item.id,
                              );
                            }}
                            currentUserId={currentUserId}
                            n2={n2}
                            searchQuery={opsSearchQuery}
                            onSeverityFilter={setOpsSeverityFilter}
                            onSearchChange={setOpsSearchQuery}
                            onOpenItem={handleOpenQueueItem}
                            onOpenTicket={handleOpenLinkedTicket}
                            onTicketSupport={handleTicketSupport}
                            onAck={handleAckAlert}
                            onUnack={handleUnackAlert}
                            onResolve={handleResolveAlert}
                            onIgnore={(item) => setIgnoreItem(item)}
                            onMaintenance={(item) => setMaintenanceItem(item)}
                            onMerge={handleMergeAlerts}
                            onUnmerge={handleUnmergeAlert}
                            onResync={handleResyncHost}
                            onUndo={handleUndoHold}
                            onOpenHistory={openHistoryDrawer}
                            resyncBusyId={resyncBusyId}
                            busyId={alertActionBusyId}
                            mergeBusy={mergeBusy}
                            localeTag={localeTag}
                            copy={pageCopy.ops}
                            animateNewRows
                            toolbarActions={pageToolbarActions}
                            toolbarMenuItems={toolbarMenuItems}
                          />
                        ) : (
                          <SupervisionAlertHistory
                            alerts={historyAlerts}
                            loading={historyLoading}
                            searchQuery={historySearch}
                            statusFilter={historyStatus}
                            trashMode={historyTrashMode}
                            onSearchChange={setHistorySearch}
                            onStatusFilter={setHistoryStatus}
                            onTrashModeChange={setHistoryTrashMode}
                            onChanged={() => {
                              loadActiveAlerts();
                              refreshHistory();
                            }}
                            onReopened={() => {
                              loadActiveAlerts();
                              refreshHistory();
                            }}
                            onOpenTicket={handleOpenLinkedTicket}
                            localeTag={localeTag}
                            copy={pageCopy.history}
                            showDomain={false}
                            toolbarActions={pageToolbarActions}
                          />
                        )}
                      </div>
                      <div
                        className={`${styles.opsSide} ${sidePanel === "detail" ? styles.opsSideWide : ""}`}
                        aria-hidden={activeTab !== "operations" || !sidePanel}
                      >
                        {sidePanel === "detail" ? (
                          <SupervisionAlertDetailPanel
                            key={selectedItem.id}
                            item={selectedItem}
                            n2={n2}
                            localeTag={localeTag}
                            currentUserId={currentUserId}
                            history={historyAlerts}
                            busy={alertActionBusyId === selectedItem.id}
                            resyncBusy={resyncBusyId === selectedItem.id}
                            handlers={detailHandlers}
                            onClose={() => setSelectedItemId(null)}
                          />
                        ) : sidePanel === "maintenance" ? (
                          <SupervisionMaintenanceSidebar
                            exclusions={exclusions}
                            mutedClients={mutedClients}
                            onUnmuteClient={handleUnmuteClient}
                            localeTag={localeTag}
                            copy={pageCopy.ops?.maintenanceSidebar || {}}
                            onOpenDevice={onEquipmentOpen}
                            onEndExclusion={handleEndExclusion}
                            onClose={() => setMaintenanceOpen(false)}
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {error ? (
                <div className={styles.panel}>
                  <MspEmptyState
                    icon="mdi:alert-circle-outline"
                    title={pageCopy.error.title}
                    text={error}
                  />
                </div>
              ) : null}
            </div>
          </main>
        </div>
      </div>
      <SupervisionAlertDiagnosticModal
        open={Boolean(diagnoseAlertId)}
        alertId={diagnoseAlertId}
        locale={locale}
        copy={pageCopy.ops?.diagnose}
        onClose={() => setDiagnoseAlertId(null)}
      />
      <SupervisionNewAlertPopup
        arrivals={arrivals}
        liveItems={visibleQueue}
        n2={n2}
        animation={alertAnimation}
        onDismiss={dismissArrival}
        onOpen={(item, key) => {
          dismissArrival(key);
          if (item.isTest) return;
          setActiveTab("operations");
          setMaintenanceOpen(false);
          setSelectedItemId(item.id);
        }}
      />
      <SupervisionIgnoreModal
        open={Boolean(ignoreItem)}
        item={ignoreItem}
        copy={pageCopy.ops}
        busy={triageModalBusy}
        onConfirm={handleConfirmIgnore}
        onClose={() => {
          if (triageModalBusy) return;
          setIgnoreItem(null);
        }}
      />
      <SupervisionPauseModal
        open={Boolean(maintenanceItem)}
        item={maintenanceItem}
        busy={triageModalBusy}
        onConfirm={handleConfirmMaintenance}
        onClose={() => {
          if (triageModalBusy) return;
          setMaintenanceItem(null);
        }}
      />
      {(historyDrawerOpen || historyDrawerRendered) && typeof document !== "undefined"
        ? createPortal(
            <div
              className={`${styles.historyDrawerRoot} ${historyDrawerOpen ? "" : styles.historyDrawerClosing}`.trim()}
            >
              <button
                type="button"
                className={styles.historyDrawerOverlay}
                aria-label={pageCopy.ops?.historyDrawerClose || "Fermer"}
                onClick={() => setHistoryDrawerOpen(false)}
              />
              <aside
                className={styles.historyDrawer}
                role="dialog"
                aria-label={pageCopy.ops?.historyDrawerTitle || "Historique"}
              >
                <div className={styles.historyDrawerHead}>
                  <strong>{pageCopy.ops?.historyDrawerTitle || "Historique"}</strong>
                  <div className={styles.historyDrawerHeadActions}>
                    <button
                      type="button"
                      className={styles.historyDrawerLink}
                      onClick={() => {
                        setHistorySearch(historyDrawerSearch);
                        setHistoryStatus(historyDrawerStatus);
                        setHistoryTrashMode(historyDrawerTrash);
                        setActiveTab("history");
                        setHistoryDrawerOpen(false);
                      }}
                    >
                      {pageCopy.ops?.historyDrawerOpenTab || "Ouvrir l'onglet Historique"}
                    </button>
                    <button
                      type="button"
                      className={styles.historyDrawerClose}
                      onClick={() => setHistoryDrawerOpen(false)}
                    >
                      {pageCopy.ops?.historyDrawerClose || "Fermer"}
                    </button>
                  </div>
                </div>
                <div className={styles.historyDrawerBody}>
                  <SupervisionAlertHistory
                    alerts={historyDrawerAlerts}
                    loading={historyDrawerLoading}
                    searchQuery={historyDrawerSearch}
                    statusFilter={historyDrawerStatus}
                    trashMode={historyDrawerTrash}
                    onSearchChange={setHistoryDrawerSearch}
                    onStatusFilter={setHistoryDrawerStatus}
                    onTrashModeChange={setHistoryDrawerTrash}
                    onChanged={() => {
                      loadActiveAlerts();
                      refreshHistory();
                      refreshHistoryDrawer();
                    }}
                    onReopened={() => {
                      loadActiveAlerts();
                      refreshHistory();
                      refreshHistoryDrawer();
                    }}
                    onOpenTicket={handleOpenLinkedTicket}
                    localeTag={localeTag}
                    copy={pageCopy.history}
                    showDomain={false}
                    toolbarActions={null}
                  />
                </div>
              </aside>
            </div>,
            document.body,
          )
        : null}
      <PageGuideTour
        open={pageGuideOpen}
        steps={guideSteps}
        title={pageCopy.guide?.tourTitle}
        locale={locale}
        onClose={() => setPageGuideOpen(false)}
      />
      <SupervisionFleetSyncModal
        active={fleetSyncActive}
        expanded={fleetSyncExpanded}
        startKey={fleetSyncStartKey}
        startedBy={user?.username || user?.email || null}
        copy={pageCopy.fleetSync || {}}
        onMinimize={() => setFleetSyncExpanded(false)}
        onExpand={() => setFleetSyncExpanded(true)}
        onDismiss={dismissFleetSync}
        onRunChange={handleFleetSyncProgress}
        onFinished={handleFleetSyncFinished}
      />
    </div>
  );
}
