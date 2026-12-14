import { useMemo } from "react";
import moment from "moment";
import { Calendar } from "react-big-calendar";
import pageStyles from "./PlanningPage.module.css";
import { createPlanningMonthDateHeader } from "./PlanningMonthDateHeader";
import {
  createPlanningMonthWeekWrapper,
  createPlanningMonthDateCellWrapper,
  filterEventsForMonth,
} from "./planningMonthView";
export default function PlanningMultiMonthView({
  currentDate,
  monthsShown,
  events,
  localizer,
  EventComponent,
  eventPropGetter,
  onSelectSlot,
  onNavigate,
  onDrillDown,
  onMonthEventDrop,
  onMonthEventResize,
  calendarMessages,
  openDayLabel = "",
  culture = "fr",
}) {
  const dateHeader = useMemo(() => createPlanningMonthDateHeader(openDayLabel), [openDayLabel]);
  const monthDates = useMemo(
    () =>
      Array.from(
        {
          length: monthsShown,
        },
        (_, index) => moment(currentDate).add(index, "months").toDate(),
      ),
    [currentDate, monthsShown],
  );
  const monthCalendars = useMemo(
    () =>
      monthDates.map((monthDate) => ({
        monthDate,
        monthEvents: filterEventsForMonth(events, monthDate),
        weekWrapper: createPlanningMonthWeekWrapper(monthDate),
        dateCellWrapper: createPlanningMonthDateCellWrapper(monthDate, onMonthEventDrop),
      })),
    [monthDates, events, onMonthEventDrop],
  );
  return (
    <div className={pageStyles.multiMonthRow} data-months={monthsShown}>
      {monthCalendars.map(({ monthDate, monthEvents, weekWrapper, dateCellWrapper }, index) => (
        <div key={index} className={pageStyles.calendarMonthWrapper}>
          {monthsShown > 1 ? (
            <div className={pageStyles.calendarMonthTitle}>
              {moment(monthDate)
                .format("MMMM YYYY")
                .replace(/^./, (c) => c.toUpperCase())}
            </div>
          ) : null}
          <Calendar
            localizer={localizer}
            events={monthEvents}
            startAccessor="start"
            endAccessor="end"
            view="month"
            date={monthDate}
            toolbar={false}
            selectable={Boolean(onSelectSlot)}
            drilldownView={onDrillDown ? "day" : null}
            onDrillDown={onDrillDown ? (date) => onDrillDown(date) : undefined}
            popup
            onNavigate={onNavigate}
            onSelectSlot={onSelectSlot}
            tooltipAccessor={() => ""}
            style={{
              height: "100%",
              minHeight: 0,
            }}
            eventPropGetter={eventPropGetter}
            components={{
              event: (props) => (
                <EventComponent
                  {...props}
                  nativeMonthDrag
                  onMonthEventResize={onMonthEventResize}
                />
              ),
              toolbar: () => null,
              dateHeader,
              weekWrapper,
              dateCellWrapper,
            }}
            messages={calendarMessages}
            culture={culture}
          />
        </div>
      ))}
    </div>
  );
}
