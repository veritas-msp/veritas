import { useRef } from "react";
import { Icon } from "@iconify/react";
import eventStyles from "./PlanningEventFormModal.module.css";
import pickerStyles from "../EquipmentPage/form/EquipmentAddFlowModal.module.css";
import EquipmentHoverIcon, {
  PLANNING_EVENT_TYPE_ANIMATED,
} from "../EquipmentPage/EquipmentHoverIcon";

function PlanningEventTypeTile({ type, selected, onSelect, disabled }) {
  const animRef = useRef(null);
  const Animated = PLANNING_EVENT_TYPE_ANIMATED[type.value] || null;
  return (
    <button
      type="button"
      role="option"
      className={`${pickerStyles.categoryTile} ${selected ? pickerStyles.categoryTileActive : ""}`}
      onClick={() => onSelect(type.value)}
      onMouseEnter={() => animRef.current?.startAnimation?.()}
      onMouseLeave={() => animRef.current?.stopAnimation?.()}
      aria-pressed={selected}
      aria-selected={selected}
      disabled={disabled}
    >
      {selected ? (
        <Icon icon="mdi:check-circle" className={pickerStyles.categoryCheck} aria-hidden />
      ) : null}
      <span className={pickerStyles.categoryIconWrap} aria-hidden>
        <EquipmentHoverIcon
          Animated={Animated}
          iconify={type.icon || "mdi:calendar-blank"}
          size={20}
          className={pickerStyles.categoryIcon}
          animRef={animRef}
        />
      </span>
      <span className={pickerStyles.categoryLabel}>{type.label}</span>
    </button>
  );
}

/**
 * Tuiles de type d'événement (Intervention, Présentation…) : celles de la modale du planning,
 * reprises telles quelles par la modale des tâches d'un ticket prestation.
 */
export default function PlanningEventTypePicker({
  types,
  value,
  onChange,
  ariaLabel,
  disabled = false,
}) {
  return (
    <div
      className={`${pickerStyles.categoryGrid} ${pickerStyles.computerTypeGrid} ${eventStyles.eventTypeGrid}`}
      role="listbox"
      aria-label={ariaLabel}
    >
      {(types || []).map((type) => (
        <PlanningEventTypeTile
          key={type.value}
          type={type}
          selected={value === type.value}
          onSelect={onChange}
          disabled={disabled}
        />
      ))}
    </div>
  );
}
