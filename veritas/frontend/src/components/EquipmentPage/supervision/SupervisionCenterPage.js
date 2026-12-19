import MspEmptyState from "../../Misc/MspEmptyState/MspEmptyState";
import PageGuideTour from "../../PageGuide/PageGuideTour";
import { getSupervisionCenterGuideSteps } from "../../PageGuide/supervisionCenterGuideSteps";
import { useRegisterPageGuide } from "../../../hooks/useRegisterPageGuide";
import { useAuthContext } from "../../../contexts/AuthContext";
import { usePermissions } from "../../../contexts/PermissionsContext";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { getLocaleTag } from "../../../i18n/locales";
import { isAdminOrSuperAdminProfile } from "../../../utils/auth/profileProtection";
import { getSupervisionCenterCopy } from "./supervisionCenterPageI18n";
import {
  buildQueueItemsFromSupervisionAlerts,
  filterSupervisionQueue,
  expandMergeBranches,
  matchesSupervisionAlertSearch,
  countQueueBySeverity,
} from "./supervisionQueueUtils";
import { interpolate } from "../../../i18n/translate";
import SupervisionOpsQueue from "./SupervisionOpsQueue";
import SupervisionTvView from "./SupervisionTvView";
import SupervisionPriorityBanner, { useActiveClientPriorities } from "./SupervisionPriorityBanner";
import SupervisionMaintenanceSidebar from "./SupervisionMaintenanceSidebar";
import SupervisionPauseModal from "./SupervisionPauseModal";
import { SupervisionHistoryTab } from "./SupervisionWorkflowTabs";
import SupervisionFollowModal from "./SupervisionFollowModal";
import SupervisionRulesModal from "./SupervisionRulesModal";
import { getSupervisionWorkflowCopy } from "./supervisionWorkflowI18n";
import wstyles from "./SupervisionIntervention.module.css";
import {
  updateClientAlertPolicy,
  updateEquipmentAlertSuspension,
} from "../../../api/equipment/equipmentMonitoringAlerts";
import {
  closeSupervisionAlert,
  createSupervisionExclusion,
  deleteSupervisionExclusion,
  fetchSupervisionAlertsActive,
  fetchSupervisionExclusions,
  fetchMutedClients,
  linkSupervisionAlertsToTicket,
  refreshSupervisionAlert,
  subscribeSupervisionAlertStream,
  takeSupervisionAlert,
} from "../../../api/supervision/supervisionAlerts";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import { notifyProFeature } from "../../Misc/ProFeature/proFeatureUtils";
import ProjectFormModal from "../../ProjectsPage/ProjectFormModal";
import { invalidateProjectsPageCache } from "../../ProjectsPage/projectsPageCache";
import SupervisionCreateTicketModal from "./SupervisionCreateTicketModal";
import { TICKET_TARGETS, buildAlertTicketPrefill } from "./supervisionTicketPrefill";
import { toast } from "react-toastify";
import { createTrackedAbortController } from "../../../utils/pageLoadAbort";
import { useCheckMKIntegrationEnabled } from "../../../hooks/useCheckMKIntegrationEnabled";
import { Icon } from "@iconify/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SmartTooltip from "../../SmartTooltip";
import { UiKitSlidingIndicator, uiKitLayoutsStyles as kit } from "../../UiKit";
import cyberStyles from "../../CybersecurityPage/CybersecuritePage.module.css";
import layout from "../../EnterprisesPage/EnterprisesPage.module.css";
import dashStyles from "../../CybersecurityPage/AntivirusMspDashboard.module.css";
import styles from "./SupervisionCenterPage.module.css";
import SupervisionFleetSyncModal from "./SupervisionFleetSyncModal";
import ConfirmModal from "../../Misc/ConfirmModal/ConfirmModal";
import { useCheckmkFleetSync } from "../integrations/useCheckmkFleetSync";
import { consumeSupervisionFocus } from "../../EnterprisesPage/impactMap/supervisionFocus";
import { usePersistedUiState } from "../../../utils/persistedUiState";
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
import SupervisionResolvedNotice from "./SupervisionResolvedNotice";
import { findResolvedQueueItem, shouldAnnounceResolved } from "./resolvedNoticeSettings";
import { useSupervisionAlertSound } from "./useSupervisionAlertSound";
import { useSupervisionAlertRules } from "../../../hooks/useSupervisionAlertRules";
import { isAlertSourceSilent } from "./supervisionAlertRulesConfig";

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
/** Avec le flux temps réel branché, le rechargement complet de la file s'espace. */
const QUEUE_REFRESH_LIVE_MS = 120000;

