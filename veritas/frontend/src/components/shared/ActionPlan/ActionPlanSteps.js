import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { fetchUsers } from "../../../api/platform/users";
import ActionPlanStepModal from "./ActionPlanStepModal";
import styles from "./ActionPlanSteps.module.css";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { AddIcon, CheckIcon, EditIcon, TrashIcon } from "../../Misc/Icons/AppIcons";
import { askConfirm } from "../../Misc/PromptDialog/askText";

function getStepAssigneeLabels(step, users, unknownUser) {
  if (Array.isArray(step?.assignees) && step.assignees.length) {
    return step.assignees
      .map((a) => a.label || a.username || a.email || unknownUser)
      .filter(Boolean);
  }
  const ids = Array.isArray(step?.assigned_user_ids)
    ? step.assigned_user_ids
    : step?.assigned_user_id
      ? [step.assigned_user_id]
      : [];
  return ids
    .map((id) => {
      const user = users.find((u) => String(u.id) === String(id));
      return user?.username || user?.email || unknownUser;
    })
    .filter(Boolean);
}

function calculateProgress(list) {
  if (!list.length) return 0;
  const done = list.filter((s) => s.completed).length;
  return Math.round((done / list.length) * 100);
}

function SortableStepItem({
  step,
  index,
  onEdit,
  onDelete,
  onToggleComplete,
  users,
  formatRange,
  isOverdue,
  stepsCopy,
  renderStepActions,
  canEdit,
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id,
    disabled: !canEdit,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const assigneeLabels = getStepAssigneeLabels(step, users, stepsCopy.unknownUser);
  const endRef = step.end_at || step.due_date;
  const overdue = isOverdue(endRef, step.completed);
  const scheduleLabel = formatRange(step.start_at, endRef);
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={[
        styles.taskRow,
        styles.taskRowSortable,
        step.completed ? styles.taskRowDone : "",
        isDragging ? styles.taskRowDragging : "",
        overdue ? styles.taskRowOverdue : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {canEdit ? (
        <button
          type="button"
          className={styles.taskDragHandle}
          {...attributes}
          {...listeners}
          aria-label={stepsCopy.edit}
        >
          <Icon icon="mdi:drag-vertical" aria-hidden />
        </button>
      ) : null}
      <article className={styles.taskCard}>
        <button
          type="button"
          className={`${styles.taskDoneBtn} ${step.completed ? styles.taskDoneBtnActive : ""}`.trim()}
          onClick={() => onToggleComplete(step)}
          disabled={!canEdit}
          title={step.completed ? stepsCopy.markUndone : stepsCopy.markDone}
          aria-label={step.completed ? stepsCopy.markUndone : stepsCopy.markDone}
        >
          <CheckIcon />
        </button>
        <div className={styles.taskMain}>
          <span className={styles.taskTitle}>{step.name}</span>
          <div className={styles.taskMetaRow}>
            {assigneeLabels.length > 0 ? (
              assigneeLabels.map((label) => (
                <span key={label} className={styles.taskMetaPill}>
                  <Icon icon="mdi:account-outline" aria-hidden />
                  {label}
                </span>
              ))
            ) : (
              <span className={`${styles.taskMetaPill} ${styles.taskMetaPillMuted}`.trim()}>
                <Icon icon="mdi:account-outline" aria-hidden />
                {stepsCopy.unassigned}
              </span>
            )}
            {scheduleLabel ? (
              <span
                className={`${styles.taskMetaPill} ${overdue ? styles.taskMetaPillWarn : ""}`.trim()}
              >
                <Icon icon="mdi:calendar-clock" aria-hidden />
                {scheduleLabel}
              </span>
            ) : null}
          </div>
        </div>
        <div className={styles.taskSideActions}>
          {renderStepActions ? renderStepActions(step, index, styles.taskIconBtn) : null}
          {canEdit ? (
            <>
              <button
                type="button"
                className={styles.taskIconBtn}
                onClick={() => onEdit(step)}
                title={stepsCopy.edit}
                aria-label={stepsCopy.edit}
              >
                <EditIcon />
              </button>
              <button
                type="button"
                className={styles.taskIconBtn}
                onClick={() => onDelete(step.id)}
                title={stepsCopy.delete}
                aria-label={stepsCopy.delete}
              >
                <TrashIcon />
              </button>
            </>
          ) : null}
        </div>
      </article>
    </li>
  );
}

/**
 * Ordered, assignable, schedulable steps (drag & drop, done toggle, create/edit modal).
 * Shared by campaign phases and project action plans; persistence goes through `api`.
 *
 * @param {object} props
 * @param {{list: Function, create: Function, update: Function, remove: Function, reorder: Function}} props.api
 * @param {object} props.copy  object holding `steps` (list labels) and `stepModal` (modal labels)
 * @param {string} props.confirmDeleteMessage
 * @param {(list: object[]) => void} [props.onStepsChange]  list after each local change
 * @param {(list: object[], progress: number) => void} [props.onProgressChange]  done toggle
 * @param {() => void} [props.onMutated]  after a change was saved on the server
 * @param {(step, index, buttonClassName) => React.ReactNode} [props.renderStepActions]
 */
export default function ActionPlanSteps({
  api,
  reloadKey = 0,
  copy,
  confirmDeleteMessage,
  onStepsChange,
  onProgressChange,
  onMutated,
  renderStepActions,
  embedded = false,
  fill = false,
  canEdit = true,
}) {
  const locale = useAppLocale();
  const stepsCopy = copy?.steps || {};
  const [steps, setSteps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [stepModalOpen, setStepModalOpen] = useState(false);
  const [stepModalMode, setStepModalMode] = useState("create");
  const [stepModalStepId, setStepModalStepId] = useState(null);
  const [stepModalInitialData, setStepModalInitialData] = useState({});
  const apiRef = useRef(api);
  apiRef.current = api;
  const onStepsChangeRef = useRef(onStepsChange);
  onStepsChangeRef.current = onStepsChange;
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) onStepsChangeRef.current?.(steps);
  }, [steps]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const loadSteps = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiRef.current.list();
      loadedRef.current = true;
      setSteps(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
      toast.error(stepsCopy.toastLoadError);
    } finally {
      setLoading(false);
    }
  }, [stepsCopy.toastLoadError]);

  useEffect(() => {
    void loadSteps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchUsers();
        if (!cancelled) setUsers(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) setUsers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAdd = () => {
    setStepModalMode("create");
    setStepModalStepId(null);
    setStepModalInitialData({
      name: "",
      assigned_user_id: "",
      assigned_user_ids: [],
      assignees: [],
      start_at: "",
      end_at: "",
      due_date: "",
    });
    setStepModalOpen(true);
  };
  const handleEdit = (step) => {
    setStepModalMode("edit");
    setStepModalStepId(step.id);
    setStepModalInitialData({
      name: step.name || "",
      assigned_user_id: step.assigned_user_id || "",
      assigned_user_ids: Array.isArray(step.assigned_user_ids) ? step.assigned_user_ids : [],
      assignees: Array.isArray(step.assignees) ? step.assignees : [],
      start_at: step.start_at || "",
      end_at: step.end_at || "",
      due_date: step.due_date ? String(step.due_date).slice(0, 10) : "",
      completed: Boolean(step.completed),
    });
    setStepModalOpen(true);
  };
  const handleModalSave = async (data) => {
    try {
      if (stepModalMode === "create") {
        const tempId = `tmp_${Date.now()}`;
        const optimistic = {
          id: tempId,
          ...data,
          completed: false,
          order_index: steps.length + 1,
        };
        setSteps((prev) => [...prev, optimistic]);
        setStepModalOpen(false);
        try {
          const createdStep = await apiRef.current.create(data);
          setSteps((prev) => prev.map((s) => (s.id === tempId ? createdStep : s)));
          toast.success(stepsCopy.toastCreated);
          onMutated?.();
        } catch (apiError) {
          setSteps((prev) => prev.filter((s) => s.id !== tempId));
          toast.error(apiError.message || stepsCopy.toastSaveError);
        }
      } else if (stepModalStepId) {
        const updatedSteps = steps.map((s) =>
          s.id === stepModalStepId
            ? {
                ...s,
                ...data,
              }
            : s,
        );
        setSteps(updatedSteps);
        setStepModalOpen(false);
        try {
          const saved = await apiRef.current.update(stepModalStepId, data);
          if (saved && typeof saved === "object" && saved.id) {
            setSteps((prev) => prev.map((s) => (s.id === saved.id ? { ...s, ...saved } : s)));
          }
          toast.success(stepsCopy.toastUpdated);
          onMutated?.();
        } catch (apiError) {
          await loadSteps();
          toast.error(apiError.message || stepsCopy.toastSaveError);
        }
      }
    } catch (error) {
      console.error("Error saving:", error);
      toast.error(error.message || stepsCopy.toastSaveError);
    }
  };
  const handleDelete = async (stepId) => {
    if (!(await askConfirm(confirmDeleteMessage))) {
      return;
    }
    const stepToDelete = steps.find((s) => s.id === stepId);
    if (!stepToDelete) return;
    setSteps((prev) => prev.filter((s) => s.id !== stepId));
    try {
      await apiRef.current.remove(stepId);
      toast.success(stepsCopy.toastDeleted);
      onMutated?.();
    } catch (error) {
      console.error("Error during deletion:", error);
      setSteps((prev) =>
        [...prev, stepToDelete].sort((a, b) => (a.order_index || 0) - (b.order_index || 0)),
      );
      toast.error(error.message || stepsCopy.toastDeleteError);
    }
  };
  const handleToggleComplete = async (step) => {
    const newCompleted = !step.completed;
    const updatedSteps = steps.map((s) =>
      s.id === step.id
        ? {
            ...s,
            completed: newCompleted,
          }
        : s,
    );
    setSteps(updatedSteps);
    onProgressChange?.(updatedSteps, calculateProgress(updatedSteps));
    try {
      await apiRef.current.update(step.id, {
        completed: newCompleted,
      });
      onMutated?.();
    } catch (error) {
      console.error("Error lors de la mise à jour:", error);
      toast.error(stepsCopy.toastToggleError);
      setSteps(steps);
      onProgressChange?.(steps, calculateProgress(steps));
    }
  };
  const handleDragStart = (event) => {
    setActiveId(event.active.id);
  };
  const handleDragEnd = async (event) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over || active.id === over.id) {
      return;
    }
    const oldIndex = steps.findIndex((step) => step.id === active.id);
    const newIndex = steps.findIndex((step) => step.id === over.id);
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }
    const newSteps = arrayMove(steps, oldIndex, newIndex);
    setSteps(newSteps);
    try {
      const stepOrders = newSteps.map((step, index) => ({
        id: step.id,
        order_index: index + 1,
      }));
      await apiRef.current.reorder(stepOrders);
      await loadSteps();
      onMutated?.();
    } catch (error) {
      console.error("Error lors de la réorganisation:", error);
      toast.error(stepsCopy.toastReorderError);
      await loadSteps();
    }
  };
  const formatDateTime = (value) => {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString(locale, {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };
  const formatRange = (startAt, endAt) => {
    if (startAt && endAt) {
      return `${formatDateTime(startAt)} → ${formatDateTime(endAt)}`;
    }
    return formatDateTime(startAt || endAt);
  };
  const isOverdue = (dueDate, completed) => {
    if (!dueDate || completed) return false;
    return new Date(dueDate) < new Date();
  };
  const rootClass =
    `${embedded ? styles.embeddedContent : styles.stepsBlock} ${fill ? styles.stepsFill : ""}`.trim();

  if (loading && steps.length === 0) {
    return (
      <div className={rootClass}>
        {!embedded && <h3 className={styles.groupTitle}>{stepsCopy.title}</h3>}
        <div className={styles.loadingState}>
          <Icon icon="mdi:loading" className={styles.loadingIcon} />
          <p>{stepsCopy.loading}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={rootClass}>
      {!embedded && (
        <div className={styles.stepsBlockHeader}>
          <h3 className={styles.groupTitle}>{stepsCopy.title}</h3>
          {canEdit ? (
            <button className={styles.addButton} onClick={handleAdd} title={stepsCopy.add}>
              <AddIcon />
            </button>
          ) : null}
        </div>
      )}

      {embedded && (
        <div className={styles.embeddedHeader}>
          <div className={styles.cardTitle}>
            <span className={styles.cardTitleText}>{stepsCopy.title}</span>
          </div>
          {canEdit ? (
            <button className={styles.addButton} onClick={handleAdd} title={stepsCopy.add}>
              <AddIcon />
            </button>
          ) : null}
        </div>
      )}

      <div className={`${styles.stepsBody} ${fill ? styles.stepsBodyFill : ""}`.trim()}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={steps.map((step) => step.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className={`${styles.taskList} ${fill ? styles.stepsListFill : ""}`.trim()}>
              {steps.length === 0 ? (
                <li className={styles.emptyState}>
                  <Icon icon="mdi:clipboard-outline" className={styles.emptyIcon} />
                  <p>{stepsCopy.empty}</p>
                </li>
              ) : (
                steps.map((step, index) => (
                  <SortableStepItem
                    key={step.id}
                    step={step}
                    index={index}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                    onToggleComplete={handleToggleComplete}
                    users={users}
                    formatRange={formatRange}
                    isOverdue={isOverdue}
                    stepsCopy={stepsCopy}
                    renderStepActions={renderStepActions}
                    canEdit={canEdit}
                  />
                ))
              )}
            </ul>
          </SortableContext>
          <DragOverlay>
            {activeId ? (
              <div className={`${styles.taskRow} ${styles.taskRowDragging}`}>
                <article className={styles.taskCard}>
                  <div className={styles.taskMain}>
                    <span className={styles.taskTitle}>
                      {steps.find((s) => s.id === activeId)?.name || ""}
                    </span>
                  </div>
                </article>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </div>

      {stepModalOpen && (
        <ActionPlanStepModal
          mode={stepModalMode}
          initialData={stepModalInitialData}
          users={users}
          copy={copy}
          onSave={handleModalSave}
          onClose={() => setStepModalOpen(false)}
        />
      )}
    </div>
  );
}
