import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import moment from "moment";
import { toast } from "react-toastify";
import { arrayMove } from "@dnd-kit/sortable";
import styles from "./PlanningTourView.module.css";
import TourBacklog from "./TourBacklog";
import TourTimeline from "./TourTimeline";
import TourMap from "./TourMap";
import TourPrintSheet, { useTourPrint } from "./TourPrintSheet";
import { formatTourDuration, formatTourKm, getPlanningTourCopy } from "./planningTourI18n";
import {
  DEFAULT_BREAK_MINUTES,
  DEFAULT_STOP_MINUTES,
  MAX_TOUR_STOPS,
  buildDirectionsUrls,
  cheapestInsertionIndex,
  computeTourSchedule,
  estimateLeg,
  hasCoordinates,
  minutesToClock,
  optimizeStopOrder,
} from "./tourSchedule";
import {
  deleteTour,
  fetchTourCandidates,
  fetchTourClientSites,
  fetchTourDay,
  locateTourSite,
  saveTourDay,
  unpublishTour,
  updateTourStopStatus,
} from "../../../api/planning/tours";
import { searchAddress } from "../../../api/platform/geocode";
import { fetchActiveUsers } from "../../../api/platform/users";
import { askConfirm } from "../../Misc/PromptDialog/askText";

const DAY_MINUTES = 24 * 60;
const GUIDE_HIDDEN_KEY = "veritas_tour_guide_hidden";
const BACKLOG_COLLAPSED_KEY = "veritas_tour_backlog_collapsed";

function readFlag(key) {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key, on) {
  try {
    if (on) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable: the choice lasts for the session */
  }
}

/** Steps 1-3 of the guide: 4 once the round is published and nothing is pending. */
export function tourGuideStep({ stopCount, status, dirty }) {
  if (!stopCount) return 1;
  if (status === "published" && !dirty) return 4;
  return 2;
}
/** Warnings worth a confirmation before publishing (a missing position is not one). */
const PUBLISH_WARNINGS = new Set([
  "late",
  "conflict",
  "unavailableDay",
  "outsideAvailability",
  "afterDayEnd",
  "ticketClosed",
]);

let keySequence = 0;
function newStopKey() {
  keySequence += 1;
  return `new-${Date.now().toString(36)}-${keySequence}`;
}

function userName(user) {
  return (
    String(user?.ticket_helpdesk_display_name || "").trim() ||
    String(user?.username || "").trim() ||
    String(user?.email || "").trim() ||
    ""
  );
}

function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/[\s._@-]+/)
    .filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function toDraft(day) {
  const tour = day?.tour || null;
  const base = tour || day?.defaults || {};
  return {
    tourId: tour?.id || null,
    status: tour?.status || null,
    updatedAt: tour?.updatedAt || null,
    publishedAt: tour?.publishedAt || null,
    startTime: base.startTime || "08:30",
    dayEndTime: base.dayEndTime || "18:00",
    startLabel: base.startLabel || "",
    startAddress: base.startAddress || "",
    startLatitude: base.startLatitude ?? null,
    startLongitude: base.startLongitude ?? null,
    returnToStart: base.returnToStart !== false,
    notes: tour?.notes || "",
    stops: (day?.stops || []).map((stop) => ({ ...stop, key: stop.id, siteName: null })),
  };
}

/** What a save would change: stop statuses are set apart (ticked off on the spot). */
function snapshotOf(draft) {
  if (!draft) return "";
  return JSON.stringify([
    draft.startTime,
    draft.dayEndTime,
    draft.startLabel,
    draft.startAddress,
    draft.startLatitude,
    draft.startLongitude,
    draft.returnToStart,
    draft.notes,
    draft.stops.map((stop) => [
      stop.key,
      stop.kind,
      stop.ticketId || null,
      stop.eventId || null,
      stop.clientId || null,
      stop.siteId || null,
      stop.label || "",
      stop.address || "",
      stop.latitude ?? null,
      stop.longitude ?? null,
      Number(stop.durationMinutes) || 0,
      stop.fixedTime || null,
      stop.notes || "",
    ]),
  ]);
}

function buildPayload(draft, schedule, { technicianId, date, publish }) {
  const clock = (minutes) =>
    Number.isFinite(minutes) && minutes < DAY_MINUTES ? minutesToClock(minutes) : null;
  return {
    technicianId,
    date,
    startTime: draft.startTime,
    dayEndTime: draft.dayEndTime,
    startLabel: draft.startLabel,
    startAddress: draft.startAddress,
    startLatitude: draft.startLatitude,
    startLongitude: draft.startLongitude,
    returnToStart: draft.returnToStart,
    notes: draft.notes,
    publish: Boolean(publish),
    expectedUpdatedAt: draft.updatedAt,
    stops: draft.stops.map((stop, index) => {
      const row = schedule.rows[index];
      const located = hasCoordinates(stop);
      return {
        id: stop.id || null,
        kind: stop.kind,
        ticketId: stop.kind === "ticket" ? stop.ticketId : null,
        eventId: stop.kind === "event" ? stop.eventId : null,
        clientId: stop.clientId || null,
        siteId: stop.siteId || null,
        label: stop.label || "",
        address: stop.address || "",
        latitude: located ? Number(stop.latitude) : null,
        longitude: located ? Number(stop.longitude) : null,
        durationMinutes: Number(stop.durationMinutes) || 0,
        fixedTime: stop.fixedTime || null,
        plannedStart: row ? clock(row.start) : null,
        plannedEnd: row ? clock(row.end) : null,
        travelMinutes: row?.leg ? row.leg.minutes : null,
        travelKm: row?.leg ? row.leg.km : null,
        notes: stop.notes || "",
      };
    }),
  };
}

