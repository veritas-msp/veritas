import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Icon } from "@iconify/react";
import layout from "../EnterprisesPage/EnterprisesPage.module.css";
import {
  UiKitCrmListToolbar,
  UiKitScrollFadeShell,
  uiKitLayoutsStyles as finderKit,
  useFinderNavIndicator,
} from "../UiKit";
import ActivityStatusSegmented from "../shared/ActivityStatusSegmented/ActivityStatusSegmented";
import { SkeletonBone } from "../Misc/Skeleton/PageSkeleton";
import { Calendar, momentLocalizer } from "react-big-calendar";
import withDragAndDrop from "react-big-calendar/lib/addons/dragAndDrop";
import moment from "moment";
import "moment/dist/locale/fr";
import "moment/dist/locale/en-gb";
import "moment/dist/locale/de";
import "moment/dist/locale/it";
import "moment/dist/locale/es";
import "react-big-calendar/lib/css/react-big-calendar.css";
import "react-big-calendar/lib/addons/dragAndDrop/styles.css";
import "./planningDragFeedback.css";
import styles from "./PlanningPage.module.css";
import PlanningEventFormModal from "./PlanningEventFormModal";
import PlanningEventHoverCard from "./PlanningEventHoverCard";
import PlanningWeekResourceView from "./PlanningWeekResourceView";
import PlanningMultiMonthView from "./PlanningMultiMonthView";
import PlanningMonthEventBar from "./PlanningMonthEventBar";
import PlanningAgendaView from "./PlanningAgendaView";
import PlanningTourView from "./tours/PlanningTourView";
import { planningEventStyleGetter } from "./planningEventStyles";
import {
  getAgentColor,
  getPlanningEventColors,
  getEventPrimaryAgentId,
} from "./planningAgentColors";
import { getPlanningEventTypeIcon } from "./planningEventTypes";
import {
  applyLocalEventMove,
  buildEventMovePayload,
  computeMovedAllDayRange,
  computeMovedTimedRange,
  computeMonthDropRange,
  getPlanningEventId,
  isPlanningEventDraggable,
} from "./planningEventMove";
import { resolvePlanningEventClientId } from "../../utils/tickets/ticketReminderEvent";
import {
  formatPlanningDateTime,
  parsePlanningDateTime,
  planningMoment,
} from "../../utils/planning/planningDateTime";
import { syncSalesPmTaskFromPlanningEvent } from "../../utils/tickets/salesTaskPlanningEvent";
import SmartTooltip from "../SmartTooltip";
import { createEvent, fetchEvents, updateEvent, deleteEvent } from "../../api/planning/events";
import { getAllCampaigns } from "../../api/campaigns";
import { fetchClientsList, fetchClientModules } from "../../api/clients/clients";
import { fetchUsers } from "../../api/platform/users";
import { getUserSetting, saveUserSetting } from "../../api/platform/userSettings";
import { fetchTeamsForPlanning } from "../../api/platform/teams";
import { useAuthContext } from "../../contexts/AuthContext";
import { usePermissions } from "../../contexts/PermissionsContext";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getPlanningPageCopy } from "./planningPageI18n";
import { getPlanningEventFormCopy } from "./planningEventFormI18n";
import { getPlanningEventHoverCardCopy } from "./planningEventHoverCardI18n";
import { usePlanningEventTypes } from "./usePlanningEventTypes";
import { createDefaultEventForm } from "./usePlanningEventFormModal";
import {
  applyEventFormFieldChange,
  defaultNewEventSchedule,
  scheduleForDay,
  scheduleFromSlotSelection,
} from "./planningSlotSelection";
import { toast } from "react-toastify";
import API_BASE_URL from "../../config";
import mspStyles from "../CybersecurityPage/CybersecuritePage.module.css";
import { createTrackedAbortController } from "../../utils/pageLoadAbort";
import {
  resolveEnterpriseIcon,
  resolveEnterpriseIconColor,
} from "../EnterprisesPage/enterpriseIconChoices";
import { askConfirm } from "../Misc/PromptDialog/askText";
const PLANNING_CLIENTS_CACHE_KEY = "planning_clients_list_cache_v1";
const PLANNING_CLIENTS_PREVIEW_LIMIT = 6;
const PLANNING_CLIENTS_SEARCH_LIMIT = 40;
const PLANNING_CLIENTS_CACHE_TTL_MS = 5 * 60 * 1000;
const PLANNING_CLIENT_MODULES_CACHE_KEY = "planning_client_modules_cache_v1";
const PLANNING_CLIENT_MODULES_CACHE_TTL_MS = 5 * 60 * 1000;
const PLANNING_PREFERENCES_SETTING = "planning_pinned_agents";
const PLANNING_VIEWS = new Set(["month", "week", "day", "agenda", "tour"]);
function normalizePinnedAgentIds(value, fallbackUserId) {
  const raw = Array.isArray(value) ? value : Array.isArray(value?.agentIds) ? value.agentIds : [];
  const ids = raw.map(String).filter(Boolean);
  if (ids.length > 0) return ids;
  return fallbackUserId ? [String(fallbackUserId)] : [];
}
function normalizePinnedTeamIds(value) {
  const raw =
    value && typeof value === "object" && !Array.isArray(value) && Array.isArray(value.teamIds)
      ? value.teamIds
      : [];
  return raw.map(String).filter(Boolean);
}
function normalizePlanningPreferences(value, fallbackUserId) {
  const agentIds = normalizePinnedAgentIds(value, fallbackUserId);
  const teamIds = normalizePinnedTeamIds(value);
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const selectedRaw = Array.isArray(raw.selectedAgentIds) ? raw.selectedAgentIds : agentIds;
  const selectedAgentIds = selectedRaw.map(String).filter(Boolean);
  const view = PLANNING_VIEWS.has(raw.view) ? raw.view : "month";
  const monthsNum = Number(raw.monthsShown);
  const monthsShown = [1, 2, 3].includes(monthsNum) ? monthsNum : 3;
  const tourTechnicianId =
    typeof raw.tourTechnicianId === "string" && raw.tourTechnicianId.trim()
      ? raw.tourTechnicianId.trim()
      : fallbackUserId
        ? String(fallbackUserId)
        : null;
  return {
    agentIds,
    teamIds,
    selectedAgentIds: selectedAgentIds.length > 0 ? selectedAgentIds : agentIds,
    view,
    monthsShown,
    tourTechnicianId,
  };
}
const EVENT_META_MARKER = "<!--VERITAS_EVENT_META:";
const planningClientModulesMemoryCache = new Map();
function safeEncodeMeta(obj) {
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  } catch {
    return null;
  }
}
function safeDecodeMeta(encoded) {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(encoded))));
  } catch {
    return null;
  }
}
function parseEventDescription(rawDescription) {
  const raw = (rawDescription || "").toString();
  const markerIndex = raw.indexOf(EVENT_META_MARKER);
  let text = raw;
  let meta = null;
  if (markerIndex !== -1) {
    const endIndex = raw.indexOf("-->", markerIndex);
    if (endIndex !== -1) {
      const encoded = raw.slice(markerIndex + EVENT_META_MARKER.length, endIndex).trim();
      meta = safeDecodeMeta(encoded);
      text = raw.slice(0, markerIndex).trimEnd();
      meta = meta && typeof meta === "object" ? meta : null;
    }
  }
  // Plain-text sales-task ticket sentinel (survives HTML-comment stripping)
  if (/VERITAS_TICKET:/i.test(raw)) {
    const match = raw.match(
      /VERITAS_TICKET:([0-9a-fA-F-]{36})(?:\|([^|\s\n]*))?(?:\|([^|\s\n]*))?(?:\|([^|\s\n]*))?/,
    );
    if (match) {
      meta = {
        ...(meta || {}),
        salesPmTask: true,
        ticketId: match[1] || meta?.ticketId || null,
        ticketNumber: match[2] || meta?.ticketNumber || null,
        kind: match[3] || meta?.kind || null,
        pmTaskId: match[4] || meta?.pmTaskId || null,
      };
    }
  }
  // Never expose machine sentinels in user-facing description text
  text = text
    .replace(/VERITAS_TICKET:[^\n]*/gi, "")
    .replace(/<!--VERITAS_EVENT_META:[\s\S]*?-->/g, "")
    .trim();
  return {
    text,
    meta,
  };
}
function serializeEventDescription(text, meta) {
  const cleanText = (text || "").trim();
  const hasMeta =
    (Array.isArray(meta?.linkedItems) && meta.linkedItems.length > 0) ||
    (Array.isArray(meta?.todos) && meta.todos.length > 0) ||
    meta?.schedule?.allDay === true ||
    meta?.schedule?.businessDaysOnly === false ||
    (Array.isArray(meta?.assignedUserIds) && meta.assignedUserIds.length > 0) ||
    meta?.ticketReminder === true ||
    meta?.salesPmTask === true ||
    Boolean(meta?.ticketId) ||
    Boolean(meta?.pmTaskId);
  if (!hasMeta) return cleanText || null;
  const encoded = safeEncodeMeta(meta);
  if (!encoded) return cleanText || null;
  return `${cleanText}\n\n${EVENT_META_MARKER}${encoded}-->`;
}
function isBusinessDay(dayMoment) {
  const day = dayMoment.day();
  return day !== 0 && day !== 6;
}
function getBusinessEndDate(startDate, durationDays) {
  const safeDuration = Math.max(1, Number(durationDays) || 1);
  const cursor = moment(startDate).startOf("day");
  let counted = 0;
  while (counted < safeDuration) {
    if (isBusinessDay(cursor)) {
      counted += 1;
      if (counted === safeDuration) break;
    }
    cursor.add(1, "day");
  }
  return cursor;
}
function getBusinessDaysCountInclusive(startDate, endDate) {
  const start = moment(startDate).startOf("day");
  const end = moment(endDate).startOf("day");
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return 1;
  let count = 0;
  const cursor = start.clone();
  while (cursor.isSameOrBefore(end, "day")) {
    if (isBusinessDay(cursor)) count += 1;
    cursor.add(1, "day");
  }
  return Math.max(1, count);
}
function getCalendarEndDate(startDate, durationDays) {
  const safeDuration = Math.max(1, Number(durationDays) || 1);
  return moment(startDate)
    .startOf("day")
    .add(safeDuration - 1, "days");
}
function getCalendarDaysCountInclusive(startDate, endDate) {
  const start = moment(startDate).startOf("day");
  const end = moment(endDate).startOf("day");
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return 1;
  return Math.max(1, end.diff(start, "days") + 1);
}
function normalizeClientListRow(client) {
  if (!client || typeof client !== "object" || client.id == null) return null;
  let modulesSnapshot = client.modules;
  if (typeof modulesSnapshot === "string") {
    try {
      modulesSnapshot = JSON.parse(modulesSnapshot);
    } catch {
      modulesSnapshot = {};
    }
  }
  if (!modulesSnapshot || typeof modulesSnapshot !== "object") {
    modulesSnapshot = {};
  }
  return {
    ...client,
    modules_monitoring: modulesSnapshot,
  };
}
async function loadPlanningClientsListCached({ force = false, signal } = {}) {
  if (!force) {
    try {
      const raw = sessionStorage.getItem(PLANNING_CLIENTS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const isFresh =
          parsed?.savedAt &&
          Array.isArray(parsed?.data) &&
          Date.now() - parsed.savedAt < PLANNING_CLIENTS_CACHE_TTL_MS;
        if (isFresh) {
          return parsed.data.map(normalizeClientListRow).filter(Boolean);
        }
      }
    } catch {}
  }
  const clientsData = await fetchClientsList({
    signal,
  });
  if (signal?.aborted) return [];
  const normalized = (Array.isArray(clientsData) ? clientsData : [])
    .map(normalizeClientListRow)
    .filter(Boolean);
  try {
    sessionStorage.setItem(
      PLANNING_CLIENTS_CACHE_KEY,
      JSON.stringify({
        savedAt: Date.now(),
        data: normalized,
      }),
    );
  } catch {}
  return normalized;
}
function getPlanningClientModulesSessionCache() {
  try {
    const raw = sessionStorage.getItem(PLANNING_CLIENT_MODULES_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
function setPlanningClientModulesSessionCache(cacheObj) {
  try {
    sessionStorage.setItem(PLANNING_CLIENT_MODULES_CACHE_KEY, JSON.stringify(cacheObj));
  } catch {}
}
async function loadClientModulesCached(clientId, { force = false, signal } = {}) {
  const idStr = String(clientId || "").trim();
  if (!idStr) return null;
  const now = Date.now();
  if (!force) {
    const mem = planningClientModulesMemoryCache.get(idStr);
    if (mem?.savedAt && mem?.data && now - mem.savedAt < PLANNING_CLIENT_MODULES_CACHE_TTL_MS) {
      return mem.data;
    }
    const sessionCache = getPlanningClientModulesSessionCache();
    const entry = sessionCache[idStr];
    if (
      entry?.savedAt &&
      entry?.data &&
      now - entry.savedAt < PLANNING_CLIENT_MODULES_CACHE_TTL_MS
    ) {
      planningClientModulesMemoryCache.set(idStr, entry);
      return entry.data;
    }
  }
  const mod = await fetchClientModules(idStr, {
    signal,
  });
  if (signal?.aborted || !mod) return mod;
  const newEntry = {
    savedAt: now,
    data: mod,
  };
  planningClientModulesMemoryCache.set(idStr, newEntry);
  const sessionCache = getPlanningClientModulesSessionCache();
  sessionCache[idStr] = newEntry;
  setPlanningClientModulesSessionCache(sessionCache);
  return mod;
}
async function hydrateClientsEquipements(clientIds, clientsBase, signal) {
  const need = [...new Set(clientIds.map(String).filter(Boolean))];
  if (need.length === 0) {
    return clientsBase.map((c) => ({
      ...c,
    }));
  }
  const byId = new Map(
    clientsBase.map((c) => [
      String(c.id),
      {
        ...c,
      },
    ]),
  );
  await Promise.all(
    need.map(async (idStr) => {
      if (signal?.aborted) return;
      try {
        const mod = await loadClientModulesCached(idStr, {
          signal,
        });
        if (signal?.aborted || !mod) return;
        const c = byId.get(idStr);
        if (!c) return;
        byId.set(idStr, {
          ...c,
          equipements: mod.equipements || {},
          modules_monitoring: mod.modules_monitoring || c.modules_monitoring,
        });
      } catch (e) {
        if (e?.name === "AbortError") throw e;
        console.error("Planning: chargement modules client", idStr, e);
      }
    }),
  );
  return clientsBase.map(
    (c) =>
      byId.get(String(c.id)) || {
        ...c,
      },
  );
}
const localizer = momentLocalizer(moment);
const DragAndDropCalendar = withDragAndDrop(Calendar);
function capitalizeLabel(text) {
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
function momentLocaleCode(locale) {
  const code = String(locale || "fr")
    .slice(0, 2)
    .toLowerCase();
  if (code === "en") return "en-gb";
  return code;
}
export default function PlanningPage({ onNavigate, planningParams }) {
  const { user } = useAuthContext();
  const { can } = usePermissions();
  const canCreateEvent = can("planning.create");
  const canClickCreate = can("planning.click_create");
  const canEditEvent = can("planning.edit");
  const locale = useAppLocale();
  const catalogTypes = usePlanningEventTypes();
  const eventFormCopy = useMemo(
    () => getPlanningEventFormCopy(locale, catalogTypes),
    [locale, catalogTypes],
  );
  const planningCopy = useMemo(
    () => getPlanningPageCopy(locale, eventFormCopy.eventTypes, catalogTypes),
    [locale, eventFormCopy, catalogTypes],
  );
  const hoverCardCopy = useMemo(() => getPlanningEventHoverCardCopy(locale), [locale]);
  const tourEventHoverCardCopy = useMemo(
    () => ({
      ...hoverCardCopy,
      footer: { ...hoverCardCopy.footer, edit: planningCopy.toolbar.openTour },
    }),
    [hoverCardCopy, planningCopy],
  );
  // Set before rendering: labels computed during this render must already be localised.
  if (moment.locale() !== momentLocaleCode(locale)) moment.locale(momentLocaleCode(locale));
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState("month");
  const [monthsShown, setMonthsShown] = useState(3);
  /** Planning › Round: whose day is shown, and the round's guard against losing changes. */
  const [tourTechnicianId, setTourTechnicianId] = useState(user?.id ? String(user.id) : null);
  const tourLeaveGuardRef = useRef(null);
  const registerTourLeaveGuard = useCallback((guard) => {
    tourLeaveGuardRef.current = guard;
  }, []);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [events, setEvents] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [clients, setClients] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedClient, setSelectedClient] = useState("");
  const [peripherals, setPeripherals] = useState([]);
  const [cybersecurities, setCybersecurities] = useState([]);
  const [services, setServices] = useState([]);
  const [clientSearch, setClientSearch] = useState("");
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);
  const clientAutocompleteRef = useRef(null);
  const [selectedLinkedItems, setSelectedLinkedItems] = useState([]);
  const [linkedSearch, setLinkedSearch] = useState("");
  const [linkedTypeFilter, setLinkedTypeFilter] = useState("all");
  const [loadingLinkedItems, setLoadingLinkedItems] = useState(false);
  const [selectedAssignedUsers, setSelectedAssignedUsers] = useState(
    user?.id ? [String(user.id)] : [],
  );
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [assigneeDropdownOpen, setAssigneeDropdownOpen] = useState(false);
  const assigneeSelectRef = useRef(null);
  const [equipmentMappings, setEquipmentMappings] = useState({});
  const [selectedTypes, setSelectedTypes] = useState(new Set());
  const [selectedUsers, setSelectedUsers] = useState(new Set());
  const [pinnedAgentIds, setPinnedAgentIds] = useState([]);
  const [pinnedTeamIds, setPinnedTeamIds] = useState([]);
  const [planningPreferencesLoaded, setPlanningPreferencesLoaded] = useState(false);
  const [agentFilterSearch, setAgentFilterSearch] = useState("");
  const [agentAddMode, setAgentAddMode] = useState(null);
  const [sidebarSection, setSidebarSection] = useState("agents");
  const [focusedAgentId, setFocusedAgentId] = useState(null);
  const [focusedClientId, setFocusedClientId] = useState(null);
  const [finderSecEnter, setFinderSecEnter] = useState(true);
  const [mainContentEnter, setMainContentEnter] = useState(true);
  const [planningTeams, setPlanningTeams] = useState([]);
  const [loadingPlanningTeams, setLoadingPlanningTeams] = useState(false);
  const agentFilterAddRef = useRef(null);
  const [selectedClientsFilter, setSelectedClientsFilter] = useState(new Set());
  const [clientFilterSearch, setClientFilterSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const { trackRef: sidebarPrimaryTrackRef, indicator: sidebarPrimaryIndicator } =
    useFinderNavIndicator([sidebarSection]);
  const { trackRef: agentsTrackRef, indicator: agentsIndicator } = useFinderNavIndicator([
    focusedAgentId,
    sidebarSection,
    pinnedAgentIds,
    pinnedTeamIds,
    selectedUsers,
  ]);
  const selectedClientsFilterKey = useMemo(
    () => [...selectedClientsFilter].map(String).sort().join("|"),
    [selectedClientsFilter],
  );
  const { trackRef: clientsTrackRef, indicator: clientsIndicator } = useFinderNavIndicator([
    focusedClientId,
    sidebarSection,
    selectedClientsFilterKey,
    clientFilterSearch,
  ]);
  const calendarViewKey = view === "month" ? `month-${monthsShown}` : view;
  useLayoutEffect(() => {
    setFinderSecEnter(false);
  }, [sidebarSection]);
  useEffect(() => {
    let cancelled = false;
    let innerId = 0;
    const outerId = requestAnimationFrame(() => {
      innerId = requestAnimationFrame(() => {
        if (cancelled) return;
        setFinderSecEnter(true);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(outerId);
      cancelAnimationFrame(innerId);
    };
  }, [sidebarSection]);
  useLayoutEffect(() => {
    setMainContentEnter(false);
  }, [calendarViewKey]);
  useEffect(() => {
    let cancelled = false;
    let innerId = 0;
    const outerId = requestAnimationFrame(() => {
      innerId = requestAnimationFrame(() => {
        if (cancelled) return;
        setMainContentEnter(true);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(outerId);
      cancelAnimationFrame(innerId);
    };
  }, [calendarViewKey]);
  useEffect(() => {
    if (!planningParams) return;
    const { focusDate, clientId } = planningParams;
    if (focusDate) {
      const parsed = new Date(focusDate);
      if (!Number.isNaN(parsed.getTime())) {
        setCurrentDate(parsed);
      }
    }
    if (clientId) {
      setSelectedClientsFilter(new Set([String(clientId)]));
    }
  }, [planningParams]);
  const suppressSlotSelectUntilRef = useRef(0);
  const markSuppressSlotSelect = useCallback((durationMs = 450) => {
    suppressSlotSelectUntilRef.current = Date.now() + durationMs;
  }, []);
  const shouldSuppressSlotSelect = useCallback(
    () => Date.now() < suppressSlotSelectUntilRef.current,
    [],
  );
  const [eventForm, setEventForm] = useState(() => createDefaultEventForm(user?.id));
  const planningLoadAbortRef = useRef(null);
  const planningEquipmentFetchedRef = useRef(new Set());
  useEffect(() => {
    const loadUsers = async () => {
      try {
        const usersList = await fetchUsers();
        setUsers(usersList);
      } catch (error) {
        console.error("Error while loading des utilisateurs:", error);
      }
    };
    loadUsers();
  }, []);
  useEffect(() => {
    if (!user?.id) {
      setPinnedAgentIds([]);
      setPinnedTeamIds([]);
      setSelectedUsers(new Set());
      setPlanningPreferencesLoaded(false);
      return;
    }
    let cancelled = false;
    setPlanningPreferencesLoaded(false);
    (async () => {
      try {
        const { value } = await getUserSetting(PLANNING_PREFERENCES_SETTING);
        if (cancelled) return;
        const prefs = normalizePlanningPreferences(value, user.id);
        setPinnedAgentIds(prefs.agentIds);
        setPinnedTeamIds(prefs.teamIds);
        setSelectedUsers(new Set(prefs.selectedAgentIds));
        setView(prefs.view);
        setMonthsShown(prefs.monthsShown);
        setTourTechnicianId(prefs.tourTechnicianId);
      } catch (error) {
        console.error("Error chargement préférences planning:", error);
        if (!cancelled) {
          const prefs = normalizePlanningPreferences(null, user.id);
          setPinnedAgentIds(prefs.agentIds);
          setPinnedTeamIds(prefs.teamIds);
          setSelectedUsers(new Set(prefs.selectedAgentIds));
          setView(prefs.view);
          setMonthsShown(prefs.monthsShown);
          setTourTechnicianId(prefs.tourTechnicianId);
        }
      } finally {
        if (!cancelled) setPlanningPreferencesLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);
  useEffect(() => {
    if (!user?.id || !planningPreferencesLoaded) return undefined;
    const timer = setTimeout(() => {
      saveUserSetting(PLANNING_PREFERENCES_SETTING, {
        agentIds: pinnedAgentIds.map(String),
        teamIds: pinnedTeamIds.map(String),
        selectedAgentIds: [...selectedUsers].map(String),
        view,
        monthsShown,
        tourTechnicianId: tourTechnicianId || undefined,
      }).catch((error) => {
        console.error("Error sauvegarde préférences planning:", error);
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [
    pinnedAgentIds,
    pinnedTeamIds,
    selectedUsers,
    view,
    monthsShown,
    tourTechnicianId,
    user?.id,
    planningPreferencesLoaded,
  ]);
  useEffect(() => {
    if (!users.length || !planningPreferencesLoaded) return;
    setPinnedAgentIds((prev) => {
      if (!prev.length) return prev;
      const validIds = new Set(users.map((u) => String(u.id)));
      const cleaned = prev.filter((id) => validIds.has(String(id)));
      return cleaned.length === prev.length ? prev : cleaned;
    });
    setSelectedUsers((prev) => {
      if (!prev.size) return prev;
      const validIds = new Set(users.map((u) => String(u.id)));
      const cleaned = [...prev].filter((id) => validIds.has(String(id)));
      return cleaned.length === prev.size ? prev : new Set(cleaned);
    });
  }, [users, planningPreferencesLoaded]);
  const formatEventsWithEnrichedData = (eventsList, clientsList, usersList) => {
    return eventsList.map((event) => {
      const parsedDescription = parseEventDescription(event.description);
      const eventMeta = parsedDescription.meta || {};
      const linkedItemsMeta = Array.isArray(eventMeta.linkedItems) ? eventMeta.linkedItems : [];
      const assignedUserIdsMeta = Array.isArray(eventMeta.assignedUserIds)
        ? eventMeta.assignedUserIds.map((id) => String(id)).filter(Boolean)
        : [];
      const resolvedClientId = resolvePlanningEventClientId(event);
      const client = clientsList.find((c) => String(c.id) === String(resolvedClientId));
      const assignedUser = usersList.find((u) => String(u.id) === String(event.assigned_user_id));
      const creatorUser = usersList.find((u) => String(u.id) === String(event.user_id));
      const assignedUserNames = assignedUserIdsMeta
        .map((uid) => usersList.find((u) => String(u.id) === String(uid)))
        .filter(Boolean)
        .map((u) => u?.name || u?.nom || u?.username)
        .filter(Boolean);
      let equipmentName = null;
      let serviceName = null;
      if (client && client.equipements) {
        if (event.equipment_id) {
          Object.keys(client.equipements).forEach((type) => {
            if (infrastructureTypes.includes(type)) {
              const equipmentsOfType = Array.isArray(client.equipements[type])
                ? client.equipements[type]
                : client.equipements[type]
                  ? [client.equipements[type]]
                  : [];
              equipmentsOfType.forEach((eq) => {
                if (eq) {
                  const eqId = eq.id;
                  const eqName = eq.name || eq.nom || planningCopy.defaults.noName;
                  const generatedId = `${type}-${eqName}`;
                  if (
                    eqId === event.equipment_id ||
                    String(eqId) === String(event.equipment_id) ||
                    generatedId === event.equipment_id ||
                    String(generatedId) === String(event.equipment_id)
                  ) {
                    equipmentName = eqName;
                  }
                }
              });
            }
          });
        }
        if (event.equipment_id && !equipmentName) {
          Object.keys(client.equipements).forEach((type) => {
            if (serviceTypes.includes(type)) {
              const servicesOfType = Array.isArray(client.equipements[type])
                ? client.equipements[type]
                : client.equipements[type]
                  ? [client.equipements[type]]
                  : [];
              servicesOfType.forEach((svc) => {
                if (svc) {
                  const svcId = svc.id;
                  const svcName = svc.name || svc.nom || type;
                  if (String(svcId) === String(event.equipment_id)) {
                    serviceName = svcName;
                  }
                }
              });
            } else if (cybersecurityTypes.includes(type)) {
              const cybersOfType = client.equipements[type];
              if (type === "Backup" && cybersOfType && typeof cybersOfType === "object") {
                if (cybersOfType.instances && Array.isArray(cybersOfType.instances)) {
                  cybersOfType.instances.forEach((instance, index) => {
                    const instanceLogiciel =
                      instance.logiciel || instance.nom || instance.name || "instance";
                    const instanceName =
                      instance.logiciel ||
                      instance.nom ||
                      instance.name ||
                      "Instance de sauvegarde";
                    const generatedId = `${type}-${instanceLogiciel}-${index}`;
                    if (
                      generatedId === event.equipment_id ||
                      String(generatedId) === String(event.equipment_id) ||
                      `${type}-${instanceLogiciel}-${cybersOfType.instances.indexOf(instance)}` ===
                        event.equipment_id ||
                      String(
                        `${type}-${instanceLogiciel}-${cybersOfType.instances.indexOf(instance)}`,
                      ) === String(event.equipment_id)
                    ) {
                      serviceName = instanceName;
                    }
                  });
                }
              } else if (type === "Antivirus" && cybersOfType && typeof cybersOfType === "object") {
                if (cybersOfType.solutions && Array.isArray(cybersOfType.solutions)) {
                  cybersOfType.solutions.forEach((solution, index) => {
                    const solutionLogiciel =
                      solution.logiciel || solution.companyName || "solution";
                    const solutionName =
                      solution.logiciel || solution.solution || solution.companyName || "Antivirus";
                    const generatedId = `${type}-${solutionLogiciel}-${index}`;
                    if (
                      generatedId === event.equipment_id ||
                      String(generatedId) === String(event.equipment_id) ||
                      `${type}-${solutionLogiciel}-${cybersOfType.solutions.indexOf(solution)}` ===
                        event.equipment_id ||
                      String(
                        `${type}-${solutionLogiciel}-${cybersOfType.solutions.indexOf(solution)}`,
                      ) === String(event.equipment_id)
                    ) {
                      serviceName = solutionName;
                    }
                  });
                }
              } else if (type === "Antispam" && cybersOfType && typeof cybersOfType === "object") {
                if (cybersOfType.solutions && Array.isArray(cybersOfType.solutions)) {
                  cybersOfType.solutions.forEach((solution, index) => {
                    const solutionLogiciel = solution.logiciel || "solution";
                    const solutionName = solution.logiciel || solution.solution || "Antispam";
                    const generatedId = `${type}-${solutionLogiciel}-${index}`;
                    if (
                      generatedId === event.equipment_id ||
                      String(generatedId) === String(event.equipment_id) ||
                      `${type}-${solutionLogiciel}-${cybersOfType.solutions.indexOf(solution)}` ===
                        event.equipment_id ||
                      String(
                        `${type}-${solutionLogiciel}-${cybersOfType.solutions.indexOf(solution)}`,
                      ) === String(event.equipment_id)
                    ) {
                      serviceName = solutionName;
                    }
                  });
                }
              } else if (Array.isArray(cybersOfType)) {
                cybersOfType.forEach((cyber, index) => {
                  if (cyber && typeof cyber === "object") {
                    const cyberName =
                      cyber.logiciel ||
                      cyber.solution ||
                      cyber.companyName ||
                      cyber.name ||
                      cyber.nom ||
                      type;
                    const cyberId = cyber.id || `${type}-${cyberName}-${index}`;
                    if (
                      cyberId === event.equipment_id ||
                      String(cyberId) === String(event.equipment_id)
                    ) {
                      serviceName = cyberName;
                    }
                  }
                });
              }
            }
          });
        }
      }
      if (linkedItemsMeta.length > 0) {
        const linkedLabels = linkedItemsMeta.map((item) => item?.label).filter(Boolean);
        if (linkedLabels.length > 0) {
          equipmentName = linkedLabels.slice(0, 2).join(", ");
          serviceName = linkedLabels.length > 2 ? `+${linkedLabels.length - 2} autre(s)` : null;
        }
      }
      const privacyRedacted = Boolean(event.privacy_redacted);
      return {
        id: event.id,
        title: privacyRedacted ? "Busy" : event.title,
        start: parsePlanningDateTime(event.start),
        end: parsePlanningDateTime(event.end),
        resource: event.type || "other",
        description: privacyRedacted ? "" : parsedDescription.text || "",
        clientId: privacyRedacted ? null : resolvedClientId,
        equipmentId: privacyRedacted ? null : event.equipment_id,
        assignedUserId: event.assigned_user_id,
        assignedUserIds:
          assignedUserIdsMeta.length > 0
            ? assignedUserIdsMeta
            : event.assigned_user_id
              ? [String(event.assigned_user_id)]
              : [],
        clientName: privacyRedacted ? null : client?.name || client?.nom || null,
        assignedUserName:
          assignedUserNames.length > 0
            ? assignedUserNames.join(", ")
            : assignedUser?.name || assignedUser?.nom || assignedUser?.username || null,
        creatorUserName: creatorUser?.name || creatorUser?.nom || creatorUser?.username || null,
        ticketId: privacyRedacted ? null : event.ticket_id || eventMeta.ticketId || null,
        ticketNumber: privacyRedacted
          ? null
          : event.ticket_number || eventMeta.ticketNumber || null,
        ticketType: privacyRedacted ? null : event.ticket_type || eventMeta.ticketType || null,
        isTicketReminder: privacyRedacted
          ? false
          : Boolean(event.ticket_id || eventMeta.ticketReminder),
        isSalesPmTask: privacyRedacted ? false : Boolean(eventMeta.salesPmTask),
        // Created by a technician round: moved and edited from the round, not here.
        isTourStop: Boolean(eventMeta.tourStop),
        tourId: eventMeta.tourStop ? eventMeta.tourId || null : null,
        salesKind: privacyRedacted ? null : eventMeta.kind || null,
        pmTaskId: privacyRedacted ? null : eventMeta.pmTaskId || null,
        createdAt: privacyRedacted ? null : event.created_at || null,
        updatedAt: privacyRedacted ? null : event.updated_at || null,
        equipmentName: privacyRedacted ? null : equipmentName,
        serviceName: privacyRedacted ? null : serviceName,
        linkedItems: privacyRedacted ? [] : linkedItemsMeta,
        todos: privacyRedacted
          ? []
          : (Array.isArray(eventMeta.todos) ? eventMeta.todos : []).map((todo) => {
              const assigneeId =
                todo?.assigneeId != null && todo.assigneeId !== "" ? String(todo.assigneeId) : "";
              const assignee = assigneeId
                ? users.find((entry) => String(entry.id) === assigneeId)
                : null;
              return {
                ...todo,
                assigneeId,
                assigneeName: assignee?.name || assignee?.nom || assignee?.username || null,
              };
            }),
        notes: privacyRedacted ? [] : Array.isArray(eventMeta.notes) ? eventMeta.notes : [],
        schedule:
          eventMeta.schedule && typeof eventMeta.schedule === "object" ? eventMeta.schedule : null,
        privacy_redacted: privacyRedacted,
        _rawData: event,
      };
    });
  };
  useEffect(() => {
    planningLoadAbortRef.current?.abort();
    const controller = createTrackedAbortController();
    planningLoadAbortRef.current = controller;
    const { signal } = controller;
    const loadEvents = async () => {
      setLoading(true);
      try {
        const [eventsList, campaignsList, clientsList, usersList] = await Promise.all([
          fetchEvents(),
          getAllCampaigns().catch(() => []),
          loadPlanningClientsListCached({
            signal,
          }),
          fetchUsers().catch(() => []),
        ]);
        if (signal.aborted) return;
        const eventClientIds = [
          ...new Set(
            (Array.isArray(eventsList) ? eventsList : [])
              .map((e) => resolvePlanningEventClientId(e))
              .filter(Boolean),
          ),
        ];
        const hydratedClients = await hydrateClientsEquipements(
          eventClientIds,
          clientsList,
          signal,
        );
        if (signal.aborted) return;
        const formattedEvents = formatEventsWithEnrichedData(
          eventsList,
          hydratedClients,
          usersList,
        );
        setClients(hydratedClients);
        setEvents(formattedEvents);
        setCampaigns(Array.isArray(campaignsList) ? campaignsList : []);
      } catch (error) {
        if (error?.name === "AbortError") return;
        console.error("Error while loading des événements:", error);
        setEvents([]);
        setCampaigns([]);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };
    loadEvents();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load events once on mount
  }, []);
  const infrastructureTypes = [
    "Serveurs",
    "Servers",
    "Ordinateurs",
    "NAS",
    "SAN",
    "Stockage",
    "Firewalls",
    "Internet",
    "Switch",
    "BorneWifi",
    "Routeur",
    "Alimentation",
    "TOIP",
    "Videosurveillance",
  ];
  const cybersecurityTypes = ["Antispam", "Antivirus", "Backup"];
  const serviceTypes = ["Office365", "NDD"];
  useEffect(() => {
    if (!eventModalOpen || !selectedClient) return;
    const idStr = String(selectedClient);
    const client = clients.find((c) => String(c.id) === idStr);
    if (!client) return;
    const eq = client.equipements;
    if (eq && typeof eq === "object" && Object.keys(eq).length > 0) return;
    if (planningEquipmentFetchedRef.current.has(idStr)) return;
    let cancelled = false;
    const ac = createTrackedAbortController();
    (async () => {
      try {
        const mod = await loadClientModulesCached(client.id, {
          signal: ac.signal,
        });
        if (cancelled) return;
        planningEquipmentFetchedRef.current.add(idStr);
        if (!mod) return;
        setClients((prev) =>
          prev.map((c) =>
            String(c.id) === String(client.id)
              ? {
                  ...c,
                  equipements: mod.equipements || {},
                  modules_monitoring: mod.modules_monitoring || c.modules_monitoring,
                }
              : c,
          ),
        );
      } catch (e) {
        if (e?.name === "AbortError") return;
        console.error("Planning: modules pour client sélectionné", e);
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [selectedClient, clients, eventModalOpen]);
  useEffect(() => {
    if (selectedClient) {
      const client = clients.find((c) => String(c.id) === String(selectedClient));
      if (client) {
        const loadMappings = async () => {
          try {
            const response = await fetch(`${API_BASE_URL}/checkmk/mapping/${client.id}`, {
              credentials: "include",
            });
            if (response.ok) {
              const mappings = await response.json();
              const mappingsMap = {};
              mappings.forEach((m) => {
                const key = `${m.equipment_type}-${m.equipment_name}`;
                mappingsMap[key] = m;
              });
              setEquipmentMappings(mappingsMap);
            }
          } catch (error) {
            console.error("Error while loading des mappings:", error);
            setEquipmentMappings({});
          }
        };
        loadMappings();
      }
    } else {
      setEquipmentMappings({});
    }
  }, [selectedClient, clients]);
  useEffect(() => {
    if (selectedClient) {
      const client = clients.find((c) => String(c.id) === String(selectedClient));
      if (client) {
        const peripheralsList = [];
        if (client.equipements) {
          Object.keys(client.equipements).forEach((type) => {
            if (infrastructureTypes.includes(type)) {
              const equipmentsOfType = client.equipements[type] || [];
              equipmentsOfType.forEach((eq) => {
                const equipmentName = eq.name || eq.nom || planningCopy.defaults.noName;
                const mappingKey = `${type}-${equipmentName}`;
                const mapping = equipmentMappings[mappingKey];
                const isMapped =
                  mapping && mapping.checkmk_host_name && mapping.is_active !== false;
                const equipmentIP = eq.ip || eq.adresseIP || eq.adresse_ip || null;
                peripheralsList.push({
                  id: eq.id || `${type}-${equipmentName}`,
                  name: equipmentName,
                  type: type,
                  isMapped: isMapped,
                  mapping: mapping,
                  ip: equipmentIP,
                });
              });
            }
          });
        }
        setPeripherals(peripheralsList);
        const cybersecuritiesList = [];
        if (client.equipements) {
          Object.keys(client.equipements).forEach((type) => {
            if (cybersecurityTypes.includes(type)) {
              const cybersecOfType = client.equipements[type];
              if (type === "Backup" && cybersecOfType && typeof cybersecOfType === "object") {
                if (cybersecOfType.instances && Array.isArray(cybersecOfType.instances)) {
                  cybersecOfType.instances.forEach((instance) => {
                    const instanceName =
                      instance.logiciel ||
                      instance.nom ||
                      instance.name ||
                      "Instance de sauvegarde";
                    cybersecuritiesList.push({
                      id: `${type}-${instance.logiciel || instance.nom || instance.name || "instance"}-${cybersecOfType.instances.indexOf(instance)}`,
                      name: instanceName,
                      type: type,
                    });
                  });
                }
              } else if (
                type === "Antivirus" &&
                cybersecOfType &&
                typeof cybersecOfType === "object"
              ) {
                if (cybersecOfType.solutions && Array.isArray(cybersecOfType.solutions)) {
                  cybersecOfType.solutions.forEach((solution) => {
                    const solutionName =
                      solution.logiciel || solution.solution || solution.companyName || "Antivirus";
                    cybersecuritiesList.push({
                      id: `${type}-${solution.logiciel || solution.companyName || "solution"}-${cybersecOfType.solutions.indexOf(solution)}`,
                      name: solutionName,
                      type: type,
                    });
                  });
                }
              } else if (
                type === "Antispam" &&
                cybersecOfType &&
                typeof cybersecOfType === "object"
              ) {
                if (cybersecOfType.solutions && Array.isArray(cybersecOfType.solutions)) {
                  cybersecOfType.solutions.forEach((solution) => {
                    const solutionName = solution.logiciel || solution.solution || "Antispam";
                    cybersecuritiesList.push({
                      id: `${type}-${solution.logiciel || "solution"}-${cybersecOfType.solutions.indexOf(solution)}`,
                      name: solutionName,
                      type: type,
                    });
                  });
                }
              } else if (Array.isArray(cybersecOfType)) {
                cybersecOfType.forEach((cyber, index) => {
                  if (cyber && typeof cyber === "object") {
                    let displayName =
                      cyber.logiciel ||
                      cyber.solution ||
                      cyber.companyName ||
                      cyber.name ||
                      cyber.nom ||
                      type;
                    cybersecuritiesList.push({
                      id: cyber.id || `${type}-${displayName}-${index}`,
                      name: displayName,
                      type: type,
                    });
                  }
                });
              }
            }
          });
        }
        setCybersecurities(cybersecuritiesList);
        const servicesList = [];
        if (client.equipements) {
          Object.keys(client.equipements).forEach((type) => {
            if (serviceTypes.includes(type)) {
              const servicesOfType = client.equipements[type] || [];
              if (Array.isArray(servicesOfType)) {
                servicesOfType.forEach((svc) => {
                  if (svc && typeof svc === "object") {
                    const serviceId = svc.id;
                    if (serviceId) {
                      servicesList.push({
                        id: serviceId,
                        name: svc.name || svc.nom || type,
                        type: type,
                      });
                    }
                  }
                });
              } else if (servicesOfType && typeof servicesOfType === "object") {
                const serviceId = servicesOfType.id;
                if (serviceId) {
                  servicesList.push({
                    id: serviceId,
                    name: servicesOfType.name || servicesOfType.nom || "Office 365",
                    type: type,
                  });
                }
              }
            }
          });
        }
        setServices(servicesList);
      } else {
        setPeripherals([]);
        setCybersecurities([]);
        setServices([]);
      }
    } else {
      setPeripherals([]);
      setCybersecurities([]);
      setServices([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- type lists are constant arrays recreated each render; noName is a fallback label only
  }, [selectedClient, clients, equipmentMappings]);
  useEffect(() => {
    if (!eventModalOpen) {
      setLoadingLinkedItems(false);
      return;
    }
    if (!selectedClient) {
      setLoadingLinkedItems(false);
      return;
    }
    const client = clients.find((c) => String(c.id) === String(selectedClient));
    if (!client) {
      setLoadingLinkedItems(true);
      return;
    }
    const eq = client.equipements;
    const hasEquipments = eq && typeof eq === "object" && Object.keys(eq).length > 0;
    setLoadingLinkedItems(!hasEquipments);
  }, [selectedClient, clients, eventModalOpen]);
  useEffect(() => {
    const handleClickOutside = (e) => {
      const inClientPortal = e.target.closest("[data-planning-client-dropdown]");
      if (
        clientAutocompleteRef.current &&
        !clientAutocompleteRef.current.contains(e.target) &&
        !inClientPortal
      ) {
        setClientDropdownOpen(false);
      }
      const inAssigneePortal = e.target.closest("[data-planning-assignee-dropdown]");
      if (
        assigneeSelectRef.current &&
        !assigneeSelectRef.current.contains(e.target) &&
        !inAssigneePortal
      ) {
        setAssigneeDropdownOpen(false);
      }
      if (agentFilterAddRef.current && !agentFilterAddRef.current.contains(e.target)) {
        setAgentAddMode(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  useEffect(() => {
    if (!selectedClient) return;
    const client = clients.find((c) => String(c.id) === String(selectedClient));
    if (client) {
      setClientSearch(client.name || client.nom || "");
    }
  }, [selectedClient, clients]);
  const campaignEvents = useMemo(() => {
    if (!campaigns.length) return [];
    return campaigns
      .filter((c) => c.start_date || c.end_date)
      .map((c) => {
        const startDate = c.start_date || c.end_date;
        const endDate = c.end_date || c.start_date;
        const start = moment(startDate).startOf("day").add(9, "hours").toDate();
        const end = moment(endDate).endOf("day").toDate();
        const clientName =
          c.client_name ||
          (clients.find((cl) => String(cl.id) === String(c.client_id))?.name ??
            (c.client_id ? `Client ${c.client_id}` : ""));
        return {
          id: `campaign-${c.id}`,
          title: c.name || planningCopy.defaults.cyberCampaign,
          start,
          end,
          resource: "campagne",
          description: c.description || null,
          clientId: c.client_id || null,
          clientName: clientName || null,
          assignedUserId: null,
          assignedUserName: null,
          equipmentName: null,
          serviceName: null,
          _isCampaign: true,
          _campaignData: c,
        };
      });
  }, [campaigns, clients, planningCopy.defaults.cyberCampaign]);
  const allEvents = useMemo(() => [...events, ...campaignEvents], [events, campaignEvents]);
  const displayEvents = useMemo(() => {
    let filtered = [...allEvents];
    if (selectedTypes.size > 0) {
      filtered = filtered.filter((event) => selectedTypes.has(event.resource));
    }
    filtered = filtered.filter((event) => {
      // Campaigns have no agent: the agent filter does not apply to them.
      if (event._isCampaign) return true;
      if (selectedUsers.size === 0) return false;
      const eventAssignedIds =
        Array.isArray(event.assignedUserIds) && event.assignedUserIds.length > 0
          ? event.assignedUserIds.map((id) => String(id))
          : event.assignedUserId || event._rawData?.assigned_user_id
            ? [String(event.assignedUserId || event._rawData?.assigned_user_id)]
            : [];
      return eventAssignedIds.some((id) => selectedUsers.has(String(id)));
    });
    if (selectedClientsFilter.size > 0) {
      filtered = filtered.filter((event) => {
        const clientId = event.clientId || event._rawData?.client_id;
        return clientId && selectedClientsFilter.has(String(clientId));
      });
    }
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter((event) => {
        const title = (event.title || "").toLowerCase();
        const description = (event.description || "").toLowerCase();
        const clientName = (event.clientName || "").toLowerCase();
        const assignedUserName = (event.assignedUserName || "").toLowerCase();
        const equipmentName = (event.equipmentName || "").toLowerCase();
        const serviceName = (event.serviceName || "").toLowerCase();
        return (
          title.includes(query) ||
          description.includes(query) ||
          clientName.includes(query) ||
          assignedUserName.includes(query) ||
          equipmentName.includes(query) ||
          serviceName.includes(query)
        );
      });
    }
    return filtered;
  }, [allEvents, selectedTypes, selectedUsers, selectedClientsFilter, searchQuery]);
  const weekAgents = useMemo(() => {
    const ids = new Set(pinnedAgentIds.map(String));
    pinnedTeamIds.forEach((teamId) => {
      const team = planningTeams.find((row) => String(row.id) === String(teamId));
      (team?.memberUserIds || []).forEach((id) => ids.add(String(id)));
    });
    return [...ids]
      .filter((id) => selectedUsers.has(String(id)))
      .map((id) => users.find((userRow) => String(userRow.id) === String(id)))
      .filter(Boolean)
      .map((userRow) => ({
        id: String(userRow.id),
        name: userRow.name || userRow.nom || userRow.username || planningCopy.defaults.agent,
      }));
  }, [
    pinnedAgentIds,
    pinnedTeamIds,
    planningTeams,
    selectedUsers,
    users,
    planningCopy.defaults.agent,
  ]);
  const toggleUser = async (userId) => {
    const newSelected = new Set(selectedUsers);
    const userIdStr = String(userId);
    if (view === "tour") {
      // In the round view, an agent of the list opens their day.
      if (userIdStr === String(tourTechnicianId)) return;
      if (tourLeaveGuardRef.current && !(await tourLeaveGuardRef.current())) return;
      setFocusedAgentId(userIdStr);
      setTourTechnicianId(userIdStr);
      return;
    }
    setFocusedAgentId(userIdStr);
    if (newSelected.has(userIdStr)) {
      newSelected.delete(userIdStr);
    } else {
      newSelected.add(userIdStr);
    }
    setSelectedUsers(newSelected);
  };
  const addPinnedAgents = (userIds) => {
    const ids = (Array.isArray(userIds) ? userIds : [userIds]).map(String).filter(Boolean);
    if (!ids.length) return;
    setPinnedAgentIds((prev) => {
      const merged = new Set(prev.map(String));
      ids.forEach((id) => merged.add(id));
      return [...merged];
    });
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    setAgentAddMode(null);
    setAgentFilterSearch("");
  };
  const addPinnedAgent = (userId) => {
    addPinnedAgents([userId]);
  };
  const loadPlanningTeams = useCallback(async () => {
    if (loadingPlanningTeams) return;
    setLoadingPlanningTeams(true);
    try {
      const rows = await fetchTeamsForPlanning();
      setPlanningTeams(Array.isArray(rows) ? rows : []);
    } catch (error) {
      console.error("Error chargement équipes planning:", error);
      setPlanningTeams([]);
      toast.error(planningCopy.toasts.teamsLoadError);
    } finally {
      setLoadingPlanningTeams(false);
    }
  }, [loadingPlanningTeams, planningCopy.toasts.teamsLoadError]);
  useEffect(() => {
    if (!planningPreferencesLoaded) return;
    if (pinnedTeamIds.length > 0 && planningTeams.length === 0 && !loadingPlanningTeams) {
      loadPlanningTeams();
    }
  }, [
    planningPreferencesLoaded,
    pinnedTeamIds.length,
    planningTeams.length,
    loadingPlanningTeams,
    loadPlanningTeams,
  ]);
  const openAgentAddMode = (mode) => {
    setAgentAddMode(mode);
    setAgentFilterSearch("");
    if (mode === "team" && planningTeams.length === 0) {
      loadPlanningTeams();
    }
  };
  const pinnedTeams = useMemo(() => {
    const byId = new Map(planningTeams.map((team) => [String(team.id), team]));
    return pinnedTeamIds.map((id) => byId.get(String(id))).filter(Boolean);
  }, [pinnedTeamIds, planningTeams]);
  const teamMemberIdSet = useMemo(() => {
    const ids = new Set();
    pinnedTeams.forEach((team) => {
      (team.memberUserIds || []).forEach((id) => ids.add(String(id)));
    });
    return ids;
  }, [pinnedTeams]);
  const addTeamToPinned = (team) => {
    const teamId = String(team?.id || "");
    const memberIds = (team?.memberUserIds || []).map(String).filter(Boolean);
    if (!teamId) return;
    if (!memberIds.length) {
      toast.info(planningCopy.formatTeamNoMembers(team?.name || planningCopy.defaults.team));
      return;
    }
    setPinnedTeamIds((prev) => (prev.includes(teamId) ? prev : [...prev, teamId]));
    setPinnedAgentIds((prev) => prev.filter((id) => !memberIds.includes(String(id))));
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      memberIds.forEach((id) => next.add(id));
      return next;
    });
    setAgentAddMode(null);
    setAgentFilterSearch("");
    toast.success(planningCopy.formatTeamAdded(team.name || planningCopy.defaults.team));
  };
  const removePinnedTeam = (teamId) => {
    const teamIdStr = String(teamId);
    const team = planningTeams.find((row) => String(row.id) === teamIdStr);
    const memberIds = new Set((team?.memberUserIds || []).map(String));
    const remainingTeamMemberIds = new Set();
    pinnedTeams.forEach((row) => {
      if (String(row.id) === teamIdStr) return;
      (row.memberUserIds || []).forEach((id) => remainingTeamMemberIds.add(String(id)));
    });
    const soloIds = new Set(pinnedAgentIds.map(String));
    setPinnedTeamIds((prev) => prev.filter((id) => id !== teamIdStr));
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      memberIds.forEach((id) => {
        if (!remainingTeamMemberIds.has(id) && !soloIds.has(id)) next.delete(id);
      });
      return next;
    });
  };
  const toggleTeamSelection = (team) => {
    const memberIds = (team?.memberUserIds || []).map(String).filter(Boolean);
    if (!memberIds.length) return;
    const allSelected = memberIds.every((id) => selectedUsers.has(id));
    setFocusedAgentId(`team:${String(team?.id || "")}`);
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        memberIds.forEach((id) => next.delete(id));
      } else {
        memberIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };
  const removePinnedAgent = (userId) => {
    const userIdStr = String(userId);
    setPinnedAgentIds((prev) => prev.filter((id) => id !== userIdStr));
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      next.delete(userIdStr);
      return next;
    });
  };
  const allVisibleAgentIds = useMemo(() => {
    const ids = new Set(pinnedAgentIds.map(String));
    teamMemberIdSet.forEach((id) => ids.add(id));
    return [...ids];
  }, [pinnedAgentIds, teamMemberIdSet]);
  const selectAllPinnedAgents = () => {
    setSelectedUsers(new Set(allVisibleAgentIds));
  };
  const soloPinnedAgents = useMemo(() => {
    const byId = new Map(users.map((u) => [String(u.id), u]));
    return pinnedAgentIds
      .map((id) => byId.get(String(id)))
      .filter((userItem) => userItem && !teamMemberIdSet.has(String(userItem.id)));
  }, [pinnedAgentIds, users, teamMemberIdSet]);
  const availableAgentsToAdd = useMemo(() => {
    const pinnedSolo = new Set(pinnedAgentIds.map(String));
    const query = agentFilterSearch.trim().toLowerCase();
    return users.filter((u) => {
      const id = String(u.id);
      if (pinnedSolo.has(id) || teamMemberIdSet.has(id)) return false;
      if (!query) return true;
      const name = (u.name || u.nom || u.username || u.email || "").toLowerCase();
      return name.includes(query);
    });
  }, [users, pinnedAgentIds, teamMemberIdSet, agentFilterSearch]);
  const availableTeamsToAdd = useMemo(() => {
    const pinned = new Set(pinnedTeamIds.map(String));
    const query = agentFilterSearch.trim().toLowerCase();
    return planningTeams.filter((team) => {
      if (pinned.has(String(team.id))) return false;
      if (!query) return true;
      const haystack = `${team.name || ""} ${team.description || ""}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [planningTeams, pinnedTeamIds, agentFilterSearch]);
  const toggleClient = (clientId) => {
    if (clientId == null || clientId === "") return;
    const newSelected = new Set(selectedClientsFilter);
    const clientIdStr = String(clientId);
    setFocusedClientId(clientIdStr);
    if (newSelected.has(clientIdStr)) {
      newSelected.delete(clientIdStr);
    } else {
      newSelected.add(clientIdStr);
    }
    setSelectedClientsFilter(newSelected);
  };
  const toggleTypeFilter = (typeValue) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(typeValue)) next.delete(typeValue);
      else next.add(typeValue);
      return next;
    });
  };
  const typeCounts = useMemo(() => {
    const counts = {};
    allEvents.forEach((event) => {
      const type = event.resource || "other";
      counts[type] = (counts[type] || 0) + 1;
    });
    return counts;
  }, [allEvents]);
  const userCounts = useMemo(() => {
    const counts = {};
    allEvents.forEach((event) => {
      const eventAssignedIds =
        Array.isArray(event.assignedUserIds) && event.assignedUserIds.length > 0
          ? event.assignedUserIds.map((id) => String(id))
          : event.assignedUserId || event._rawData?.assigned_user_id
            ? [String(event.assignedUserId || event._rawData?.assigned_user_id)]
            : [];
      eventAssignedIds.forEach((userIdStr) => {
        counts[userIdStr] = (counts[userIdStr] || 0) + 1;
      });
    });
    return counts;
  }, [allEvents]);
  const clientCounts = useMemo(() => {
    const counts = {};
    allEvents.forEach((event) => {
      const clientId = event.clientId || event._rawData?.client_id;
      if (clientId) {
        const clientIdStr = String(clientId);
        counts[clientIdStr] = (counts[clientIdStr] || 0) + 1;
      }
    });
    return counts;
  }, [allEvents]);
  const filteredClientsForPane = useMemo(() => {
    const list = (Array.isArray(clients) ? clients : []).filter((c) => c != null && c.id != null);
    const query = clientFilterSearch.trim().toLowerCase();
    const byName = (a, b) =>
      String(a.name || a.nom || "").localeCompare(String(b.name || b.nom || ""), "fr", {
        sensitivity: "base",
      });

    if (query) {
      return list
        .filter((client) =>
          String(client.name || client.nom || "")
            .toLowerCase()
            .includes(query),
        )
        .sort(byName)
        .slice(0, PLANNING_CLIENTS_SEARCH_LIMIT);
    }

    /* Sans recherche : seulement quelques clients (sélectionnés + avec events). */
    const selected = [];
    const withEvents = [];
    list.forEach((client) => {
      if (!client || client.id == null) return;
      const id = String(client.id);
      if (selectedClientsFilter.has(id)) selected.push(client);
      else if ((clientCounts[id] || 0) > 0) withEvents.push(client);
    });
    selected.sort(byName);
    withEvents.sort(byName);
    const preview = [...selected];
    for (const client of withEvents) {
      if (preview.length >= PLANNING_CLIENTS_PREVIEW_LIMIT) break;
      preview.push(client);
    }
    /* Si rien à montrer : petit aperçu alphabétique pour amorcer la recherche. */
    if (preview.length === 0) {
      return [...list]
        .filter((c) => c?.id != null)
        .sort(byName)
        .slice(0, PLANNING_CLIENTS_PREVIEW_LIMIT);
    }
    return preview.slice(0, Math.max(PLANNING_CLIENTS_PREVIEW_LIMIT, selected.length));
  }, [clients, clientFilterSearch, selectedClientsFilter, clientCounts]);
  const handleNavigate = (newDate) => {
    setCurrentDate(newDate);
  };
  useEffect(() => {
    markSuppressSlotSelect(350);
  }, [view, monthsShown, markSuppressSlotSelect]);
  const goToDay = useCallback((date) => {
    const target = moment(date);
    if (!target.isValid()) return;
    setCurrentDate(target.toDate());
    setView("day");
  }, []);
  /** Opens the creation form; `schedule` holds the dates and hours to start from. */
  const openCreateEventModal = (schedule = null, { agentId = null } = {}) => {
    if (!canCreateEvent) return;
    const viewedDay = moment(currentDate);
    const startSchedule =
      schedule ||
      (view === "day" && viewedDay.isValid() && !viewedDay.isSame(moment(), "day")
        ? scheduleForDay(viewedDay)
        : defaultNewEventSchedule());
    setEditingEvent(null);
    setEventForm({
      ...createDefaultEventForm(agentId || user?.id),
      ...startSchedule,
    });
    setSelectedClient("");
    setSelectedAssignedUsers(agentId ? [String(agentId)] : user?.id ? [String(user.id)] : []);
    setClientSearch("");
    setSelectedLinkedItems([]);
    setLinkedSearch("");
    setLinkedTypeFilter("all");
    setAssigneeSearch("");
    setAssigneeDropdownOpen(false);
    setEventModalOpen(true);
  };
  /**
   * A click or a drag on empty cells creates an event over that selection. Without the right
   * to create, a click outside the day view opens that day.
   */
  const handlePlanningSelectSlot = ({ start, end, action, agentId = null }) => {
    if (!canClickCreate || !start || shouldSuppressSlotSelect()) return;
    if (canCreateEvent) {
      openCreateEventModal(scheduleFromSlotSelection({ start, end, action }), { agentId });
      return;
    }
    if (view !== "day") goToDay(start);
  };
  const canSelectSlots = canClickCreate && (canCreateEvent || view !== "day");
  /** The round view asks before its unsaved changes are dropped. */
  const confirmLeaveTour = useCallback(
    async () => (view === "tour" && tourLeaveGuardRef.current ? tourLeaveGuardRef.current() : true),
    [view],
  );
  const handleNavigateMulti = async (action) => {
    if (!(await confirmLeaveTour())) return;
    if (action === "TODAY") {
      setCurrentDate(moment().toDate());
      return;
    }
    const next = moment(currentDate);
    const unit =
      view === "week" || view === "agenda"
        ? "week"
        : view === "day" || view === "tour"
          ? "day"
          : "month";
    if (action === "PREV") next.subtract(1, unit);
    else if (action === "NEXT") next.add(1, unit);
    setCurrentDate(next.toDate());
  };
  const planningViewOptions = useMemo(
    () => [
      { id: "day", label: planningCopy.toolbar.day },
      { id: "week", label: planningCopy.toolbar.week },
      { id: "month-1", label: planningCopy.formatMonthsButton(1) },
      { id: "month-2", label: planningCopy.formatMonthsButton(2) },
      { id: "month-3", label: planningCopy.formatMonthsButton(3) },
      { id: "agenda", label: planningCopy.toolbar.agenda },
      { id: "tour", label: planningCopy.toolbar.tour },
    ],
    [planningCopy],
  );
  const handlePlanningViewChange = useCallback(
    async (nextId) => {
      if (nextId !== "tour" && !(await confirmLeaveTour())) return;
      markSuppressSlotSelect(500);
      if (nextId === "day" || nextId === "week" || nextId === "agenda" || nextId === "tour") {
        setView(nextId);
        return;
      }
      const monthsMatch = /^month-([123])$/.exec(String(nextId || ""));
      if (monthsMatch) {
        setView("month");
        setMonthsShown(Number(monthsMatch[1]));
      }
    },
    [markSuppressSlotSelect, confirmLeaveTour],
  );
  const PlanningToolbar = (toolbarProps) => {
    const nav = toolbarProps?.onNavigate || handleNavigateMulti;
    const activeView = toolbarProps?.view ?? view;
    const activeDate = toolbarProps?.date ?? currentDate;
    const activeMonthsShown = activeView === "month" && view === "month" ? monthsShown : 1;
    const toolbarLabel = capitalizeLabel(
      planningCopy.formatToolbarLabel(activeView, activeDate, activeMonthsShown),
    );
    const segmentedValue = view === "month" ? `month-${monthsShown}` : view;
    return (
      <div className={styles.planningToolbar}>
        <div className={styles.toolbarNav}>
          <button
            type="button"
            onClick={() => nav("PREV")}
            className={`${styles.toolbarBtn} ${styles.toolbarBtnIcon}`}
            aria-label={planningCopy.toolbar.prevPeriod}
          >
            <Icon icon="mdi:chevron-left" aria-hidden />
          </button>
          <span className={styles.toolbarLabel}>{toolbarLabel}</span>
          <button
            type="button"
            onClick={() => nav("NEXT")}
            className={`${styles.toolbarBtn} ${styles.toolbarBtnIcon}`}
            aria-label={planningCopy.toolbar.nextPeriod}
          >
            <Icon icon="mdi:chevron-right" aria-hidden />
          </button>
        </div>
        <div className={styles.toolbarControls}>
          <button type="button" onClick={() => nav("TODAY")} className={styles.toolbarBtn}>
            {planningCopy.toolbar.today}
          </button>
          <ActivityStatusSegmented
            value={segmentedValue}
            onChange={handlePlanningViewChange}
            options={planningViewOptions}
            ariaLabel={planningCopy.toolbar.viewsAria || "Vues"}
          />
        </div>
      </div>
    );
  };
  const handleInputChange = (field, value) => {
    setEventForm((prev) => applyEventFormFieldChange(prev, field, value));
  };
  const handleClientChange = (clientId) => {
    setSelectedClient(clientId);
    setEventForm((prev) => ({
      ...prev,
      clientId: clientId ? parseInt(clientId) : null,
      equipmentId: null,
    }));
    setSelectedLinkedItems([]);
  };
  const filteredClientOptions = useMemo(() => {
    const query = clientSearch.trim().toLowerCase();
    if (!query) return clients;
    return clients.filter((c) => (c.name || c.nom || "").toLowerCase().includes(query));
  }, [clients, clientSearch]);
  const filteredAssigneeOptions = useMemo(() => {
    const query = assigneeSearch.trim().toLowerCase();
    if (!query) return users;
    return users.filter((u) => {
      const label = (u.name || u.nom || u.username || u.email || "").toLowerCase();
      return label.includes(query);
    });
  }, [users, assigneeSearch]);
  const linkableItems = useMemo(() => {
    const byId = new Map();
    const pushUnique = (item) => {
      if (!item?.id) return;
      const key = `${item.group}:${String(item.id)}`;
      if (byId.has(key)) return;
      byId.set(key, item);
    };
    peripherals.forEach((p) => {
      pushUnique({
        id: String(p.id),
        label: p.name,
        type: p.type,
        group: planningCopy.linkedGroups.infrastructure,
      });
    });
    cybersecurities.forEach((c) => {
      pushUnique({
        id: String(c.id),
        label: c.name,
        type: c.type,
        group:
          c.type === "Antivirus" || c.type === "Antispam"
            ? c.type
            : planningCopy.linkedGroups.cybersecurity,
      });
    });
    services.forEach((s) => {
      pushUnique({
        id: String(s.id),
        label: s.name,
        type: s.type,
        group:
          s.type === "Office365" ? planningCopy.linkedGroups.tenant : planningCopy.linkedGroups.ndd,
      });
    });
    return Array.from(byId.values());
  }, [peripherals, cybersecurities, services, planningCopy]);
  const getLinkedTypeOrderIndex = (itemOrType) => {
    const typeValue =
      typeof itemOrType === "string" ? itemOrType : itemOrType?.type || itemOrType?.group || "";
    const type = String(typeValue).toLowerCase();
    if (type.includes("internet")) return 0;
    if (type.includes("firewall")) return 1;
    if (type.includes("serveur")) return 2;
    if (type.includes("stock")) return 3;
    if (type.includes("switch")) return 4;
    if (type.includes("borne") || type.includes("wifi")) return 5;
    if (type.includes("camera") || type.includes("cam")) return 6;
    if (type.includes("antivirus")) return 7;
    if (type.includes("antispam")) return 8;
    if (type.includes("sauveg")) return 9;
    if (type.includes("office365") || type.includes("tenant")) return 10;
    if (type.includes("ndd") || type.includes("domaine")) return 11;
    return 99;
  };
  const linkedTypeOptions = useMemo(() => {
    const set = new Set(linkableItems.map((item) => item.type).filter(Boolean));
    return Array.from(set).sort((a, b) => {
      const orderDiff = getLinkedTypeOrderIndex(a) - getLinkedTypeOrderIndex(b);
      if (orderDiff !== 0) return orderDiff;
      return String(a).localeCompare(String(b), locale);
    });
  }, [linkableItems, locale]);
  const linkedTypeButtons = useMemo(
    () => eventFormCopy.linkedTypeButtons(linkedTypeOptions),
    [eventFormCopy, linkedTypeOptions],
  );
  const linkableItemsByGroup = useMemo(() => {
    const grouped = {};
    const query = linkedSearch.trim().toLowerCase();
    linkableItems
      .filter((item) => {
        if (linkedTypeFilter !== "all" && item.type !== linkedTypeFilter) return false;
        if (!query) return true;
        return (
          (item.label || "").toLowerCase().includes(query) ||
          (item.type || "").toLowerCase().includes(query) ||
          (item.group || "").toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        const typeCmp = getLinkedTypeOrderIndex(a) - getLinkedTypeOrderIndex(b);
        if (typeCmp !== 0) return typeCmp;
        return String(a.label || "").localeCompare(String(b.label || ""), locale);
      })
      .forEach((item) => {
        if (!grouped[item.group]) grouped[item.group] = [];
        grouped[item.group].push(item);
      });
    return grouped;
  }, [linkableItems, linkedSearch, linkedTypeFilter, locale]);
  const toggleLinkedItem = (itemId) => {
    setSelectedLinkedItems((prev) => {
      const exists = prev.includes(itemId);
      if (exists) return prev.filter((id) => id !== itemId);
      return [...prev, itemId];
    });
  };
  const persistEventAssignee = useCallback(
    async (calendarEvent, assignedUserId) => {
      const eventId = getPlanningEventId(calendarEvent);
      if (!eventId || calendarEvent._isCampaign || !assignedUserId) return null;
      if (String(assignedUserId) === String(getEventPrimaryAgentId(calendarEvent))) {
        return null;
      }
      const newStart = new Date(calendarEvent.start);
      const newEnd = new Date(calendarEvent.end);
      const payload = buildEventMovePayload(calendarEvent, newStart, newEnd, {
        assignedUserId,
      });
      const assignee = users.find((u) => String(u.id) === String(assignedUserId));
      const assignedUserName = assignee?.name || assignee?.nom || assignee?.username || null;
      let rollback = null;
      setEvents((prev) => {
        rollback = prev;
        return applyLocalEventMove(prev, eventId, {
          start: newStart,
          end: newEnd,
          assignedUserId,
          users,
        });
      });
      try {
        await updateEvent(eventId, payload);
        toast.success(planningCopy.toasts.assigneeUpdated);
        return {
          assignedUserId: String(assignedUserId),
          assignedUserName,
        };
      } catch (error) {
        if (rollback) setEvents(rollback);
        toast.error(error.message || planningCopy.toasts.assigneeUpdateError);
        throw error;
      }
    },
    [users, planningCopy],
  );
  const handleAssignAgentFromTooltip = useCallback(
    (calendarEvent, assignedUserId) => persistEventAssignee(calendarEvent, assignedUserId),
    [persistEventAssignee],
  );
  const persistEventMove = useCallback(
    async (calendarEvent, newStart, newEnd, { assignedUserId } = {}) => {
      if (!isPlanningEventDraggable(calendarEvent)) return;
      const eventId = getPlanningEventId(calendarEvent);
      if (!eventId) return;
      const payload = buildEventMovePayload(calendarEvent, newStart, newEnd, {
        assignedUserId,
      });
      let rollback = null;
      setEvents((prev) => {
        rollback = prev;
        return applyLocalEventMove(prev, eventId, {
          start: newStart,
          end: newEnd,
          assignedUserId,
          users,
        });
      });
      try {
        await updateEvent(eventId, payload);
      } catch (error) {
        if (rollback) setEvents(rollback);
        toast.error(error.message || planningCopy.toasts.moveError);
      }
    },
    [users, planningCopy],
  );
  const handleCalendarEventDrop = useCallback(
    ({ event, start, end }) => {
      if (!isPlanningEventDraggable(event)) return;
      markSuppressSlotSelect();
      persistEventMove(event, start, end);
    },
    [markSuppressSlotSelect, persistEventMove],
  );
  const handleCalendarEventResize = useCallback(
    ({ event, start, end }) => {
      if (!isPlanningEventDraggable(event)) return;
      markSuppressSlotSelect();
      persistEventMove(event, start, end);
    },
    [markSuppressSlotSelect, persistEventMove],
  );
  const handleMonthEventDrop = useCallback(
    (eventId, targetDate) => {
      const calendarEvent = displayEvents.find(
        (item) => String(getPlanningEventId(item)) === String(eventId),
      );
      if (!calendarEvent || !isPlanningEventDraggable(calendarEvent)) return;
      markSuppressSlotSelect();
      const { start, end } = computeMonthDropRange(calendarEvent, targetDate);
      persistEventMove(calendarEvent, start, end);
    },
    [displayEvents, markSuppressSlotSelect, persistEventMove],
  );
  const handleWeekEventMove = useCallback(
    ({ event, start, agentId, allDay = false, preserveSchedule = false }) => {
      if (!isPlanningEventDraggable(event)) return;
      markSuppressSlotSelect();
      if (preserveSchedule && agentId) {
        persistEventMove(event, new Date(event.start), new Date(event.end), {
          assignedUserId: agentId,
        });
        return;
      }
      if (allDay) {
        const { start: nextStart, end: nextEnd } = computeMovedAllDayRange(event, moment(start));
        persistEventMove(event, nextStart, nextEnd, {
          assignedUserId: agentId,
        });
        return;
      }
      const slotStart = moment(start);
      const { start: nextStart, end: nextEnd } = computeMovedTimedRange(event, slotStart.toDate());
      persistEventMove(event, nextStart, nextEnd, {
        assignedUserId: agentId,
      });
    },
    [markSuppressSlotSelect, persistEventMove],
  );
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!eventForm.title.trim()) {
      toast.error(eventFormCopy.toasts.titleRequired);
      return;
    }
    if (!Array.isArray(selectedAssignedUsers) || selectedAssignedUsers.length === 0) {
      toast.error(eventFormCopy.toasts.assigneeRequired);
      return;
    }
    if (!eventForm.startDate || !eventForm.endDate) {
      toast.error(eventFormCopy.toasts.datesRequired);
      return;
    }
    const isAllDay = !!eventForm.allDay;
    const safeDurationDays = Math.max(1, Number(eventForm.durationDays) || 1);
    const startMomentValue = isAllDay
      ? moment(eventForm.startDate).startOf("day")
      : moment(`${eventForm.startDate} ${eventForm.startTime}`, "YYYY-MM-DD HH:mm");
    const endMomentValue = isAllDay
      ? (eventForm.businessDaysOnly
          ? getBusinessEndDate(eventForm.startDate, safeDurationDays)
          : getCalendarEndDate(eventForm.startDate, safeDurationDays)
        ).endOf("day")
      : moment(`${eventForm.endDate} ${eventForm.endTime}`, "YYYY-MM-DD HH:mm");
    if (!startMomentValue.isValid() || !endMomentValue.isValid()) {
      toast.error(eventFormCopy.toasts.invalidDates);
      return;
    }
    if (!endMomentValue.isAfter(startMomentValue)) {
      toast.error(eventFormCopy.toasts.endBeforeStart);
      return;
    }
    setSaving(true);
    try {
      const linkedItemsPayload = selectedLinkedItems
        .map((id) => linkableItems.find((item) => String(item.id) === String(id)))
        .filter(Boolean);
      const primaryEquipmentId =
        selectedLinkedItems.length > 0
          ? String(selectedLinkedItems[0])
          : eventForm.equipmentId && String(eventForm.equipmentId).trim() !== ""
            ? String(eventForm.equipmentId).trim()
            : null;
      const existingMeta =
        parseEventDescription(
          editingEvent?._rawData?.description || editingEvent?.description || "",
        ).meta || {};
      const descriptionValue = serializeEventDescription(eventForm.description, {
        ...existingMeta,
        linkedItems: linkedItemsPayload,
        assignedUserIds: selectedAssignedUsers,
        schedule: {
          allDay: isAllDay,
          businessDaysOnly: !!eventForm.businessDaysOnly,
          durationDays: safeDurationDays,
        },
        todosEnabled: false,
        todosAssignEnabled: false,
        todos: [],
      });
      const eventData = {
        title: eventForm.title.trim(),
        type: eventForm.type,
        start: formatPlanningDateTime(startMomentValue),
        end: formatPlanningDateTime(endMomentValue),
        description: descriptionValue,
        clientId: eventForm.clientId || null,
        equipmentId: primaryEquipmentId,
        assignedUserId:
          selectedAssignedUsers.length > 0
            ? selectedAssignedUsers[0]
            : eventForm.assignedUserId || null,
      };
      if (editingEvent) {
        await updateEvent(editingEvent.id, eventData);
        if (existingMeta.salesPmTask && existingMeta.ticketId && existingMeta.pmTaskId) {
          const equipmentLabel =
            linkedItemsPayload.find((item) => String(item.id) === String(primaryEquipmentId))
              ?.name ||
            linkedItemsPayload.find((item) => String(item.id) === String(primaryEquipmentId))
              ?.label ||
            null;
          await syncSalesPmTaskFromPlanningEvent({
            ticketId: existingMeta.ticketId,
            pmTaskId: existingMeta.pmTaskId,
            equipmentId: primaryEquipmentId,
            equipmentLabel,
            title: eventData.title,
            assignedUserId: eventData.assignedUserId,
            assignedUserIds: selectedAssignedUsers,
            start: eventData.start,
            end: eventData.end,
          }).catch(() => null);
        }
        const eventsList = await fetchEvents();
        const usersList = await fetchUsers().catch(() => []);
        const clientsList = await loadPlanningClientsListCached({
          force: true,
        });
        const eventClientIds = [
          ...new Set(
            (Array.isArray(eventsList) ? eventsList : [])
              .map((e) => resolvePlanningEventClientId(e))
              .filter(Boolean),
          ),
        ];
        const hydratedClients = await hydrateClientsEquipements(eventClientIds, clientsList);
        setClients(hydratedClients);
        const formattedEvents = formatEventsWithEnrichedData(
          eventsList,
          hydratedClients,
          usersList,
        );
        setEvents(formattedEvents);
        toast.success(eventFormCopy.toasts.updated);
      } else {
        await createEvent(eventData);
        const eventsList = await fetchEvents();
        const usersList = await fetchUsers().catch(() => []);
        const clientsList = await loadPlanningClientsListCached({
          force: true,
        });
        const eventClientIds = [
          ...new Set(
            (Array.isArray(eventsList) ? eventsList : [])
              .map((e) => resolvePlanningEventClientId(e))
              .filter(Boolean),
          ),
        ];
        const hydratedClients = await hydrateClientsEquipements(eventClientIds, clientsList);
        setClients(hydratedClients);
        const formattedEvents = formatEventsWithEnrichedData(
          eventsList,
          hydratedClients,
          usersList,
        );
        setEvents(formattedEvents);
        toast.success(eventFormCopy.toasts.created);
      }
      setEventForm(createDefaultEventForm(user?.id));
      setSelectedClient("");
      setSelectedAssignedUsers(user?.id ? [String(user.id)] : []);
      setSelectedLinkedItems([]);
      setClientSearch("");
      setLinkedSearch("");
      setLinkedTypeFilter("all");
      setAssigneeSearch("");
      setAssigneeDropdownOpen(false);
      setEditingEvent(null);
      setEventModalOpen(false);
    } catch (error) {
      console.error(
        `Error lors de ${editingEvent ? "la mise à jour" : "la création"} de l'événement:`,
        error,
      );
      toast.error(
        error.message ||
          (editingEvent ? eventFormCopy.toasts.updateError : eventFormCopy.toasts.createError),
      );
    } finally {
      setSaving(false);
    }
  };
  /** Opens the round an event comes from, on its technician and day. */
  const openTourForEvent = (event) => {
    const technician = String(event?.assignedUserId || event?.assignedUserIds?.[0] || "");
    const start = moment(event?.start);
    if (technician) setTourTechnicianId(technician);
    if (start.isValid()) setCurrentDate(start.toDate());
    markSuppressSlotSelect(500);
    setView("tour");
  };
  /** Events again after a round changed the planning (no loading screen). */
  const refreshPlanningEvents = async () => {
    try {
      const [eventsList, usersList, clientsList] = await Promise.all([
        fetchEvents(),
        fetchUsers().catch(() => []),
        loadPlanningClientsListCached(),
      ]);
      const eventClientIds = [
        ...new Set(
          (Array.isArray(eventsList) ? eventsList : [])
            .map((e) => resolvePlanningEventClientId(e))
            .filter(Boolean),
        ),
      ];
      const hydratedClients = await hydrateClientsEquipements(eventClientIds, clientsList);
      setClients(hydratedClients);
      setEvents(formatEventsWithEnrichedData(eventsList, hydratedClients, usersList));
    } catch (error) {
      console.error("Error while reloading planning events:", error);
    }
  };
  const handleSelectEvent = (event) => {
    if (event?.privacy_redacted || event?._rawData?.privacy_redacted) return;
    if (event?.isTourStop) {
      openTourForEvent(event);
      return;
    }
    if (event._isCampaign && event._campaignData && onNavigate) {
      onNavigate("CampaignDetail", {
        campaign: event._campaignData,
      });
      return;
    }
    if (!canEditEvent) return;
    const rawEvent = event._rawData || event;
    const startMoment = planningMoment(rawEvent.start || event.start);
    const endMoment = planningMoment(rawEvent.end || event.end);
    const parsedDescription = parseEventDescription(
      rawEvent.description || event.description || "",
    );
    const parsedMeta = parsedDescription.meta || {};
    const linkedItemsMeta = Array.isArray(parsedMeta.linkedItems) ? parsedMeta.linkedItems : [];
    const scheduleMeta =
      parsedMeta.schedule && typeof parsedMeta.schedule === "object" ? parsedMeta.schedule : null;
    const assignedUserIdsMeta = Array.isArray(parsedMeta.assignedUserIds)
      ? parsedMeta.assignedUserIds.map((id) => String(id)).filter(Boolean)
      : [];
    const inferredAllDay =
      startMoment.format("HH:mm") === "00:00" && endMoment.format("HH:mm") === "23:59";
    const allDayValue =
      typeof scheduleMeta?.allDay === "boolean" ? scheduleMeta.allDay : inferredAllDay;
    const businessDaysOnlyValue =
      typeof scheduleMeta?.businessDaysOnly === "boolean" ? scheduleMeta.businessDaysOnly : true;
    const durationValue =
      Number(scheduleMeta?.durationDays) > 0
        ? Math.floor(Number(scheduleMeta.durationDays))
        : businessDaysOnlyValue
          ? getBusinessDaysCountInclusive(startMoment, endMoment)
          : getCalendarDaysCountInclusive(startMoment, endMoment);
    setEventForm({
      title: rawEvent.title || event.title || "",
      type: rawEvent.type || event.resource || "intervention",
      startDate: startMoment.format("YYYY-MM-DD"),
      startTime: startMoment.format("HH:mm"),
      endDate: endMoment.format("YYYY-MM-DD"),
      endTime: endMoment.format("HH:mm"),
      allDay: allDayValue,
      businessDaysOnly: businessDaysOnlyValue,
      durationDays: durationValue,
      description: parsedDescription.text || "",
      clientId: rawEvent.client_id || event.clientId || null,
      equipmentId: rawEvent.equipment_id || event.equipmentId || null,
      assignedUserId: rawEvent.assigned_user_id || event.assignedUserId || user?.id || null,
    });
    setSelectedAssignedUsers(
      assignedUserIdsMeta.length > 0
        ? assignedUserIdsMeta
        : rawEvent.assigned_user_id || event.assignedUserId
          ? [String(rawEvent.assigned_user_id || event.assignedUserId)]
          : user?.id
            ? [String(user.id)]
            : [],
    );
    setEditingEvent({
      id: rawEvent.id || event.id,
      ...rawEvent,
    });
    const linkedFallback = rawEvent.equipment_id ? [String(rawEvent.equipment_id)] : [];
    setSelectedLinkedItems(
      linkedItemsMeta.length > 0
        ? linkedItemsMeta.map((item) => String(item.id)).filter(Boolean)
        : linkedFallback,
    );
    setLinkedSearch("");
    setLinkedTypeFilter("all");
    setAssigneeSearch("");
    setAssigneeDropdownOpen(false);
    const clientId = rawEvent.client_id || event.clientId;
    if (clientId) {
      setSelectedClient(String(clientId));
      const client = clients.find((c) => String(c.id) === String(clientId));
      setClientSearch(client?.name || client?.nom || "");
    } else {
      setSelectedClient("");
      setClientSearch("");
    }
    setEventModalOpen(true);
  };
  const handleDelete = async () => {
    if (!editingEvent) return;
    if (!(await askConfirm(eventFormCopy.deleteEvent.confirm))) {
      return;
    }
    setDeleting(true);
    try {
      await deleteEvent(editingEvent.id);
      setEvents((prev) => prev.filter((event) => event.id !== editingEvent.id));
      toast.success(eventFormCopy.deleteEvent.success);
      handleCloseModal();
    } catch (error) {
      console.error("Error while deleting de l'événement:", error);
      toast.error(error.message || eventFormCopy.deleteEvent.error);
    } finally {
      setDeleting(false);
    }
  };
  const handleCloseModal = () => {
    setEventModalOpen(false);
    setEditingEvent(null);
    setEventForm(createDefaultEventForm(user?.id));
    setSelectedClient("");
    setSelectedAssignedUsers(user?.id ? [String(user.id)] : []);
    setSelectedLinkedItems([]);
    setClientSearch("");
    setClientDropdownOpen(false);
    setLinkedSearch("");
    setLinkedTypeFilter("all");
    setAssigneeSearch("");
    setAssigneeDropdownOpen(false);
  };
  const renderEventPreviewCard =
    (event) =>
    ({ close }) => {
      const canEditThisEvent =
        !event?.privacy_redacted && (Boolean(event?._isCampaign) || canEditEvent);
      // A round's event opens its round (read-only without the right to edit).
      const isTourEvent = Boolean(event?.isTourStop) && !event?.privacy_redacted;
      return (
        <PlanningEventHoverCard
          event={event}
          users={users}
          onNavigate={onNavigate}
          onClose={close}
          onAssignAgent={
            event?.privacy_redacted || isTourEvent ? undefined : handleAssignAgentFromTooltip
          }
          copy={isTourEvent ? tourEventHoverCardCopy : hoverCardCopy}
          onEdit={
            isTourEvent
              ? () => {
                  close();
                  openTourForEvent(event);
                }
              : canEditThisEvent
                ? () => {
                    close();
                    handleSelectEvent(event);
                  }
                : undefined
          }
        />
      );
    };
  const EventComponent = (props) => {
    const { nativeMonthDrag = false, continuesPrior, continuesAfter, onMonthEventResize } = props;
    const event = props.event || {};
    const displayTitle = event.privacy_redacted
      ? planningCopy.defaults.busy || "Busy"
      : event.title || planningCopy.defaults.event;
    if (nativeMonthDrag) {
      return (
        <PlanningMonthEventBar
          event={{
            ...event,
            title: displayTitle,
          }}
          continuesPrior={continuesPrior}
          continuesAfter={continuesAfter}
          renderPreview={renderEventPreviewCard}
          onMonthEventResize={event.privacy_redacted ? undefined : onMonthEventResize}
          eventFallbackTitle={planningCopy.defaults.event}
        />
      );
    }
    const title = displayTitle;
    const timeStr = event.start ? moment(event.start).format("HH:mm") : "";
    const typeIcon = getPlanningEventTypeIcon(event);
    return (
      <SmartTooltip
        trigger="click-contextmenu"
        interactive
        clickSuppressOnDrag
        content={renderEventPreviewCard(event)}
        tooltipClassName={styles.eventHoverPortal}
        data-tooltip-position="planning-popover"
        as="span"
        className={styles.eventBarWrapper}
      >
        <span className={styles.eventBarContent}>
          <Icon icon={typeIcon} className={styles.eventTypeIcon} aria-hidden />
          {timeStr ? <span className={styles.eventBarTime}>{timeStr}</span> : null}
          <span className={styles.eventBarTitle}>{title}</span>
        </span>
      </SmartTooltip>
    );
  };
  const renderWeekEvent = (event) => {
    const title = event.privacy_redacted
      ? planningCopy.defaults.busy || "Busy"
      : event.title || planningCopy.defaults.event;
    const timeStr = event.start ? moment(event.start).format("HH:mm") : "";
    const typeIcon = getPlanningEventTypeIcon(event);
    return (
      <SmartTooltip
        trigger="click-contextmenu"
        interactive
        clickSuppressOnDrag
        content={renderEventPreviewCard(event)}
        tooltipClassName={styles.eventHoverPortal}
        data-tooltip-position="planning-popover"
        as="span"
        className={styles.weekEventTooltipWrap}
      >
        <span className={styles.weekEventLabel}>
          <Icon icon={typeIcon} className={styles.eventTypeIcon} aria-hidden />
          {timeStr ? `${timeStr} ` : ""}
          {title}
        </span>
      </SmartTooltip>
    );
  };
  const eventStyleGetter = planningEventStyleGetter;
  const planningTypes = eventFormCopy.planningTypes;
  const renderFilterItem = (
    key,
    label,
    count,
    active,
    onClick,
    icon,
    focused = false,
    iconColor = null,
  ) => (
    <button
      key={key}
      type="button"
      className={`${finderKit.finderSecItem} ${styles.planningSecItem} ${active ? `${finderKit.finderSecItemActive} ${styles.planningSecItemActive}` : ""}`}
      onClick={onClick}
      aria-pressed={active}
      aria-current={focused ? "true" : undefined}
    >
      {icon ? (
        <Icon
          icon={icon}
          className={`${finderKit.finderSecItemIcon} ${styles.clientFilterBrandIcon}`}
          style={iconColor ? { color: iconColor } : undefined}
          aria-hidden
        />
      ) : null}
      <span className={finderKit.finderSecItemLabel}>{label}</span>
      <span className={`${styles.filterItemCount} ${styles.planningSecCount}`}>{count}</span>
    </button>
  );
  const renderAgentFilterRow = (userItem, { nested = false, removable = true } = {}) => {
    const userIdStr = String(userItem.id);
    const count = userCounts[userIdStr] || 0;
    const userName =
      userItem.name || userItem.nom || userItem.username || planningCopy.defaults.user;
    const active = selectedUsers.has(userIdStr);
    const isMe = String(userItem.id) === String(user?.id);
    const focused = focusedAgentId === userIdStr;
    return (
      <div
        key={userItem.id}
        className={`${styles.agentFilterRow} ${nested ? styles.agentFilterRowNested : ""} ${active ? styles.agentFilterRowActive : ""}`}
      >
        <button
          type="button"
          className={`${finderKit.finderSecItem} ${styles.planningSecItem} ${styles.agentFilterToggle} ${active ? `${finderKit.finderSecItemActive} ${styles.planningSecItemActive}` : ""}`}
          onClick={() => toggleUser(userItem.id)}
          aria-pressed={active}
          aria-current={focused ? "true" : undefined}
          title={
            active
              ? planningCopy.formatHideAgentPlanning(userName)
              : planningCopy.formatShowAgentPlanning(userName)
          }
        >
          <span
            className={`${styles.agentFilterCheck} ${active ? styles.agentFilterCheckActive : ""}`}
            aria-hidden
          >
            {active ? <Icon icon="mdi:check" /> : null}
          </span>
          <span
            className={styles.agentColorDot}
            style={{
              backgroundColor: getAgentColor(userItem.id),
            }}
            aria-hidden
          />
          <span className={finderKit.finderSecItemLabel}>
            {userName}
            {isMe ? ` ${planningCopy.filters.meSuffix}` : ""}
          </span>
          <span className={`${styles.filterItemCount} ${styles.planningSecCount}`}>{count}</span>
        </button>
        {removable ? (
          <button
            type="button"
            className={styles.agentFilterRemove}
            onClick={() => removePinnedAgent(userItem.id)}
            aria-label={planningCopy.formatRemoveAgentFromList(userName)}
            title={planningCopy.filters.removeFromList}
          >
            <Icon icon="mdi:close" width={14} height={14} aria-hidden />
          </button>
        ) : null}
      </div>
    );
  };
  const renderTeamFilterGroup = (team) => {
    const memberIds = (team.memberUserIds || []).map(String).filter(Boolean);
    const members = memberIds.map((id) => users.find((u) => String(u.id) === id)).filter(Boolean);
    const selectedCount = memberIds.filter((id) => selectedUsers.has(id)).length;
    const allSelected = memberIds.length > 0 && selectedCount === memberIds.length;
    const partialSelected = selectedCount > 0 && !allSelected;
    const teamCount = memberIds.reduce((sum, id) => sum + (userCounts[id] || 0), 0);
    const teamName = team.name || planningCopy.defaults.team;
    const teamFocusId = `team:${String(team.id)}`;
    const focused = focusedAgentId === teamFocusId;
    return (
      <div key={team.id} className={styles.teamFilterGroup}>
        <div
          className={`${styles.agentFilterRow} ${styles.teamFilterRow} ${allSelected || partialSelected ? styles.agentFilterRowActive : ""}`}
        >
          <button
            type="button"
            className={`${finderKit.finderSecItem} ${styles.planningSecItem} ${styles.agentFilterToggle} ${allSelected || partialSelected ? `${finderKit.finderSecItemActive} ${styles.planningSecItemActive}` : ""}`}
            onClick={() => toggleTeamSelection(team)}
            aria-pressed={allSelected}
            aria-current={focused ? "true" : undefined}
            title={
              allSelected
                ? planningCopy.formatHideTeamPlanning(teamName)
                : planningCopy.formatShowTeamPlanning(teamName)
            }
          >
            <span
              className={`${styles.agentFilterCheck} ${allSelected ? styles.agentFilterCheckActive : ""} ${partialSelected ? styles.agentFilterCheckPartial : ""}`}
              aria-hidden
            >
              {allSelected ? (
                <Icon icon="mdi:check" />
              ) : partialSelected ? (
                <Icon icon="mdi:minus" />
              ) : null}
            </span>
            <span
              className={styles.teamFilterIcon}
              style={
                team.color
                  ? {
                      backgroundColor: `${team.color}22`,
                      color: team.color,
                    }
                  : undefined
              }
              aria-hidden
            >
              <Icon icon={team.icon || "mdi:account-group-outline"} />
            </span>
            <span className={finderKit.finderSecItemLabel}>{teamName}</span>
            <span className={styles.teamFilterMeta}>
              {planningCopy.formatTeamMemberCount(members.length || memberIds.length)}
            </span>
            <span className={`${styles.filterItemCount} ${styles.planningSecCount}`}>
              {teamCount}
            </span>
          </button>
          <button
            type="button"
            className={styles.agentFilterRemove}
            onClick={() => removePinnedTeam(team.id)}
            aria-label={planningCopy.formatRemoveTeamFromList(teamName)}
            title={planningCopy.filters.removeFromList}
          >
            <Icon icon="mdi:close" width={14} height={14} aria-hidden />
          </button>
        </div>
        <div className={styles.teamFilterMembers}>
          {members.length === 0 ? (
            <p className={styles.agentFilterHint}>{planningCopy.filters.teamEmptyMembers}</p>
          ) : (
            members.map((member) =>
              renderAgentFilterRow(member, {
                nested: true,
                removable: false,
              }),
            )
          )}
        </div>
      </div>
    );
  };
  const sidebarPrimaryOptions = useMemo(
    () => [
      { id: "agents", label: planningCopy.filters.agents },
      { id: "clients", label: planningCopy.filters.clients },
    ],
    [planningCopy],
  );
  const agentAddOptions = useMemo(
    () => [
      { id: "agent", label: planningCopy.filters.agent },
      { id: "team", label: planningCopy.filters.team },
    ],
    [planningCopy],
  );

  return (
    <div className={`${mspStyles.mspPage} ${layout.page} msp-page-grid`}>
      <div className={mspStyles.mspLayout}>
        <div className={mspStyles.mspMain}>
          <main
            className={`${mspStyles.mspContent} ${mspStyles.mspContentList} ${layout.contentNoHero}`}
          >
            <h1 className={layout.srOnly}>{planningCopy.title}</h1>
            <div
              className={`${layout.shell} ${layout.shellWide} ${layout.shellFull} ${styles.planningShell}`}
            >
              <div
                className={`${finderKit.finderLayout} ${styles.planningFinderLayout} ${view === "tour" ? styles.planningFinderLayoutTour : ""}`}
              >
                {/* Tournée : le technicien se choisit dans son en-tête, la carte prend la place. */}
                <aside
                  className={`${finderKit.finderSidebar} ${styles.planningFinderSidebar}`}
                  hidden={view === "tour"}
                  aria-label={planningCopy.filters.aria}
                >
                  <nav
                    ref={sidebarPrimaryTrackRef}
                    className={`${finderKit.finderPrimary} ${finderKit.finderPrimaryAnimated} ${styles.planningFinderPrimary}`}
                    role="tablist"
                    aria-label={planningCopy.filters.aria}
                  >
                    {sidebarPrimaryIndicator.ready ? (
                      <div
                        className={finderKit.finderNavIndicator}
                        style={{
                          transform: `translate3d(0, ${sidebarPrimaryIndicator.top}px, 0)`,
                          height: sidebarPrimaryIndicator.height,
                        }}
                        aria-hidden
                      />
                    ) : null}
                    {sidebarPrimaryOptions.map((option) => {
                      const active = sidebarSection === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          aria-current={active ? "page" : undefined}
                          className={`${finderKit.finderItem} ${active ? finderKit.finderItemActive : ""}`}
                          onClick={() => setSidebarSection(option.id)}
                        >
                          <Icon
                            icon={
                              option.id === "agents"
                                ? "mdi:account-group-outline"
                                : "mdi:office-building-outline"
                            }
                            className={finderKit.finderItemIcon}
                            aria-hidden
                          />
                          <span className={finderKit.finderItemLabel}>{option.label}</span>
                        </button>
                      );
                    })}
                  </nav>

                  <UiKitScrollFadeShell
                    className={`${finderKit.finderSecondaryShell} ${styles.planningFinderSecondaryShell}`}
                  >
                    <div
                      className={`${finderKit.finderSecondary} ${styles.planningFinderSecondary}`}
                    >
                      <div
                        className={`${finderKit.finderSecReveal} ${finderSecEnter ? finderKit.finderSecRevealActive : ""}`.trim()}
                      >
                        {sidebarSection === "agents" ? (
                          <div className={finderKit.finderSecPanel}>
                            <div className={finderKit.finderSecTitleRow}>
                              <p className={finderKit.finderSecTitle}>
                                {planningCopy.filters.agents}
                              </p>
                              <div className={styles.filtersPaneHeaderActions}>
                                {allVisibleAgentIds.length > 1 &&
                                  selectedUsers.size < allVisibleAgentIds.length && (
                                    <button
                                      type="button"
                                      className={styles.filtersPaneAction}
                                      onClick={selectAllPinnedAgents}
                                    >
                                      {planningCopy.filters.all}
                                    </button>
                                  )}
                                {selectedUsers.size > 0 && (
                                  <button
                                    type="button"
                                    className={styles.filtersPaneAction}
                                    onClick={() => setSelectedUsers(new Set())}
                                  >
                                    {planningCopy.filters.none}
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className={styles.agentAddRow} ref={agentFilterAddRef}>
                              <ActivityStatusSegmented
                                value={agentAddMode || ""}
                                onChange={(mode) => openAgentAddMode(mode)}
                                options={agentAddOptions}
                                ariaLabel={planningCopy.filters.agents}
                              />
                              {agentAddMode && (
                                <div className={styles.agentAddDropdown}>
                                  <input
                                    type="text"
                                    className={styles.agentAddSearch}
                                    value={agentFilterSearch}
                                    onChange={(e) => setAgentFilterSearch(e.target.value)}
                                    placeholder={
                                      agentAddMode === "team"
                                        ? planningCopy.filters.searchTeam
                                        : planningCopy.filters.searchAgent
                                    }
                                    autoComplete="off"
                                    autoFocus
                                  />
                                  <div className={styles.agentAddList}>
                                    {agentAddMode === "agent" ? (
                                      availableAgentsToAdd.length === 0 ? (
                                        <p className={styles.agentAddEmpty}>
                                          {agentFilterSearch.trim()
                                            ? planningCopy.filters.noAgentFound
                                            : planningCopy.filters.allAgentsPinned}
                                        </p>
                                      ) : (
                                        availableAgentsToAdd.map((userItem) => {
                                          const userName =
                                            userItem.name ||
                                            userItem.nom ||
                                            userItem.username ||
                                            userItem.email ||
                                            planningCopy.defaults.user;
                                          const isMe = String(userItem.id) === String(user?.id);
                                          return (
                                            <button
                                              key={userItem.id}
                                              type="button"
                                              className={styles.agentAddOption}
                                              onClick={() => addPinnedAgent(userItem.id)}
                                            >
                                              <Icon icon="mdi:account-outline" aria-hidden />
                                              <span>
                                                {userName}
                                                {isMe ? ` ${planningCopy.filters.meSuffix}` : ""}
                                              </span>
                                            </button>
                                          );
                                        })
                                      )
                                    ) : loadingPlanningTeams ? (
                                      <p className={styles.agentAddEmpty}>
                                        {planningCopy.filters.loadingTeams}
                                      </p>
                                    ) : availableTeamsToAdd.length === 0 ? (
                                      <p className={styles.agentAddEmpty}>
                                        {agentFilterSearch.trim()
                                          ? planningCopy.filters.noTeamFound
                                          : planningCopy.filters.noActiveTeams}
                                      </p>
                                    ) : (
                                      availableTeamsToAdd.map((team) => (
                                        <button
                                          key={team.id}
                                          type="button"
                                          className={styles.teamAddOption}
                                          onClick={() => addTeamToPinned(team)}
                                          style={
                                            team.color ? { "--team-color": team.color } : undefined
                                          }
                                        >
                                          <span
                                            className={styles.teamAddIcon}
                                            style={
                                              team.color
                                                ? {
                                                    backgroundColor: `${team.color}22`,
                                                    color: team.color,
                                                  }
                                                : undefined
                                            }
                                          >
                                            <Icon
                                              icon={team.icon || "mdi:account-group-outline"}
                                              aria-hidden
                                            />
                                          </span>
                                          <span className={styles.teamAddBody}>
                                            <span className={styles.teamAddName}>{team.name}</span>
                                            <span className={styles.teamAddMeta}>
                                              {planningCopy.formatTeamMemberCount(
                                                team.memberCount || 0,
                                              )}
                                              {team.description ? ` · ${team.description}` : ""}
                                            </span>
                                          </span>
                                        </button>
                                      ))
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>

                            <div
                              ref={agentsTrackRef}
                              className={`${finderKit.finderSecNav} ${finderKit.finderSecNavAnimated} ${styles.agentsFiltersList}`}
                            >
                              {agentsIndicator.ready ? (
                                <div
                                  className={finderKit.finderNavIndicator}
                                  style={{
                                    transform: `translate3d(0, ${agentsIndicator.top}px, 0)`,
                                    height: agentsIndicator.height,
                                  }}
                                  aria-hidden
                                />
                              ) : null}
                              {pinnedTeams.length === 0 && soloPinnedAgents.length === 0 ? (
                                <p className={styles.agentFilterHint}>
                                  {planningCopy.filters.addAgentsHint}
                                </p>
                              ) : (
                                <>
                                  {pinnedTeams.map((team) => renderTeamFilterGroup(team))}
                                  {soloPinnedAgents.map((userItem) =>
                                    renderAgentFilterRow(userItem),
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className={finderKit.finderSecPanel}>
                            <div className={finderKit.finderSecTitleRow}>
                              <p className={finderKit.finderSecTitle}>
                                {planningCopy.filters.clients}
                              </p>
                              {selectedClientsFilter.size > 0 && (
                                <button
                                  type="button"
                                  className={styles.filtersPaneAction}
                                  onClick={() => setSelectedClientsFilter(new Set())}
                                >
                                  {planningCopy.filters.clear}
                                </button>
                              )}
                            </div>
                            <div className={styles.clientFilterSearchWrap}>
                              <Icon
                                icon="mdi:magnify"
                                className={styles.clientFilterSearchIcon}
                                aria-hidden
                              />
                              <input
                                type="text"
                                className={styles.clientFilterSearch}
                                value={clientFilterSearch}
                                onChange={(e) => setClientFilterSearch(e.target.value)}
                                placeholder={planningCopy.filters.searchClient}
                                autoComplete="off"
                                aria-label={planningCopy.filters.searchClient}
                              />
                              {clientFilterSearch ? (
                                <button
                                  type="button"
                                  className={styles.clientFilterSearchClear}
                                  onClick={() => setClientFilterSearch("")}
                                  aria-label={planningCopy.search.clear}
                                >
                                  <Icon icon="mdi:close" width={14} height={14} aria-hidden />
                                </button>
                              ) : null}
                            </div>
                            <div
                              ref={clientsTrackRef}
                              className={`${finderKit.finderSecNav} ${finderKit.finderSecNavAnimated} ${styles.filtersList}`}
                            >
                              {clientsIndicator.ready ? (
                                <div
                                  className={finderKit.finderNavIndicator}
                                  style={{
                                    transform: `translate3d(0, ${clientsIndicator.top}px, 0)`,
                                    height: clientsIndicator.height,
                                  }}
                                  aria-hidden
                                />
                              ) : null}
                              {filteredClientsForPane.length === 0 ? (
                                <p className={styles.agentFilterHint}>
                                  {clientFilterSearch.trim()
                                    ? planningCopy.filters.noClientFound
                                    : planningCopy.filters.noClients}
                                </p>
                              ) : (
                                filteredClientsForPane.map((client) => {
                                  if (!client || client.id == null) return null;
                                  const clientIdStr = String(client.id);
                                  const count = clientCounts[clientIdStr] || 0;
                                  const clientName =
                                    client.name || client.nom || planningCopy.defaults.client;
                                  const brandIcon = resolveEnterpriseIcon(client.icon);
                                  const brandColor = resolveEnterpriseIconColor(
                                    client.icon_color || client.iconColor,
                                  );
                                  return renderFilterItem(
                                    clientIdStr,
                                    clientName,
                                    count,
                                    selectedClientsFilter.has(clientIdStr),
                                    () => toggleClient(client.id),
                                    brandIcon,
                                    focusedClientId === clientIdStr,
                                    brandColor,
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </UiKitScrollFadeShell>
                </aside>

                <div
                  className={`${finderKit.finderContent} ${styles.planningFinderContent} ${view === "week" || view === "day" || view === "agenda" || view === "month" || view === "tour" ? styles.mainColumnFill : ""}`.trim()}
                >
                  {
                    <div className={`${styles.planningPanelCard} ${styles.planningFinderPanel}`}>
                      <header className={styles.planningHeader}>
                        {view !== "tour" ? (
                          <UiKitCrmListToolbar
                            className={styles.planningHeaderTop}
                            searchValue={searchQuery}
                            onSearchChange={setSearchQuery}
                            onSearchClear={() => setSearchQuery("")}
                            searchPlaceholder={planningCopy.search.placeholder}
                            searchAriaLabel={planningCopy.search.aria}
                            clearSearchLabel={planningCopy.search.clear}
                            filters={
                              <>
                                {planningTypes.map((type) => {
                                  const count = typeCounts[type.value] || 0;
                                  const active = selectedTypes.has(type.value);
                                  const tip = `${type.label} · ${count}`;
                                  return (
                                    <SmartTooltip key={type.value} content={tip}>
                                      <button
                                        type="button"
                                        className={`${layout.statusChip} ${active ? layout.statusChipActive : ""} ${count === 0 ? layout.statusChipDisabled : ""}`}
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => toggleTypeFilter(type.value)}
                                        disabled={count === 0}
                                        aria-label={tip}
                                        aria-pressed={active}
                                      >
                                        <span className={layout.statusChipIcon}>
                                          <Icon icon={type.icon} aria-hidden />
                                        </span>
                                        <span className={layout.statusChipLabel}>{type.label}</span>
                                        <span className={layout.statusChipCount}>{count}</span>
                                      </button>
                                    </SmartTooltip>
                                  );
                                })}
                              </>
                            }
                            filtersAriaLabel={planningCopy.filters?.types || "Types"}
                            createAction={
                              canCreateEvent
                                ? {
                                    label: planningCopy.newEvent,
                                    onClick: () => openCreateEventModal(),
                                  }
                                : null
                            }
                          />
                        ) : null}
                        {/* Masqué (place conservée) tant que la vue préférée n'est pas connue. */}
                        <div
                          style={{
                            display: "contents",
                            visibility: planningPreferencesLoaded ? undefined : "hidden",
                          }}
                          aria-hidden={planningPreferencesLoaded ? undefined : true}
                        >
                          <PlanningToolbar />
                        </div>
                      </header>

                      <div
                        className={`${styles.calendarBody} ${mainContentEnter ? styles.planningContentEnter : styles.planningContentPending} ${view === "month" ? styles.calendarBodyMonth : ""} ${view === "month" && monthsShown === 1 ? styles.calendarBodyMonthSingle : ""} ${view === "week" ? styles.calendarBodyWeek : ""} ${view === "day" ? styles.calendarBodyDay : ""} ${view === "agenda" ? styles.calendarBodyAgenda : ""} ${view === "tour" ? styles.calendarBodyTour : ""}`}
                      >
                        {view === "tour" ? (
                          <PlanningTourView
                            date={moment(currentDate).format("YYYY-MM-DD")}
                            technicianId={tourTechnicianId}
                            onTechnicianChange={(id) => {
                              setTourTechnicianId(id);
                              setFocusedAgentId(id);
                            }}
                            currentUser={user}
                            canEdit={canEditEvent}
                            canOpenTicket={
                              can("planning.open_ticket") ||
                              can("tickets.view") ||
                              can("sales.view")
                            }
                            canOpenPlanningTicket={can("planning.open_ticket")}
                            events={events}
                            clients={clients}
                            locale={locale}
                            onPlanningChanged={refreshPlanningEvents}
                            registerLeaveGuard={registerTourLeaveGuard}
                            onNavigate={onNavigate}
                          />
                        ) : loading ? (
                          <div
                            className={styles.calendarSkeleton}
                            role="status"
                            aria-busy="true"
                            aria-label={planningCopy.loading}
                          >
                            <SkeletonBone className={styles.calendarSkeletonBone} />
                          </div>
                        ) : view === "month" ? (
                          <PlanningMultiMonthView
                            currentDate={currentDate}
                            monthsShown={monthsShown}
                            events={displayEvents}
                            localizer={localizer}
                            EventComponent={EventComponent}
                            eventPropGetter={eventStyleGetter}
                            onSelectSlot={canSelectSlots ? handlePlanningSelectSlot : undefined}
                            onNavigate={handleNavigate}
                            onDrillDown={goToDay}
                            onMonthEventDrop={handleMonthEventDrop}
                            onMonthEventResize={handleCalendarEventResize}
                            calendarMessages={planningCopy.calendarMessages}
                            openDayLabel={planningCopy.openDay}
                            culture={locale}
                          />
                        ) : view === "week" ? (
                          <PlanningWeekResourceView
                            currentDate={currentDate}
                            events={displayEvents}
                            agents={weekAgents}
                            renderEvent={renderWeekEvent}
                            onSelectSlot={canSelectSlots ? handlePlanningSelectSlot : undefined}
                            onDayClick={goToDay}
                            onEventMove={handleWeekEventMove}
                            onEventResize={handleCalendarEventResize}
                            isEventDraggable={isPlanningEventDraggable}
                            getEventColors={(event, agentId) =>
                              getPlanningEventColors(event, agentId)
                            }
                            onDragInteractionEnd={() => markSuppressSlotSelect(500)}
                            weekCopy={hoverCardCopy}
                          />
                        ) : view === "agenda" ? (
                          <PlanningAgendaView
                            currentDate={currentDate}
                            events={displayEvents}
                            renderEventPreview={renderEventPreviewCard}
                            copy={planningCopy}
                          />
                        ) : view === "day" ? (
                          <div className={styles.calendarDayWrapper}>
                            <DragAndDropCalendar
                              localizer={localizer}
                              events={displayEvents}
                              startAccessor="start"
                              endAccessor="end"
                              view="day"
                              date={currentDate}
                              toolbar={false}
                              selectable={canSelectSlots}
                              draggableAccessor={isPlanningEventDraggable}
                              resizableAccessor={isPlanningEventDraggable}
                              resizable
                              onEventDrop={handleCalendarEventDrop}
                              onEventResize={handleCalendarEventResize}
                              onNavigate={handleNavigate}
                              onSelectSlot={canSelectSlots ? handlePlanningSelectSlot : undefined}
                              tooltipAccessor={() => ""}
                              style={{ height: "100%" }}
                              eventPropGetter={eventStyleGetter}
                              components={{
                                event: EventComponent,
                                toolbar: () => null,
                              }}
                              messages={planningCopy.calendarMessages}
                              culture={locale}
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>
                  }
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>

      <PlanningEventFormModal
        open={eventModalOpen}
        editingEvent={editingEvent}
        copy={eventFormCopy}
        saving={saving}
        deleting={deleting}
        onClose={handleCloseModal}
        onSubmit={handleSubmit}
        onDelete={handleDelete}
        eventForm={eventForm}
        onInputChange={handleInputChange}
        planningTypes={planningTypes}
        clientSearch={clientSearch}
        setClientSearch={setClientSearch}
        clientDropdownOpen={clientDropdownOpen}
        setClientDropdownOpen={setClientDropdownOpen}
        clientAutocompleteRef={clientAutocompleteRef}
        filteredClientOptions={filteredClientOptions}
        selectedClient={selectedClient}
        onClientChange={handleClientChange}
        users={users}
        currentUser={user}
        selectedAssignedUsers={selectedAssignedUsers}
        setSelectedAssignedUsers={setSelectedAssignedUsers}
        assigneeSearch={assigneeSearch}
        setAssigneeSearch={setAssigneeSearch}
        assigneeDropdownOpen={assigneeDropdownOpen}
        setAssigneeDropdownOpen={setAssigneeDropdownOpen}
        assigneeSelectRef={assigneeSelectRef}
        filteredAssigneeOptions={filteredAssigneeOptions}
        selectedLinkedItems={selectedLinkedItems}
        toggleLinkedItem={toggleLinkedItem}
        linkableItems={linkableItems}
        linkableItemsByGroup={linkableItemsByGroup}
        linkedSearch={linkedSearch}
        setLinkedSearch={setLinkedSearch}
        linkedTypeFilter={linkedTypeFilter}
        setLinkedTypeFilter={setLinkedTypeFilter}
        linkedTypeButtons={linkedTypeButtons}
        loadingLinkedItems={loadingLinkedItems}
        getBusinessEndDate={getBusinessEndDate}
        getCalendarEndDate={getCalendarEndDate}
      />
    </div>
  );
}
