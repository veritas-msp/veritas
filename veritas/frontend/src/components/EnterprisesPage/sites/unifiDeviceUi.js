import { Icon } from "@iconify/react";
import formStyles from "../EnterpriseFormModal.module.css";
import styles from "./UnifiModals.module.css";

const NOTICE_ICONS = {
  info: "mdi:information-outline",
  warn: "mdi:alert-outline",
  error: "mdi:alert-circle-outline",
};

/** Encadré d'information, d'avertissement (`warn`) ou d'erreur (`error`). */
export function UnifiNotice({ tone = "info", icon, children }) {
  const toneClass =
    tone === "warn" ? styles.noticeWarn : tone === "error" ? styles.noticeError : "";
  const name = icon || NOTICE_ICONS[tone] || NOTICE_ICONS.info;
  return (
    <div
      className={`${styles.notice} ${toneClass}`.trim()}
      role={tone === "info" ? undefined : "status"}
    >
      <Icon
        icon={name}
        className={`${styles.noticeIcon} ${name === "mdi:loading" ? formStyles.spinning : ""}`}
        aria-hidden
      />
      <div>{children}</div>
    </div>
  );
}

const CATEGORY_ICONS = {
  gateway: "mdi:router-network",
  router: "mdi:router",
  switch: "mdi:switch",
  ap: "mdi:access-point",
  console: "mdi:server-network",
  other: "mdi:devices",
};

const OFFLINE_STATES = new Set([
  "offline",
  "disconnected",
  "heartbeat_missed",
  "lost",
  "unreachable",
  "connection_interrupted",
  "0",
]);

/** online | offline | other, à partir de l'état UniFi (cloud, Network ou contrôleur local). */
export function unifiStatusKind(status) {
  const value = String(status ?? "")
    .trim()
    .toLowerCase();
  if (["online", "connected", "1"].includes(value)) return "online";
  if (OFFLINE_STATES.has(value)) return "offline";
  return "other";
}

export function UnifiDeviceIcon({ category }) {
  return (
    <span className={styles.deviceIcon} aria-hidden>
      <Icon icon={CATEGORY_ICONS[category] || CATEGORY_ICONS.other} />
    </span>
  );
}

export function UnifiStatusPill({ status, onlineLabel, offlineLabel }) {
  const kind = unifiStatusKind(status);
  const label =
    kind === "online"
      ? onlineLabel
      : kind === "offline"
        ? offlineLabel
        : String(status || "—")
            .replace(/_/g, " ")
            .toLowerCase();
  return (
    <span className={`${styles.statusPill} ${styles[`status_${kind}`] || ""}`.trim()}>
      <span className={styles.statusDot} aria-hidden />
      {label}
    </span>
  );
}

/** Ligne « modèle · IP · type » d'un appareil. */
export function unifiDeviceMeta(device, categories = {}) {
  return [device.model, device.ip, categories[device.category] || null].filter(Boolean).join(" · ");
}
