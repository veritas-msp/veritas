import { pool } from "../../database/db.js";
import {
  ensurePlanningToursSchema,
  hasPlanningToursSchema,
} from "../schema/ensurePlanningToursSchema.js";
import { userHasAnyPermission } from "../auth/permissionService.ts";
import { sendSystemNotification } from "../notifications/systemNotificationService.js";
import { notifyInAppPlanningTourPublished } from "../notifications/userNotificationService.js";
import { geocodeAddress } from "../platform/geocodingService.js";
import { getSettingsMap } from "../../utils/platform/settingsHelper.js";
import { listPlanningEventTypes } from "../../utils/planningEventTypes.js";
import {
  SALES_TICKET_MATCH_SQL,
  isSalesTicketRow,
} from "../../utils/tickets/ticketEditionGuard.js";
import {
  DEFAULT_DAY_END_TIME,
  DEFAULT_START_TIME,
  EVENT_STOP_KINDS,
  buildSiteAddress,
  buildSiteGeocodeQuery,
  buildStopEventDescription,
  buildStopEventTitle,
  fillMissingSchedule,
  formatTourDateLabel,
  normalizeClientSites,
  redactStop,
  resolveTicketSite,
  stopWallClockRange,
} from "../../utils/planning/tourHelpers.js";

export class TourError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function requireToursSchema() {
  if (!(await ensurePlanningToursSchema())) {
    throw new TourError(503, "Technician rounds are not available yet.", "TOURS_SCHEMA_MISSING");
  }
}

let capabilitiesCache = null;
/** Optional tables and columns of older databases. */
async function loadCapabilities() {
  if (capabilitiesCache) return capabilitiesCache;
  const { rows } = await pool.query(`
    SELECT
      to_regclass('public.v_b_ticket_assignees') IS NOT NULL AS has_assignees,
      to_regclass('public.v_b_ticket_assignee_teams') IS NOT NULL AS has_ticket_teams,
      to_regclass('public.v_b_team_members') IS NOT NULL AS has_team_members,
      EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'v_b_tickets'
                 AND column_name = 'contact_slots') AS has_contact_slots,
      EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'v_b_tickets'
                 AND column_name = 'site_id') AS has_site_id,
      EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'v_b_tickets'
                 AND column_name = 'equipment_info') AS has_equipment_info,
      EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'v_b_tickets'
                 AND column_name = 'is_deleted') AS has_is_deleted,
      EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'v_b_clients'
                 AND column_name = 'icon') AS has_client_icon
  `);
  const row = rows[0] || {};
  capabilitiesCache = {
    hasAssignees: Boolean(row.has_assignees),
    hasTicketTeams: Boolean(row.has_ticket_teams),
    hasTeamMembers: Boolean(row.has_team_members),
    hasContactSlots: Boolean(row.has_contact_slots),
    hasSiteId: Boolean(row.has_site_id),
    hasEquipmentInfo: Boolean(row.has_equipment_info),
    hasIsDeleted: Boolean(row.has_is_deleted),
    hasClientIcon: Boolean(row.has_client_icon),
  };
  return capabilitiesCache;
}

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeContactSlots(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((slot) => ({
      date: String(slot?.date || "").trim(),
      startTime: String(slot?.startTime || slot?.start_time || "").trim(),
      endTime: String(slot?.endTime || slot?.end_time || "").trim(),
      note: String(slot?.note || "").trim(),
    }))
    .filter((slot) => slot.date || slot.startTime || slot.endTime);
}

function userLabel(row, prefix = "") {
  return (
    String(row?.[`${prefix}username`] || "").trim() ||
    String(row?.[`${prefix}email`] || "").trim() ||
    null
  );
}

const TOUR_COLUMNS = `
  t.id, t.technician_id, to_char(t.tour_date, 'YYYY-MM-DD') AS tour_date, t.status,
  to_char(t.start_time, 'HH24:MI') AS start_time,
  to_char(t.day_end_time, 'HH24:MI') AS day_end_time,
  t.start_label, t.start_address, t.start_latitude, t.start_longitude, t.return_to_start,
  t.notes, t.published_at, t.created_at, t.updated_at`;

function mapTourRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    technicianId: String(row.technician_id),
    date: row.tour_date,
    status: row.status,
    startTime: row.start_time || DEFAULT_START_TIME,
    dayEndTime: row.day_end_time || DEFAULT_DAY_END_TIME,
    startLabel: row.start_label || "",
    startAddress: row.start_address || "",
    startLatitude: toNumberOrNull(row.start_latitude),
    startLongitude: toNumberOrNull(row.start_longitude),
    returnToStart: row.return_to_start !== false,
    notes: row.notes || "",
    publishedAt: toIso(row.published_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

async function buildStopsSelect() {
  const caps = await loadCapabilities();
  const clientIcon = caps.hasClientIcon
    ? "c.icon AS client_icon, c.icon_color AS client_icon_color"
    : "NULL::text AS client_icon, NULL::text AS client_icon_color";
  const contactSlots = caps.hasContactSlots
    ? "t.contact_slots AS ticket_contact_slots"
    : "NULL::jsonb AS ticket_contact_slots";
  return `
    SELECT s.id, s.position, s.kind, s.ticket_id, s.event_id, s.event_owned, s.client_id,
           s.site_id, s.label, s.address, s.latitude, s.longitude, s.duration_minutes,
           to_char(s.fixed_time, 'HH24:MI') AS fixed_time,
           to_char(s.planned_start, 'HH24:MI') AS planned_start,
           to_char(s.planned_end, 'HH24:MI') AS planned_end,
           s.travel_minutes, s.travel_km, s.status, s.notes, s.completed_at,
           c.name AS client_name, ${clientIcon},
           t.ticket_number, t.title AS ticket_title, t.status AS ticket_status,
           t.priority AS ticket_priority, t.type AS ticket_type, t.category AS ticket_category,
           t.client_id AS ticket_client_id, ${contactSlots},
           t.requester_user_id AS ticket_requester_user_id,
           t.assigned_user_id AS ticket_assigned_user_id, t.created_by AS ticket_created_by,
           COALESCE(e.user_id, e.assigned_user_id) AS event_owner_id,
           COALESCE(
             NULLIF(TRIM(CONCAT_WS(' ', rc.prenom, rc.nom)), ''),
             rc.email, ru.username, ru.email
           ) AS requester_name,
           NULLIF(TRIM(COALESCE(rc.telephone, '')), '') AS requester_phone,
           COALESCE(NULLIF(TRIM(COALESCE(rc.email, '')), ''), ru.email) AS requester_email,
           e.title AS event_title, e.type AS event_type,
           to_char(e.start, 'YYYY-MM-DD"T"HH24:MI:SS') AS event_start,
           to_char(e."end", 'YYYY-MM-DD"T"HH24:MI:SS') AS event_end
      FROM v_b_planning_tour_stops s
      LEFT JOIN v_b_clients c ON c.id = s.client_id
      LEFT JOIN v_b_tickets t ON t.id = s.ticket_id
      LEFT JOIN v_b_contacts rc ON rc.id = t.requester_contact_id
      LEFT JOIN v_b_users ru ON ru.id = t.requester_user_id
      LEFT JOIN v_b_events e ON e.id = s.event_id
     WHERE s.tour_id = $1
     ORDER BY s.position ASC, s.created_at ASC`;
}

function mapStopRow(row) {
  const ticket = row.ticket_id
    ? {
        id: row.ticket_id,
        number: row.ticket_number != null ? String(row.ticket_number) : null,
        title: row.ticket_title || "",
        status: row.ticket_status || "",
        priority: row.ticket_priority || "",
        type: row.ticket_type || "",
        category: row.ticket_category || "",
        isSales: isSalesTicketRow({ type: row.ticket_type, category: row.ticket_category }),
        contactSlots: normalizeContactSlots(row.ticket_contact_slots),
        requesterName: row.requester_name || null,
        requesterPhone: row.requester_phone || null,
        requesterEmail: row.requester_email || null,
      }
    : null;
  const event =
    row.event_id && row.event_title != null
      ? {
          id: Number(row.event_id),
          title: row.event_title || "",
          type: row.event_type || "",
          start: row.event_start || null,
          end: row.event_end || null,
        }
      : null;
  // Its ticket or appointment was deleted meanwhile: the visit stays, as a free stop.
  const dangling =
    (row.kind === "ticket" && !row.ticket_id) || (row.kind === "event" && !row.event_id);
  return {
    id: row.id,
    position: Number(row.position) || 0,
    kind: dangling ? "custom" : row.kind,
    ticketId: row.ticket_id || null,
    eventId: row.event_id != null ? Number(row.event_id) : null,
    eventOwned: Boolean(row.event_owned),
    clientId: row.client_id != null ? Number(row.client_id) : null,
    clientName: row.client_name || null,
    clientIcon: row.client_icon || null,
    clientIconColor: row.client_icon_color || null,
    siteId: row.site_id || null,
    label: row.label || "",
    address: row.address || "",
    latitude: toNumberOrNull(row.latitude),
    longitude: toNumberOrNull(row.longitude),
    durationMinutes: Number(row.duration_minutes) || 0,
    fixedTime: row.fixed_time || null,
    plannedStart: row.planned_start || null,
    plannedEnd: row.planned_end || null,
    travelMinutes: row.travel_minutes != null ? Number(row.travel_minutes) : null,
    travelKm: toNumberOrNull(row.travel_km),
    status: row.status || "planned",
    notes: row.notes || "",
    completedAt: toIso(row.completed_at),
    ticket,
    event,
  };
}

/** Stops with what deciding who may see them needs (owners of their ticket and event). */
async function loadStopEntries(tourId, db = pool) {
  const { rows } = await db.query(await buildStopsSelect(), [tourId]);
  return rows.map((row) => ({
    stop: mapStopRow(row),
    ticketOwnerIds: [
      row.ticket_requester_user_id,
      row.ticket_assigned_user_id,
      row.ticket_created_by,
    ]
      .filter((id) => id != null)
      .map(String),
    eventOwnerId: row.event_owner_id != null ? String(row.event_owner_id) : null,
  }));
}

/** Users among `userIds` whose planning is private (others see only that they are busy). */
async function loadPrivatePlanningUsers(userIds) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  if (!ids.length) return new Set();
  const { rows } = await pool.query(
    `SELECT user_id::text AS user_id, setting_value FROM v_b_users_settings
      WHERE setting_key = 'planning_visibility' AND user_id = ANY($1::uuid[])`,
    [ids],
  );
  return new Set(
    rows
      .filter(
        (row) =>
          String(row.setting_value ?? "")
            .trim()
            .toLowerCase() === "private",
      )
      .map((row) => row.user_id),
  );
}

/** What remains of a ticket for someone without the right to its list (as on the planning). */
function ticketSummary(ticket) {
  return {
    ...ticket,
    title: "",
    category: "",
    contactSlots: [],
    requesterPhone: null,
    requesterEmail: null,
    restricted: true,
  };
}

/**
 * Stops as `viewer` may see them: ticket details need the list of that kind of ticket (or a
 * ticket of one's own), except for the technician who goes there; an appointment another
 * person keeps private shows only its time, as on the planning.
 */
async function shapeStopsForViewer(entries, { viewer, isTechnician }) {
  const viewerId = String(viewer?.id || "");
  const withTickets = entries.some((entry) => entry.stop.ticket);
  const [canSupport, canSales] =
    withTickets && !isTechnician
      ? await Promise.all([
          userHasAnyPermission(viewer, ["tickets.view"]),
          userHasAnyPermission(viewer, ["sales.view"]),
        ])
      : [true, true];
  const linkedOwners = entries
    .filter((entry) => entry.stop.kind === "event" && !entry.stop.eventOwned)
    .map((entry) => entry.eventOwnerId)
    .filter((id) => id && id !== viewerId);
  const privateOwners = await loadPrivatePlanningUsers(linkedOwners);
  return entries.map(({ stop, ticketOwnerIds, eventOwnerId }) => {
    let next = stop;
    if (stop.ticket && !isTechnician) {
      const allowed =
        (stop.ticket.isSales ? canSales : canSupport) || ticketOwnerIds.includes(viewerId);
      if (!allowed) next = { ...next, ticket: ticketSummary(stop.ticket) };
    }
    if (stop.kind === "event" && !stop.eventOwned && privateOwners.has(eventOwnerId || "")) {
      next = {
        ...next,
        label: "",
        event: next.event ? { ...next.event, title: "" } : null,
        privacyRedacted: true,
      };
    }
    return next;
  });
}

/** The departure of a private technician's round, as colleagues see it. */
function redactTour(tour) {
  return {
    ...tour,
    notes: "",
    startLabel: "",
    startAddress: "",
    startLatitude: null,
    startLongitude: null,
  };
}

const NEUTRAL_DEFAULTS = Object.freeze({
  source: "none",
  startLabel: "",
  startAddress: "",
  startLatitude: null,
  startLongitude: null,
  startTime: DEFAULT_START_TIME,
  dayEndTime: DEFAULT_DAY_END_TIME,
  returnToStart: true,
});

