import { useMemo, useRef } from "react";
import { Icon } from "@iconify/react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  getCheckboxFieldCopy,
  isLayoutField,
  sortSalesFormFields,
} from "../../../utils/tickets/salesFormFieldTypes";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import builderStyles from "./SalesFormBuilder.module.css";
import { describeVisibilityRules } from "../../../utils/tickets/salesFormConditions";
import adminStyles from "./AdminTickets.module.css";
import { PlusIcon, SquarePenIcon } from "../../Misc/Sidebar/lucideAnimated";
function FieldPreview({ field }) {
  const locale = useAppLocale();
  const yesNo = getCheckboxFieldCopy(locale);
  const label = (
    <>
      {field.label || "No label"}
      {field.required ? " *" : null}
    </>
  );
  if (field.fieldType === "section") {
    return (
      <div className={builderStyles.canvasSectionPreview}>
        <div className={builderStyles.canvasSectionBadge}>
          <Icon icon="mdi:view-agenda-outline" aria-hidden />
          Section
        </div>
        <strong className={builderStyles.canvasSectionTitle}>
          {field.label || "Untitled section"}
        </strong>
        {field.placeholder ? (
          <p className={builderStyles.canvasSectionDesc}>{field.placeholder}</p>
        ) : (
          <p className={builderStyles.canvasSectionDesc}>
            Fields below belong to this section until the next one.
          </p>
        )}
      </div>
    );
  }
  if (field.fieldType === "textarea") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <textarea rows={3} readOnly placeholder={field.placeholder || ""} value="" />
      </div>
    );
  }
  if (field.fieldType === "select") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <select disabled>
          <option>Select…</option>
        </select>
      </div>
    );
  }
  if (field.fieldType === "radio") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <div className={builderStyles.canvasFieldMeta}>Single choice</div>
      </div>
    );
  }
  if (field.fieldType === "multiselect") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <div className={builderStyles.canvasFieldMeta}>Multiple choice</div>
      </div>
    );
  }
  if (field.fieldType === "checkbox") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <div className={builderStyles.canvasYesNo} aria-hidden>
          <span className={builderStyles.canvasYesNoBtn}>
            <Icon icon="mdi:close-circle-outline" aria-hidden />
            {yesNo.no}
          </span>
          <span className={`${builderStyles.canvasYesNoBtn} ${builderStyles.canvasYesNoBtnActive}`}>
            <Icon icon="mdi:check-circle-outline" aria-hidden />
            {yesNo.yes}
          </span>
        </div>
      </div>
    );
  }
  if (field.fieldType === "rating") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <div className={builderStyles.canvasFieldMeta}>★★★★★</div>
      </div>
    );
  }
  if (field.fieldType === "file") {
    const dropLabel = locale === "fr" ? "Glissez vos fichiers ici" : "Drag files here";
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <div className={builderStyles.canvasFileDrop} aria-hidden>
          <Icon icon="mdi:cloud-upload-outline" aria-hidden />
          <span>{dropLabel}</span>
        </div>
      </div>
    );
  }
  if (
    field.fieldType === "user" ||
    field.fieldType === "client" ||
    field.fieldType === "contact" ||
    field.fieldType === "equipment" ||
    field.fieldType === "site"
  ) {
    const placeholder =
      field.fieldType === "user"
        ? "Select a user…"
        : field.fieldType === "client"
          ? "Select a company…"
          : field.fieldType === "equipment"
            ? "Select equipment…"
            : field.fieldType === "site"
              ? "Select a site…"
              : "Select a contact…";
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <select disabled>
          <option>{placeholder}</option>
        </select>
      </div>
    );
  }
  if (field.fieldType === "currency") {
    return (
      <div className={builderStyles.canvasFieldPreview}>
        <label>{label}</label>
        <input type="number" readOnly placeholder={field.placeholder || "0.00"} value="" />
      </div>
    );
  }
  const inputType =
    field.fieldType === "number"
      ? "number"
      : field.fieldType === "date"
        ? "date"
        : field.fieldType === "time"
          ? "time"
          : field.fieldType === "datetime"
            ? "datetime-local"
            : field.fieldType === "email"
              ? "email"
              : field.fieldType === "phone"
                ? "tel"
                : field.fieldType === "url"
                  ? "url"
                  : "text";
  return (
    <div className={builderStyles.canvasFieldPreview}>
      <label>{label}</label>
      <input type={inputType} readOnly placeholder={field.placeholder || ""} value="" />
    </div>
  );
}
function SortableCanvasField({ field, index = 0, selected, onSelect, onDuplicate, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field.id,
    data: {
      source: "canvas",
      fieldId: field.id,
    },
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    "--field-i": index,
  };
  const duplicateTitle =
    field.fieldType === "section" ? "Duplicate section and its fields" : "Duplicate field";
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${builderStyles.canvasField} ${builderStyles.canvasFieldEnter} ${isLayoutField(field) ? builderStyles.canvasFieldSection : ""} ${selected ? builderStyles.canvasFieldSelected : ""} ${isDragging ? builderStyles.canvasFieldDragging : ""}`}
      onClick={() => onSelect(field)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(field);
        }
      }}
      role="button"
      tabIndex={0}
    >
      <div
        className={builderStyles.canvasFieldHandle}
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
      >
        <Icon icon="mdi:drag-vertical" aria-hidden />
      </div>
      <div>
        <FieldPreview field={field} />
        <div className={builderStyles.canvasFieldMeta}>
          {field.fieldKey} · {field.fieldType}
          {field.visibilityRules?.conditions?.length
            ? ` · ${describeVisibilityRules(field.visibilityRules)}`
            : ""}
        </div>
      </div>
      <div className={builderStyles.canvasFieldActions}>
        <button
          type="button"
          className={adminStyles.actionButton}
          onClick={(e) => {
            e.stopPropagation();
            onDuplicate?.(field);
          }}
          title={duplicateTitle}
          aria-label={duplicateTitle}
        >
          <Icon icon="mdi:content-copy" />
        </button>
        <button
          type="button"
          className={`${adminStyles.actionButton} ${adminStyles.danger}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(field);
          }}
          title="Delete"
        >
          <Icon icon="mdi:delete-outline" />
        </button>
      </div>
    </div>
  );
}
export default function SalesFormBuilderCanvas({
  formLabel,
  formDescription,
  fields = [],
  selectedFieldId = "",
  onSelectField,
  onDuplicateField,
  onRemoveField,
}) {
  const locale = useAppLocale();
  const emptyIconRef = useRef(null);
  const { setNodeRef, isOver } = useDroppable({
    id: "form-canvas",
  });
  const sortedFields = useMemo(() => sortSalesFormFields(fields), [fields]);
  const fieldIds = sortedFields.map((field) => field.id);
  return (
    <section className={`${builderStyles.canvasWrap} ${builderStyles.builderPaneFade}`}>
      <div className={builderStyles.canvasHead}>
        <h3 className={builderStyles.canvasTitle}>
          {formLabel || (locale === "fr" ? "Nouveau formulaire" : "New form")}
        </h3>
        <p className={builderStyles.canvasDesc}>
          {formDescription ||
            (locale === "fr"
              ? "Glissez des champs depuis la palette et cliquez pour les configurer."
              : "Drag fields from the palette and click to configure them.")}
        </p>
      </div>
      <div className={builderStyles.canvasBody}>
        <div
          ref={setNodeRef}
          className={`${builderStyles.canvasDropZone} ${isOver ? builderStyles.canvasDropZoneActive : ""}`}
        >
          {sortedFields.length === 0 ? (
            <div
              className={builderStyles.canvasEmpty}
              onMouseEnter={() => emptyIconRef.current?.startAnimation?.()}
              onMouseLeave={() => emptyIconRef.current?.stopAnimation?.()}
            >
              <span className={builderStyles.canvasEmptyIcon} aria-hidden>
                <PlusIcon ref={emptyIconRef} size={36} />
              </span>
              <p>
                {locale === "fr"
                  ? "Déposez un champ ici pour commencer"
                  : "Drop a field here to get started"}
              </p>
              <span className={builderStyles.canvasEmptyHint}>
                <SquarePenIcon size={14} />
                {locale === "fr" ? "Ou cliquez un champ à gauche" : "Or click a field on the left"}
              </span>
            </div>
          ) : (
            <SortableContext items={fieldIds} strategy={verticalListSortingStrategy}>
              <div className={builderStyles.canvasFieldList}>
                {sortedFields.map((field, index) => (
                  <SortableCanvasField
                    key={field.id}
                    field={field}
                    index={index}
                    selected={String(selectedFieldId) === String(field.id)}
                    onSelect={onSelectField}
                    onDuplicate={onDuplicateField}
                    onRemove={onRemoveField}
                  />
                ))}
              </div>
            </SortableContext>
          )}
        </div>
      </div>
    </section>
  );
}
