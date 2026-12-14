import pageStyles from "./PlanningPage.module.css";
/** Day number of a month cell; a click on it opens that day. */
export function createPlanningMonthDateHeader(openDayLabel) {
  function PlanningMonthDateHeader({ label, isOffRange, drilldownView, onDrillDown }) {
    if (isOffRange) return null;
    if (!drilldownView || !onDrillDown) return <span>{label}</span>;
    return (
      <button
        type="button"
        className={`rbc-button-link ${pageStyles.monthDateLink}`}
        onClick={onDrillDown}
        title={openDayLabel || undefined}
      >
        {label}
      </button>
    );
  }
  return PlanningMonthDateHeader;
}
