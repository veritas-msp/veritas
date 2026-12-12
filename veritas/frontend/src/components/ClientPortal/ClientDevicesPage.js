import { useMemo, useState } from "react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../hooks/useAppGeneralSettings";
import { UiKitButton } from "../UiKit";
import ClientPortalFleetStats from "./ClientPortalFleetStats";
import ClientDevicesListTab from "./ClientDevicesListTab";
import EquipmentCsvExportModal from "../EquipementPage/EquipmentCsvExportModal";
import { getClientPortalCopy } from "./clientPortalI18n";
import { getPortalSupervisionCopy } from "./clientPortalSupervisionI18n";
import { mapPortalComputers, usePortalDashboard } from "./usePortalDashboard";
import {
  buildPortalCsvContent,
  downloadPortalCsv,
  getPortalCsvDefaultKeys,
  getPortalEquipmentField,
  getPortalExportType,
  getPortalTableColumns,
  slugifyPortalCsvName,
} from "./portalEquipmentTables";
import { PortalPage, PortalState, PortalStats, PortalTabs } from "./kit/PortalKit";
import styles from "./ClientDevicesPage.module.css";

function mapWorkstationItem(item) {
  return {
    ...item,
    id: String(item.id || item.dbId || item.name || item.nom),
    name: item.name || item.nom || item.hostname || "-",
    type: item.type || "Ordinateurs",
    active: item.is_active !== false && item.active !== false,
    is_active: item.is_active !== false && item.active !== false,
    monitored: Boolean(item.monitored || item.agentManaged),
  };
}

function mapInfraItem(item) {
  return {
    ...item,
    id: String(item.id || item.name),
    name: item.name || item.nom || "-",
    typeServer: item.typeServer || item.serverType || "",
    manufacturer: item.manufacturer || item.fabricant || item.marque || "",
    active: item.active !== false,
    is_active: item.active !== false,
    monitored: Boolean(item.monitored),
  };
}

/** Alertes en cours indexées par équipement (pour la pastille dans le tableau). */
function alertsByEquipment(supervision) {
  const map = new Map();
  for (const alert of supervision?.alerts || []) {
    if (!alert.equipmentId) continue;
    const key = String(alert.equipmentId);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(alert);
  }
  return map;
}