async function loadTechnician(technicianId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, username, email, role, COALESCE(is_active, true) AS is_active
       FROM v_b_users WHERE id = $1`,
    [technicianId],
  );
  const row = rows[0];
  if (!row || String(row.role || "").toLowerCase() === "client") return null;
  return {
    id: String(row.id),
    name: userLabel(row) || "",
    email: row.email || "",
    active: row.is_active !== false,
  };
}

async function isPlanningPrivate(userId) {
  const { rows } = await pool.query(
    `SELECT setting_value FROM v_b_users_settings
      WHERE user_id = $1 AND setting_key = 'planning_visibility' LIMIT 1`,
    [userId],
  );
  return (
    String(rows[0]?.setting_value ?? "")
      .trim()
      .toLowerCase() === "private"
  );
}

/** Departure of a new tour: the technician's last one, else the organisation's address. */
async function loadDefaults(technicianId) {
  const { rows } = await pool.query(
    `SELECT start_label, start_address, start_latitude, start_longitude,
            to_char(start_time, 'HH24:MI') AS start_time,
            to_char(day_end_time, 'HH24:MI') AS day_end_time,
            return_to_start
       FROM v_b_planning_tours
      WHERE technician_id = $1
        AND (start_address <> '' OR start_latitude IS NOT NULL)
      ORDER BY tour_date DESC, updated_at DESC
      LIMIT 1`,
    [technicianId],
  );
  if (rows[0]) {
    return {
      source: "previous",
      startLabel: rows[0].start_label || "",
      startAddress: rows[0].start_address || "",
      startLatitude: toNumberOrNull(rows[0].start_latitude),
      startLongitude: toNumberOrNull(rows[0].start_longitude),
      startTime: rows[0].start_time || DEFAULT_START_TIME,
      dayEndTime: rows[0].day_end_time || DEFAULT_DAY_END_TIME,
      returnToStart: rows[0].return_to_start !== false,
    };
  }
  let settings = {};
  try {
    settings = await getSettingsMap(["app_organization_name", "app_organization_address"]);
  } catch {
    settings = {};
  }
  return {
    source: "organization",
    startLabel: String(settings.app_organization_name || "").trim(),
    startAddress: String(settings.app_organization_address || "").trim(),
    startLatitude: null,
    startLongitude: null,
    startTime: DEFAULT_START_TIME,
    dayEndTime: DEFAULT_DAY_END_TIME,
    returnToStart: true,
  };
}

/** One technician's day: tour (if any), stops, departure defaults. */
export async function getTourDay({ technicianId, date, viewer, canEdit }) {
  await requireToursSchema();
  const technician = await loadTechnician(technicianId);
  if (!technician) throw new TourError(404, "Technician not found.", "TECHNICIAN_NOT_FOUND");
  const { rows } = await pool.query(
    `SELECT ${TOUR_COLUMNS} FROM v_b_planning_tours t
      WHERE t.technician_id = $1 AND t.tour_date = $2::date`,
    [technicianId, date],
  );
  const tour = mapTourRow(rows[0]);
  const entries = tour ? await loadStopEntries(tour.id) : [];
  const isTechnician = String(viewer?.id || "") === technician.id;
  // A private technician's round: colleagues who do not plan see only when they are busy.
  const redacted = !isTechnician && !canEdit && (await isPlanningPrivate(technician.id));
  const stops = redacted
    ? entries.map((entry) => redactStop(entry.stop))
    : await shapeStopsForViewer(entries, { viewer, isTechnician });
  return {
    technician,
    tour: redacted && tour ? redactTour(tour) : tour,
    stops,
    defaults: redacted ? { ...NEUTRAL_DEFAULTS } : await loadDefaults(technician.id),
    redacted,
    canEdit: Boolean(canEdit),
    // Publishing creates planning events: the right to create them too.
    canPublish: Boolean(canEdit) && (await userHasAnyPermission(viewer, ["planning.create"])),
    isTechnician,
  };
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Open tickets to place in a round, with the site to visit: assigned to the technician
 * (directly or through a team), unassigned, or all, within the viewer's ticket rights.
 */
export async function listTourCandidates({
  technicianId,
  date,
  scope,
  search,
  clientId,
  viewer,
  limit = 150,
}) {
  await requireToursSchema();
  const caps = await loadCapabilities();
  const [canSupport, canSales] = await Promise.all([
    userHasAnyPermission(viewer, ["tickets.view"]),
    userHasAnyPermission(viewer, ["sales.view"]),
  ]);
  const values = [];
  const param = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  const where = [`LOWER(COALESCE(t.status, '')) NOT IN ('resolved', 'closed')`];
  if (caps.hasIsDeleted) where.push("COALESCE(t.is_deleted, FALSE) = FALSE");
  if (!canSupport && !canSales) {
    // Without the ticket lists, only one's own tickets.
    const viewerParam = param(String(viewer?.id || ""));
    where.push(
      `(t.assigned_user_id::text = ${viewerParam}${
        caps.hasAssignees
          ? ` OR EXISTS (SELECT 1 FROM v_b_ticket_assignees va
                          WHERE va.ticket_id = t.id AND va.user_id::text = ${viewerParam})`
          : ""
      })`,
    );
  } else if (!canSupport) {
    where.push(SALES_TICKET_MATCH_SQL);
  } else if (!canSales) {
    where.push(`NOT ${SALES_TICKET_MATCH_SQL}`);
  }
  const techParam = param(technicianId);
  const assignedToTechnician = `(t.assigned_user_id = ${techParam}${
    caps.hasAssignees
      ? ` OR EXISTS (SELECT 1 FROM v_b_ticket_assignees ta
                      WHERE ta.ticket_id = t.id AND ta.user_id = ${techParam})`
      : ""
  }${
    caps.hasTicketTeams && caps.hasTeamMembers
      ? ` OR EXISTS (SELECT 1 FROM v_b_ticket_assignee_teams tt
                       JOIN v_b_team_members tm ON tm.team_id = tt.team_id
                      WHERE tt.ticket_id = t.id AND tm.user_id = ${techParam})`
      : ""
  })`;
  if (scope === "technician") {
    where.push(assignedToTechnician);
  } else if (scope === "unassigned") {
    where.push(
      `(t.assigned_user_id IS NULL${
        caps.hasAssignees
          ? " AND NOT EXISTS (SELECT 1 FROM v_b_ticket_assignees ua WHERE ua.ticket_id = t.id)"
          : ""
      }${
        caps.hasTicketTeams
          ? " AND NOT EXISTS (SELECT 1 FROM v_b_ticket_assignee_teams ut WHERE ut.ticket_id = t.id)"
          : ""
      })`,
    );
  }
  if (clientId) where.push(`t.client_id = ${param(clientId)}`);
  const text = String(search || "")
    .trim()
    .slice(0, 120);
  if (text) {
    const like = param(`%${escapeLike(text)}%`);
    where.push(
      `(t.title ILIKE ${like} OR c.name ILIKE ${like} OR t.ticket_number::text ILIKE ${like})`,
    );
  }
  const clientIcon = caps.hasClientIcon
    ? "c.icon AS client_icon, c.icon_color AS client_icon_color"
    : "NULL::text AS client_icon, NULL::text AS client_icon_color";
  const { rows } = await pool.query(
    `SELECT t.id, t.ticket_number, t.title, t.status, t.priority, t.type, t.category,
            t.client_id, t.created_at,
            ${caps.hasSiteId ? "t.site_id" : "NULL::text AS site_id"},
            ${caps.hasEquipmentInfo ? "t.equipment_info->>'site'" : "NULL::text"} AS equipment_site,
            ${caps.hasContactSlots ? "t.contact_slots" : "NULL::jsonb AS contact_slots"},
            c.name AS client_name, c.sites AS client_sites, c.address AS client_address,
            ${clientIcon},
            au.username AS assignee_username, au.email AS assignee_email,
            COALESCE(
              NULLIF(TRIM(CONCAT_WS(' ', rc.prenom, rc.nom)), ''),
              rc.email, ru.username, ru.email
            ) AS requester_name,
            NULLIF(TRIM(COALESCE(rc.telephone, '')), '') AS requester_phone,
            ${assignedToTechnician} AS assigned_to_technician
       FROM v_b_tickets t
       LEFT JOIN v_b_clients c ON c.id = t.client_id
       LEFT JOIN v_b_users au ON au.id = t.assigned_user_id
       LEFT JOIN v_b_contacts rc ON rc.id = t.requester_contact_id
       LEFT JOIN v_b_users ru ON ru.id = t.requester_user_id
      WHERE ${where.join(" AND ")}
      ORDER BY CASE LOWER(COALESCE(t.priority, ''))
                 WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3
                 ELSE 2 END,
               t.created_at ASC
      LIMIT ${Math.min(Math.max(Number(limit) || 150, 1), 300)}`,
    values,
  );
  const visitsByTicket = await loadPlannedVisits(
    rows.map((row) => row.id),
    date,
  );
  return rows.map((row) => {
    const sites = normalizeClientSites(row.client_sites);
    const site = resolveTicketSite({
      sites,
      siteId: row.site_id,
      siteName: row.equipment_site,
    });
    const siteAddress = buildSiteAddress(site);
    return {
      ticketId: row.id,
      ticketNumber: row.ticket_number != null ? String(row.ticket_number) : null,
      title: row.title || "",
      status: row.status || "",
      priority: row.priority || "",
      type: row.type || "",
      category: row.category || "",
      isSales: isSalesTicketRow(row),
      clientId: row.client_id != null ? Number(row.client_id) : null,
      clientName: row.client_name || null,
      clientIcon: row.client_icon || null,
      clientIconColor: row.client_icon_color || null,
      site: site
        ? {
            id: site.id,
            name: site.name,
            address: siteAddress,
            latitude: site.latitude,
            longitude: site.longitude,
          }
        : null,
      address: siteAddress || String(row.client_address || "").trim(),
      latitude: site?.latitude ?? null,
      longitude: site?.longitude ?? null,
      assignedToTechnician: Boolean(row.assigned_to_technician),
      assigneeName: userLabel(row, "assignee_"),
      requesterName: row.requester_name || null,
      requesterPhone: row.requester_phone || null,
      contactSlots: normalizeContactSlots(row.contact_slots),
      createdAt: toIso(row.created_at),
      plannedVisits: visitsByTicket.get(String(row.id)) || [],
    };
  });
}

/** Rounds that already plan these tickets, from a week before the day on. */
async function loadPlannedVisits(ticketIds, date) {
  const map = new Map();
  if (!ticketIds.length) return map;
  const { rows } = await pool.query(
    `SELECT s.ticket_id, to_char(pt.tour_date, 'YYYY-MM-DD') AS tour_date, pt.technician_id,
            pt.status AS tour_status, s.status AS stop_status,
            to_char(s.planned_start, 'HH24:MI') AS planned_start,
            u.username, u.email
       FROM v_b_planning_tour_stops s
       JOIN v_b_planning_tours pt ON pt.id = s.tour_id
       LEFT JOIN v_b_users u ON u.id = pt.technician_id
      WHERE s.ticket_id = ANY($1::uuid[])
        AND pt.tour_date >= ($2::date - INTERVAL '7 days')
      ORDER BY pt.tour_date ASC`,
    [ticketIds, date],
  );
  for (const row of rows) {
    const key = String(row.ticket_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      date: row.tour_date,
      technicianId: String(row.technician_id),
      technicianName: userLabel(row) || "",
      tourStatus: row.tour_status,
      stopStatus: row.stop_status,
      plannedStart: row.planned_start || null,
    });
  }
  return map;
}

let tourEventTypeCache = { value: null, expires: 0 };
/** Event type of published stops: Intervention, else another enabled type. */
async function resolveTourEventType() {
  if (tourEventTypeCache.value && tourEventTypeCache.expires > Date.now()) {
    return tourEventTypeCache.value;
  }
  let value = "intervention";
  try {
    const keys = (await listPlanningEventTypes()).map((type) => type.typeKey);
    value =
      ["intervention", "maintenance", "other"].find((key) => keys.includes(key)) ||
      keys[0] ||
      "intervention";
  } catch {
    value = "intervention";
  }
  tourEventTypeCache = { value, expires: Date.now() + 60_000 };
  return value;
}

/**
 * Published tour → planning: stops from tickets and addresses become Intervention events
 * assigned to the technician (created once, then kept in step); stops built on an
 * existing event move that event to the planned time. The events belong to the technician
 * (`user_id`): the planning shows them as their own, private planning included.
 */
async function syncTourEvents(db, { tourId, technicianId, date }) {
  const type = await resolveTourEventType();
  const { rows } = await db.query(
    `SELECT s.id, s.kind, s.ticket_id, s.event_id, s.event_owned, s.client_id, s.label,
            s.notes, s.duration_minutes,
            to_char(s.planned_start, 'HH24:MI') AS planned_start,
            to_char(s.planned_end, 'HH24:MI') AS planned_end,
            t.ticket_number, t.title AS ticket_title, t.client_id AS ticket_client_id,
            c.name AS client_name
       FROM v_b_planning_tour_stops s
       LEFT JOIN v_b_tickets t ON t.id = s.ticket_id
       LEFT JOIN v_b_clients c ON c.id = COALESCE(s.client_id, t.client_id)
      WHERE s.tour_id = $1
      ORDER BY s.position ASC`,
    [tourId],
  );
  for (const row of rows) {
    const stop = {
      kind: row.kind,
      label: row.label,
      plannedStart: row.planned_start,
      plannedEnd: row.planned_end,
      durationMinutes: row.duration_minutes,
    };
    const range = stopWallClockRange(date, stop);
    if (row.kind === "event") {
      if (row.event_id) {
        await db.query(
          `UPDATE v_b_events
              SET start = $1::timestamp, "end" = $2::timestamp, updated_at = NOW()
            WHERE id = $3
              AND (start IS DISTINCT FROM $1::timestamp OR "end" IS DISTINCT FROM $2::timestamp)`,
          [range.start, range.end, row.event_id],
        );
      }
      continue;
    }
    if (!EVENT_STOP_KINDS.includes(row.kind)) continue;
    const title = buildStopEventTitle(stop, {
      ticketNumber: row.ticket_number != null ? String(row.ticket_number) : null,
      ticketTitle: row.ticket_title,
      clientName: row.client_name,
      fallback: "Intervention",
    });
    const description = buildStopEventDescription(row.notes, {
      tourStop: true,
      tourId,
      stopId: row.id,
      ticketId: row.ticket_id || null,
      ticketNumber: row.ticket_number != null ? String(row.ticket_number) : null,
      assignedUserIds: [technicianId],
    });
    const clientId = row.client_id ?? row.ticket_client_id ?? null;
    const eventValues = [
      title,
      type,
      range.start,
      range.end,
      description,
      clientId != null ? Number(clientId) : null,
      technicianId,
    ];
    if (row.event_id && row.event_owned) {
      const updated = await db.query(
        `UPDATE v_b_events
            SET title = $1, type = $2, start = $3::timestamp, "end" = $4::timestamp,
                description = $5, client_id = $6, user_id = $7, assigned_user_id = $7,
                updated_at = NOW()
          WHERE id = $8`,
        [...eventValues, row.event_id],
      );
      if (updated.rowCount > 0) continue;
    }
    const inserted = await db.query(
      `INSERT INTO v_b_events
         (title, type, start, "end", description, client_id, equipment_id, user_id,
          assigned_user_id, created_at, updated_at)
       VALUES ($1, $2, $3::timestamp, $4::timestamp, $5, $6, NULL, $7, $7, NOW(), NOW())
       RETURNING id`,
      eventValues,
    );
    await db.query(
      `UPDATE v_b_planning_tour_stops SET event_id = $1, event_owned = TRUE WHERE id = $2`,
      [inserted.rows[0].id, row.id],
    );
  }
}

async function deleteOwnedEvents(db, eventIds) {
  const ids = [...new Set(eventIds.filter((id) => id != null).map(Number))];
  if (!ids.length) return;
  await db.query(`DELETE FROM v_b_events WHERE id = ANY($1::int[])`, [ids]);
}

function sameInstant(a, b) {
  const left = new Date(a).getTime();
  const right = new Date(b).getTime();
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 1;
}

function permissionDenied(message = "You do not have permission to perform this action.") {
  return new TourError(403, message, "PERMISSION_DENIED");
}

/**
 * Tickets and appointments the round refers to must exist; those added now must be ones
 * the planner may see (the round then shows them to its technician and opens the ticket).
 */
async function assertReferences(db, { tourId, stops, actor }) {
  const ticketIds = [...new Set(stops.filter((s) => s.ticketId).map((s) => s.ticketId))];
  const eventIds = [...new Set(stops.filter((s) => s.eventId).map((s) => s.eventId))];
  const clientIds = [...new Set(stops.filter((s) => s.clientId).map((s) => s.clientId))];
  const actorId = String(actor?.id || "");
  const before = await db.query(
    `SELECT ticket_id::text AS ticket_id, event_id FROM v_b_planning_tour_stops
      WHERE tour_id = $1`,
    [tourId],
  );
  const knownTickets = new Set(before.rows.map((row) => row.ticket_id).filter(Boolean));
  const knownEvents = new Set(
    before.rows
      .map((row) => row.event_id)
      .filter(Boolean)
      .map(Number),
  );
  const tickets = new Map();
  if (ticketIds.length) {
    const caps = await loadCapabilities();
    const { rows } = await db.query(
      `SELECT t.id, t.client_id, t.type, t.category,
              ${caps.hasIsDeleted ? "COALESCE(t.is_deleted, FALSE)" : "FALSE"} AS is_deleted,
              (t.requester_user_id::text = $2 OR t.assigned_user_id::text = $2
                 OR t.created_by::text = $2${
                   caps.hasAssignees
                     ? ` OR EXISTS (SELECT 1 FROM v_b_ticket_assignees va
                                     WHERE va.ticket_id = t.id AND va.user_id::text = $2)`
                     : ""
                 }) AS own_ticket
         FROM v_b_tickets t WHERE t.id = ANY($1::uuid[])`,
      [ticketIds, actorId],
    );
    rows.forEach((row) => tickets.set(String(row.id), row));
    const missing = ticketIds.filter((id) => !tickets.has(id));
    if (missing.length) throw new TourError(400, "Unknown ticket in the tour.", "TICKET_NOT_FOUND");
    const added = ticketIds.filter((id) => !knownTickets.has(id)).map((id) => tickets.get(id));
    if (added.some((row) => row.is_deleted)) {
      throw new TourError(400, "Unknown ticket in the tour.", "TICKET_NOT_FOUND");
    }
    const [canSupport, canSales] = await Promise.all([
      userHasAnyPermission(actor, ["tickets.view"]),
      userHasAnyPermission(actor, ["sales.view"]),
    ]);
    const hidden = added.some(
      (row) => !row.own_ticket && !(isSalesTicketRow(row) ? canSales : canSupport),
    );
    if (hidden) throw permissionDenied("You cannot see one of these tickets.");
  }
  if (eventIds.length) {
    const { rows } = await db.query(
      `SELECT id, COALESCE(user_id, assigned_user_id)::text AS owner_id
         FROM v_b_events WHERE id = ANY($1::int[])`,
      [eventIds],
    );
    if (rows.length !== eventIds.length) {
      throw new TourError(400, "Unknown planning event in the tour.", "EVENT_NOT_FOUND");
    }
    // Someone else's private appointment is only "busy" on the planning: not to be taken.
    const addedOwners = rows
      .filter((row) => !knownEvents.has(Number(row.id)) && row.owner_id && row.owner_id !== actorId)
      .map((row) => row.owner_id);
    if ((await loadPrivatePlanningUsers(addedOwners)).size) {
      throw permissionDenied("This appointment is private.");
    }
    // Events of another round, and events a round created (they follow their own stop).
    const taken = await db.query(
      `SELECT event_id FROM v_b_planning_tour_stops
        WHERE event_id = ANY($1::int[])
          AND (event_owned = TRUE OR $2::uuid IS NULL OR tour_id <> $2::uuid)`,
      [eventIds, tourId || null],
    );
    if (taken.rows.length) {
      throw new TourError(
        409,
        "This planning event already belongs to another round.",
        "EVENT_IN_OTHER_TOUR",
      );
    }
  }
  if (clientIds.length) {
    const { rows } = await db.query(`SELECT id FROM v_b_clients WHERE id = ANY($1::bigint[])`, [
      clientIds,
    ]);
    if (rows.length !== clientIds.length) {
      throw new TourError(400, "Unknown company in the tour.", "CLIENT_NOT_FOUND");
    }
  }
  return { tickets };
}

const STOP_COLUMN_LIST = [
  "position",
  "kind",
  "ticket_id",
  "event_id",
  "event_owned",
  "client_id",
  "site_id",
  "label",
  "address",
  "latitude",
  "longitude",
  "duration_minutes",
  "fixed_time",
  "planned_start",
  "planned_end",
  "travel_minutes",
  "travel_km",
  "notes",
];
const STOP_TIME_COLUMNS = new Set(["fixed_time", "planned_start", "planned_end"]);
const STOP_WRITE_COLUMNS = STOP_COLUMN_LIST.join(", ");
const stopPlaceholder = (column, index) =>
  `$${index + 1}${STOP_TIME_COLUMNS.has(column) ? "::time" : ""}`;
const STOP_INSERT_PLACEHOLDERS = STOP_COLUMN_LIST.map(stopPlaceholder).join(", ");
const STOP_UPDATE_ASSIGNMENTS = STOP_COLUMN_LIST.map(
  (column, index) => `${column} = ${stopPlaceholder(column, index)}`,
).join(", ");

function stopWriteValues(stop, position, { eventId, eventOwned, clientId }) {
  return [
    position,
    stop.kind,
    stop.ticketId,
    eventId,
    eventOwned,
    clientId,
    stop.siteId,
    stop.label,
    stop.address,
    stop.latitude,
    stop.longitude,
    stop.durationMinutes,
    stop.fixedTime,
    stop.plannedStart,
    stop.plannedEnd,
    stop.travelMinutes,
    stop.travelKm,
    stop.notes,
  ];
}

/**
 * Saves a technician's day as the editor shows it (settings + ordered stops, replacing the
 * previous list) in one transaction. A published tour keeps its planning events in step;
 * `publish` publishes a draft and tells the technician.
 */
export async function saveTourDay({ payload, actor, canPublish = false }) {
  await requireToursSchema();
  const db = await pool.connect();
  let notifyPublication = false;
  let tourId = null;
  try {
    await db.query("BEGIN");
    const technician = await loadTechnician(payload.technicianId, db);
    if (!technician) throw new TourError(400, "Unknown technician.", "TECHNICIAN_NOT_FOUND");
    const existing = await db.query(
      `SELECT ${TOUR_COLUMNS} FROM v_b_planning_tours t
        WHERE t.technician_id = $1 AND t.tour_date = $2::date
        FOR UPDATE`,
      [payload.technicianId, payload.date],
    );
    const current = existing.rows[0] || null;
    // The editor sends the version it loaded (none for a new round): anything else means
    // another planner saved, published or deleted the round meanwhile.
    const expected = payload.expectedUpdatedAt;
    const conflict = current
      ? !expected || !sameInstant(current.updated_at, expected)
      : Boolean(expected);
    if (conflict) {
      throw new TourError(
        409,
        "This round was changed by someone else in the meantime.",
        "TOUR_CONFLICT",
      );
    }
    const wasPublished = current?.status === "published";
    const published = wasPublished || payload.publish;
    // A published round writes planning events: the right to create them as well.
    if (published && !canPublish) {
      throw permissionDenied("Publishing a round needs the right to create planning events.");
    }
    const settings = [
      payload.startTime,
      payload.dayEndTime,
      payload.startLabel,
      payload.startAddress,
      payload.startLatitude,
      payload.startLongitude,
      payload.returnToStart,
      payload.notes,
      actor.id,
    ];
    if (current) {
      tourId = current.id;
      await db.query(
        `UPDATE v_b_planning_tours
            SET start_time = $1::time, day_end_time = $2::time, start_label = $3,
                start_address = $4, start_latitude = $5, start_longitude = $6,
                return_to_start = $7, notes = $8, updated_by = $9,
                -- clock_timestamp: the version token changes even within one transaction.
                updated_at = clock_timestamp(),
                status = CASE WHEN $11::boolean THEN 'published' ELSE status END,
                published_at = CASE WHEN $11::boolean AND status <> 'published'
                                    THEN NOW() ELSE published_at END,
                published_by = CASE WHEN $11::boolean AND status <> 'published'
                                    THEN $9 ELSE published_by END
          WHERE id = $10`,
        [...settings, tourId, Boolean(payload.publish)],
      );
    } else {
      const inserted = await db.query(
        `INSERT INTO v_b_planning_tours
           (technician_id, tour_date, start_time, day_end_time, start_label, start_address,
            start_latitude, start_longitude, return_to_start, notes, created_by, updated_by,
            status, published_at, published_by)
         VALUES ($10, $11::date, $1::time, $2::time, $3, $4, $5, $6, $7, $8, $9, $9,
                 CASE WHEN $12::boolean THEN 'published' ELSE 'draft' END,
                 CASE WHEN $12::boolean THEN NOW() ELSE NULL END,
                 CASE WHEN $12::boolean THEN $9::uuid ELSE NULL END)
         RETURNING id`,
        [...settings, payload.technicianId, payload.date, Boolean(payload.publish)],
      );
      tourId = inserted.rows[0].id;
    }
    notifyPublication = Boolean(payload.publish) && !wasPublished;

    const { tickets } = await assertReferences(db, { tourId, stops: payload.stops, actor });
    const previous = await db.query(
      `SELECT id, kind, event_id, event_owned FROM v_b_planning_tour_stops WHERE tour_id = $1`,
      [tourId],
    );
    const previousById = new Map(previous.rows.map((row) => [String(row.id), row]));
    const keptIds = new Set(
      payload.stops.map((stop) => stop.id).filter((id) => id && previousById.has(id)),
    );
    const orphanEvents = [];
    const removed = previous.rows.filter((row) => !keptIds.has(String(row.id)));
    removed.forEach((row) => {
      if (row.event_owned && row.event_id) orphanEvents.push(row.event_id);
    });
    if (removed.length) {
      await db.query(`DELETE FROM v_b_planning_tour_stops WHERE id = ANY($1::uuid[])`, [
        removed.map((row) => row.id),
      ]);
    }
    const scheduled = fillMissingSchedule(payload.startTime, payload.stops);
    for (const [position, stop] of scheduled.entries()) {
      const before = stop.id ? previousById.get(stop.id) : null;
      const ticket = stop.ticketId ? tickets.get(stop.ticketId) : null;
      const clientId =
        stop.clientId || (ticket?.client_id != null ? Number(ticket.client_id) : null);
      let eventId = null;
      let eventOwned = false;
      if (stop.kind === "event") {
        eventId = stop.eventId;
        if (before?.event_owned && before.event_id && before.event_id !== stop.eventId) {
          orphanEvents.push(before.event_id);
        }
      } else if (before?.event_owned && before.event_id) {
        if (EVENT_STOP_KINDS.includes(stop.kind)) {
          eventId = before.event_id;
          eventOwned = true;
        } else {
          orphanEvents.push(before.event_id);
        }
      }
      const values = stopWriteValues(stop, position, { eventId, eventOwned, clientId });
      const next = values.length + 1;
      if (before) {
        await db.query(
          `UPDATE v_b_planning_tour_stops
              SET ${STOP_UPDATE_ASSIGNMENTS}, updated_at = NOW()
            WHERE id = $${next} AND tour_id = $${next + 1}`,
          [...values, before.id, tourId],
        );
      } else {
        await db.query(
          `INSERT INTO v_b_planning_tour_stops (${STOP_WRITE_COLUMNS}, tour_id)
           VALUES (${STOP_INSERT_PLACEHOLDERS}, $${next})`,
          [...values, tourId],
        );
      }
    }
    await deleteOwnedEvents(db, orphanEvents);
    if (published) {
      await syncTourEvents(db, {
        tourId,
        technicianId: payload.technicianId,
        date: payload.date,
      });
    }
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    if (err?.code === "23505") {
      throw new TourError(
        409,
        "This round was changed by someone else in the meantime.",
        "TOUR_CONFLICT",
      );
    }
    throw err;
  } finally {
    db.release();
  }
  const day = await getTourDay({
    technicianId: payload.technicianId,
    date: payload.date,
    viewer: actor,
    canEdit: true,
  });
  if (notifyPublication) {
    notifyTourPublished({ day, actor }).catch((err) =>
      console.error("[planning-tours] Publication notice failed:", err.message),
    );
  }
  return day;
}

async function notifyTourPublished({ day, actor }) {
  const visits = day.stops.filter((stop) => stop.kind !== "break");
  const summary = visits
    .map((stop) => {
      const place =
        stop.clientName ||
        stop.label ||
        (stop.ticket?.number ? `#${stop.ticket.number}` : "") ||
        stop.address;
      return [stop.plannedStart, place].filter(Boolean).join(" ");
    })
    .filter(Boolean)
    .join(" · ");
  const last = day.stops[day.stops.length - 1];
  // Cloche : indépendante du modèle d'e-mail (Administration › Notifications).
  await notifyInAppPlanningTourPublished({
    technicianId: day.technician?.id,
    actor,
    tourId: day.tour?.id || null,
    tourDate: day.tour?.date || null,
    tourDateLabel: formatTourDateLabel(day.tour?.date),
    stopsCount: visits.length,
  }).catch((err) => console.warn("[planning-tours] in-app notice:", err?.message || err));
  return sendSystemNotification("planning.tour_published", {
    userIds: [day.technician.id],
    excludeUserId: actor?.id,
    context: {
      tour: {
        id: day.tour?.id || "",
        date: formatTourDateLabel(day.tour?.date),
        start_time: day.tour?.startTime || "",
        start_label: day.tour?.startLabel || day.tour?.startAddress || "",
        end_time: last?.plannedEnd || "",
        stops_count: String(visits.length),
        stops_summary: summary,
      },
      agent: {
        id: actor?.id || "",
        username: actor?.username || actor?.email || "",
        email: actor?.email || "",
      },
    },
  });
}

