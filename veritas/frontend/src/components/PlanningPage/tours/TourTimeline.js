import { useState } from "react";
import { Icon } from "@iconify/react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import moment from "moment";
import styles from "./PlanningTourView.module.css";
import { formatTourDuration, formatTourKm } from "./planningTourI18n";
import {
  buildDestinationUrl,
  clockToMinutes,
  hasCoordinates,
  minutesToClock,
} from "./tourSchedule";
import { buildAgentPath } from "../../../navigation/agentRoutes";

const DURATION_CHOICES = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

function durationOptions(current) {
  const values = new Set(DURATION_CHOICES);
  if (Number.isFinite(current) && current >= 0) values.add(current);
  return [...values].sort((a, b) => a - b);
}

function windowsLabel(windows) {
  return windows.map((w) => `${minutesToClock(w.start)}–${minutesToClock(w.end)}`).join(", ");
}

/** First moment in the requester's availability where the stop fits, from its arrival. */
function availabilityStart(windows, arrival, duration) {
  for (const window of windows) {
    const start = Math.max(window.start, arrival);
    if (start + duration <= window.end) return Math.ceil(start / 5) * 5;
  }
  return windows[0]?.start ?? null;
}

export function stopTitle(stop, copy) {
  if (stop.kind === "break") return stop.label || copy.timeline.breakLabel;
  // Someone's private planning: only the time shows, as on the planning.
  if (stop.privacyRedacted) return copy.backlog.privateEvent;
  if (stop.kind === "ticket") {
    const number = stop.ticket?.number ? `#${stop.ticket.number}` : "";
    return [number, stop.ticket?.title || stop.label].filter(Boolean).join(" · ") || number;
  }
  if (stop.kind === "event") return stop.event?.title || stop.label || copy.timeline.eventStop;
  return stop.label || stop.address || copy.timeline.newCustom;
}

export function stopPlace(stop) {
  return [stop.clientName, stop.siteName, stop.address].filter(Boolean).join(" · ");
}

function WarningChips({ warnings, row, stop, copy, canEdit, onUpdateStop }) {
  if (!warnings?.length) return null;
  return (
    <span className={styles.chips}>
      {warnings.map((warning, index) => {
        const key = `${warning.code}-${index}`;
        switch (warning.code) {
          case "late":
            return (
              <span key={key} className={`${styles.chip} ${styles.chipDanger}`}>
                <Icon icon="mdi:clock-alert-outline" aria-hidden />
                {copy.format(copy.warnings.late, { duration: formatTourDuration(warning.minutes) })}
              </span>
            );
          case "noLocation":
            return (
              <span key={key} className={`${styles.chip} ${styles.chipWarn}`}>
                <Icon icon="mdi:map-marker-question-outline" aria-hidden />
                {copy.warnings.noLocation}
              </span>
            );
          case "unavailableDay": {
            const days = (warning.otherDays || [])
              .slice(0, 3)
              .map((day) => moment(day, "YYYY-MM-DD").format("DD/MM"))
              .join(", ");
            return (
              <span key={key} className={`${styles.chip} ${styles.chipWarn}`}>
                <Icon icon="mdi:account-clock-outline" aria-hidden />
                {days
                  ? copy.format(copy.warnings.unavailableDayWithDays, { days })
                  : copy.warnings.unavailableDay}
              </span>
            );
          }
          case "outsideAvailability": {
            const fixed = availabilityStart(
              warning.windows,
              row?.arrival ?? 0,
              Math.max(0, (row?.end ?? 0) - (row?.start ?? 0)),
            );
            return (
              <span key={key} className={`${styles.chip} ${styles.chipWarn}`}>
                <Icon icon="mdi:account-clock-outline" aria-hidden />
                {copy.format(copy.warnings.outsideAvailability, {
                  windows: windowsLabel(warning.windows),
                })}
                {canEdit && fixed != null ? (
                  <button
                    type="button"
                    className={`${styles.chip} ${styles.chipInfo} ${styles.chipBtn}`}
                    onClick={() => onUpdateStop(stop.key, { fixedTime: minutesToClock(fixed) })}
                  >
                    {copy.warnings.alignToAvailability}
                  </button>
                ) : null}
              </span>
            );
          }
          case "conflict":
            return (
              <span key={key} className={`${styles.chip} ${styles.chipDanger}`}>
                <Icon icon="mdi:calendar-alert" aria-hidden />
                {warning.title
                  ? copy.format(copy.warnings.conflict, {
                      title: warning.title,
                      time: minutesToClock(warning.start),
                    })
                  : copy.format(copy.warnings.conflictUntitled, {
                      time: minutesToClock(warning.start),
                    })}
              </span>
            );
          case "afterDayEnd":
            return (
              <span key={key} className={`${styles.chip} ${styles.chipWarn}`}>
                <Icon icon="mdi:weather-night" aria-hidden />
                {copy.warnings.afterDayEnd}
              </span>
            );
          case "ticketClosed":
            return (
              <span key={key} className={`${styles.chip} ${styles.chipWarn}`}>
                <Icon icon="mdi:check-circle-outline" aria-hidden />
                {copy.warnings.ticketClosed}
              </span>
            );
          default:
            return null;
        }
      })}
    </span>
  );
}