/** The technician's appointments that day, from the planning already loaded. */
function technicianDayEvents(events, technicianId, date) {
  if (!technicianId || !Array.isArray(events)) return [];
  const dayStart = moment(date, "YYYY-MM-DD").startOf("day");
  const dayEnd = dayStart.clone().add(1, "day");
  return events
    .filter((event) => {
      if (!event || event._isCampaign || event.isTourStop) return false;
      const ids = (event.assignedUserIds || []).map(String);
      if (!ids.includes(String(technicianId))) return false;
      const start = moment(event.start);
      const end = moment(event.end);
      return start.isValid() && end.isValid() && start.isBefore(dayEnd) && end.isAfter(dayStart);
    })
    .map((event) => {
      const start = moment(event.start);
      const end = moment(event.end);
      const startMinutes = Math.max(0, start.diff(dayStart, "minutes"));
      const endMinutes = Math.min(DAY_MINUTES, end.diff(dayStart, "minutes"));
      const allDay =
        (startMinutes === 0 && endMinutes >= DAY_MINUTES - 1) ||
        (start.format("HH:mm") === "00:00" && end.format("HH:mm") === "23:59");
      return {
        id: event.id,
        title: event.privacy_redacted ? "" : event.title || "",
        type: event.resource || "",
        clientId: event.clientId || null,
        clientName: event.clientName || null,
        allDay,
        startMinutes,
        endMinutes,
        startClock: minutesToClock(startMinutes),
        endClock: endMinutes >= DAY_MINUTES ? "24:00" : minutesToClock(endMinutes),
        start: event.start,
        end: event.end,
        redacted: Boolean(event.privacy_redacted),
      };
    })
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

/**
 * Planning › Round: one technician's day. Planners pick tickets and appointments, order
 * them (by hand or optimised), check the times on the map and publish the round into the
 * planning; the technician follows it and ticks the stops off.
 */
export default function PlanningTourView({
  date,
  technicianId,
  onTechnicianChange,
  currentUser,
  canEdit,
  canOpenTicket,
  canOpenPlanningTicket,
  events,
  clients,
  locale,
  onPlanningChanged,
  registerLeaveGuard,
  onNavigate,
}) {
  const copy = useMemo(() => getPlanningTourCopy(locale), [locale]);
  const [guideHidden, setGuideHidden] = useState(() => readFlag(GUIDE_HIDDEN_KEY));
  const [backlogCollapsed, setBacklogCollapsed] = useState(() => readFlag(BACKLOG_COLLAPSED_KEY));
  const toggleGuide = (hidden) => {
    setGuideHidden(hidden);
    writeFlag(GUIDE_HIDDEN_KEY, hidden);
  };
  const toggleBacklog = (collapsed) => {
    setBacklogCollapsed(collapsed);
    writeFlag(BACKLOG_COLLAPSED_KEY, collapsed);
  };
  const [technicians, setTechnicians] = useState([]);
  const [day, setDay] = useState(null);
  const [draft, setDraft] = useState(null);
  const [baseline, setBaseline] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const [highlightedTicket, setHighlightedTicket] = useState(null);
  const [scope, setScope] = useState("technician");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [locatingKeys, setLocatingKeys] = useState(() => new Set());
  const [locatingDeparture, setLocatingDeparture] = useState(false);
  const [statusBusyKey, setStatusBusyKey] = useState(null);
  const [sitesByClient, setSitesByClient] = useState({});
  const [menuOpen, setMenuOpen] = useState(null);
  const menuRef = useRef(null);
  const loadedDayRef = useRef(null);
  const { printing, print } = useTourPrint();

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const dirty = Boolean(draft) && snapshotOf(draft) !== baseline;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const isTechnician = Boolean(day?.isTechnician);
  const editing = Boolean(canEdit && day?.canEdit && !day?.redacted);
  // Publishing (and updating a published round) writes planning events.
  const canPublish = editing && Boolean(day?.canPublish);

  useEffect(() => {
    let cancelled = false;
    fetchActiveUsers()
      .then((list) => {
        if (!cancelled) setTechnicians(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setTechnicians([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyServerDay = useCallback((result, { keepSelection = false } = {}) => {
    const previous = draftRef.current;
    const next = toDraft(result);
    setDay(result);
    setDraft(next);
    setBaseline(snapshotOf(next));
    setConflict(false);
    if (keepSelection && previous) {
      // Same order after a save: a new stop's temporary key becomes its id.
      setSelectedKey((key) => {
        const index = previous.stops.findIndex((stop) => stop.key === key);
        return index >= 0 ? next.stops[index]?.key || null : null;
      });
    } else {
      setSelectedKey(null);
    }
  }, []);

  useEffect(() => {
    if (!technicianId || !date) {
      setDay(null);
      setDraft(null);
      setBaseline("");
      return undefined;
    }
    const controller = new AbortController();
    const dayKey = `${technicianId}|${date}`;
    if (loadedDayRef.current !== dayKey) {
      // Another technician or day: the previous round must not stay editable meanwhile.
      loadedDayRef.current = null;
      setDay(null);
      setDraft(null);
      setBaseline("");
    }
    setLoading(true);
    setLoadFailed(false);
    fetchTourDay({ technicianId, date, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        loadedDayRef.current = dayKey;
        applyServerDay(result);
      })
      .catch((error) => {
        if (controller.signal.aborted || error?.name === "AbortError") return;
        setDay(null);
        setDraft(null);
        setBaseline("");
        const self = currentUser?.id ? String(currentUser.id) : "";
        if (error?.code === "TECHNICIAN_NOT_FOUND" && self && self !== String(technicianId)) {
          // A technician remembered from last time who no longer exists: show one's own day.
          onTechnicianChange?.(self);
          return;
        }
        setLoadFailed(true);
        toast.error(copy.toasts.loadFailed);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- copy, currentUser and onTechnicianChange only serve the error path
  }, [technicianId, date, reloadToken, applyServerDay]);

  // A departure known only by its address is placed on the map without counting as a change.
  useEffect(() => {
    if (!draft || draft.startLatitude != null || !String(draft.startAddress || "").trim()) return;
    let cancelled = false;
    const address = draft.startAddress;
    searchAddress(address, { lang: locale, limit: 1 })
      .then(([hit]) => {
        const current = draftRef.current;
        if (cancelled || !hit || !current) return;
        if (current.startAddress !== address || current.startLatitude != null) return;
        const next = { ...current, startLatitude: hit.latitude, startLongitude: hit.longitude };
        if (!dirtyRef.current) setBaseline(snapshotOf(next));
        setDraft(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per loaded departure
  }, [draft?.tourId, day, locale]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!editing || !technicianId || !date) {
      setCandidates([]);
      return undefined;
    }
    const controller = new AbortController();
    setCandidatesLoading(true);
    fetchTourCandidates({
      technicianId,
      date,
      scope,
      search: debouncedSearch,
      signal: controller.signal,
    })
      .then((list) => {
        if (!controller.signal.aborted) setCandidates(list);
      })
      .catch((error) => {
        if (controller.signal.aborted || error?.name === "AbortError") return;
        setCandidates([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setCandidatesLoading(false);
      });
    return () => controller.abort();
  }, [editing, technicianId, date, scope, debouncedSearch, reloadToken]);

  // Leaving the round (other day, technician or view) asks before dropping changes.
  useEffect(() => {
    if (!registerLeaveGuard) return undefined;
    registerLeaveGuard(async () => !dirtyRef.current || (await askConfirm(copy.confirm.discard)));
    return () => registerLeaveGuard(null);
  }, [registerLeaveGuard, copy]);

  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(null);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // The round's own interventions: a private technician's come back as plain "busy" events.
  const roundEventIds = useMemo(
    () =>
      new Set(
        (draft?.stops || [])
          .filter((stop) => stop.eventOwned && stop.eventId)
          .map((stop) => String(stop.eventId)),
      ),
    [draft?.stops],
  );
  const dayEvents = useMemo(
    () =>
      technicianDayEvents(events, technicianId, date).filter(
        (event) => !roundEventIds.has(String(event.id)),
      ),
    [events, technicianId, date, roundEventIds],
  );
  const linkedEventIds = useMemo(
    () =>
      new Set(
        (draft?.stops || [])
          .filter((stop) => stop.kind === "event" && stop.eventId)
          .map((stop) => String(stop.eventId)),
      ),
    [draft?.stops],
  );
  const busy = useMemo(
    () =>
      dayEvents
        .filter((event) => !event.allDay && !linkedEventIds.has(String(event.id)))
        .map((event) => ({
          start: event.startMinutes,
          end: event.endMinutes,
          title: event.redacted ? copy.backlog.privateEvent : event.title,
          eventId: event.id,
        })),
    [dayEvents, linkedEventIds, copy],
  );

  const origin = useMemo(() => {
    if (!draft) return null;
    const point = { latitude: draft.startLatitude, longitude: draft.startLongitude };
    return hasCoordinates(point)
      ? {
          latitude: Number(draft.startLatitude),
          longitude: Number(draft.startLongitude),
          label: draft.startLabel || copy.map.departure,
        }
      : null;
  }, [draft, copy]);

  const context = useMemo(
    () =>
      draft
        ? {
            date,
            startTime: draft.startTime,
            dayEndTime: draft.dayEndTime,
            start: origin,
            returnToStart: draft.returnToStart,
            busy,
          }
        : null,
    [date, draft, origin, busy],
  );
  const schedule = useMemo(
    () => (draft && context ? computeTourSchedule({ ...context, stops: draft.stops }) : null),
    [draft, context],
  );

  const numbers = useMemo(() => {
    const map = new Map();
    let n = 0;
    (draft?.stops || []).forEach((stop) => {
      if (stop.kind !== "break") {
        n += 1;
        map.set(stop.key, n);
      }
    });
    return map;
  }, [draft?.stops]);

  const inTourTicketIds = useMemo(
    () =>
      new Set(
        (draft?.stops || [])
          .filter((stop) => stop.kind === "ticket" && stop.ticketId)
          .map((stop) => String(stop.ticketId)),
      ),
    [draft?.stops],
  );

  const technicianOptions = useMemo(() => {
    const list = technicians.map((user) => ({ id: String(user.id), name: userName(user) }));
    if (technicianId && !list.some((entry) => entry.id === String(technicianId))) {
      list.push({ id: String(technicianId), name: day?.technician?.name || "…" });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [technicians, technicianId, day, locale]);
  const technicianName =
    day?.technician?.name ||
    technicianOptions.find((entry) => entry.id === String(technicianId))?.name ||
    "";

  const clientOptions = useMemo(
    () =>
      (Array.isArray(clients) ? clients : [])
        .map((client) => ({ id: client.id, name: client.name || client.nom || "" }))
        .filter((client) => client.id != null && client.name)
        .sort((a, b) => a.name.localeCompare(b.name, locale)),
    [clients, locale],
  );

  const updateDraft = useCallback((updater) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
  }, []);
  const changeTour = useCallback(
    (patch) => updateDraft((prev) => ({ ...prev, ...patch })),
    [updateDraft],
  );
  const updateStop = useCallback(
    (key, patch) =>
      updateDraft((prev) => ({
        ...prev,
        stops: prev.stops.map((stop) => (stop.key === key ? { ...stop, ...patch } : stop)),
      })),
    [updateDraft],
  );
  const removeStop = useCallback(
    (key) => {
      updateDraft((prev) => ({ ...prev, stops: prev.stops.filter((stop) => stop.key !== key) }));
      setSelectedKey((current) => (current === key ? null : current));
    },
    [updateDraft],
  );
  const reorder = useCallback(
    (fromKey, toKey) =>
      updateDraft((prev) => {
        const from = prev.stops.findIndex((stop) => stop.key === fromKey);
        const to = prev.stops.findIndex((stop) => stop.key === toKey);
        if (from < 0 || to < 0) return prev;
        return { ...prev, stops: arrayMove(prev.stops, from, to) };
      }),
    [updateDraft],
  );

  /** Adds a stop where it costs the least (or at `index`). */
  const insertStop = useCallback(
    (stop, index = null) => {
      const current = draftRef.current;
      if (!current || !context) return false;
      if (current.stops.length >= MAX_TOUR_STOPS) {
        toast.warn(copy.format(copy.toasts.tooManyStops, { max: MAX_TOUR_STOPS }));
        return false;
      }
      const at = index ?? cheapestInsertionIndex(current.stops, stop, context);
      updateDraft((prev) => {
        const stops = prev.stops.slice();
        stops.splice(Math.min(at, stops.length), 0, stop);
        return { ...prev, stops };
      });
      return true;
    },
    [context, copy, updateDraft],
  );

  const setLocating = (key, on) =>
    setLocatingKeys((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const locateStop = useCallback(
    async (key, known = null) => {
      const stop = known || draftRef.current?.stops.find((entry) => entry.key === key);
      if (!stop) return;
      setLocating(key, true);
      try {
        let hit = null;
        if (stop.clientId && stop.siteId) {
          hit = await locateTourSite({
            clientId: stop.clientId,
            siteId: stop.siteId,
            lang: locale,
          });
          if (hit?.saved) toast.info(copy.toasts.locatedSaved);
        } else if (String(stop.address || "").trim()) {
          [hit] = await searchAddress(stop.address, { lang: locale, limit: 1 });
        }
        if (!hit) throw new Error("not found");
        updateStop(key, { latitude: hit.latitude, longitude: hit.longitude });
      } catch {
        toast.warn(copy.toasts.locateFailed);
      } finally {
        setLocating(key, false);
      }
    },
    [copy, locale, updateStop],
  );

  const locateDeparture = async () => {
    const address = String(draftRef.current?.startAddress || "").trim();
    if (!address) return;
    setLocatingDeparture(true);
    try {
      const [hit] = await searchAddress(address, { lang: locale, limit: 1 });
      if (!hit) throw new Error("not found");
      changeTour({ startLatitude: hit.latitude, startLongitude: hit.longitude });
    } catch {
      toast.warn(copy.toasts.locateFailed);
    } finally {
      setLocatingDeparture(false);
    }
  };

  const loadSites = useCallback(
    async (clientId) => {
      const cacheKey = String(clientId);
      if (sitesByClient[cacheKey]) return sitesByClient[cacheKey];
      try {
        const result = await fetchTourClientSites(clientId);
        const sites = Array.isArray(result?.sites) ? result.sites : [];
        setSitesByClient((prev) => ({ ...prev, [cacheKey]: sites }));
        return sites;
      } catch {
        toast.warn(copy.toasts.sitesFailed);
        return [];
      }
    },
    [copy, sitesByClient],
  );

  /** Puts a stop at one of its company's sites (address and position from the site). */
  const applySite = useCallback(
    (key, site) => {
      if (!site) {
        updateStop(key, { siteId: null, siteName: null });
        return;
      }
      const patch = {
        siteId: site.id,
        siteName: site.name || null,
        address: site.address || "",
        latitude: site.latitude ?? null,
        longitude: site.longitude ?? null,
      };
      updateStop(key, patch);
      const stop = draftRef.current?.stops.find((entry) => entry.key === key);
      if (stop && !hasCoordinates(patch) && (patch.address || stop.clientId)) {
        locateStop(key, { ...stop, ...patch });
      }
    },
    [locateStop, updateStop],
  );

  const pickClient = async (key, clientId) => {
    if (!clientId) {
      updateStop(key, { clientId: null, clientName: null, siteId: null, siteName: null });
      return;
    }
    const client = clientOptions.find((entry) => String(entry.id) === String(clientId));
    updateStop(key, {
      clientId: Number(clientId),
      clientName: client?.name || null,
      siteId: null,
      siteName: null,
    });
    const sites = await loadSites(clientId);
    const primary = sites.find((site) => site.isPrimary) || sites[0];
    if (primary) applySite(key, primary);
  };

  const pickSite = (key, siteId) => {
    const stop = draftRef.current?.stops.find((entry) => entry.key === key);
    const sites = stop?.clientId ? sitesByClient[String(stop.clientId)] || [] : [];
    applySite(key, siteId ? sites.find((site) => site.id === siteId) || null : null);
  };

  const addCandidate = (candidate) => {
    if (!candidate) return;
    if (inTourTicketIds.has(String(candidate.ticketId))) {
      toast.info(copy.toasts.alreadyInTour);
      return;
    }
    const stop = {
      key: newStopKey(),
      id: null,
      kind: "ticket",
      ticketId: candidate.ticketId,
      eventId: null,
      eventOwned: false,
      clientId: candidate.clientId,
      clientName: candidate.clientName,
      siteId: candidate.site?.id || null,
      siteName: candidate.site?.name || null,
      label: candidate.title || "",
      address: candidate.address || "",
      latitude: candidate.latitude ?? null,
      longitude: candidate.longitude ?? null,
      durationMinutes: DEFAULT_STOP_MINUTES,
      fixedTime: null,
      status: "planned",
      notes: "",
      ticket: {
        id: candidate.ticketId,
        number: candidate.ticketNumber,
        title: candidate.title,
        status: candidate.status,
        priority: candidate.priority,
        type: candidate.type,
        category: candidate.category,
        isSales: candidate.isSales,
        contactSlots: candidate.contactSlots || [],
        requesterName: candidate.requesterName,
        requesterPhone: candidate.requesterPhone,
      },
      event: null,
    };
    if (!insertStop(stop)) return;
    setHighlightedTicket(null);
    if (!hasCoordinates(stop) && (stop.siteId || stop.address)) locateStop(stop.key, stop);
  };

  const addDayEvent = async (event) => {
    if (linkedEventIds.has(String(event.id))) {
      toast.info(copy.toasts.alreadyInTour);
      return;
    }
    const stop = {
      key: newStopKey(),
      id: null,
      kind: "event",
      ticketId: null,
      eventId: Number(event.id),
      eventOwned: false,
      clientId: event.clientId ? Number(event.clientId) : null,
      clientName: event.clientName || null,
      siteId: null,
      siteName: null,
      label: event.title || "",
      address: "",
      latitude: null,
      longitude: null,
      durationMinutes: Math.min(720, Math.max(0, event.endMinutes - event.startMinutes)),
      fixedTime: event.startClock,
      status: "planned",
      notes: "",
      ticket: null,
      event: { id: Number(event.id), title: event.title, type: event.type },
    };
    if (!insertStop(stop)) return;
    if (stop.clientId) {
      const sites = await loadSites(stop.clientId);
      const primary = sites.find((site) => site.isPrimary) || sites[0];
      if (primary) applySite(stop.key, primary);
    }
  };

  const addBreak = () => {
    const current = draftRef.current;
    if (!current || !schedule) return;
    const firstOpen = current.stops.reduce(
      (acc, stop, index) => (stop.status === "done" || stop.status === "skipped" ? index + 1 : acc),
      0,
    );
    // Lunch: before the first stop that starts at noon or later.
    const noon = schedule.rows.findIndex(
      (row, index) => index >= firstOpen && row.start >= 12 * 60,
    );
    insertStop(
      {
        key: newStopKey(),
        id: null,
        kind: "break",
        label: "",
        address: "",
        latitude: null,
        longitude: null,
        durationMinutes: DEFAULT_BREAK_MINUTES,
        fixedTime: null,
        status: "planned",
        notes: "",
      },
      noon >= 0 ? noon : current.stops.length,
    );
  };

  const addCustom = () => {
    const current = draftRef.current;
    if (!current) return;
    const key = newStopKey();
    const added = insertStop(
      {
        key,
        id: null,
        kind: "custom",
        clientId: null,
        clientName: null,
        siteId: null,
        siteName: null,
        label: "",
        address: "",
        latitude: null,
        longitude: null,
        durationMinutes: 30,
        fixedTime: null,
        status: "planned",
        notes: "",
      },
      current.stops.length,
    );
    if (added) setSelectedKey(key);
  };

  const optimize = () => {
    if (!draft || !schedule || !context) return;
    const ordered = optimizeStopOrder(draft.stops, context);
    if (ordered.every((stop, index) => stop.key === draft.stops[index]?.key)) {
      toast.info(copy.toasts.optimizedSame);
      return;
    }
    const after = computeTourSchedule({ ...context, stops: ordered });
    updateDraft((prev) => ({ ...prev, stops: ordered }));
    const savedKm = Math.round((schedule.totals.km - after.totals.km) * 10) / 10;
    const savedMinutes = schedule.totals.travelMinutes - after.totals.travelMinutes;
    toast.success(
      savedKm > 0 || savedMinutes > 0
        ? copy.format(copy.toasts.optimized, {
            km: formatTourKm(Math.max(0, savedKm), locale),
            minutes: Math.max(0, savedMinutes),
          })
        : copy.toasts.optimizedConstraints,
    );
  };

  const save = async ({ publish = false } = {}) => {
    if (!draft || !schedule || saving) return;
    const incomplete = draft.stops.find(
      (stop) =>
        stop.kind === "custom" &&
        !String(stop.label || "").trim() &&
        !String(stop.address || "").trim(),
    );
    if (incomplete) {
      setSelectedKey(incomplete.key);
      toast.warn(copy.toasts.customIncomplete);
      return;
    }
    if (publish) {
      const warned = schedule.rows.filter((row) =>
        row.warnings.some((warning) => PUBLISH_WARNINGS.has(warning.code)),
      ).length;
      if (
        warned &&
        !(await askConfirm(copy.format(copy.confirm.publishWithWarnings, { count: warned })))
      ) {
        return;
      }
    }
    const wasPublished = draft.status === "published";
    setSaving(publish ? "publish" : "save");
    try {
      const result = await saveTourDay(
        buildPayload(draft, schedule, { technicianId, date, publish }),
      );
      applyServerDay(result, { keepSelection: true });
      toast.success(
        wasPublished ? copy.toasts.updated : publish ? copy.toasts.published : copy.toasts.saved,
      );
      if (publish || wasPublished) onPlanningChanged?.();
    } catch (error) {
      if (error?.code === "TOUR_CONFLICT") {
        setConflict(true);
        toast.error(copy.toasts.conflict);
      } else if (error?.code === "EVENT_IN_OTHER_TOUR") {
        toast.error(copy.toasts.eventInOtherTour);
      } else {
        toast.error(copy.format(copy.toasts.saveFailed, { error: error?.message || "" }));
      }
    } finally {
      setSaving(null);
    }
  };

  const unpublish = async () => {
    setMenuOpen(null);
    if (!draft?.tourId || dirty) return;
    if (!(await askConfirm(copy.confirm.unpublish))) return;
    setSaving("unpublish");
    try {
      applyServerDay(await unpublishTour(draft.tourId));
      toast.success(copy.toasts.unpublished);
      onPlanningChanged?.();
    } catch (error) {
      toast.error(copy.format(copy.toasts.saveFailed, { error: error?.message || "" }));
    } finally {
      setSaving(null);
    }
  };

  const removeTour = async () => {
    setMenuOpen(null);
    if (!draft?.tourId) return;
    if (!(await askConfirm(copy.confirm.delete, { danger: true }))) return;
    const wasPublished = draft.status === "published";
    setSaving("delete");
    try {
      await deleteTour(draft.tourId);
      toast.success(copy.toasts.deleted);
      setBaseline(snapshotOf(draftRef.current));
      setReloadToken((n) => n + 1);
      if (wasPublished) onPlanningChanged?.();
    } catch (error) {
      toast.error(copy.format(copy.toasts.saveFailed, { error: error?.message || "" }));
    } finally {
      setSaving(null);
    }
  };

  const reload = async () => {
    setMenuOpen(null);
    if (dirtyRef.current && !(await askConfirm(copy.confirm.discard))) return;
    setReloadToken((n) => n + 1);
  };

  const setStopStatus = async (key, status) => {
    const stop = draftRef.current?.stops.find((entry) => entry.key === key);
    const tourId = draftRef.current?.tourId;
    if (!stop?.id || !tourId) return;
    setStatusBusyKey(key);
    try {
      const result = await updateTourStopStatus(tourId, stop.id, status);
      updateDraft((prev) => ({
        ...prev,
        stops: prev.stops.map((entry) =>
          entry.key === key
            ? { ...entry, status: result.status, completedAt: result.completedAt }
            : entry,
        ),
      }));
    } catch {
      toast.error(copy.toasts.statusFailed);
    } finally {
      setStatusBusyKey(null);
    }
  };

  /**
   * A stop's ticket in a Veritas tab. With unsaved changes it opens behind, so the round
   * stays on screen with its changes.
   */
  const openTicket = onNavigate
    ? (stop, { background = false } = {}) => {
        if (!stop?.ticketId) return;
        const isSales = Boolean(stop.ticket?.isSales);
        const behind = background || dirtyRef.current;
        onNavigate(
          isSales ? "TicketSalesDetail" : "TicketDetail",
          {
            ticketId: stop.ticketId,
            ticketNumber: stop.ticket?.number,
            title: stop.ticket?.title || stop.label || "",
            fromPage: isSales ? "TicketSales" : "Ticket",
          },
          { background: behind },
        );
        if (behind && !background) toast.info(copy.layout.openedInBackground);
      }
    : null;

  const chooseTechnician = async (nextId) => {
    if (!nextId || String(nextId) === String(technicianId)) return;
    if (dirtyRef.current && !(await askConfirm(copy.confirm.discard))) return;
    // Changes were just discarded: the guard must not ask again.
    dirtyRef.current = false;
    setBaseline(snapshotOf(draftRef.current));
    onTechnicianChange(String(nextId));
  };

  const directionUrls = useMemo(() => {
    if (!draft) return [];
    const points = [];
    if (origin) points.push(origin);
    else if (draft.startAddress) points.push({ address: draft.startAddress });
    draft.stops
      .filter(
        (stop) => stop.kind !== "break" && stop.status !== "done" && stop.status !== "skipped",
      )
      .forEach((stop) => {
        if (hasCoordinates(stop)) points.push(stop);
        else if (stop.address) points.push({ address: stop.address });
      });
    if (draft.returnToStart && points.length > 1) points.push(points[0]);
    return buildDirectionsUrls(points);
  }, [draft, origin]);

  const mapStops = useMemo(
    () =>
      (draft?.stops || [])
        .filter((stop) => stop.kind !== "break" && hasCoordinates(stop))
        .map((stop) => ({
          key: stop.key,
          number: numbers.get(stop.key),
          latitude: Number(stop.latitude),
          longitude: Number(stop.longitude),
          label:
            stop.kind === "ticket"
              ? `#${stop.ticket?.number || ""} ${stop.ticket?.title || stop.label}`
              : stop.label || stop.address,
          status: stop.status,
        })),
    [draft?.stops, numbers],
  );
  const mapCandidates = useMemo(
    () =>
      editing
        ? candidates
            .filter(
              (candidate) =>
                hasCoordinates(candidate) && !inTourTicketIds.has(String(candidate.ticketId)),
            )
            .map((candidate) => ({
              key: candidate.ticketId,
              latitude: Number(candidate.latitude),
              longitude: Number(candidate.longitude),
              title: `${candidate.ticketNumber ? `#${candidate.ticketNumber} ` : ""}${candidate.title}`,
              subtitle: [candidate.clientName, candidate.site?.name].filter(Boolean).join(" · "),
            }))
        : [],
    [editing, candidates, inTourTicketIds],
  );
  const fitKey = useMemo(() => {
    const route = [
      origin ? `${origin.latitude},${origin.longitude}` : "",
      ...mapStops.map((s) => s.key),
    ]
      .filter(Boolean)
      .sort()
      .join("|");
    return `${technicianId}|${date}|${route || `c:${mapCandidates.map((c) => c.key).join("|")}`}`;
  }, [technicianId, date, origin, mapStops, mapCandidates]);

  const distanceFor = useCallback(
    (candidate) => {
      if (!hasCoordinates(candidate)) return null;
      const located = (draft?.stops || []).filter(
        (stop) => stop.kind !== "break" && hasCoordinates(stop),
      );
      if (located.length) {
        const km = Math.min(...located.map((stop) => estimateLeg(stop, candidate)?.km ?? Infinity));
        return Number.isFinite(km) ? { km, fromTour: true } : null;
      }
      const leg = origin ? estimateLeg(origin, candidate) : null;
      return leg ? { km: leg.km, fromTour: false } : null;
    },
    [draft?.stops, origin],
  );

  if (!technicianId) {
    return (
      <div className={styles.root}>
        <p className={styles.empty}>{copy.noTechnician}</p>
      </div>
    );
  }

  const status = draft?.status || "none";
  const statusClass =
    status === "published"
      ? styles.statusPublished
      : status === "draft"
        ? styles.statusDraft
        : styles.statusNone;
  const stopCount = (draft?.stops || []).filter((stop) => stop.kind !== "break").length;
  const canSetStatus = draft?.status === "published" && (isTechnician || editing);
  const busyAction = Boolean(saving);
  const movableCount = (draft?.stops || []).filter(
    (stop) => stop.status !== "done" && stop.status !== "skipped",
  ).length;
  const guideStep = tourGuideStep({ stopCount, status: draft?.status, dirty });

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <label className={styles.techPicker} title={copy.chooseTechnician}>
            <span className={styles.techAvatar} aria-hidden>
              {initials(technicianName)}
            </span>
            <select
              value={String(technicianId)}
              onChange={(event) => chooseTechnician(event.target.value)}
              aria-label={copy.technician}
            >
              {technicianOptions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {String(entry.id) === String(currentUser?.id) ? ` (${copy.you})` : ""}
                </option>
              ))}
            </select>
          </label>
          <span
            className={`${styles.statusBadge} ${statusClass}`}
            title={
              draft?.publishedAt
                ? copy.format(copy.publishedAt, {
                    date: moment(draft.publishedAt).format("DD/MM/YYYY HH:mm"),
                  })
                : undefined
            }
          >
            <Icon
              icon={
                status === "published"
                  ? "mdi:check-circle-outline"
                  : status === "draft"
                    ? "mdi:pencil-outline"
                    : "mdi:map-marker-path"
              }
              aria-hidden
            />
            {copy.status[status]}
          </span>
          {editing && guideHidden ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSmall} ${styles.btnGhost}`}
              onClick={() => toggleGuide(false)}
            >
              <Icon icon="mdi:help-circle-outline" aria-hidden />
              {copy.layout.showGuide}
            </button>
          ) : null}
          {draft && schedule && stopCount > 0 ? (
            <span className={styles.summary}>
              <span className={styles.summaryChip}>
                {copy.format(copy.summary.departure, { time: minutesToClock(schedule.dayStart) })}
                {" → "}
                {copy.format(draft.returnToStart && origin ? copy.summary.back : copy.summary.end, {
                  time: minutesToClock(schedule.finish),
                })}
              </span>
              <span className={styles.summaryChip}>{copy.stopsCount(stopCount)}</span>
              <span className={styles.summaryChip}>
                <Icon icon="mdi:car-outline" aria-hidden />
                {copy.format(copy.summary.km, {
                  km: formatTourKm(schedule.totals.km, locale),
                })}{" "}
                ·{" "}
                {copy.format(copy.summary.driving, {
                  duration: formatTourDuration(schedule.totals.travelMinutes),
                })}
              </span>
              <span className={styles.summaryChip}>
                <Icon icon="mdi:tools" aria-hidden />
                {copy.format(copy.summary.onSite, {
                  duration: formatTourDuration(schedule.totals.workMinutes),
                })}
              </span>
              {schedule.overtime > 0 ? (
                <span className={`${styles.summaryChip} ${styles.summaryChipWarn}`}>
                  <Icon icon="mdi:alert-outline" aria-hidden />
                  {copy.format(copy.summary.overtime, {
                    duration: formatTourDuration(schedule.overtime),
                  })}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        {draft ? (
          <div className={styles.actions}>
            {editing ? (
              <button
                type="button"
                className={styles.btn}
                onClick={optimize}
                disabled={movableCount < 2 || busyAction}
                title={copy.actions.optimizeHint}
              >
                <Icon icon="mdi:auto-fix" aria-hidden />
                {copy.actions.optimize}
              </button>
            ) : null}
            {directionUrls.length === 1 ? (
              <a
                className={styles.btn}
                href={directionUrls[0]}
                target="_blank"
                rel="noopener noreferrer"
                title={copy.actions.directionsHint}
              >
                <Icon icon="mdi:directions" aria-hidden />
                {copy.actions.directions}
              </a>
            ) : directionUrls.length > 1 ? (
              <span
                className={styles.menuWrap}
                ref={menuOpen === "directions" ? menuRef : undefined}
              >
                <button
                  type="button"
                  className={styles.btn}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen === "directions"}
                  onClick={() =>
                    setMenuOpen((open) => (open === "directions" ? null : "directions"))
                  }
                  title={copy.actions.directionsHint}
                >
                  <Icon icon="mdi:directions" aria-hidden />
                  {copy.actions.directions}
                  <Icon icon="mdi:chevron-down" aria-hidden />
                </button>
                {menuOpen === "directions" ? (
                  <span className={styles.menu} role="menu">
                    {directionUrls.map((url, index) => (
                      <a
                        key={url}
                        className={styles.menuItem}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        onClick={() => setMenuOpen(null)}
                      >
                        <Icon icon="mdi:directions" aria-hidden />
                        {copy.format(copy.actions.directionsPart, {
                          n: index + 1,
                          total: directionUrls.length,
                        })}
                      </a>
                    ))}
                  </span>
                ) : null}
              </span>
            ) : null}
            <button
              type="button"
              className={styles.btn}
              onClick={print}
              disabled={printing || !draft.stops.length}
            >
              <Icon icon="mdi:printer-outline" aria-hidden />
              {copy.actions.print}
            </button>
            {editing && draft.status !== "published" ? (
              <>
                <button
                  type="button"
                  className={styles.btn}
                  onClick={() => save()}
                  disabled={!dirty || busyAction}
                >
                  <Icon
                    icon={saving === "save" ? "mdi:loading" : "mdi:content-save-outline"}
                    aria-hidden
                  />
                  {copy.actions.save}
                </button>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnPrimary}`}
                  onClick={() => save({ publish: true })}
                  disabled={!draft.stops.length || busyAction || !canPublish}
                  title={canPublish ? copy.actions.publishHint : copy.actions.publishDenied}
                >
                  <Icon
                    icon={saving === "publish" ? "mdi:loading" : "mdi:send-check-outline"}
                    aria-hidden
                  />
                  {copy.actions.publish}
                </button>
              </>
            ) : null}
            {editing && draft.status === "published" ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={() => save()}
                disabled={!dirty || busyAction || !canPublish}
                title={canPublish ? copy.actions.updateHint : copy.actions.publishDenied}
              >
                <Icon
                  icon={saving === "save" ? "mdi:loading" : "mdi:content-save-check-outline"}
                  aria-hidden
                />
                {copy.actions.update}
              </button>
            ) : null}
            <span className={styles.menuWrap} ref={menuOpen === "more" ? menuRef : undefined}>
              <button
                type="button"
                className={styles.btn}
                aria-haspopup="menu"
                aria-expanded={menuOpen === "more"}
                aria-label={copy.actions.more}
                title={copy.actions.more}
                onClick={() => setMenuOpen((open) => (open === "more" ? null : "more"))}
              >
                <Icon icon="mdi:dots-horizontal" aria-hidden />
              </button>
              {menuOpen === "more" ? (
                <span className={styles.menu} role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.menuItem}
                    onClick={reload}
                  >
                    <Icon icon="mdi:refresh" aria-hidden />
                    {copy.actions.reload}
                  </button>
                  {editing && draft.status === "published" ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.menuItem}
                      onClick={unpublish}
                      disabled={dirty || busyAction}
                    >
                      <Icon icon="mdi:undo-variant" aria-hidden />
                      {copy.actions.unpublish}
                    </button>
                  ) : null}
                  {editing && draft.tourId ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.menuItem} ${styles.menuItemDanger}`}
                      onClick={removeTour}
                      disabled={busyAction}
                    >
                      <Icon icon="mdi:trash-can-outline" aria-hidden />
                      {copy.actions.delete}
                    </button>
                  ) : null}
                </span>
              ) : null}
            </span>
          </div>
        ) : null}
      </div>

      {editing && draft && !guideHidden ? (
        <div className={styles.guide}>
          <ol className={styles.guideSteps} aria-label={copy.layout.guideAria}>
            {copy.layout.steps.map((step, index) => {
              const n = index + 1;
              const state = guideStep > n ? "done" : guideStep === n ? "current" : "todo";
              return (
                <li
                  key={step.title}
                  className={`${styles.guideStep} ${styles[`guideStep_${state}`] || ""}`}
                  aria-current={state === "current" ? "step" : undefined}
                >
                  <span className={styles.guideNumber} aria-hidden>
                    {state === "done" ? <Icon icon="mdi:check" /> : n}
                  </span>
                  <span className={styles.guideText}>
                    <span className={styles.guideTitle}>{step.title}</span>
                    <span className={styles.guideHint}>
                      {n === 3 && guideStep === 4 ? copy.layout.published : step.hint}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => toggleGuide(true)}
            aria-label={copy.layout.hideGuide}
            title={copy.layout.hideGuide}
          >
            <Icon icon="mdi:close" aria-hidden />
          </button>
        </div>
      ) : null}

      {conflict ? (
        <div className={`${styles.banner} ${styles.bannerWarn}`} role="alert">
          <Icon icon="mdi:account-alert-outline" aria-hidden />
          {copy.toasts.conflict}
          <button type="button" className={`${styles.btn} ${styles.btnSmall}`} onClick={reload}>
            <Icon icon="mdi:refresh" aria-hidden />
            {copy.actions.reload}
          </button>
        </div>
      ) : null}
      {day?.redacted ? (
        <div className={styles.banner}>
          <Icon icon="mdi:eye-off-outline" aria-hidden />
          {copy.redacted}
        </div>
      ) : null}
      {!editing && draft?.status === "draft" ? (
        <div className={styles.banner}>
          <Icon icon="mdi:pencil-outline" aria-hidden />
          {copy.timeline.draftNotice}
        </div>
      ) : null}

      {loading && !draft ? (
        <div className={styles.loadingBox} role="status" aria-busy="true">
          {copy.loading}
        </div>
      ) : loadFailed || !draft || !schedule ? (
        <div className={styles.loadingBox}>
          <button type="button" className={styles.btn} onClick={() => setReloadToken((n) => n + 1)}>
            <Icon icon="mdi:refresh" aria-hidden />
            {copy.actions.reload}
          </button>
        </div>
      ) : (
        <div
          className={`${styles.grid} ${editing ? "" : styles.gridReadOnly} ${editing && backlogCollapsed ? styles.gridBacklogCollapsed : ""}`}
          aria-busy={loading}
        >
          {editing && backlogCollapsed ? (
            <button
              type="button"
              className={styles.backlogRail}
              onClick={() => toggleBacklog(false)}
              aria-label={copy.layout.expandBacklog}
              title={copy.layout.expandBacklog}
            >
              <Icon icon="mdi:chevron-right" aria-hidden />
              <span className={styles.columnCount}>{candidates.length}</span>
              <span className={styles.backlogRailLabel}>{copy.backlog.title}</span>
            </button>
          ) : null}
          {editing && !backlogCollapsed ? (
            <section
              className={`${styles.column} ${styles.backlogColumn}`}
              aria-label={copy.backlog.title}
            >
              <header className={styles.columnHeader}>
                <span className={styles.columnTitle}>
                  <Icon icon="mdi:inbox-arrow-down-outline" aria-hidden />
                  {copy.backlog.title}
                  <span className={styles.columnCount}>{candidates.length}</span>
                </span>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => toggleBacklog(true)}
                  aria-label={copy.layout.collapseBacklog}
                  title={copy.layout.collapseBacklog}
                >
                  <Icon icon="mdi:chevron-left" aria-hidden />
                </button>
              </header>
              <div className={styles.columnBody}>
                <TourBacklog
                  copy={copy}
                  locale={locale}
                  date={date}
                  technicianId={technicianId}
                  canEdit={editing}
                  scope={scope}
                  onScopeChange={setScope}
                  search={search}
                  onSearchChange={setSearch}
                  candidates={candidates}
                  loading={candidatesLoading}
                  inTourTicketIds={inTourTicketIds}
                  highlightedKey={highlightedTicket}
                  onHighlight={setHighlightedTicket}
                  onAdd={addCandidate}
                  distanceFor={distanceFor}
                  dayEvents={dayEvents.map((event) => ({
                    ...event,
                    inTour: linkedEventIds.has(String(event.id)),
                  }))}
                  onAddEvent={addDayEvent}
                />
              </div>
            </section>
          ) : null}

          <section className={styles.column} aria-label={copy.timeline.title}>
            <header className={styles.columnHeader}>
              <span className={styles.columnTitle}>
                <Icon icon="mdi:map-marker-path" aria-hidden />
                {copy.timeline.title}
              </span>
              <span className={styles.columnCount}>{stopCount}</span>
            </header>
            <div className={styles.columnBody}>
              <TourTimeline
                draft={draft}
                schedule={schedule}
                numbers={numbers}
                copy={copy}
                locale={locale}
                canEdit={editing}
                canSetStatus={canSetStatus}
                canOpenTicket={canOpenTicket}
                canOpenPlanningTicket={canOpenPlanningTicket}
                selectedKey={selectedKey}
                onSelect={setSelectedKey}
                onChangeTour={changeTour}
                onLocateDeparture={locateDeparture}
                locatingDeparture={locatingDeparture}
                onUpdateStop={updateStop}
                onRemoveStop={removeStop}
                onReorder={reorder}
                onAddBreak={addBreak}
                onAddCustom={addCustom}
                onLocateStop={locateStop}
                locatingKeys={locatingKeys}
                onStatus={setStopStatus}
                statusBusyKey={statusBusyKey}
                clients={clientOptions}
                sitesByClient={sitesByClient}
                onPickClient={pickClient}
                onPickSite={pickSite}
                onOpenTicket={openTicket}
                onShowBacklog={backlogCollapsed ? () => toggleBacklog(false) : null}
              />
              <p className={styles.notice}>{copy.estimateNotice}</p>
            </div>
          </section>

          {/* The map itself is the labelled region. */}
          <section className={`${styles.column} ${styles.mapColumn}`}>
            <div className={styles.columnBody}>
              <TourMap
                origin={origin}
                stops={mapStops}
                candidates={mapCandidates}
                returnToStart={draft.returnToStart}
                selectedKey={selectedKey}
                highlightedCandidateKey={highlightedTicket}
                onSelectStop={(key) => setSelectedKey((current) => (current === key ? null : key))}
                onSelectCandidate={setHighlightedTicket}
                onAddCandidate={
                  editing
                    ? (key) =>
                        addCandidate(candidates.find((candidate) => candidate.ticketId === key))
                    : null
                }
                fitKey={fitKey}
                copy={copy.map}
              />
            </div>
          </section>
        </div>
      )}

      {draft && schedule ? (
        <TourPrintSheet
          open={printing}
          technicianName={technicianName}
          date={date}
          draft={draft}
          schedule={schedule}
          numbers={numbers}
          copy={copy}
          locale={locale}
        />
      ) : null}
    </div>
  );
}
