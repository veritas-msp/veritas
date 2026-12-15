import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import moment from "moment";
import styles from "./PlanningTourView.module.css";
import { formatTourDuration, formatTourKm } from "./planningTourI18n";
import { minutesToClock } from "./tourSchedule";
import { stopPlace, stopTitle } from "./TourTimeline";

const PRINT_ROOT_CLASS = "veritas-tour-print-root";
const PRINTING_BODY_CLASS = "veritas-tour-printing";

/**
 * Prints the route sheet: the sheet is mounted at the end of the page, the rest of the page
 * is hidden for this print only, then everything is put back.
 */
export function useTourPrint() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return undefined;
    const body = document.body;
    body.classList.add(PRINTING_BODY_CLASS);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      body.classList.remove(PRINTING_BODY_CLASS);
      setPrinting(false);
    };
    window.addEventListener("afterprint", finish);
    // Let the sheet render before opening the print dialog.
    const timer = window.setTimeout(() => {
      window.print();
      // Browsers without "afterprint" return from print() once the dialog closes.
      window.setTimeout(finish, 500);
    }, 50);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
      body.classList.remove(PRINTING_BODY_CLASS);
    };
  }, [printing]);
  return { printing, print: () => setPrinting(true) };
}

export default function TourPrintSheet({
  open,
  technicianName,
  date,
  draft,
  schedule,
  numbers,
  copy,
  locale,
}) {
  if (!open || typeof document === "undefined") return null;
  const dayLabel = moment(date, "YYYY-MM-DD").format("dddd D MMMM YYYY");
  const start = minutesToClock(schedule.dayStart);
  const columns = copy.print.columns;
  return createPortal(
    <div className={PRINT_ROOT_CLASS}>
      <div className={styles.printSheet}>
        <h1>
          {copy.print.title} — {technicianName}
        </h1>
        <p className={styles.printMeta}>
          {dayLabel} · {copy.stopsCount(draft.stops.filter((s) => s.kind !== "break").length)} ·{" "}
          {copy.format(copy.summary.km, { km: formatTourKm(schedule.totals.km, locale) })} ·{" "}
          {copy.format(copy.summary.driving, {
            duration: formatTourDuration(schedule.totals.travelMinutes),
          })}
          <br />
          {copy.format(copy.print.departure, {
            place: [draft.startLabel, draft.startAddress].filter(Boolean).join(", ") || "—",
            time: start,
          })}
          {draft.returnToStart ? (
            <>
              {" · "}
              {copy.format(copy.print.back, { time: minutesToClock(schedule.finish) })}
            </>
          ) : null}
        </p>
        <table className={styles.printTable}>
          <thead>
            <tr>
              <th>{columns.order}</th>
              <th>{columns.time}</th>
              <th>{columns.place}</th>
              <th>{columns.intervention}</th>
              <th>{columns.contact}</th>
              <th>{columns.notes}</th>
              <th>{columns.done}</th>
            </tr>
          </thead>
          <tbody>
            {draft.stops.map((stop, index) => {
              const row = schedule.rows[index];
              const isBreak = stop.kind === "break";
              return (
                <tr key={stop.key}>
                  <td>{isBreak ? "" : numbers.get(stop.key)}</td>
                  <td>
                    {row ? `${minutesToClock(row.start)}–${minutesToClock(row.end)}` : ""}
                    {row?.leg && row.leg.km > 0 ? (
                      <>
                        <br />
                        <small>
                          {formatTourKm(row.leg.km, locale)} km ·{" "}
                          {formatTourDuration(row.leg.minutes)}
                        </small>
                      </>
                    ) : null}
                  </td>
                  <td>{isBreak ? "" : stopPlace(stop)}</td>
                  <td>{stopTitle(stop, copy)}</td>
                  <td>
                    {[stop.ticket?.requesterName, stop.ticket?.requesterPhone]
                      .filter(Boolean)
                      .join(" · ")}
                  </td>
                  <td>{stop.notes || ""}</td>
                  <td>
                    {isBreak ? (
                      ""
                    ) : (
                      // Already done (or not done) when printed: ticked, or struck through.
                      <span className={styles.printBox} aria-hidden>
                        {stop.status === "done" ? "✓" : stop.status === "skipped" ? "✗" : ""}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className={styles.printFooter}>
          {copy.estimateNotice}
          <br />
          {copy.format(copy.print.printedAt, { date: moment().format("DD/MM/YYYY HH:mm") })}
        </p>
      </div>
    </div>,
    document.body,
  );
}