export default function ClientDevicesPage() {
  const { dashboard: rawData, scopedDashboard, loading, error } = usePortalDashboard();
  const data = scopedDashboard || rawData;
  const locale = useAppLocale();
  const copy = useMemo(() => getClientPortalCopy(locale), [locale]);
  const sup = useMemo(() => getPortalSupervisionCopy(locale), [locale]);
  const t = copy.devices;
  const [view, setView] = useState("list");
  const [activeFamilyKey, setActiveFamilyKey] = useState(null);
  const [csvExport, setCsvExport] = useState(null);
  const mappedComputers = useMemo(() => mapPortalComputers(data), [data]);
  const alertIndex = useMemo(() => alertsByEquipment(data?.supervision), [data?.supervision]);

  const categories = useMemo(() => {
    if (!data) return [];
    const list = [];
    const workstations = mappedComputers.length ? mappedComputers : data.computers || [];
    if (workstations.length) {
      list.push({
        key: "workstations",
        label: t.typeWorkstations,
        icon: "mdi:laptop",
        items: workstations.map(mapWorkstationItem),
        count: workstations.length,
      });
    }
    (data.infrastructure || []).forEach((group) => {
      if (!group?.custom && !group?.items?.length) return;
      list.push({
        key: group.type,
        label: group.label,
        icon: group.icon || "mdi:devices",
        items: (group.items || []).map(mapInfraItem),
        count: (group.items || []).length,
        custom: Boolean(group.custom),
        fields: Array.isArray(group.fields) ? group.fields : [],
      });
    });
    return list;
  }, [data, mappedComputers, t.typeWorkstations]);

  const familyKey =
    activeFamilyKey && categories.some((cat) => cat.key === activeFamilyKey)
      ? activeFamilyKey
      : categories[0]?.key || null;
  const activeCategory = categories.find((cat) => cat.key === familyKey) || null;

  const handleExport = (category, visibleKeys) => {
    if (!category?.items?.length) {
      toast.error(t.exportEmpty);
      return;
    }
    const keys =
      Array.isArray(visibleKeys) && visibleKeys.length
        ? visibleKeys
        : getPortalTableColumns(category.key, category.fields || []);
    setCsvExport({
      familyKey: category.key,
      typeLabel: category.label,
      items: category.items,
      customFields: category.fields || [],
      defaultKeys: getPortalCsvDefaultKeys(category.key, keys, category.fields || []),
    });
  };

  const handleCsvExport = (keys) => {
    if (!csvExport) return;
    const csv = buildPortalCsvContent(
      csvExport.items,
      keys,
      locale,
      csvExport.familyKey,
      t,
      csvExport.customFields,
    );
    const date = new Date().toISOString().split("T")[0];
    downloadPortalCsv(csv, `${slugifyPortalCsvName(csvExport.typeLabel)}_${date}.csv`);
    setCsvExport(null);
  };

  const header = {
    icon: "mdi:devices",
    title: t.pageTitle,
  };

  if (loading && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="loading" text={copy.common.loading} />
      </PortalPage>
    );
  }
  if (error && !data) {
    return (
      <PortalPage {...header}>
        <PortalState kind="error" title={copy.layout.loadError} />
      </PortalPage>
    );
  }
  if (!data) return null;

  const allItems = categories.flatMap((cat) => cat.items);
  const monitoredCount = allItems.filter(
    (item) =>
      getPortalEquipmentField(item, "monitoring") ||
      getPortalEquipmentField(item, "agentStatus") !== "none",
  ).length;
  const alertCount = data.supervision?.active || 0;
  const workstationCount = categories.find((cat) => cat.key === "workstations")?.count || 0;

  return (
    <PortalPage
      {...header}
      subtitle={copy.formatEquipmentCount(allItems.length)}
      actions={
        activeCategory && view === "list" ? (
          <UiKitButton
            icon="mdi:file-delimited-outline"
            onClick={() => handleExport(activeCategory)}
            disabled={!activeCategory.items?.length}
          >
            {t.exportCsv}
          </UiKitButton>
        ) : null
      }
    >
      {!categories.length ? (
        <PortalState kind="empty" icon="mdi:devices" title={t.emptyTitle} text={t.emptyDesc} />
      ) : (
        <>
          <PortalStats
            items={[
              {
                key: "total",
                icon: "mdi:devices",
                value: allItems.length,
                label: t.statTotal,
                tone: "accent",
              },
              workstationCount
                ? {
                    key: "workstations",
                    icon: "mdi:laptop",
                    value: workstationCount,
                    label: t.typeWorkstations,
                    tone: "neutral",
                    onClick: () => setActiveFamilyKey("workstations"),
                  }
                : null,
              {
                key: "monitored",
                icon: "mdi:radar",
                value: monitoredCount,
                label: t.supervised,
                tone: monitoredCount ? "success" : "neutral",
                hint: allItems.length
                  ? `${Math.round((monitoredCount / allItems.length) * 100)} %`
                  : null,
              },
              {
                key: "alerts",
                to: "/client/supervision",
                icon: alertCount ? "mdi:bell-ring-outline" : "mdi:shield-check-outline",
                value: alertCount,
                label: sup.stats.active,
                tone:
                  data.supervision?.state === "critical"
                    ? "danger"
                    : alertCount
                      ? "warn"
                      : "success",
              },
            ]}
          />

          <div className={styles.tabsRow}>
            <PortalTabs
              ariaLabel={t.filterByType}
              value={familyKey}
              onChange={setActiveFamilyKey}
              items={categories.map((cat) => ({
                key: cat.key,
                label: cat.label,
                icon: cat.icon,
                count: cat.count,
              }))}
            />
            <PortalTabs
              ariaLabel={t.viewAria}
              value={view}
              onChange={setView}
              items={[
                { key: "list", label: t.tabTables, icon: "mdi:table" },
                { key: "fleet", label: t.tabFleet, icon: "mdi:chart-box-outline" },
              ]}
            />
          </div>

          {view === "fleet" ? (
            activeCategory?.items?.length ? (
              <ClientPortalFleetStats
                items={familyKey === "workstations" ? mappedComputers : activeCategory.items}
                computers={familyKey === "workstations" ? mappedComputers : activeCategory.items}
                familyKey={familyKey || "workstations"}
                clientSsids={data?.client?.ssids || []}
              />
            ) : (
              <PortalState kind="empty" icon="mdi:chart-box-outline" text={t.noFleetData} />
            )
          ) : (
            <ClientDevicesListTab
              category={activeCategory}
              alertIndex={alertIndex}
              alertCopy={sup}
            />
          )}
        </>
      )}

      <EquipmentCsvExportModal
        open={Boolean(csvExport)}
        locale={locale}
        equipmentType={csvExport ? getPortalExportType(csvExport.familyKey) : "Servers"}
        typeLabel={csvExport?.typeLabel || ""}
        defaultKeys={csvExport?.defaultKeys}
        customFields={csvExport?.customFields || []}
        onClose={() => setCsvExport(null)}
        onExport={handleCsvExport}
      />
    </PortalPage>
  );
}
