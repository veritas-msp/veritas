import { Icon } from "@iconify/react";
import moment from "moment";
import styles from "./PlanningTourView.module.css";
import { formatTourKm } from "./planningTourI18n";
import { availabilityForDate, minutesToClock } from "./tourSchedule";

const SCOPES = ["technician", "unassigned", "all"];

function AvailabilityChip({ slots, date, copy }) {
  const availability = availabilityForDate(slots, date);
  if (!availability.hasSlots) return null;
  if (availability.windows.length) {
    const windows = availability.windows
      .map((w) => `${minutesToClock(w.start)}–${minutesToClock(w.end)}`)
      .join(", ");
    return (
      <span className={`${styles.chip} ${styles.chipSuccess}`}>
        <Icon icon="mdi:account-clock-outline" aria-hidden />
        {copy.format(copy.backlog.availableToday, { windows })}
      </span>
    );
  }
  if (!availability.otherDays.length) return null;
  const days = availability.otherDays
    .slice(0, 3)
    .map((day) => moment(day, "YYYY-MM-DD").format("DD/MM"))
    .join(", ");
  return (
    <span className={`${styles.chip} ${styles.chipWarn}`}>
      <Icon icon="mdi:account-clock-outline" aria-hidden />
      {copy.format(copy.backlog.availableOn, { days })}
    </span>
  );
}

