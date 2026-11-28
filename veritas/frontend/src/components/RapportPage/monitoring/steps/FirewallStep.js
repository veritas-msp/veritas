import React from "react";
import { Icon } from "@iconify/react";
import InfrastructureEquipmentTable from "../InfrastructureEquipmentTable";
import { getCheckmkMapping } from "../checkmkReportCacheUtils";
import { buildHaColumn } from "../reportHaColumn";
import equipmentStyles from "../../../EquipementPage/EquipmentPage.module.css";
import {
  formatDateFr as formatMaintenanceDateFr,
  getExpirationStatus,
  getExpirationStatusColor,
  getMaintenanceLicenseExpiration,
} from "../../../EquipementPage/constants/firewallLicenceUtils";
function formatDateFr(value) {
  if (!value) return "-";
  try {
    const iso = String(value).trim();
    if (!iso) return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch (e) {
    return String(value);
  }
}
function ExpirationDateCell({ value, formatFn = formatDateFr }) {
  const label = formatFn(value);
  if (!label || label === "-") return "-";
  const status = getExpirationStatus(value);
  const color = getExpirationStatusColor(status);
  if (!color) return label;
  return (
    <span
      style={{
        color,
        fontWeight: 500,
      }}
    >
      {label}
    </span>
  );
}
function normalizeFirewall(fw) {
  if (!fw) return fw;
  const nested = fw.data && typeof fw.data === "object" ? fw.data : {};
  const { id: _dataId, ...rest } = nested;
  const normalized = {
    ...fw,
    ...rest,
    id: fw.id,
    nom: nested.nom ?? fw.nom ?? fw.name ?? fw.item_key ?? "",
    name: nested.nom ?? fw.name ?? fw.nom ?? fw.item_key ?? "",
    location: nested.site ?? nested.location ?? fw.location ?? fw.site ?? "",
    site: nested.site ?? nested.location ?? fw.site ?? fw.location ?? "",
    manufacturer:
      nested.fabricant ?? nested.marque ?? fw.manufacturer ?? fw.fabricant ?? fw.marque ?? "",
    model: nested.modele ?? fw.model ?? fw.modele ?? "",
    serial: nested.numeroSerie ?? nested.sn ?? fw.serial ?? fw.numeroSerie ?? fw.sn ?? "",
    is_active: fw.is_active,
    checkmk_host_name:
      fw.checkmk_host_name ??
      nested.checkmk_host_name ??
      fw.checkmkMapping?.checkmk_host_name ??
      null,
    checkmk_site: fw.checkmk_site ?? nested.checkmk_site ?? fw.checkmkMapping?.checkmk_site ?? null,
    checkmk_service_name:
      fw.checkmk_service_name ??
      nested.checkmk_service_name ??
      fw.checkmkMapping?.checkmk_service_name ??
      null,
    modeHA: fw.modeHA ?? nested.modeHA,
    roleHA: fw.roleHA ?? nested.roleHA,
    firewallHAName: fw.firewallHAName ?? nested.firewallHAName,
  };
  normalized.checkmkMapping = getCheckmkMapping(normalized);
  return normalized;
}
export default function FirewallStep({
  client,
  onOpenComments,
  onTicketCreatedForEquipment,
  onOpenCheckMKDetail,
  onOpenEquipmentTickets,
  onSyncCheckMK,
  onEditEquipment,
  commentCounts,
  ticketCounts,
  alertCounts,
  highlightedEquipmentKey,
  reportPeriod,
  monitoringSyncStatus,
  equipmentCheckMKData,
  syncingEquipmentKey,
}) {
  const raw = Array.isArray(client?.equipements?.Firewalls) ? client.equipements.Firewalls : [];
  const firewalls = raw.map(normalizeFirewall);
  const columns = [
    {
      id: "name",
      label: "Nom",
      render: (fw) => (
        <div className={equipmentStyles.nameCell}>
          <Icon
            icon="mdi:shield-outline"
            className={equipmentStyles.typeIconSmall}
            width={16}
            height={16}
          />
          <span className={equipmentStyles.internetCellBold}>{fw.name || fw.nom || "-"}</span>
        </div>
      ),
    },
    {
      id: "location",
      label: "Site",
      render: (fw) => fw.location || fw.site || "-",
    },
    {
      id: "ip",
      label: "IP",
      render: (fw) => fw.ip || "-",
    },
    buildHaColumn(firewalls, "Firewalls"),
    {
      id: "vlan",
      label: "VLAN",
      render: (fw) => fw.vlan || "-",
    },
    {
      id: "manufacturer",
      label: "Marque",
      render: (fw) => fw.manufacturer || fw.fabricant || fw.marque || "-",
    },
    {
      id: "model",
      label: "Modèle",
      render: (fw) => (
        <span className={equipmentStyles.internetCellBold}>{fw.model || fw.modele || "-"}</span>
      ),
    },
    {
      id: "serial",
      label: "SN",
      render: (fw) => fw.serial || fw.numeroSerie || fw.sn || "-",
    },
    {
      id: "firmware",
      label: "Firmware",
      render: (fw) => fw.firmware || "-",
    },
    {
      id: "expirationGarantie",
      label: "Garantie",
      render: (fw) => <ExpirationDateCell value={fw.expirationGarantie || fw.garantie} />,
    },
    {
      id: "maintenanceLicense",
      label: "Licence de maintenance",
      render: (fw) => (
        <ExpirationDateCell
          value={getMaintenanceLicenseExpiration(fw.licences)}
          formatFn={(v) => formatMaintenanceDateFr(v) || "-"}
        />
      ),
    },
  ];
  return (
    <InfrastructureEquipmentTable
      title="Firewalls"
      moduleKey="Firewall"
      equipments={firewalls}
      columns={columns}
      onOpenComments={onOpenComments}
      onCreateTicket={onTicketCreatedForEquipment}
      onOpenCheckMKDetail={onOpenCheckMKDetail}
      onOpenEquipmentTickets={onOpenEquipmentTickets}
      clientId={client?.id ?? client?.uuid}
      onSyncCheckMK={onSyncCheckMK}
      syncingEquipmentKey={syncingEquipmentKey}
      commentCounts={commentCounts}
      ticketCounts={ticketCounts}
      alertCounts={alertCounts}
      highlightedEquipmentKey={highlightedEquipmentKey}
      reportPeriod={reportPeriod}
      monitoringSyncStatus={monitoringSyncStatus}
      equipmentCheckMKData={equipmentCheckMKData}
      onEditEquipment={onEditEquipment}
    />
  );
}