/** Clé de l'état d'écran conservé par utilisateur (onglet, filtres, alerte ouverte…). */
const UI_SCOPE = "supervision_center";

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
  const { user } = useAuthContext();
  // Onglet, filtres, recherche et alerte ouverte survivent au départ vers une autre page.
  const uiUserId = user?.id ?? null;
  // Arrivée depuis une fiche (« Voir dans la supervision ») : la recherche demandée l'emporte.
  const [focus] = useState(() => consumeSupervisionFocus());
  const [activeTab, setActiveTab] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "activeTab",
    "operations",
    (v) => ["operations", "history"].includes(v),
  );
  const [activeAlerts, setActiveAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [alertsError, setAlertsError] = useState(null);
  const [opsSeverityFilter, setOpsSeverityFilter] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "severityFilter",
    "all",
    (v) => typeof v === "string",
  );
  const [opsSearchQuery, setOpsSearchQuery] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "searchQuery",
    "",
    (v) => typeof v === "string",
  );
  useEffect(() => {
    if (!focus?.query) return;
    setOpsSearchQuery(focus.query);
    setActiveTab("operations");
  }, [focus, setOpsSearchQuery, setActiveTab]);
  // Une seule liste (les alertes à prendre en tête) ; « Les miennes » la restreint.
  const [mineOnly, setMineOnly] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "mineOnly",
    false,
    (v) => typeof v === "boolean",
  );
  // Panne de site : une ligne par entreprise dès trois équipements en alerte (menu ⋯).
  const [groupByClient, setGroupByClient] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "groupByClient",
    true,
    (v) => typeof v === "boolean",
  );
  const triageView = mineOnly ? "mine" : "all";
  // Fenêtre « Suivi » ouverte (notes et actions d'une alerte), hors du panneau de l'alerte.
  const [follow, setFollow] = useState(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "selectedItemId",
    null,
  );
  const [maintenanceOpen, setMaintenanceOpen] = usePersistedUiState(
    UI_SCOPE,
    uiUserId,
    "maintenanceOpen",
    false,
    (v) => typeof v === "boolean",
  );
  // Onglet Historique ouvert depuis « Historique de cette alerte » : recherche pré-remplie.
  const [historyQuery, setHistoryQuery] = useState("");
  // Interventions et suites modifiées (flux temps réel) : les vues concernées se rechargent.
  const [workflowRefreshKey, setWorkflowRefreshKey] = useState(0);
  const [exclusions, setExclusions] = useState([]);
  // Période de priorité modifiée sur une fiche entreprise (reçue en direct) : bandeau à jour.
  const [priorityRefreshKey, setPriorityRefreshKey] = useState(0);
  const activePriorities = useActiveClientPriorities(priorityRefreshKey);
  const [mutedClients, setMutedClients] = useState([]);
  const [maintenanceItem, setMaintenanceItem] = useState(null);
  const [triageModalBusy, setTriageModalBusy] = useState(false);
  const [alertActionBusyId, setAlertActionBusyId] = useState(null);
  // Incrémenté quand une alerte se ferme ou se rouvre : le volet recharge l'historique.
  const [historyVersion, setHistoryVersion] = useState(0);
  const [pageGuideOpen, setPageGuideOpen] = useState(false);
  const [arrivals, setArrivals] = useState([]);
  // Alertes de démonstration (« Lancer une alerte test ») : locales, jamais envoyées au serveur.
  const [testAlerts, setTestAlerts] = useState([]);
  // « Créer un ticket » : préremplissage en attente du choix (support, prestation, projet),
  // puis, pour un projet, celui de la fenêtre de création du projet.
  const [ticketDraft, setTicketDraft] = useState(null);
  const [projectDraft, setProjectDraft] = useState(null);
  const { isCommunity } = useVeritasEdition();
  const {
    enabled: soundEnabled,
    blocked: soundBlocked,
    play: playAlertSound,
    toggle: toggleAlertSound,
    preview: previewAlertSound,
    animation: alertAnimation,
    resolvedNotice: resolvedNoticeSettings,
  } = useSupervisionAlertSound();
  // Le flux temps réel ne se réabonne pas quand on coupe ou remet le son.
  const playSoundRef = useRef(playAlertSound);
  playSoundRef.current = playAlertSound;
  // « Alerte résolue » : avis discret dans un coin de l'écran (réglé dans l'administration).
  const [resolvedNotices, setResolvedNotices] = useState([]);
  const resolvedNoticeSettingsRef = useRef(resolvedNoticeSettings);
  resolvedNoticeSettingsRef.current = resolvedNoticeSettings;
  // Règles d'alerte › Par provenance : un outil peut arriver dans la file sans popup ni son.
  const { rules: alertRules, applyRules: applyAlertRules } = useSupervisionAlertRules();
  const alertRulesRef = useRef(alertRules);
  alertRulesRef.current = alertRules;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const knownQueueIdsRef = useRef(null);
  const queueLoadedRef = useRef(false);
  const lastQueueLoadRef = useRef(0);
  const streamLiveRef = useRef(false);
  const visibleQueueRef = useRef([]);
  const openPageGuide = useCallback(() => setPageGuideOpen(true), []);
  useRegisterPageGuide(openPageGuide);
  const { isAdmin, realIsAdmin, can } = usePermissions();
  const canManageAlertRules =
    Boolean(realIsAdmin) ||
    Boolean(isAdmin) ||
    isAdminOrSuperAdminProfile(user?.profile) ||
    can("supervision.manage") ||
    can("admin_panel.supervision_alerts");
  // Prendre, mettre en pause, noter un suivi : « gérer ». Avec « voir », on consulte seulement.
  const canActOnAlerts = Boolean(realIsAdmin) || Boolean(isAdmin) || can("supervision.manage");
  const locale = useAppLocale();
  const localeTag = getLocaleTag(locale);
  const pageCopy = useMemo(() => getSupervisionCenterCopy(locale), [locale]);
  const wcopy = useMemo(() => getSupervisionWorkflowCopy(locale), [locale]);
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
    [locale, setActiveTab],
  );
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
  const allVisibleQueue = useMemo(
    () => enrichedQueue.filter((item) => !item.muted),
    [enrichedQueue],
  );
  // Doublons rattachés automatiquement (même sujet signalé par un outil et par Veritas) :
  // hors de la file, lisibles dans le volet de l'alerte principale.
  const visibleQueue = useMemo(() => {
    const present = new Set(allVisibleQueue.map((item) => String(item.alertId || "")));
    return allVisibleQueue.filter(
      (item) =>
        !(
          item.isMergeChild &&
          item.alertState?.meta?.autoMerged &&
          present.has(String(item.parentAlertId || ""))
        ),
    );
  }, [allVisibleQueue]);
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
  // Après le premier chargement, tout rechargement est silencieux : pas de squelette,
  // pas d'écran d'erreur, la file reste à l'écran (écran TV, aucune interaction).
  const lastAlertsJsonRef = useRef("");
  const loadActiveAlerts = useCallback(async (signal) => {
    lastQueueLoadRef.current = Date.now();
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
      // Flux temps réel branché : il apporte déjà chaque changement, le rechargement complet
      // n'est plus qu'un filet de sécurité (toutes les 2 min au lieu de 30 s).
      if (streamLiveRef.current && Date.now() - lastQueueLoadRef.current < QUEUE_REFRESH_LIVE_MS) {
        return;
      }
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
    const { known, arrived } = detectNewArrivals(knownQueueIdsRef.current, visibleQueue, {
      isSilent: (item) => isAlertSourceSilent(item, alertRulesRef.current),
    });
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

  // Une alerte quitte la file en revenant à la normale : avis « Alerte résolue » s'il est actif.
  const announceResolved = useCallback((item) => {
    if (!shouldAnnounceResolved(item, resolvedNoticeSettingsRef.current)) return;
    const at = Date.now();
    setResolvedNotices((prev) => [
      { key: `${item.id}:${at}`, item, at },
      ...prev.filter((entry) => entry.item.id !== item.id),
    ]);
  }, []);
  const dismissResolvedNotice = useCallback((key) => {
    setResolvedNotices((prev) =>
      prev.map((entry) => (entry.key === key ? { ...entry, leaving: true } : entry)),
    );
    setTimeout(() => setResolvedNotices((prev) => prev.filter((entry) => entry.key !== key)), 340);
  }, []);

  /**
   * « Lancer une alerte test » : une fausse alerte critique arrive dans la file comme une
   * vraie (popup, son, ligne animée), puis repart seule en retombant comme une vraie (avis
   * « Alerte résolue », son de résolution). Rien n'est écrit en base.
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
    setTimeout(() => {
      const shownItem = findResolvedQueueItem({ queueItemId: id }, visibleQueueRef.current);
      setTestAlerts((prev) => prev.filter((a) => a.id !== id));
      if (!shownItem) return;
      playSoundRef.current?.("supervision_resolved");
      announceResolved(shownItem);
    }, TEST_ALERT_MS);
  }, [n2.testAlert, announceResolved]);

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

  const refreshHistory = useCallback(() => setHistoryVersion((v) => v + 1), []);
  const showOperationsTab = useCallback(() => setActiveTab("operations"), [setActiveTab]);
  const refreshAfterFleetSync = useCallback(() => {
    refreshLiveQueue();
    refreshHistory();
  }, [refreshLiveQueue, refreshHistory]);
  const fleetSync = useCheckmkFleetSync({
    enabled: checkmkIntegrationEnabled,
    copy: pageCopy.fleetSync,
    onQueueRefresh: refreshLiveQueue,
    onFinished: refreshAfterFleetSync,
    onStart: showOperationsTab,
  });
  const { syncStatus, progress: fleetSyncProgress } = fleetSync;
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
        // Les événements temps réel n'emportent pas toujours le résumé d'intervention.
        const merged =
          idx >= 0 &&
          !("intervention" in alert) &&
          alert.interventionId === next[idx].interventionId
            ? { ...alert, intervention: next[idx].intervention }
            : alert;
        if (idx >= 0) next[idx] = merged;
        else next.unshift(merged);
        return next;
      });
    },
    [loadActiveAlerts],
  );
  useEffect(() => {
    const unsubscribe = subscribeSupervisionAlertStream({
      onEvent: (payload) => {
        // Message trop gros pour passer entre serveurs : on recharge la file entière.
        if (payload?.type === "resync") {
          loadActiveAlerts();
          refreshHistory();
          return;
        }
        // Entreprise mise en sourdine ou réactivée : ses alertes disparaissent ou reviennent.
        if (payload?.type === "client_mute") {
          loadActiveAlerts();
          loadExclusions();
          return;
        }
        // Période de priorité posée ou retirée : tri, badges et bandeau suivent.
        if (payload?.type === "client_priority") {
          loadActiveAlerts();
          setPriorityRefreshKey((key) => key + 1);
          return;
        }
        if (payload?.type === "intervention" || payload?.type === "followup") {
          setWorkflowRefreshKey((key) => key + 1);
          if (payload.type === "intervention") loadActiveAlerts();
          return;
        }
        if (payload?.type !== "alert" || !payload.alert) return;
        // L'alerte telle qu'elle est affichée, avant que la file ne la retire.
        const shownItem = findResolvedQueueItem(payload.alert, visibleQueueRef.current);
        applyAlertResult(payload);
        // Retour à la normale constaté par la supervision (pas un clic d'un technicien, ni la
        // fermeture des alertes d'un périphérique supprimé).
        if (
          payload.action === "resolved" &&
          !payload.actorUserId &&
          payload.alert.meta?.autoResolveReason !== "equipment_deleted" &&
          !isAlertSourceSilent(payload.alert, alertRulesRef.current)
        ) {
          playSoundRef.current?.("supervision_resolved");
          if (shownItem) announceResolved(shownItem);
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
      onOpen: () => {
        streamLiveRef.current = true;
      },
      onClose: () => {
        streamLiveRef.current = false;
      },
      // Coupure réseau ou redémarrage du serveur : on rattrape sans recharger la page.
      onReconnect: () => {
        loadActiveAlerts();
        loadExclusions();
      },
    });
    return () => {
      streamLiveRef.current = false;
      unsubscribe();
    };
  }, [applyAlertResult, refreshHistory, loadActiveAlerts, loadExclusions, announceResolved]);
  /** Ouvre la fenêtre « Suivi » d'une alerte. */
  const openFollow = useCallback((item, intervention = null) => {
    const it = intervention || item?.intervention || null;
    const interventionId = it?.id || item?.interventionId || null;
    if (!interventionId) return;
    setFollow({
      interventionId,
      number: it?.number ?? null,
      title: item?.title || "",
      deviceName:
        item?.equipment?.name || item?.alertState?.meta?.equipmentName || item?.hostName || null,
      clientName: item?.clientName || null,
    });
  }, []);
  /**
   * « Créer un suivi » : l'alerte rejoint un suivi (celui déjà ouvert sur l'équipement, sinon
   * un nouveau) et sa fenêtre s'ouvre pour y noter ce que l'on fait.
   */
  const takeAlert = useCallback(
    async (item, { select = true } = {}) => {
      if (!item?.id || item.isTest) return null;
      setAlertActionBusyId(item.id);
      try {
        const result = await takeSupervisionAlert(item);
        applyAlertResult(result);
        toast.success(result?.created ? wcopy.toasts?.taken : wcopy.toasts?.joined);
        if (select) openFollow(item, result?.intervention || null);
        setWorkflowRefreshKey((key) => key + 1);
        return result;
      } catch (err) {
        toast.error(err?.message || pageCopy.ops?.toasts?.actionFailed || "Error");
        return null;
      } finally {
        setAlertActionBusyId(null);
      }
    },
    [applyAlertResult, openFollow, pageCopy.ops?.toasts, wcopy.toasts],
  );
  const handleAckAlert = useCallback((item) => takeAlert(item), [takeAlert]);
  /**
   * « Rafraîchir le statut » : Checkmk relit l'équipement de cette alerte seulement, sans
   * attendre la synchro de tout le parc. Le message dit ce que Checkmk a répondu.
   */
  const refreshAlert = useCallback(
    async (item) => {
      if (!item?.id || item.isTest) return;
      const t = pageCopy.ops?.toasts || {};
      setAlertActionBusyId(item.id);
      try {
        const { alert } = await refreshSupervisionAlert(item);
        if (alert && alert.status === "closed") {
          applyAlertResult(alert);
          refreshHistory();
          toast.success(t.refreshResolved);
        } else if (alert?.recoveringSince) {
          toast.success(t.refreshRecovering);
        } else {
          toast.info(t.refreshed);
        }
        // Fraîcheur (« Données périmées »), dernière synchro : recalculées par le serveur.
        loadActiveAlerts();
      } catch (err) {
        const detail = err?.message || "";
        const message =
          err?.code === "not_linked"
            ? t.refreshNotLinked
            : err?.code === "host_not_found"
              ? interpolate(t.refreshHostNotFound || "{host}", {
                  host: item.hostName || item.equipment?.name || "",
                })
              : err?.code === "checkmk_timeout" || err?.code === "checkmk_unreachable"
                ? interpolate(t.refreshUnreachable || "{detail}", { detail })
                : interpolate(t.refreshFailed || "{detail}", { detail });
        toast.error(message || detail || t.actionFailed || "Error");
      } finally {
        setAlertActionBusyId(null);
      }
    },
    [applyAlertResult, loadActiveAlerts, pageCopy.ops?.toasts, refreshHistory],
  );
  /**
   * « Clore l'alerte » (administrateurs) : une alerte qu'aucun outil ne fermera plus, par
   * exemple celle d'un périphérique supprimé. Confirmée d'abord dans une fenêtre.
   */
  const [closeItem, setCloseItem] = useState(null);
  const [closingAlert, setClosingAlert] = useState(false);
  const confirmForceClose = useCallback(async () => {
    const item = closeItem;
    if (!item || closingAlert) return;
    const fc = n2.forceClose || {};
    setClosingAlert(true);
    try {
      const result = await closeSupervisionAlert(item);
      applyAlertResult(result);
      refreshHistory();
      toast.success(fc.done);
      setCloseItem(null);
    } catch (err) {
      if (err?.code === "already_closed") {
        // Fermée entre-temps (par l'outil ou un collègue) : rien de plus à faire.
        loadActiveAlerts();
        setCloseItem(null);
      } else {
        toast.error(interpolate(fc.failed || "{detail}", { detail: err?.message || "" }));
      }
    } finally {
      setClosingAlert(false);
    }
  }, [closeItem, closingAlert, n2.forceClose, applyAlertResult, refreshHistory, loadActiveAlerts]);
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

  const handleConfirmMaintenance = useCallback(
    async (payload) => {
      const item = maintenanceItem;
      if (!item) return;
      setTriageModalBusy(true);
      setAlertActionBusyId(item.id);
      try {
        // La pause exclut le service (ou l'équipement) : à la synchro suivante l'outil ne le
        // remonte plus et l'alerte se résout ; elle revient si le problème est là à la fin.
        await upsertExclusionFromPayload(payload?.exclusion);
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
    [loadExclusions, maintenanceItem, pageCopy.ops?.toasts, upsertExclusionFromPayload],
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
  /** Fiche de l'entreprise de l'alerte (clic du milieu : onglet en arrière-plan). */
  const handleOpenClient = useCallback(
    (item, options = {}) => {
      if (!item?.clientId) return;
      onNavigate?.(
        "ContratDetail",
        { clientId: item.clientId, name: item.clientName || "" },
        options.background ? { background: true } : undefined,
      );
    },
    [onNavigate],
  );
  /** « Historique de cette alerte » : l'onglet Historique, filtré sur l'alerte. */
  const openHistoryDrawer = useCallback(
    (query) => {
      setHistoryQuery(typeof query === "string" ? query : "");
      // Le volet reste ouvert : en revenant sur les alertes, on retrouve l'alerte consultée.
      setActiveTab("history");
    },
    [setHistoryQuery, setActiveTab],
  );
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
      const navOptions = payload.background ? { background: true } : undefined;
      // « Créer un ticket » › Projet : l'alerte est reliée au projet.
      if (kind === "project") {
        onNavigate?.(
          "ProjectDetail",
          { projectId: String(ticketId), id: ticketId, name: item?.title || "" },
          navOptions,
        );
        return;
      }
      const isSales =
        kind === "prestation" || kind === "presta" || kind === "sales" || kind === "installation";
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
  const [tvMode, setTvMode] = useState(false);
  // Mode TV (écran tactile) : alerte touchée, à part de celle du volet de la page.
  const [tvSelectedId, setTvSelectedId] = useState(null);
  // Calque plein écran du mode TV : les fenêtres (suivi, pause) s'y ouvrent pour rester visibles.
  const [tvRoot, setTvRoot] = useState(null);
  const exitTvMode = useCallback(() => {
    setTvMode(false);
    setTvSelectedId(null);
  }, []);
  const closeTvDetail = useCallback(() => setTvSelectedId(null), []);
  const tvSelectedItem = useMemo(
    () =>
      !tvMode || tvSelectedId == null
        ? null
        : visibleQueue.find((item) => String(item.id) === String(tvSelectedId)) || null,
    [tvMode, visibleQueue, tvSelectedId],
  );
  // Alerte retombée pendant qu'on la regardait : le volet se ferme et ne revient pas seul.
  useEffect(() => {
    if (tvSelectedId != null && !tvSelectedItem) setTvSelectedId(null);
  }, [tvSelectedId, tvSelectedItem]);
  /**
   * « Créer un ticket » : fenêtre à trois blocs (support, prestation, projet) pour une alerte
   * ou pour les alertes d'un suivi. Le ticket est prérempli, puis relié aux alertes.
   */
  const ticketTargets = useMemo(
    () =>
      TICKET_TARGETS.filter((target) => {
        if (target === "support") return can("tickets.create");
        // Prestations et projets : édition Pro seulement.
        if (isCommunity) return false;
        return target === "prestation" ? can("sales.create") : can("projects.edit");
      }),
    [can, isCommunity],
  );
  const openCreateTicket = useCallback(
    (items, options = {}) =>
      setTicketDraft(buildAlertTicketPrefill(items, { locale, localeTag, ...options })),
    [locale, localeTag],
  );
  const chooseTicketTarget = useCallback(
    (target) => {
      const draft = ticketDraft;
      setTicketDraft(null);
      if (!draft) return;
      // Formulaire de création (page ou fenêtre du projet) : hors du plein écran du mode TV.
      if (tvMode) exitTvMode();
      if (target === "project") {
        setProjectDraft(draft);
        return;
      }
      const supervisionLink = { queueItemIds: draft.queueItemIds };
      if (target === "prestation") {
        onNavigate?.("TicketSalesCreate", {
          kind: "prestation",
          clientId: draft.clientId,
          equipmentId: draft.equipmentId,
          title: draft.title,
          description: draft.description,
          supervisionLink,
        });
        return;
      }
      onNavigate?.("TicketCreate", {
        type: "incident",
        clientId: draft.clientId,
        equipmentId: draft.equipmentId,
        equipmentName: draft.equipmentName,
        title: draft.title,
        description: draft.description,
        supervisionLink,
      });
    },
    [ticketDraft, tvMode, exitTvMode, onNavigate],
  );
  const handleProjectCreated = useCallback(
    async (project) => {
      const draft = projectDraft;
      if (!project?.id || !draft) return;
      invalidateProjectsPageCache();
      const toasts = pageCopy.ops?.toasts || {};
      // Le nom du projet tient lieu de numéro : le volet de l'alerte l'affiche.
      const { failed } = await linkSupervisionAlertsToTicket(draft.queueItemIds, {
        ticketId: project.id,
        kind: "project",
        number: project.name || null,
      });
      if (failed) {
        toast.warning(toasts.ticketLinkFailed || "Projet créé, mais non relié à l’alerte");
      } else {
        toast.success(toasts.projectLinked || "Projet créé et relié à l’alerte");
      }
      loadActiveAlerts();
    },
    [projectDraft, pageCopy.ops?.toasts, loadActiveAlerts],
  );
  const detailHandlers = {
    onAck: canActOnAlerts ? handleAckAlert : undefined,
    onCreateTicket:
      canActOnAlerts && ticketTargets.length ? (item) => openCreateTicket([item]) : undefined,
    onOpenTicket: (item) => handleOpenLinkedTicket(item),
    onOpenDevice: (item, options = {}) => handleOpenQueueItem(item, options),
    onOpenClient: handleOpenClient,
    onOpenHistory: openHistoryDrawer,
    onMaintenance: canActOnAlerts ? (item) => setMaintenanceItem(item) : undefined,
    onRefresh: canActOnAlerts && !isCommunity ? refreshAlert : undefined,
    onForceClose: isAdmin ? (item) => setCloseItem(item) : undefined,
    onOpenFollow: (item) => openFollow(item),
    onInterventionChanged: () => loadActiveAlerts(),
  };
  /**
   * Mode TV : ce qui mène à une autre page (équipement, entreprise, ticket, historique) quitte
   * d'abord le plein écran ; le reste (suivi, pause) s'ouvre par-dessus, sans le quitter.
   */
  const leavingTv = (open) =>
    open
      ? (target, options) => {
          if (!options?.background) exitTvMode();
          open(target, options);
        }
      : undefined;
  const tvDetailHandlers = {
    ...detailHandlers,
    onOpenTicket: leavingTv(detailHandlers.onOpenTicket),
    onOpenDevice: leavingTv(detailHandlers.onOpenDevice),
    onOpenClient: leavingTv(detailHandlers.onOpenClient),
    onOpenHistory: leavingTv(detailHandlers.onOpenHistory),
  };

  const tb = n2.toolbar || {};
  const syncRunning = fleetSync.running;
  const syncFinished = fleetSync.finished;
  const goToAdmin = (tab) => {
    // Lu par AdminPanel à l'ouverture : arrive directement sur la bonne page.
    try {
      sessionStorage.setItem("veritas_admin_nav", JSON.stringify({ tab }));
    } catch {
      /* stockage indisponible : l'administration s'ouvre sur sa première section */
    }
    // L'adresse porte aussi la page (/admin/<page>) : c'est elle qui fait foi à l'arrivée.
    onNavigate?.("Admin", { tab });
  };
  // Menu ⋯ de la barre (même menu que le « Plus » des fiches) : sections et une ligne
  // d'explication par action.
  const toolbarMenuItems = [
    { type: "divider", title: tb.groupAlerts },
    {
      key: "group-by-client",
      icon: "mdi:office-building-outline",
      label: tb.groupByClient || "Regrouper par entreprise",
      hint: tb.groupByClientHint,
      checked: Boolean(groupByClient),
      status: groupByClient ? tb.groupByClientOn || "Activé" : null,
      onClick: () => setGroupByClient((value) => !value),
    },
    {
      key: "test-alert",
      animId: "alerts",
      icon: "mdi:bell-ring-outline",
      label: tb.testAlert || "Lancer une alerte test",
      hint: tb.testAlertHint,
      onClick: launchTestAlert,
    },
    {
      key: "rules",
      icon: "mdi:bell-cog-outline",
      label: n2.rulesLink,
      hint: tb.rulesHint,
      hidden: !canManageAlertRules,
      // Alert rules are set up in Veritas Pro (Community runs on the defaults).
      pro: isCommunity,
      onClick: isCommunity
        ? () => notifyProFeature(n2.rulesLink, "adminSupervisionAlerts")
        : () => setRulesOpen(true),
    },
    {
      key: "sounds",
      icon: "mdi:music-note-outline",
      label: tb.sounds || "Paramètres des alertes",
      hint: tb.soundsHint,
      hidden: !canManageAlertRules,
      pro: isCommunity,
      onClick: isCommunity
        ? () => notifyProFeature(tb.sounds || "Sons", "adminNotificationSounds")
        : () => goToAdmin("notification-sounds"),
    },
    { type: "divider", title: tb.groupPage },
    {
      key: "hard-reload",
      animId: "rmm",
      icon: "mdi:refresh",
      label: tb.hardReload || "Recharger la page",
      hint: tb.hardReloadHint,
      onClick: hardReloadPage,
    },
  ];

  /*
   * Actions de droite, toutes au même gabarit : historique · une seule pastille de synchro
   * (dernière synchro, progression, ou fin) · son. Le reste est dans le menu ⋯.
   */
  const pageToolbarActions = (
    <div className={styles.toolbarCluster} data-guide="supervision-hero">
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
              if (syncRunning) fleetSync.setExpanded(true);
              else if (syncFinished) fleetSync.dismiss();
              else fleetSync.start();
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

      <SmartTooltip content={n2.tv?.openHint || n2.tv?.open}>
        <button
          type="button"
          className={`${kit.btnSquare} ${kit.btnSquareSecondary}`}
          onClick={() => {
            setSelectedItemId(null);
            setMaintenanceOpen(false);
            setTvMode(true);
          }}
          aria-label={n2.tv?.open || "Mode TV"}
        >
          <Icon icon="mdi:television" aria-hidden />
        </button>
      </SmartTooltip>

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

  // Onglets du centre, en tête de la barre de chaque vue (dans la carte).
  const tabsNode = (
    <div
      className={`${wstyles.mainTabs} ${wstyles.mainTabsCompact}`}
      role="tablist"
      aria-label={wcopy.tabs?.aria}
      data-guide="supervision-tabs"
    >
      <UiKitSlidingIndicator
        variant="none"
        memoryKey="supervision-center-tabs"
        className={wstyles.mainTabIndicator}
      />
      {[
        {
          id: "operations",
          label: wcopy.tabs?.alerts,
          count: viewCounts.todo,
          alert: viewCounts.todo > 0,
        },
        { id: "history", label: wcopy.tabs?.history, count: null },
      ].map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          className={`${wstyles.mainTab} ${activeTab === tab.id ? wstyles.mainTabActive : ""}`}
          onClick={() => {
            if (tab.id === "history") setHistoryQuery("");
            setActiveTab(tab.id);
          }}
        >
          {tab.label}
          {tab.count != null ? (
            <span className={`${wstyles.tabCount} ${tab.alert ? wstyles.tabCountAlert : ""}`}>
              {tab.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );

  const tvNode = tvMode ? (
    <SupervisionTvView
      copy={n2.tv}
      title={n2.tv?.title || pageCopy.pageTitle}
      counts={severityCounts}
      syncLabel={checkmkIntegrationEnabled && syncStatus ? syncLabel : ""}
      syncLate={freshness.state === "late"}
      empty={!filteredQueue.length}
      items={filteredQueue}
      ageUnits={n2.age}
      localeTag={localeTag}
      onExit={exitTvMode}
      onRootNode={setTvRoot}
      holdDetail={Boolean(follow || maintenanceItem)}
      onCloseDetail={closeTvDetail}
      detail={
        tvSelectedItem ? (
          <SupervisionAlertDetailPanel
            key={tvSelectedItem.id}
            tv
            item={tvSelectedItem}
            n2={n2}
            w={wcopy}
            localeTag={localeTag}
            currentUserId={currentUserId}
            historyVersion={historyVersion}
            mergedAlerts={allVisibleQueue.filter(
              (child) =>
                child.isMergeChild &&
                tvSelectedItem.alertId &&
                String(child.parentAlertId) === String(tvSelectedItem.alertId),
            )}
            busy={alertActionBusyId === tvSelectedItem.id}
            handlers={tvDetailHandlers}
            onClose={closeTvDetail}
          />
        ) : null
      }
      priorityBanner={
        <SupervisionPriorityBanner
          tv
          priorities={activePriorities}
          copy={n2.priority}
          localeTag={localeTag}
        />
      }
    >
      <SupervisionOpsQueue
        tvMode
        items={filteredQueue}
        selectionItems={visibleQueue}
        kpi={severityCounts}
        severityFilter={opsSeverityFilter}
        view={triageView}
        currentUserId={currentUserId}
        n2={n2}
        searchQuery={opsSearchQuery}
        selectedId={tvSelectedItem?.id ?? null}
        onSelectItem={(item) =>
          setTvSelectedId((id) => (String(id) === String(item.id) ? null : item.id))
        }
        onAck={canActOnAlerts ? handleAckAlert : undefined}
        onOpenFollow={(item) => openFollow(item)}
        busyId={alertActionBusyId}
        localeTag={localeTag}
        copy={pageCopy.ops}
        animateNewRows
        groupByClient={groupByClient}
      />
    </SupervisionTvView>
  ) : null;

  // Premier chargement : la vraie page s'affiche, seules les lignes de la file sont en skeleton.
  const showBootLoader = loading && !queueLoadedRef.current;
  return (
    <div className={`${cyberStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={cyberStyles.mspLayout}>
        <div className={`${cyberStyles.mspMain} ${styles.pageColumn}`}>
          <main
            className={`${cyberStyles.mspContent} ${cyberStyles.mspContentList} ${layout.contentNoHero}`}
          >
            <h1 className={layout.srOnly}>{pageCopy.pageTitle}</h1>
            {tvNode}
            <div
              className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${styles.contentShell}`}
            >
              {activeTab === "operations" && !error ? (
                <div
                  className={`${dashStyles.dashboard} ${styles.dashboard} ${styles.tabFadeIn}`}
                  data-guide="supervision-ops"
                >
                  <div className={`${cyberStyles.tabContent} ${styles.content}`}>
                    <SupervisionPriorityBanner
                      priorities={activePriorities}
                      copy={n2.priority}
                      localeTag={localeTag}
                      onOpenClient={onNavigate ? handleOpenClient : undefined}
                    />
                    <div
                      className={`${styles.opsSplit} ${!sidePanel ? styles.opsSplitCollapsed : ""}`}
                    >
                      <div className={styles.opsMain}>
                        <SupervisionOpsQueue
                          loading={showBootLoader}
                          items={filteredQueue}
                          selectionItems={visibleQueue}
                          kpi={severityCounts}
                          severityFilter={opsSeverityFilter}
                          view={triageView}
                          viewCounts={viewCounts}
                          mineOnly={mineOnly}
                          onToggleMine={() => setMineOnly((value) => !value)}
                          leading={tabsNode}
                          compact={Boolean(sidePanel)}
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
                          onOpenClient={onNavigate ? handleOpenClient : undefined}
                          onOpenTicket={handleOpenLinkedTicket}
                          onAck={canActOnAlerts ? handleAckAlert : undefined}
                          onOpenFollow={(item) => openFollow(item)}
                          onMaintenance={
                            canActOnAlerts ? (item) => setMaintenanceItem(item) : undefined
                          }
                          onRefresh={
                            // « Rafraîchir le statut » relit Checkmk, intégration Pro.
                            canActOnAlerts && !isCommunity ? refreshAlert : undefined
                          }
                          onOpenHistory={openHistoryDrawer}
                          busyId={alertActionBusyId}
                          localeTag={localeTag}
                          copy={pageCopy.ops}
                          animateNewRows
                          groupByClient={groupByClient}
                          toolbarActions={pageToolbarActions}
                          toolbarMenuItems={toolbarMenuItems}
                        />
                      </div>
                      <div
                        className={`${styles.opsSide} ${sidePanel === "detail" ? styles.opsSideWide : ""}`}
                        aria-hidden={!sidePanel}
                      >
                        {sidePanel === "detail" ? (
                          <SupervisionAlertDetailPanel
                            key={selectedItem.id}
                            item={selectedItem}
                            n2={n2}
                            w={wcopy}
                            localeTag={localeTag}
                            currentUserId={currentUserId}
                            historyVersion={historyVersion}
                            mergedAlerts={allVisibleQueue.filter(
                              (child) =>
                                child.isMergeChild &&
                                selectedItem.alertId &&
                                String(child.parentAlertId) === String(selectedItem.alertId),
                            )}
                            busy={alertActionBusyId === selectedItem.id}
                            handlers={detailHandlers}
                            onClose={() => setSelectedItemId(null)}
                          />
                        ) : sidePanel === "maintenance" ? (
                          <SupervisionMaintenanceSidebar
                            exclusions={exclusions}
                            mutedClients={mutedClients}
                            onUnmuteClient={canActOnAlerts ? handleUnmuteClient : undefined}
                            localeTag={localeTag}
                            copy={pageCopy.ops?.maintenanceSidebar || {}}
                            onOpenDevice={onEquipmentOpen}
                            onEndExclusion={canActOnAlerts ? handleEndExclusion : undefined}
                            onClose={() => setMaintenanceOpen(false)}
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
              {activeTab === "history" && !error ? (
                <div
                  className={`${layout.panelCard} ${styles.workflowPanel} ${styles.tabFadeIn}`}
                  data-guide="supervision-history"
                >
                  <SupervisionHistoryTab
                    leading={tabsNode}
                    copy={wcopy}
                    localeTag={localeTag}
                    currentUserId={currentUserId}
                    refreshKey={workflowRefreshKey}
                    initialQuery={historyQuery}
                    toolbarActions={pageToolbarActions}
                    onOpenDevice={(alert, options) =>
                      handleOpenQueueItem(
                        {
                          equipmentId: alert.equipmentId,
                          clientId: alert.clientId,
                          equipmentName: alert.meta?.equipmentName || null,
                        },
                        options,
                      )
                    }
                    onOpenClient={onNavigate ? handleOpenClient : undefined}
                  />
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
      <SupervisionResolvedNotice
        notices={resolvedNotices}
        settings={resolvedNoticeSettings}
        copy={n2.resolvedNotice}
        localeTag={localeTag}
        onDismiss={dismissResolvedNotice}
      />
      <SupervisionRulesModal
        open={rulesOpen}
        title={n2.rulesLink}
        subtitle={n2.rulesSubtitle}
        closeLabel={n2.rulesClose}
        onSaved={(saved) => {
          // Popup et son par provenance : pris en compte tout de suite dans cette page.
          applyAlertRules?.(saved);
          // Le serveur ferme les alertes des types et outils coupés juste après l'enregistrement.
          window.setTimeout(() => loadActiveAlerts(), 1500);
        }}
        onClose={() => setRulesOpen(false)}
      />
      <SupervisionFollowModal
        follow={follow}
        copy={wcopy}
        localeTag={localeTag}
        currentUserId={currentUserId}
        refreshKey={workflowRefreshKey}
        readOnly={!canActOnAlerts}
        container={tvMode ? tvRoot : null}
        touch={tvMode}
        onChanged={() => loadActiveAlerts()}
        onCreateTicket={
          canActOnAlerts && ticketTargets.length
            ? ({ intervention, alerts }) => {
                setFollow(null);
                openCreateTicket(
                  alerts.map((alert) => ({
                    ...alert,
                    clientName: alert.clientName || intervention?.clientName,
                  })),
                  { title: intervention?.title },
                );
              }
            : undefined
        }
        onClose={() => setFollow(null)}
      />
      <SupervisionCreateTicketModal
        open={Boolean(ticketDraft)}
        subtitle={ticketDraft?.title || ""}
        alertCount={ticketDraft?.queueItemIds?.length || 1}
        targets={ticketTargets}
        container={tvMode ? tvRoot : null}
        onChoose={chooseTicketTarget}
        onClose={() => setTicketDraft(null)}
      />
      <ProjectFormModal
        open={Boolean(projectDraft)}
        initialValues={
          projectDraft
            ? {
                client_id: projectDraft.clientId,
                client_name: projectDraft.clientName || "",
                name: projectDraft.title,
                description: projectDraft.description,
              }
            : null
        }
        lockClient={Boolean(projectDraft?.clientId)}
        onSaved={handleProjectCreated}
        onClose={() => setProjectDraft(null)}
      />
      <SupervisionPauseModal
        open={Boolean(maintenanceItem)}
        item={maintenanceItem}
        busy={triageModalBusy}
        container={tvMode ? tvRoot : null}
        onConfirm={handleConfirmMaintenance}
        onClose={() => {
          if (triageModalBusy) return;
          setMaintenanceItem(null);
        }}
      />
      <ConfirmModal
        open={Boolean(closeItem)}
        title={n2.forceClose?.title}
        message={
          closeItem ? (
            <>
              <strong>{closeItem.title}</strong>
              {closeItem.equipment?.name || closeItem.clientName
                ? ` · ${[closeItem.equipment?.name, closeItem.clientName].filter(Boolean).join(" · ")}`
                : ""}
              <br />
              {n2.forceClose?.message}
            </>
          ) : null
        }
        confirmLabel={n2.forceClose?.confirm}
        icon="mdi:close-circle-outline"
        loading={closingAlert}
        container={tvMode ? tvRoot : null}
        onConfirm={confirmForceClose}
        onClose={() => {
          if (!closingAlert) setCloseItem(null);
        }}
      />
      <PageGuideTour
        open={pageGuideOpen}
        steps={guideSteps}
        title={pageCopy.guide?.tourTitle}
        locale={locale}
        onClose={() => setPageGuideOpen(false)}
      />
      <SupervisionFleetSyncModal
        active={fleetSync.active}
        expanded={fleetSync.expanded}
        startKey={fleetSync.startKey}
        startedBy={user?.username || user?.email || null}
        copy={pageCopy.fleetSync || {}}
        onMinimize={() => fleetSync.setExpanded(false)}
        onExpand={() => fleetSync.setExpanded(true)}
        onDismiss={fleetSync.dismiss}
        onRunChange={fleetSync.handleProgress}
        onFinished={fleetSync.handleFinished}
      />
    </div>
  );
}
