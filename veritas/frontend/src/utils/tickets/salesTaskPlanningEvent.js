import { formatPlanningDateTime } from "../planning/planningDateTime";
import { parseEventDescriptionMeta } from "./ticketReminderEvent";
import { createEvent, updateEvent, deleteEvent, fetchEvents } from "../../api/planning/events";

const DEFAULT_DURATION_MS = 60 * 60 * 1000;
const EVENT_META_MARKER = "<!--VERITAS_EVENT_META:";
/** Plain-text sentinel — survives HTML-comment stripping. */
const TICKET_LINK_SENTINEL = "VERITAS_TICKET:";

function encodeMeta(obj) {
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
  } catch {
    return null;
  }
}

function serializeSalesTaskEventDescription(
  note,
  { ticketId, ticketNumber, pmTaskId, kind, assignedUserIds } = {},
) {
  const cleanNote = String(note || "").trim();
  const assigneeIds = Array.isArray(assignedUserIds)
    ? assignedUserIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [];
  const meta = {
    salesPmTask: true,
    pmTaskId: pmTaskId ? String(pmTaskId) : null,
    ticketId: ticketId ? String(ticketId) : null,
    ticketNumber: ticketNumber != null && ticketNumber !== "" ? String(ticketNumber) : null,
    kind: kind ? String(kind) : null,
    ...(assigneeIds.length > 0 ? { assignedUserIds: assigneeIds } : {}),
  };
  // Keep human note only in visible text; ticket link lives in HTML meta (and optional hidden sentinel after).
  const encoded = encodeMeta(meta);
  const parts = [];
  if (cleanNote) parts.push(cleanNote);
  if (encoded) parts.push(`${EVENT_META_MARKER}${encoded}-->`);
  // Hidden fallback sentinel after meta — parsers read it from raw description, UI never shows it
  if (ticketId) {
    parts.push(
      `${TICKET_LINK_SENTINEL}${String(ticketId)}|${meta.ticketNumber || ""}|${meta.kind || ""}|${meta.pmTaskId || ""}`,
    );
  }
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/** Strip machine markers from a description before showing it to users. */
export function sanitizePlanningDescriptionForDisplay(value) {
  return String(value || "")
    .replace(/VERITAS_TICKET:[^\n]*/gi, "")
    .replace(/<!--VERITAS_EVENT_META:[\s\S]*?-->/g, "")
    .trim();
}

/** Resolve ticket link from mapped event fields and/or raw description. */
export function resolveSalesTaskTicketLink(event) {
  if (!event) return null;
  const fromFields =
    event.ticketId || event.isSalesPmTask
      ? {
          ticketId: event.ticketId ? String(event.ticketId) : null,
          ticketNumber:
            event.ticketNumber != null && event.ticketNumber !== ""
              ? String(event.ticketNumber)
              : null,
          isSalesPmTask: Boolean(event.isSalesPmTask || event.salesKind),
          kind: event.salesKind || null,
          pmTaskId: event.pmTaskId || null,
        }
      : null;
  if (fromFields?.ticketId) return fromFields;

  const raw = String(event._rawData?.description || event.description || "");
  const meta = parseEventDescriptionMeta(raw).meta;
  if (meta?.ticketId || meta?.salesPmTask) {
    return {
      ticketId: meta.ticketId ? String(meta.ticketId) : null,
      ticketNumber:
        meta.ticketNumber != null && meta.ticketNumber !== "" ? String(meta.ticketNumber) : null,
      isSalesPmTask: Boolean(meta.salesPmTask),
      kind: meta.kind || null,
      pmTaskId: meta.pmTaskId || null,
    };
  }

  const match = raw.match(
    /VERITAS_TICKET:([0-9a-fA-F-]{36})(?:\|([^|\s\n]*))?(?:\|([^|\s\n]*))?(?:\|([^|\s\n]*))?/,
  );
  if (match) {
    return {
      ticketId: match[1],
      ticketNumber: match[2] || null,
      kind: match[3] || null,
      pmTaskId: match[4] || null,
      isSalesPmTask: true,
    };
  }
  return fromFields;
}

function resolveSalesTaskEventWindow(task) {
  if (!task?.startAt) return null;
  const startDate = new Date(task.startAt);
  if (Number.isNaN(startDate.getTime())) return null;
  let endDate = task.endAt ? new Date(task.endAt) : null;
  if (!endDate || Number.isNaN(endDate.getTime()) || endDate.getTime() <= startDate.getTime()) {
    endDate = new Date(startDate.getTime() + DEFAULT_DURATION_MS);
  }
  return { startDate, endDate };
}

/** Build create/update payload for a PM task planning event (no ticket_id — avoids 1-reminder unique index). */
function buildSalesTaskEventPayload({ task, ticket, kind }) {
  const label = String(task?.label || "").trim();
  const window = resolveSalesTaskEventWindow(task);
  if (!label || !window) return null;
  const ticketId = ticket?.id || ticket?.ticketId || null;
  const ticketEquipmentId =
    ticket?.equipment_info?.equipmentId ||
    ticket?.equipment_info?.equipment_id ||
    ticket?.equipmentInfo?.equipmentId ||
    ticket?.equipmentInfo?.equipment_id ||
    null;
  const equipmentId = task?.equipmentId || task?.equipment_id || ticketEquipmentId || null;
  const assigneesRaw = Array.isArray(task?.assignees) ? task.assignees : [];
  const assigneeIds = assigneesRaw
    .map((entry) => String(entry?.id || entry?.userId || entry?.user_id || "").trim())
    .filter(Boolean);
  if (assigneeIds.length === 0 && (task?.assigneeId || task?.assignee_id)) {
    assigneeIds.push(String(task.assigneeId || task.assignee_id));
  }
  const primaryAssigneeId = assigneeIds[0] || null;
  return {
    title: label,
    type:
      String(task?.eventType || task?.event_type || task?.type || "intervention").trim() ||
      "intervention",
    start: formatPlanningDateTime(window.startDate),
    end: formatPlanningDateTime(window.endDate),
    description: serializeSalesTaskEventDescription("", {
      ticketId,
      ticketNumber: ticket?.ticket_number ?? ticket?.ticketNumber ?? null,
      pmTaskId: task?.id || null,
      kind: kind || null,
      assignedUserIds: assigneeIds,
    }),
    clientId: ticket?.client_id || ticket?.clientId || null,
    assignedUserId: primaryAssigneeId,
    equipmentId: equipmentId ? String(equipmentId) : null,
  };
}

function eventMatchesSalesTask(event, { pmTaskId, ticketId, title }) {
  const link = resolveSalesTaskTicketLink({
    description: event?.description,
    _rawData: event,
  });
  const meta = parseEventDescriptionMeta(event?.description).meta || {};
  if (!link?.isSalesPmTask && !meta.salesPmTask) return false;
  const resolvedPmTaskId = link?.pmTaskId || meta.pmTaskId || null;
  if (pmTaskId && String(resolvedPmTaskId || "") === String(pmTaskId)) return true;
  const sameTicket = ticketId && String(link?.ticketId || meta.ticketId || "") === String(ticketId);
  const sameTitle = title && String(event.title || "").trim() === String(title).trim();
  if (sameTicket && sameTitle && !resolvedPmTaskId) return true;
  return false;
}

async function findSalesTaskPlanningEvents({ ticket, pmTaskId, title }) {
  const clientId = ticket?.client_id || ticket?.clientId || null;
  const ticketId = ticket?.id || ticket?.ticketId || null;
  const list = await fetchEvents(clientId ? { clientId } : {}).catch(() => []);
  const rows = Array.isArray(list) ? list : [];
  return rows.filter((event) => eventMatchesSalesTask(event, { pmTaskId, ticketId, title }));
}

/**
 * Ensure exactly one planning event for a sales PM task.
 * Updates the kept event, deletes duplicate orphans.
 */
export async function reconcileSalesTaskPlanningEvent({ task, ticket, kind }) {
  const payload = buildSalesTaskEventPayload({ task, ticket, kind });
  if (!payload) return null;

  const matches = await findSalesTaskPlanningEvents({
    ticket,
    pmTaskId: task?.id,
    title: task?.label,
  });
  let primary = null;
  if (task?.planningEventId) {
    primary = matches.find((event) => String(event.id) === String(task.planningEventId)) || null;
  }
  if (!primary && matches.length > 0) {
    primary = matches[0];
  }

  const orphans = matches.filter((event) => !primary || String(event.id) !== String(primary.id));
  await Promise.all(orphans.map((event) => deleteEvent(event.id).catch(() => null)));

  if (primary?.id) {
    await updateEvent(primary.id, payload);
    return String(primary.id);
  }

  const created = await createEvent(payload);
  const eventId = created?.id != null ? String(created.id) : null;
  return eventId;
}

/** Delete the linked event and any duplicate orphans for this task. */
export async function deleteSalesTaskPlanningEvents({ task, ticket }) {
  const matches = await findSalesTaskPlanningEvents({
    ticket,
    pmTaskId: task?.id,
    title: task?.label,
  }).catch(() => []);
  const ids = new Set(matches.map((event) => String(event.id)));
  if (task?.planningEventId) ids.add(String(task.planningEventId));
  await Promise.all([...ids].map((id) => deleteEvent(id).catch(() => null)));
}

/**
 * When a planning event linked to a sales PM task is edited, push equipment (and key fields)
 * back onto the ticket todo so both sides stay aligned.
 */
export async function syncSalesPmTaskFromPlanningEvent({
  ticketId,
  pmTaskId,
  equipmentId = null,
  equipmentLabel = null,
  title = null,
  assignedUserId = null,
  assignedUserIds = null,
  start = null,
  end = null,
}) {
  if (!ticketId || !pmTaskId) return false;
  const { fetchTicket, updateTicket } = await import("../../api/tickets/tickets");
  const { parsePlanningDateTime } = await import("../planning/planningDateTime");
  const ticket = await fetchTicket(ticketId);
  if (!ticket) return false;
  const formData = ticket.sales_form_data || ticket.salesFormData || {};
  const tasks = Array.isArray(formData.pmTasks) ? formData.pmTasks : [];
  if (tasks.length === 0) return false;

  let changed = false;
  const nextTasks = tasks.map((task) => {
    if (String(task?.id || "") !== String(pmTaskId)) return task;
    const next = { ...task };
    if (equipmentId !== undefined) {
      next.equipmentId = equipmentId ? String(equipmentId) : null;
      next.equipmentLabel = equipmentId ? equipmentLabel || next.equipmentLabel || null : null;
    }
    if (title != null && String(title).trim()) {
      next.label = String(title).trim();
    }
    if (assignedUserIds !== undefined || assignedUserId !== undefined) {
      const ids = Array.isArray(assignedUserIds)
        ? assignedUserIds.map((id) => String(id || "").trim()).filter(Boolean)
        : assignedUserId
          ? [String(assignedUserId)]
          : [];
      next.assignees = ids.map((id) => ({ id, label: null }));
      next.assigneeId = ids[0] || null;
      if (!ids[0]) next.assigneeLabel = null;
    }
    if (start) {
      const parsed = parsePlanningDateTime(start);
      next.startAt = parsed ? parsed.toISOString() : start;
    }
    if (end) {
      const parsed = parsePlanningDateTime(end);
      next.endAt = parsed ? parsed.toISOString() : end;
    }
    changed = true;
    return next;
  });
  if (!changed) return false;

  await updateTicket(ticketId, {
    salesFormData: {
      ...formData,
      pmTasks: nextTasks,
    },
  });
  return true;
}