function Leg({ row, copy, locale }) {
  if (!row) return null;
  const parts = [];
  if (row.leg) {
    parts.push(
      row.leg.km === 0 && row.leg.minutes === 0 ? (
        <span key="leg">{copy.timeline.sameSite}</span>
      ) : (
        <span key="leg">
          <Icon icon="mdi:car-outline" aria-hidden />{" "}
          {copy.format(copy.timeline.leg, {
            km: formatTourKm(row.leg.km, locale),
            duration: formatTourDuration(row.leg.minutes),
          })}
        </span>
      ),
    );
  } else if (row.legUnknown) {
    parts.push(
      <span key="unknown" className={styles.legUnknown}>
        <Icon icon="mdi:car-off" aria-hidden /> {copy.timeline.legUnknown}
      </span>,
    );
  }
  if (row.wait > 0) {
    parts.push(
      <span key="wait" className={styles.legWait}>
        <Icon icon="mdi:timer-sand" aria-hidden />{" "}
        {copy.format(copy.timeline.wait, { duration: formatTourDuration(row.wait) })}
      </span>,
    );
  }
  if (!parts.length) return <div className={styles.leg} aria-hidden />;
  return <div className={styles.leg}>{parts}</div>;
}

function StopEditor({
  stop,
  copy,
  clients,
  sites,
  onUpdateStop,
  onPickClient,
  onPickSite,
  onLocateStop,
  locating,
}) {
  const duration = Number(stop.durationMinutes) || 0;
  return (
    <div className={styles.stopEditor}>
      {stop.kind === "custom" ? (
        <>
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.timeline.customLabel}</span>
              <input
                className={styles.input}
                value={stop.label || ""}
                maxLength={255}
                placeholder={copy.timeline.customLabelPlaceholder}
                onChange={(event) => onUpdateStop(stop.key, { label: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.timeline.client}</span>
              <select
                className={styles.select}
                value={stop.clientId ? String(stop.clientId) : ""}
                onChange={(event) => onPickClient(stop.key, event.target.value || null)}
              >
                <option value="">{copy.timeline.clientNone}</option>
                {clients.map((client) => (
                  <option key={client.id} value={String(client.id)}>
                    {client.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {stop.clientId && sites?.length ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.timeline.site}</span>
              <select
                className={styles.select}
                value={stop.siteId || ""}
                onChange={(event) => onPickSite(stop.key, event.target.value || null)}
              >
                <option value="">{copy.timeline.siteTyped}</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {[site.name, site.address].filter(Boolean).join(" — ")}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className={styles.fieldRow}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.timeline.customAddress}</span>
              <input
                className={styles.input}
                value={stop.address || ""}
                maxLength={500}
                placeholder={copy.timeline.customAddressPlaceholder}
                onChange={(event) =>
                  onUpdateStop(stop.key, {
                    address: event.target.value,
                    siteId: null,
                    siteName: null,
                    latitude: null,
                    longitude: null,
                  })
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onLocateStop(stop.key);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSmall}`}
              disabled={locating || !String(stop.address || "").trim()}
              onClick={() => onLocateStop(stop.key)}
            >
              <Icon icon={locating ? "mdi:loading" : "mdi:crosshairs-gps"} aria-hidden />
              {locating ? copy.timeline.locating : copy.timeline.locate}
            </button>
          </div>
        </>
      ) : null}
      <div className={styles.fieldRow}>
        <label className={`${styles.field} ${styles.fieldNarrow}`}>
          <span className={styles.fieldLabel}>{copy.timeline.duration}</span>
          <select
            className={styles.select}
            value={String(duration)}
            onChange={(event) =>
              onUpdateStop(stop.key, { durationMinutes: Number(event.target.value) })
            }
          >
            {durationOptions(duration).map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {formatTourDuration(minutes)}
              </option>
            ))}
          </select>
        </label>
        <label
          className={`${styles.field} ${styles.fieldNarrow}`}
          title={copy.timeline.fixedTimeHint}
        >
          <span className={styles.fieldLabel}>{copy.timeline.fixedTime}</span>
          <input
            type="time"
            step={300}
            className={`${styles.input} ${styles.inputTime}`}
            value={stop.fixedTime || ""}
            onChange={(event) => onUpdateStop(stop.key, { fixedTime: event.target.value || null })}
          />
        </label>
        {stop.fixedTime ? (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => onUpdateStop(stop.key, { fixedTime: null })}
            aria-label={copy.timeline.clearFixedTime}
            title={copy.timeline.clearFixedTime}
          >
            <Icon icon="mdi:pin-off-outline" aria-hidden />
          </button>
        ) : null}
      </div>
      {stop.kind !== "break" ? (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{copy.timeline.notes}</span>
          <textarea
            className={styles.textarea}
            rows={2}
            maxLength={2000}
            value={stop.notes || ""}
            placeholder={copy.timeline.notesPlaceholder}
            onChange={(event) => onUpdateStop(stop.key, { notes: event.target.value })}
          />
        </label>
      ) : null}
    </div>
  );
}

function StopCard({
  stop,
  number,
  row,
  copy,
  locale,
  canEdit,
  canSetStatus,
  canOpenTicket,
  canOpenRestrictedTicket,
  selected,
  onSelect,
  onUpdateStop,
  onRemoveStop,
  onStatus,
  statusBusy,
  onOpenTicket,
  editorProps,
}) {
  const sortable = useSortable({ id: stop.key, disabled: !canEdit });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
  };
  const isBreak = stop.kind === "break";
  const title = stopTitle(stop, copy);
  const place = stopPlace(stop);
  const destination =
    !isBreak && (hasCoordinates(stop) || stop.address) ? buildDestinationUrl(stop) : null;
  // A ticket shown in short (its list is not the viewer's) opens only from a published round.
  const ticketHref =
    stop.kind === "ticket" &&
    stop.ticketId &&
    (stop.ticket?.restricted ? canOpenRestrictedTicket : canOpenTicket)
      ? buildAgentPath(stop.ticket?.isSales ? "TicketSalesDetail" : "TicketDetail", {
          ticketId: stop.ticketId,
          ticketNumber: stop.ticket?.number,
        })
      : null;
  const time = row
    ? `${minutesToClock(row.start)} – ${minutesToClock(row.end)}`
    : copy.timeline.unknownTime;
  const statusClass =
    stop.status === "done" ? styles.stopDone : stop.status === "skipped" ? styles.stopSkipped : "";
  const indexClass = isBreak
    ? styles.stopIndexBreak
    : stop.status === "done"
      ? styles.stopIndexDone
      : stop.status === "skipped"
        ? styles.stopIndexSkipped
        : "";
  const priority = String(stop.ticket?.priority || "").toLowerCase();
  return (
    <li
      ref={sortable.setNodeRef}
      style={style}
      className={`${styles.stopItem} ${sortable.isDragging ? styles.stopDragging : ""}`}
    >
      <Leg row={row} copy={copy} locale={locale} />
      <div
        className={`${styles.stop} ${isBreak ? styles.stopBreak : ""} ${selected ? styles.stopSelected : ""} ${statusClass}`}
      >
        <span className={styles.stopRail}>
          {canEdit ? (
            <button
              type="button"
              className={styles.dragHandle}
              aria-label={`${copy.timeline.drag} — ${title}`}
              title={copy.timeline.drag}
              {...sortable.attributes}
              {...sortable.listeners}
            >
              <Icon icon="mdi:drag-vertical" aria-hidden />
            </button>
          ) : null}
          <span className={`${styles.stopIndex} ${indexClass}`} aria-hidden>
            {isBreak ? <Icon icon="mdi:coffee-outline" /> : number}
          </span>
        </span>
        <div className={styles.stopMain}>
          <button
            type="button"
            className={styles.stopSummaryBtn}
            onClick={() => onSelect(selected ? null : stop.key)}
            aria-expanded={canEdit ? selected : undefined}
          >
            <span className={styles.stopHead}>
              <span className={styles.stopTime}>
                {stop.fixedTime ? (
                  <Icon icon="mdi:pin" aria-label={copy.timeline.fixedTime} />
                ) : null}{" "}
                {time}
              </span>
              <span className={styles.chip}>
                {formatTourDuration(row ? row.end - row.start : 0)}
              </span>
              {stop.status === "done" ? (
                <span className={`${styles.chip} ${styles.chipSuccess}`}>{copy.timeline.done}</span>
              ) : null}
              {stop.status === "skipped" ? (
                <span className={styles.chip}>{copy.timeline.skipped}</span>
              ) : null}
            </span>
            <span className={styles.stopTitle}>{title}</span>
            {place ? <span className={styles.cardSub}>{place}</span> : null}
          </button>
          {stop.kind === "ticket" ? (
            <span className={styles.chips}>
              {priority ? (
                <span className={styles.chip}>
                  <span
                    className={`${styles.priorityDot} ${styles[`priority_${priority}`] || ""}`}
                  />
                  {copy.timeline.priority[priority] || priority}
                </span>
              ) : null}
              {stop.ticket?.requesterName ? (
                <span className={styles.chip} title={copy.timeline.requester}>
                  <Icon icon="mdi:account-outline" aria-hidden />
                  {stop.ticket.requesterName}
                </span>
              ) : null}
              {stop.ticket?.requesterPhone ? (
                <a
                  className={`${styles.chip} ${styles.chipInfo}`}
                  href={`tel:${stop.ticket.requesterPhone}`}
                >
                  <Icon icon="mdi:phone-outline" aria-hidden />
                  {stop.ticket.requesterPhone}
                </a>
              ) : null}
            </span>
          ) : null}
          {stop.notes && !(canEdit && selected) ? (
            <span className={`${styles.cardSub} ${styles.stopNotes}`}>
              <Icon icon="mdi:note-text-outline" aria-hidden />
              <span>{stop.notes}</span>
            </span>
          ) : null}
          <WarningChips
            warnings={row?.warnings}
            row={row}
            stop={stop}
            copy={copy}
            canEdit={canEdit}
            onUpdateStop={onUpdateStop}
          />
          <span className={styles.stopActions}>
            {ticketHref ? (
              <a
                className={styles.iconBtn}
                href={ticketHref}
                onClick={(event) => {
                  if (!onOpenTicket || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  event.preventDefault();
                  onOpenTicket(stop);
                }}
                onAuxClick={(event) => {
                  if (!onOpenTicket || event.button !== 1) return;
                  event.preventDefault();
                  onOpenTicket(stop, { background: true });
                }}
              >
                <Icon icon="mdi:ticket-outline" aria-hidden />
                {copy.timeline.openTicket}
              </a>
            ) : null}
            {destination ? (
              <a
                className={styles.iconBtn}
                href={destination}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon icon="mdi:navigation-variant-outline" aria-hidden />
                {copy.timeline.goThere}
              </a>
            ) : null}
            {canSetStatus && stop.id && !isBreak ? (
              stop.status === "planned" ? (
                <>
                  <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.iconBtnSuccess}`}
                    disabled={statusBusy}
                    onClick={() => onStatus(stop.key, "done")}
                  >
                    <Icon icon="mdi:check" aria-hidden />
                    {copy.timeline.markDone}
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    disabled={statusBusy}
                    onClick={() => onStatus(stop.key, "skipped")}
                  >
                    <Icon icon="mdi:close" aria-hidden />
                    {copy.timeline.markSkipped}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={statusBusy}
                  onClick={() => onStatus(stop.key, "planned")}
                >
                  <Icon icon="mdi:undo-variant" aria-hidden />
                  {copy.timeline.markPlanned}
                </button>
              )
            ) : null}
            {canEdit ? (
              <button
                type="button"
                className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                onClick={() => onRemoveStop(stop.key)}
                aria-label={`${copy.timeline.remove} — ${title}`}
                title={copy.timeline.remove}
              >
                <Icon icon="mdi:trash-can-outline" aria-hidden />
              </button>
            ) : null}
          </span>
          {canEdit && selected ? (
            <StopEditor stop={stop} copy={copy} onUpdateStop={onUpdateStop} {...editorProps} />
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** The pencil of a departure / return row: opens or closes its settings. */
function EndpointToggle({ open, label, copy, onToggle }) {
  return (
    <button
      type="button"
      className={`${styles.iconBtn} ${open ? styles.iconBtnOn : ""}`}
      onClick={onToggle}
      aria-expanded={open}
      aria-label={open ? copy.layout.closeEditor : label}
      title={open ? copy.layout.closeEditor : label}
    >
      <Icon icon={open ? "mdi:chevron-up" : "mdi:pencil-outline"} aria-hidden />
    </button>
  );
}

function Departure({ draft, copy, canEdit, onChangeTour, onLocateDeparture, locating, time }) {
  const located = hasCoordinates({
    latitude: draft.startLatitude,
    longitude: draft.startLongitude,
  });
  const hasAddress = Boolean(String(draft.startAddress || "").trim());
  // Open from the start only while the address is missing: the trips depend on it.
  const [open, setOpen] = useState(() => !hasAddress);
  if (!canEdit) {
    return (
      <div className={styles.endpoint}>
        <span className={styles.endpointHead}>
          <Icon icon="mdi:home-variant-outline" aria-hidden />
          {draft.startLabel || copy.departure.title}
          <span className={styles.endpointTime}>{time}</span>
        </span>
        {draft.startAddress ? <span className={styles.cardSub}>{draft.startAddress}</span> : null}
      </div>
    );
  }
  if (!open) {
    return (
      <div className={`${styles.endpoint} ${styles.endpointCompact}`}>
        <span className={styles.endpointHead}>
          <Icon icon="mdi:home-variant-outline" aria-hidden />
          {copy.departure.title}
          <span className={styles.endpointTime}>{time}</span>
          <EndpointToggle
            open={false}
            label={copy.layout.editDeparture}
            copy={copy}
            onToggle={() => setOpen(true)}
          />
        </span>
        {hasAddress ? (
          <span className={styles.cardSub}>
            {[draft.startLabel, draft.startAddress].filter(Boolean).join(" — ")}
          </span>
        ) : (
          <button
            type="button"
            className={`${styles.linkBtn} ${styles.notLocated}`}
            onClick={() => setOpen(true)}
          >
            <Icon icon="mdi:map-marker-alert-outline" aria-hidden />
            {copy.layout.noDepartureAddress}
          </button>
        )}
        {hasAddress && !located ? (
          <span className={`${styles.located} ${styles.notLocated}`}>
            <Icon icon="mdi:map-marker-alert-outline" aria-hidden />
            {copy.departure.notLocated}
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSmall}`}
              disabled={locating}
              onClick={onLocateDeparture}
            >
              <Icon icon={locating ? "mdi:loading" : "mdi:crosshairs-gps"} aria-hidden />
              {locating ? copy.departure.locating : copy.departure.locate}
            </button>
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <div className={styles.endpoint}>
      <span className={styles.endpointHead}>
        <Icon icon="mdi:home-variant-outline" aria-hidden />
        {copy.departure.title}
        <span className={styles.endpointTime}>{time}</span>
        <EndpointToggle
          open
          label={copy.layout.editDeparture}
          copy={copy}
          onToggle={() => setOpen(false)}
        />
      </span>
      <div className={styles.fieldRow}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{copy.departure.label}</span>
          <input
            className={styles.input}
            value={draft.startLabel}
            maxLength={255}
            placeholder={copy.departure.labelPlaceholder}
            onChange={(event) => onChangeTour({ startLabel: event.target.value })}
          />
        </label>
        <label className={`${styles.field} ${styles.fieldNarrow}`}>
          <span className={styles.fieldLabel}>{copy.departure.time}</span>
          <input
            type="time"
            step={300}
            className={`${styles.input} ${styles.inputTime}`}
            value={draft.startTime}
            onChange={(event) => onChangeTour({ startTime: event.target.value || "08:30" })}
          />
        </label>
      </div>
      <div className={styles.fieldRow}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{copy.departure.address}</span>
          <input
            className={styles.input}
            value={draft.startAddress}
            maxLength={500}
            placeholder={copy.departure.addressPlaceholder}
            onChange={(event) =>
              onChangeTour({
                startAddress: event.target.value,
                startLatitude: null,
                startLongitude: null,
              })
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onLocateDeparture();
              }
            }}
          />
        </label>
        <button
          type="button"
          className={`${styles.btn} ${styles.btnSmall}`}
          disabled={locating || !String(draft.startAddress || "").trim()}
          onClick={onLocateDeparture}
        >
          <Icon icon={locating ? "mdi:loading" : "mdi:crosshairs-gps"} aria-hidden />
          {locating ? copy.departure.locating : copy.departure.locate}
        </button>
      </div>
      <span className={`${styles.located} ${located ? "" : styles.notLocated}`}>
        <Icon
          icon={located ? "mdi:map-marker-check-outline" : "mdi:map-marker-alert-outline"}
          aria-hidden
        />
        {located ? copy.departure.located : copy.departure.notLocated}
      </span>
    </div>
  );
}

function ReturnRow({ draft, schedule, copy, canEdit, onChangeTour, locale }) {
  const returning = draft.returnToStart;
  const finishLabel = minutesToClock(schedule.finish);
  const [open, setOpen] = useState(false);
  // No stop yet: no trip back to show.
  const hasStops = draft.stops.length > 0;
  return (
    <>
      {returning && hasStops && schedule.returnLeg ? (
        <Leg
          row={{ leg: schedule.returnLeg, legUnknown: false, wait: 0 }}
          copy={copy}
          locale={locale}
        />
      ) : returning && hasStops && schedule.returnUnknown ? (
        <Leg row={{ leg: null, legUnknown: true, wait: 0 }} copy={copy} locale={locale} />
      ) : (
        <div className={styles.leg} aria-hidden />
      )}
      <div className={`${styles.endpoint} ${open ? "" : styles.endpointCompact}`}>
        <span className={styles.endpointHead}>
          <Icon icon={returning ? "mdi:home-import-outline" : "mdi:flag-checkered"} aria-hidden />
          {returning ? copy.departure.back : copy.departure.end}
          <span className={styles.endpointTime}>{finishLabel}</span>
          {canEdit ? (
            <EndpointToggle
              open={open}
              label={copy.layout.editReturn}
              copy={copy}
              onToggle={() => setOpen((value) => !value)}
            />
          ) : null}
        </span>
        {!open ? (
          <span className={styles.cardSub}>
            {copy.format(copy.layout.dayEndChip, { time: draft.dayEndTime })}
          </span>
        ) : null}
        {canEdit && open ? (
          <div className={styles.fieldRow}>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={returning}
                onChange={(event) => onChangeTour({ returnToStart: event.target.checked })}
              />
              {copy.departure.returnToStart}
            </label>
            <label className={`${styles.field} ${styles.fieldNarrow}`}>
              <span className={styles.fieldLabel}>{copy.departure.dayEnd}</span>
              <input
                type="time"
                step={300}
                className={`${styles.input} ${styles.inputTime}`}
                value={draft.dayEndTime}
                onChange={(event) => onChangeTour({ dayEndTime: event.target.value || "18:00" })}
              />
            </label>
          </div>
        ) : null}
      </div>
    </>
  );
}

/**
 * The round in order: departure, each stop with the trip that leads to it, return. In
 * edit mode the stops are dragged to reorder and open their editor when selected.
 */
export default function TourTimeline({
  draft,
  schedule,
  numbers,
  copy,
  locale,
  canEdit,
  canSetStatus,
  canOpenTicket,
  canOpenPlanningTicket,
  selectedKey,
  onSelect,
  onChangeTour,
  onLocateDeparture,
  locatingDeparture,
  onUpdateStop,
  onRemoveStop,
  onReorder,
  onAddBreak,
  onAddCustom,
  onLocateStop,
  locatingKeys,
  onStatus,
  statusBusyKey,
  clients,
  sitesByClient,
  onPickClient,
  onPickSite,
  onOpenTicket,
  onShowBacklog,
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    onReorder(String(active.id), String(over.id));
  };
  const startClock = minutesToClock(clockToMinutes(draft.startTime) ?? schedule.dayStart);
  return (
    <>
      <Departure
        draft={draft}
        copy={copy}
        canEdit={canEdit}
        onChangeTour={onChangeTour}
        onLocateDeparture={onLocateDeparture}
        locating={locatingDeparture}
        time={startClock}
      />
      {draft.stops.length === 0 ? (
        canEdit ? (
          <div className={styles.emptyGuide}>
            <span className={styles.emptyGuideTitle}>
              <Icon icon="mdi:map-marker-plus-outline" aria-hidden />
              {copy.layout.emptyTitle}
            </span>
            <ul className={styles.emptyGuideList}>
              {copy.layout.emptyWays.map((way) => (
                <li key={way}>{way}</li>
              ))}
            </ul>
            {onShowBacklog ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSmall}`}
                onClick={onShowBacklog}
              >
                <Icon icon="mdi:inbox-arrow-down-outline" aria-hidden />
                {copy.layout.expandBacklog}
              </button>
            ) : null}
          </div>
        ) : (
          <p className={styles.empty}>{copy.timeline.emptyReadOnly}</p>
        )
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={draft.stops.map((stop) => stop.key)}
            strategy={verticalListSortingStrategy}
          >
            <ol className={styles.stopList}>
              {draft.stops.map((stop, index) => {
                const row = schedule.rows[index];
                return (
                  <StopCard
                    key={stop.key}
                    stop={stop}
                    number={numbers.get(stop.key)}
                    row={row}
                    copy={copy}
                    locale={locale}
                    canEdit={canEdit}
                    canSetStatus={canSetStatus}
                    canOpenTicket={canOpenTicket}
                    canOpenRestrictedTicket={
                      Boolean(canOpenPlanningTicket) && draft.status === "published"
                    }
                    selected={selectedKey === stop.key}
                    onSelect={onSelect}
                    onUpdateStop={onUpdateStop}
                    onRemoveStop={onRemoveStop}
                    onStatus={onStatus}
                    statusBusy={statusBusyKey === stop.key}
                    onOpenTicket={onOpenTicket}
                    editorProps={{
                      clients,
                      sites: stop.clientId ? sitesByClient[String(stop.clientId)] : null,
                      onPickClient,
                      onPickSite,
                      onLocateStop,
                      locating: locatingKeys.has(stop.key),
                    }}
                  />
                );
              })}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      {canEdit ? (
        <div className={styles.addRow}>
          <button type="button" className={`${styles.btn} ${styles.btnSmall}`} onClick={onAddBreak}>
            <Icon icon="mdi:coffee-outline" aria-hidden />
            {copy.timeline.addBreak}
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSmall}`}
            onClick={onAddCustom}
          >
            <Icon icon="mdi:map-marker-plus-outline" aria-hidden />
            {copy.timeline.addCustom}
          </button>
        </div>
      ) : null}
      <ReturnRow
        draft={draft}
        schedule={schedule}
        copy={copy}
        canEdit={canEdit}
        onChangeTour={onChangeTour}
        locale={locale}
      />
    </>
  );
}
