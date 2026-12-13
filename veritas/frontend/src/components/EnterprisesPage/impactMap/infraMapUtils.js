export const INFRA_TYPE_ICONS = {
  Internet: "mdi:web",
  Firewalls: "mdi:shield-outline",
  Servers: "mdi:server",
  Ordinateurs: "mdi:laptop",
  Storage: "mdi:harddisk",
  Switch: "mdi:lan",
  BorneWifi: "mdi:wifi",
  Alimentation: "mdi:power-plug",
  Routeur: "mdi:router-wireless",
  TOIP: "mdi:phone-voip",
  Backup: "mdi:backup-restore",
  Antivirus: "mdi:shield-bug-outline",
  Antispam: "mdi:email-lock-outline",
  NDD: "mdi:web-box",
  CertificatsSSL: "mdi:certificate-outline",
  LicensesAbonnements: "mdi:license",
  TenantMicrosoft: "mdi:microsoft-azure",
  GoogleWorkspace: "mdi:google",
  Campagne: "mdi:bullhorn-outline",
};
export function getInfraTypeIcon(type, fallbackIcon = null) {
  if (fallbackIcon) return fallbackIcon;
  return INFRA_TYPE_ICONS[type] || "mdi:devices";
}
export function toInfraDisplayStatus(status) {
  if (
    status === "critical" ||
    status === "warning" ||
    status === "attention" ||
    status === "offline"
  ) {
    return "attention";
  }
  if (status === "ok" || status === "neutral" || status === "clear") {
    return "clear";
  }
  return "disabled";
}
const INFRA_STATUS_META = {
  attention: {
    label: "Needs attention",
    color: "#c2410c",
    soft: "rgba(234, 88, 12, 0.38)",
  },
  clear: {
    label: "Nothing to report",
    color: "#0f766e",
    soft: "rgba(13, 148, 136, 0.26)",
  },
  disabled: {
    label: "Disabled",
    color: "#94a3b8",
    soft: "rgba(148, 163, 184, 0.3)",
  },
};
export function getInfraStatusMeta(status) {
  return INFRA_STATUS_META[toInfraDisplayStatus(status)] || INFRA_STATUS_META.disabled;
}