function CandidateCard({
  candidate,
  date,
  copy,
  locale,
  inTour,
  canEdit,
  highlighted,
  onAdd,
  onHighlight,
  distance,
  showAssignee,
  technicianId,
}) {
  const priority = String(candidate.priority || "").toLowerCase();
  const number = candidate.ticketNumber ? `#${candidate.ticketNumber}` : "";
  const place = [candidate.clientName, candidate.site?.name || candidate.address]
    .filter(Boolean)
    .join(" · ");
  const located = candidate.latitude != null && candidate.longitude != null;
  const visits = (candidate.plannedVisits || []).filter(
    (visit) => !(visit.date === date && String(visit.technicianId) === String(technicianId)),
  );
  return (
    <div
      className={`${styles.card} ${highlighted ? styles.cardHighlighted : ""} ${inTour ? styles.cardInTour : ""}`}
    >
      <div className={styles.cardTop}>
        <span
          className={`${styles.priorityDot} ${styles[`priority_${priority}`] || ""}`}
          title={copy.timeline.priority[priority] || priority}
        />
        <span className={styles.cardTitle}>
          <button
            type="button"
            className={styles.cardTitleBtn}
            onClick={() => onHighlight(highlighted ? null : candidate.ticketId)}
          >
            {number ? <span className={styles.cardNumber}>{number}</span> : null}
            {candidate.title}
          </button>
        </span>
      </div>
      {place ? <span className={styles.cardSub}>{place}</span> : null}
      <span className={styles.chips}>
        <AvailabilityChip slots={candidate.contactSlots} date={date} copy={copy} />
        {visits.slice(0, 2).map((visit) => (
          <span
            key={`${visit.date}-${visit.technicianId}`}
            className={`${styles.chip} ${styles.chipInfo}`}
          >
            <Icon icon="mdi:calendar-check-outline" aria-hidden />
            {visit.technicianName
              ? copy.format(copy.backlog.plannedOnWith, {
                  date: moment(visit.date, "YYYY-MM-DD").format("DD/MM"),
                  who: visit.technicianName,
                })
              : copy.format(copy.backlog.plannedOn, {
                  date: moment(visit.date, "YYYY-MM-DD").format("DD/MM"),
                })}
          </span>
        ))}
        {showAssignee ? (
          <span className={styles.chip}>
            <Icon icon="mdi:account-outline" aria-hidden />
            {candidate.assigneeName
              ? copy.format(copy.backlog.assignedTo, { name: candidate.assigneeName })
              : copy.backlog.unassigned}
          </span>
        ) : null}
        {distance != null ? (
          <span className={styles.chip}>
            <Icon icon="mdi:map-marker-distance" aria-hidden />
            {copy.format(distance.fromTour ? copy.backlog.fromTour : copy.backlog.fromDeparture, {
              km: formatTourKm(distance.km, locale),
            })}
          </span>
        ) : null}
        {!located ? (
          <span className={styles.chip}>
            <Icon icon="mdi:map-marker-off-outline" aria-hidden />
            {copy.backlog.noPosition}
          </span>
        ) : null}
      </span>
      {canEdit ? (
        <div className={styles.cardActions}>
          <span />
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSmall} ${inTour ? "" : styles.btnPrimary}`}
            disabled={inTour}
            onClick={() => onAdd(candidate)}
          >
            <Icon icon={inTour ? "mdi:check" : "mdi:plus"} aria-hidden />
            {inTour ? copy.backlog.added : copy.backlog.add}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * What can go into the round: open tickets (the technician's, unassigned ones or all), and
 * the appointments already in the technician's planning that day.
 */
export default function TourBacklog({
  copy,
  locale,
  date,
  technicianId,
  canEdit,
  scope,
  onScopeChange,
  search,
  onSearchChange,
  candidates,
  loading,
  inTourTicketIds,
  highlightedKey,
  onHighlight,
  onAdd,
  distanceFor,
  dayEvents,
  onAddEvent,
}) {
  return (
    <>
      <div className={styles.scopes} role="group" aria-label={copy.backlog.scopesAria}>
        {SCOPES.map((value) => (
          <button
            key={value}
            type="button"
            className={`${styles.scopeBtn} ${scope === value ? styles.scopeBtnActive : ""}`}
            aria-pressed={scope === value}
            onClick={() => onScopeChange(value)}
          >
            {copy.backlog.scopes[value]}
          </button>
        ))}
      </div>
      <input
        type="search"
        className={styles.searchInput}
        value={search}
        placeholder={copy.backlog.search}
        aria-label={copy.backlog.search}
        onChange={(event) => onSearchChange(event.target.value)}
      />
      {loading && !candidates.length ? (
        <p className={styles.empty}>{copy.loading}</p>
      ) : candidates.length === 0 ? (
        <p className={styles.empty}>{copy.backlog.empty}</p>
      ) : (
        candidates.map((candidate) => (
          <CandidateCard
            key={candidate.ticketId}
            candidate={candidate}
            date={date}
            copy={copy}
            locale={locale}
            inTour={inTourTicketIds.has(String(candidate.ticketId))}
            canEdit={canEdit}
            highlighted={highlightedKey === candidate.ticketId}
            onAdd={onAdd}
            onHighlight={onHighlight}
            distance={distanceFor(candidate)}
            showAssignee={scope !== "technician"}
            technicianId={technicianId}
          />
        ))
      )}

      <h3 className={styles.sectionTitle}>{copy.backlog.dayEvents}</h3>
      {dayEvents.length === 0 ? (
        <p className={styles.notice}>{copy.backlog.dayEventsEmpty}</p>
      ) : (
        dayEvents.map((event) => (
          <div key={event.id} className={`${styles.card} ${event.inTour ? styles.cardInTour : ""}`}>
            <div className={styles.cardTop}>
              <Icon icon="mdi:calendar-clock-outline" aria-hidden />
              <span className={styles.cardTitle}>
                <span className={styles.cardNumber}>
                  {event.allDay ? copy.backlog.allDay : `${event.startClock}–${event.endClock}`}
                </span>
                {event.redacted ? copy.backlog.privateEvent : event.title}
              </span>
            </div>
            {event.clientName ? <span className={styles.cardSub}>{event.clientName}</span> : null}
            {canEdit && !event.allDay && !event.redacted ? (
              <div className={styles.cardActions}>
                <span />
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSmall}`}
                  disabled={event.inTour}
                  onClick={() => onAddEvent(event)}
                >
                  <Icon icon={event.inTour ? "mdi:check" : "mdi:playlist-plus"} aria-hidden />
                  {event.inTour ? copy.backlog.added : copy.backlog.addEvent}
                </button>
              </div>
            ) : null}
          </div>
        ))
      )}
    </>
  );
}