async function lockTour(db, tourId) {
  const { rows } = await db.query(
    `SELECT id, technician_id, to_char(tour_date, 'YYYY-MM-DD') AS tour_date, status
       FROM v_b_planning_tours WHERE id = $1 FOR UPDATE`,
    [tourId],
  );
  if (!rows[0]) throw new TourError(404, "Round not found.", "TOUR_NOT_FOUND");
  return rows[0];
}

/** Back to draft: the events the tour created leave the planning. */
export async function unpublishTour({ tourId, actor }) {
  await requireToursSchema();
  const db = await pool.connect();
  let tour;
  try {
    await db.query("BEGIN");
    tour = await lockTour(db, tourId);
    const owned = await db.query(
      `SELECT event_id FROM v_b_planning_tour_stops
        WHERE tour_id = $1 AND event_owned = TRUE AND event_id IS NOT NULL`,
      [tourId],
    );
    await db.query(
      `UPDATE v_b_planning_tour_stops SET event_id = NULL, event_owned = FALSE, updated_at = NOW()
        WHERE tour_id = $1 AND event_owned = TRUE`,
      [tourId],
    );
    await deleteOwnedEvents(
      db,
      owned.rows.map((row) => row.event_id),
    );
    await db.query(
      `UPDATE v_b_planning_tours
          SET status = 'draft', published_at = NULL, published_by = NULL,
              updated_at = clock_timestamp(), updated_by = $2
        WHERE id = $1`,
      [tourId, actor.id],
    );
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
  return getTourDay({
    technicianId: String(tour.technician_id),
    date: tour.tour_date,
    viewer: actor,
    canEdit: true,
  });
}

/** Deletes the round; events it created go too, events it only scheduled stay. */
export async function deleteTour({ tourId }) {
  await requireToursSchema();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await lockTour(db, tourId);
    const owned = await db.query(
      `SELECT event_id FROM v_b_planning_tour_stops
        WHERE tour_id = $1 AND event_owned = TRUE AND event_id IS NOT NULL`,
      [tourId],
    );
    await db.query(`DELETE FROM v_b_planning_tours WHERE id = $1`, [tourId]);
    await deleteOwnedEvents(
      db,
      owned.rows.map((row) => row.event_id),
    );
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

/**
 * Before a user is deleted (their rounds go with them): the interventions their rounds put
 * in the planning from today on are removed, the past ones stay as ordinary events (the
 * planning would otherwise send them to a round that no longer exists).
 */
export async function releaseTechnicianTourEvents(db, technicianId) {
  if (!(await hasPlanningToursSchema())) return;
  const owned = `SELECT s.event_id FROM v_b_planning_tour_stops s
                   JOIN v_b_planning_tours t ON t.id = s.tour_id
                  WHERE t.technician_id = $1 AND s.event_owned = TRUE
                    AND s.event_id IS NOT NULL`;
  await db.query(
    `DELETE FROM v_b_events
      WHERE id IN (${owned} AND t.tour_date >= CURRENT_DATE)`,
    [technicianId],
  );
  await db.query(
    `UPDATE v_b_events
        SET description = NULLIF(
              regexp_replace(description, '<!--VERITAS_EVENT_META:[^>]*-->', '', 'g'), ''),
            updated_at = NOW()
      WHERE id IN (${owned})`,
    [technicianId],
  );
}

/** Done / not done during the day: the technician of the round, or a planner. */
export async function updateTourStopStatus({ tourId, stopId, status, actor, canEdit }) {
  await requireToursSchema();
  const { rows } = await pool.query(`SELECT technician_id FROM v_b_planning_tours WHERE id = $1`, [
    tourId,
  ]);
  if (!rows[0]) throw new TourError(404, "Round not found.", "TOUR_NOT_FOUND");
  if (!canEdit && String(rows[0].technician_id) !== String(actor?.id || "")) {
    throw new TourError(
      403,
      "You do not have permission to perform this action.",
      "PERMISSION_DENIED",
    );
  }
  const updated = await pool.query(
    `UPDATE v_b_planning_tour_stops
        SET status = $1::text,
            completed_at = CASE WHEN $1::text = 'planned' THEN NULL ELSE NOW() END,
            completed_by = CASE WHEN $1::text = 'planned' THEN NULL ELSE $4::uuid END,
            updated_at = NOW()
      WHERE id = $2 AND tour_id = $3
      RETURNING id, status, completed_at`,
    [status, stopId, tourId, actor.id],
  );
  if (!updated.rows[0]) throw new TourError(404, "Stop not found.", "STOP_NOT_FOUND");
  return {
    id: updated.rows[0].id,
    status: updated.rows[0].status,
    completedAt: toIso(updated.rows[0].completed_at),
  };
}

/** Company addresses are shown to those who see the companies or their tickets. */
async function assertMaySeeClientSites(actor) {
  if (!(await userHasAnyPermission(actor, ["clients.view", "tickets.view", "sales.view"]))) {
    throw new TourError(
      403,
      "You do not have permission to perform this action.",
      "PERMISSION_DENIED",
    );
  }
}

/** A company's sites, to place an appointment or a free stop at one of them. */
export async function listClientSites({ clientId, actor }) {
  await assertMaySeeClientSites(actor);
  const { rows } = await pool.query(`SELECT id, name, sites FROM v_b_clients WHERE id = $1`, [
    clientId,
  ]);
  if (!rows[0]) throw new TourError(404, "Company not found.", "CLIENT_NOT_FOUND");
  const sites = normalizeClientSites(rows[0].sites)
    .map((site) => ({
      id: site.id,
      name: site.name,
      address: buildSiteAddress(site),
      latitude: site.latitude,
      longitude: site.longitude,
      isPrimary: site.isPrimary,
    }))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return { clientId: Number(rows[0].id), clientName: rows[0].name || "", sites };
}

/**
 * Locates a company site from its address; saves the coordinates on the site when the
 * user may manage the company's sites, so the next rounds find it on the map.
 */
export async function locateClientSite({ clientId, siteId, actor, language }) {
  await assertMaySeeClientSites(actor);
  const { rows } = await pool.query(`SELECT id, sites FROM v_b_clients WHERE id = $1`, [clientId]);
  if (!rows[0]) throw new TourError(404, "Company not found.", "CLIENT_NOT_FOUND");
  const site = normalizeClientSites(rows[0].sites).find((entry) => entry.id === siteId);
  if (!site) throw new TourError(404, "Site not found.", "SITE_NOT_FOUND");
  const query = buildSiteGeocodeQuery(site);
  if (!query) throw new TourError(400, "This site has no address.", "SITE_WITHOUT_ADDRESS");
  const [hit] = await geocodeAddress(query, { language });
  if (!hit) throw new TourError(404, "No location found for this address.", "ADDRESS_NOT_FOUND");
  let saved = false;
  if (await userHasAnyPermission(actor, ["clients_detail.sites", "clients_detail.edit"])) {
    saved = await saveSiteCoordinates(clientId, siteId, hit);
  }
  return {
    latitude: hit.latitude,
    longitude: hit.longitude,
    label: hit.label,
    address: buildSiteAddress(site),
    saved,
  };
}

async function saveSiteCoordinates(clientId, siteId, { latitude, longitude }) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const { rows } = await db.query(`SELECT sites FROM v_b_clients WHERE id = $1 FOR UPDATE`, [
      clientId,
    ]);
    let raw = rows[0]?.sites;
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        raw = null;
      }
    }
    if (!Array.isArray(raw)) {
      await db.query("ROLLBACK");
      return false;
    }
    let changed = false;
    const next = raw.map((entry) => {
      if (!entry || typeof entry !== "object" || String(entry.id || "").trim() !== siteId) {
        return entry;
      }
      changed = true;
      return { ...entry, latitude, longitude };
    });
    if (!changed) {
      await db.query("ROLLBACK");
      return false;
    }
    await db.query(`UPDATE v_b_clients SET sites = $1::jsonb, updated_at = NOW() WHERE id = $2`, [
      JSON.stringify(next),
      clientId,
    ]);
    await db.query("COMMIT");
    return true;
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    console.error("[planning-tours] Site coordinates not saved:", err.message);
    return false;
  } finally {
    db.release();
  }
}

/** For tests and after migrations. */
export function resetPlanningToursCaches() {
  capabilitiesCache = null;
  tourEventTypeCache = { value: null, expires: 0 };
}
