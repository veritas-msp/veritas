import { Fragment, useMemo } from "react";
import { Icon } from "@iconify/react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { getTicketViewConstantsCopy } from "../../i18n/ticketViewConstantsI18n";
import { getTicketViewModalCopy } from "./ticketViewModalI18n";
import styles from "./TicketViewModal.module.css";
import UiKitSlidingIndicator from "../UiKit/components/UiKitSlidingIndicator";

/**
 * Règles de filtrage d'une vue, modifiables sur place : chaque règle montre ses champs
 * (champ, opérateur, valeur) sur toute la largeur, chaque groupe est un bloc avec ses propres
 * boutons d'ajout. Les connecteurs ET / OU se choisissent entre deux éléments.
 */

function ConnectorToggle({ value, onChange, connectors, ariaLabel }) {
  return (
    <div className={styles.filterConnectorRow} role="group" aria-label={ariaLabel}>
      <UiKitSlidingIndicator
        selector='[aria-pressed="true"]'
        variant="none"
        className={styles.filterConnectorIndicator}
      />
      {connectors.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`${styles.filterConnectorBtn} ${value === opt.value ? styles.filterConnectorBtnActive : ""}`}
          onClick={() => onChange(opt.value)}
          aria-pressed={value === opt.value}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function DragHandle({ attributes, listeners, label }) {
  return (
    <button
      type="button"
      className={styles.rbDragHandle}
      aria-label={label}
      title={label}
      {...attributes}
      {...listeners}
    >
      <Icon icon="mdi:drag-vertical" aria-hidden />
    </button>
  );
}

function DeleteButton({ onClick, label }) {
  return (
    <button
      type="button"
      className={styles.rbDelete}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon icon="mdi:delete-outline" aria-hidden />
    </button>
  );
}

function SortableRule({ rule, ctx }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rule.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${styles.rbRule} ${isDragging ? styles.rbDragging : ""}`.trim()}
    >
      <DragHandle attributes={attributes} listeners={listeners} label={ctx.copy.reorderAria} />
      <div className={styles.rbRuleFields}>{ctx.renderRuleFields(rule)}</div>
      <DeleteButton onClick={() => ctx.onDeleteNode(rule.id)} label={ctx.copy.deleteTitle} />
    </li>
  );
}

function SortableGroup({ group, depth, ctx }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: group.id,
  });
  const ruleTotal = (group.children || []).filter((node) => node.type === "rule").length;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`${styles.rbGroup} ${isDragging ? styles.rbDragging : ""}`.trim()}
    >
      <div className={styles.rbGroupHead}>
        <DragHandle attributes={attributes} listeners={listeners} label={ctx.copy.reorderAria} />
        <Icon icon="mdi:folder-search-outline" className={styles.rbGroupIcon} aria-hidden />
        <span className={styles.rbGroupTitle}>{ctx.copy.filterGroupTitle}</span>
        <span className={styles.rbGroupMeta}>{ctx.copy.formatRuleCountLabel(ruleTotal)}</span>
        <DeleteButton onClick={() => ctx.onDeleteNode(group.id)} label={ctx.copy.deleteTitle} />
      </div>
      <NodeList group={group} depth={depth + 1} ctx={ctx} />
      <div className={styles.rbGroupActions}>
        <button type="button" className={styles.rbAddBtn} onClick={() => ctx.onAddRule(group.id)}>
          <Icon icon="mdi:plus" aria-hidden />
          {ctx.copy.addRuleInGroup}
        </button>
        <button type="button" className={styles.rbAddBtn} onClick={() => ctx.onAddGroup(group.id)}>
          <Icon icon="mdi:folder-plus-outline" aria-hidden />
          {ctx.copy.addSubGroup}
        </button>
      </div>
    </li>
  );
}

function NodeList({ group, depth, ctx }) {
  const children = group.children || [];
  return (
    <SortableContext
      items={children.map((child) => child.id)}
      strategy={verticalListSortingStrategy}
    >
      <ol className={styles.rbList}>
        {children.map((child, index) => (
          <Fragment key={child.id}>
            {index > 0 ? (
              <li className={styles.rbConnector}>
                <ConnectorToggle
                  value={child.connector || "and"}
                  onChange={(value) => ctx.onConnectorChange(child.id, value)}
                  connectors={ctx.connectors}
                  ariaLabel={ctx.copy.logicalConnectorAria}
                />
              </li>
            ) : null}
            {child.type === "group" ? (
              <SortableGroup group={child} depth={depth} ctx={ctx} />
            ) : (
              <SortableRule rule={child} ctx={ctx} />
            )}
          </Fragment>
        ))}
      </ol>
    </SortableContext>
  );
}

export default function TicketViewFilterBuilder({
  filterRoot,
  ruleCount,
  renderRuleFields,
  onConnectorChange,
  onDeleteNode,
  onAddRule,
  onAddGroup,
}) {
  const locale = useAppLocale();
  const copy = useMemo(() => getTicketViewModalCopy(locale), [locale]);
  const viewConstants = useMemo(() => getTicketViewConstantsCopy(locale), [locale]);
  const connectors = useMemo(
    () => [
      { value: "and", label: viewConstants.describe.connectorAnd },
      { value: "or", label: viewConstants.describe.connectorOr },
    ],
    [viewConstants],
  );
  if (!filterRoot?.children?.length) return null;
  const ctx = {
    copy,
    connectors,
    renderRuleFields,
    onConnectorChange,
    onDeleteNode,
    onAddRule,
    onAddGroup,
  };
  return (
    <div className={styles.rbPanel}>
      <div className={styles.rbPanelHead}>{copy.formatRuleCountLabel(ruleCount)}</div>
      <NodeList group={filterRoot} depth={0} ctx={ctx} />
    </div>
  );
}
