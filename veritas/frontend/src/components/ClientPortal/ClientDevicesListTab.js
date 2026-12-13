import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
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
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { interpolate } from "../../i18n/translate";
import SmartTooltip from "../SmartTooltip";
import EquipmentBrandIcon from "../EquipmentPage/constants/EquipmentBrandIcon";
import { getOsIconName, repairOsLabel } from "../EquipmentPage/form/osIconUtils";
import { getClientPortalCopy } from "./clientPortalI18n";
import {
  formatPortalFieldDisplay,
  getPortalAvailableTableColumns,
  getPortalColumnLabel,
  getPortalEquipmentField,
  getPortalExportType,
  getPortalTableColumns,
} from "./portalEquipmentTables";
import { UiKitButton } from "../UiKit";
import { PORTAL_STATUS_TONE } from "./clientPortalSupervisionI18n";
import {
  PortalBadge,
  PortalSection,
  PortalState,
  PortalTable,
  PortalToolbar,
  portalKitStyles as kit,
} from "./kit/PortalKit";
import styles from "./ClientDevicesListTab.module.css";
import { CloseIcon, ColumnsIcon } from "../Misc/Icons/AppIcons";

const COLUMNS_STORAGE_PREFIX = "veritas_portal_device_columns_v1_";

function readStoredColumns(familyKey, allowedKeys, fallbackKeys) {
  try {
    const raw = localStorage.getItem(`${COLUMNS_STORAGE_PREFIX}${familyKey}`);
    if (!raw) return fallbackKeys;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return fallbackKeys;
    const allowed = new Set(allowedKeys);
    const filtered = parsed.filter((key) => allowed.has(key));
    return filtered.length ? filtered : fallbackKeys;
  } catch {
    return fallbackKeys;
  }
}

function writeStoredColumns(familyKey, keys) {
  try {
    localStorage.setItem(`${COLUMNS_STORAGE_PREFIX}${familyKey}`, JSON.stringify(keys));
  } catch {
    // ignore quota / private mode
  }
}

function buildColumnEditorOrder(visibleColumns, availableColumns) {
  const available = Array.isArray(availableColumns) ? availableColumns : [];
  const allowed = new Set(available);
  const seen = new Set();
  const order = [];
  for (const key of Array.isArray(visibleColumns) ? visibleColumns : []) {
    if (!allowed.has(key) || seen.has(key)) continue;
    seen.add(key);
    order.push(key);
  }
  for (const key of available) {
    if (seen.has(key)) continue;
    seen.add(key);
    order.push(key);
  }
  return order;
}

function SortableColumnRow({ columnId, label, checked, locked, dragAria, onToggle }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: columnId,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${styles.columnRow} ${isDragging ? styles.columnRowDragging : ""} ${checked ? "" : styles.columnRowUnchecked}`.trim()}
    >
      <button
        type="button"
        className={styles.dragHandle}
        aria-label={dragAria}
        {...attributes}
        {...listeners}
      >
        <Icon icon="mdi:drag-vertical" aria-hidden />
      </button>
      <label className={styles.columnCheck}>
        <input
          type="checkbox"
          checked={checked}
          disabled={locked}
          onChange={() => onToggle(columnId)}
        />
        <span>{label}</span>
      </label>
    </div>
  );
}

function toBrandEquipment(item, familyKey) {
  const exportType = getPortalExportType(familyKey);
  const subtype =
    item.typeServer ||
    item.internetType ||
    item.storageType ||
    item.computerType ||
    item.firewallType ||
    item.serverType ||
    "";
  return {
    ...item,
    type: exportType,
    typeServer: item.typeServer || item.serverType || (exportType === "Servers" ? subtype : ""),
    computerType: item.computerType || (exportType === "Ordinateurs" ? subtype : ""),
    manufacturer: item.manufacturer || item.fabricant || item.marque || "",
    rawData: {
      ...(item.rawData && typeof item.rawData === "object" ? item.rawData : {}),
      type: subtype || item.type || "",
      fabricant: item.fabricant || item.manufacturer || item.marque || "",
      marque: item.marque || item.manufacturer || item.fabricant || "",
      fournisseur: item.fournisseur || "",
    },
  };
}

function StateDot({ active, onLabel, offLabel, warn = false, warnLabel = null }) {
  const label = warn ? warnLabel || offLabel : active ? onLabel : offLabel;
  const color = warn ? "var(--msp-warn)" : active ? "var(--msp-success)" : "var(--msp-muted)";
  return (
    <SmartTooltip content={label}>
      <Icon icon="mdi:circle" width={12} height={12} style={{ color }} aria-label={label} />
    </SmartTooltip>
  );
}

function StatusDot({ active, copy }) {
  return (
    <StateDot active={Boolean(active)} onLabel={copy.statusActive} offLabel={copy.statusInactive} />
  );
}

function SupervisionDot({ item, copy, columnKey }) {
  if (columnKey === "agentStatus") {
    const status = getPortalEquipmentField(item, "agentStatus");
    if (status === "online" || status === "supervised") {
      return (
        <StateDot
          active
          onLabel={status === "online" ? copy.agentOnline : copy.supervised}
          offLabel={copy.notSupervised}
        />
      );
    }
    if (status === "offline") {
      return (
        <StateDot
          active={false}
          warn
          onLabel={copy.agentOnline}
          offLabel={copy.agentOffline}
          warnLabel={copy.agentOffline}
        />
      );
    }
    return <StateDot active={false} onLabel={copy.supervised} offLabel={copy.notSupervised} />;
  }
  const monitored = Boolean(getPortalEquipmentField(item, "monitoring"));
  return <StateDot active={monitored} onLabel={copy.supervised} offLabel={copy.notSupervised} />;
}

function NameCell({ item, familyKey }) {
  const name = getPortalEquipmentField(item, "name");
  return (
    <div className={styles.nameCell}>
      <span className={styles.brandIconWrap} aria-hidden>
        <EquipmentBrandIcon
          equipment={toBrandEquipment(item, familyKey)}
          equipmentType={getPortalExportType(familyKey)}
          className={styles.brandIcon}
        />
      </span>
      <span className={styles.nameText}>{name}</span>
    </div>
  );
}

function OsCell({ item }) {
  const osLabel = repairOsLabel(getPortalEquipmentField(item, "systeme")) || "";
  const display = osLabel || "—";
  const iconName = osLabel ? getOsIconName(osLabel, { withFallback: true }) : null;
  return (
    <div className={styles.osCell}>
      {iconName ? (
        <Icon icon={iconName} className={styles.osIcon} width={18} height={18} aria-hidden />
      ) : null}
      <span>{display}</span>
    </div>
  );
}

function ColumnsModal({
  open,
  familyKey,
  availableColumns,
  visibleColumns,
  defaultColumns,
  onChange,
  onClose,
  copy,
  locale,
  devicesCopy,
  customFields = [],
}) {
  const [columnOrder, setColumnOrder] = useState(() =>
    buildColumnEditorOrder(visibleColumns, availableColumns),
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    if (!open) return;
    setColumnOrder(buildColumnEditorOrder(visibleColumns, availableColumns));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resync column order only when the modal opens or the family changes
  }, [open, familyKey]);

  if (!open) return null;

  const visibleSet = new Set(visibleColumns);
  const emitVisible = (order) => {
    onChange(order.filter((key) => visibleSet.has(key)));
  };

  const handleToggle = (columnId) => {
    const nextVisible = new Set(visibleSet);
    if (nextVisible.has(columnId)) nextVisible.delete(columnId);
    else nextVisible.add(columnId);
    if (!nextVisible.size) return;
    const nextOrder = columnOrder.includes(columnId) ? columnOrder : [...columnOrder, columnId];
    if (nextOrder !== columnOrder) setColumnOrder(nextOrder);
    onChange(nextOrder.filter((key) => nextVisible.has(key)));
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = columnOrder.indexOf(active.id);
    const newIndex = columnOrder.indexOf(over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const nextOrder = arrayMove(columnOrder, oldIndex, newIndex);
    setColumnOrder(nextOrder);
    emitVisible(nextOrder);
  };

  const handleShowAll = () => {
    setColumnOrder(availableColumns);
    onChange(availableColumns);
  };

  const handleReset = () => {
    setColumnOrder(buildColumnEditorOrder(defaultColumns, availableColumns));
    onChange(defaultColumns);
  };

  return createPortal(
    <div className={styles.modalOverlay} onClick={onClose} role="presentation">
      <div
        className={styles.modalContent}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-device-columns-title"
      >
        <div className={styles.modalHeader}>
          <h2 id="portal-device-columns-title" className={styles.modalTitle}>
            <ColumnsIcon aria-hidden />
            {copy.columnsTitle}
          </h2>
          <button
            type="button"
            className={styles.modalClose}
            onClick={onClose}
            aria-label={copy.columnsClose}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.modalBody}>
          <p className={styles.modalHint}>{copy.columnsHint}</p>
          <p className={styles.modalReorderHint}>{copy.columnsReorderHint}</p>
          <div className={styles.columnsToolbar}>
            <button type="button" className={styles.columnsToolBtn} onClick={handleShowAll}>
              {copy.columnsShowAll}
            </button>
            <button type="button" className={styles.columnsToolBtn} onClick={handleReset}>
              {copy.columnsReset}
            </button>
          </div>
          <DndContext
            id={`portal-device-columns-${familyKey}`}
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={columnOrder} strategy={verticalListSortingStrategy}>
              <div className={styles.columnsList}>
                {columnOrder.map((colKey) => {
                  const label = getPortalColumnLabel(
                    locale,
                    familyKey,
                    colKey,
                    devicesCopy,
                    customFields,
                  );
                  const checked = visibleSet.has(colKey);
                  const locked = colKey === "name" && checked && visibleSet.size === 1;
                  return (
                    <SortableColumnRow
                      key={colKey}
                      columnId={colKey}
                      label={label}
                      checked={checked}
                      locked={locked}
                      dragAria={interpolate(copy.columnsDrag || "{name}", { name: label })}
                      onToggle={handleToggle}
                    />
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.modalOk} onClick={onClose}>
            {copy.columnsClose}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function sortValue(item, key) {
  const value = getPortalEquipmentField(item, key);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value == null) return "";
  return typeof value === "number" ? value : String(value).toLowerCase();
}

/** Pastille des alertes en cours d'un équipement (renvoie vers la supervision). */
function AlertCell({ alerts, alertCopy }) {
  if (!alerts?.length) return <span className={kit.muted}>—</span>;
  const worst = alerts.some((a) => a.severity === "critical")
    ? "danger"
    : alerts.some((a) => a.severity === "warning")
      ? "warn"
      : "accent";
  const handled = alerts.every((a) => a.status !== "detected");
  const label = interpolate(
    alerts.length > 1 ? alertCopy.devices.alertsMany : alertCopy.devices.alertsOne,
    { count: String(alerts.length) },
  );
  const tooltip = alerts
    .map((a) => `${a.title || alertCopy.kind?.[a.kind] || ""} · ${alertCopy.status[a.status]}`)
    .join("\n");
  return (
    <SmartTooltip content={tooltip}>
      <a href="/client/supervision" className={styles.alertLink}>
        <PortalBadge
          tone={handled ? PORTAL_STATUS_TONE.in_progress : worst}
          icon={handled ? "mdi:account-wrench-outline" : "mdi:bell-ring-outline"}
        >
          {label}
        </PortalBadge>
      </a>
    </SmartTooltip>
  );
}

export default function ClientDevicesListTab({ category, alertIndex, alertCopy }) {
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const t = copy.devices;
  const customFields = useMemo(
    () => (Array.isArray(category?.fields) ? category.fields : []),
    [category],
  );
  const defaultColumns = useMemo(
    () => (category ? getPortalTableColumns(category.key, customFields) : []),
    [category, customFields],
  );
  const availableColumns = useMemo(
    () => (category ? getPortalAvailableTableColumns(category.key, customFields) : []),
    [category, customFields],
  );
  const [visibleColumns, setVisibleColumns] = useState(defaultColumns);
  const [columnsModalOpen, setColumnsModalOpen] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!category) {
      setVisibleColumns([]);
      return;
    }
    const allowed = getPortalAvailableTableColumns(category.key, category.fields || []);
    setVisibleColumns(
      readStoredColumns(
        category.key,
        allowed,
        getPortalTableColumns(category.key, category.fields || []),
      ),
    );
    setColumnsModalOpen(false);
    setSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset columns only when the category key changes
  }, [category?.key]);

  const applyColumns = (nextKeys) => {
    if (!category) return;
    const allowed = new Set(availableColumns);
    const ordered = [];
    const seen = new Set();
    for (const key of Array.isArray(nextKeys) ? nextKeys : []) {
      if (!allowed.has(key) || seen.has(key)) continue;
      seen.add(key);
      ordered.push(key);
    }
    const safe = ordered.length
      ? ordered
      : allowed.has("name")
        ? ["name"]
        : availableColumns.slice(0, 1);
    writeStoredColumns(category.key, safe);
    setVisibleColumns(safe);
  };

  const items = useMemo(() => {
    const list = category?.items || [];
    const query = search.trim().toLowerCase();
    if (!query) return list;
    return list.filter((item) =>
      [
        getPortalEquipmentField(item, "name"),
        item.hostname,
        item.ip,
        item.numeroSerie,
        item.modele,
        item.marque,
        item.manufacturer,
        item.site,
        item.location,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [category, search]);

  if (!category) return null;

  const displayed = visibleColumns.filter((key) => availableColumns.includes(key));
  const columnKeys = displayed.length ? displayed : ["name"];
  const hasAlerts = (category.items || []).some((item) => alertIndex?.has(String(item.id)));
  const columns = [
    ...columnKeys.map((key) => ({
      key,
      label: getPortalColumnLabel(locale, category.key, key, t, customFields),
      className:
        key === "activeStatus" || key === "monitoring" || key === "agentStatus"
          ? kit.cellCenter
          : undefined,
    })),
    hasAlerts ? { key: "__alerts", label: t.tableAlerts } : null,
  ].filter(Boolean);

  const renderCell = (item, colKey) => {
    if (colKey === "name") {
      return (
        <td key={colKey}>
          <NameCell item={item} familyKey={category.key} />
        </td>
      );
    }
    if (colKey === "systeme") {
      return (
        <td key={colKey}>
          <OsCell item={item} />
        </td>
      );
    }
    if (colKey === "activeStatus") {
      return (
        <td key={colKey} className={kit.cellCenter}>
          <StatusDot active={getPortalEquipmentField(item, "activeStatus")} copy={t} />
        </td>
      );
    }
    if (colKey === "monitoring" || colKey === "agentStatus") {
      return (
        <td key={colKey} className={kit.cellCenter}>
          <SupervisionDot item={item} copy={t} columnKey={colKey} />
        </td>
      );
    }
    return (
      <td key={colKey}>
        {formatPortalFieldDisplay(
          item,
          colKey,
          t,
          customFields.find((field) => (field?.fieldKey || field?.key) === colKey),
        )}
      </td>
    );
  };

  return (
    <>
      <PortalSection
        title={category.label}
        icon={category.icon}
        meta={<span className={kit.toolbarMeta}>{category.count}</span>}
        flush
      >
        <PortalToolbar search={search} onSearch={setSearch} placeholder={t.searchDevices}>
          <UiKitButton onClick={() => setColumnsModalOpen(true)} aria-label={t.columnsBtn}>
            <ColumnsIcon aria-hidden />
            {t.columnsBtn}
          </UiKitButton>
        </PortalToolbar>
        {!category.items?.length ? (
          <PortalState kind="empty" icon={category.icon} text={t.noItemsInCategory} />
        ) : !items.length ? (
          <PortalState kind="empty" icon="mdi:magnify" text={t.noMatch} />
        ) : (
          <PortalTable
            columns={columns}
            rows={items}
            initialSort={{ key: columnKeys[0], direction: "asc" }}
            sortRows={(rows, key, direction) => {
              const factor = direction === "desc" ? -1 : 1;
              const value = (row) =>
                key === "__alerts"
                  ? (alertIndex?.get(String(row.id)) || []).length
                  : sortValue(row, key);
              return rows.sort((a, b) => {
                const va = value(a);
                const vb = value(b);
                if (typeof va === "number" && typeof vb === "number") return (va - vb) * factor;
                return String(va).localeCompare(String(vb), undefined, { numeric: true }) * factor;
              });
            }}
            renderCells={(item) => [
              ...columnKeys.map((key) => renderCell(item, key)),
              hasAlerts ? (
                <td key="__alerts">
                  <AlertCell alerts={alertIndex?.get(String(item.id))} alertCopy={alertCopy} />
                </td>
              ) : null,
            ]}
          />
        )}
      </PortalSection>

      <ColumnsModal
        open={columnsModalOpen}
        familyKey={category.key}
        availableColumns={availableColumns}
        visibleColumns={columnKeys}
        defaultColumns={defaultColumns}
        onChange={applyColumns}
        onClose={() => setColumnsModalOpen(false)}
        copy={t}
        locale={locale}
        devicesCopy={t}
        customFields={customFields}
      />
    </>
  );
}
