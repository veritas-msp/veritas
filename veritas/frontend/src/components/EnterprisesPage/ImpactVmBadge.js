import { Icon } from "@iconify/react";
import { interpolate } from "../../i18n/translate";
import styles from "./ImpactHaBadge.module.css";

export function vmTitle({ host = "", guests = 0 } = {}, copy) {
  if (guests > 0) return interpolate(copy.vmBadgeHost, { count: guests });
  if (host) return interpolate(copy.vmBadgeGuest, { name: host });
  return "";
}

/** Badge « hôte de n VM » ou « VM » (hébergée sur un serveur de la carte). */
export default function ImpactVmBadge({ host = "", guests = 0, copy, className = "" }) {
  if (!host && !guests) return null;
  const title = vmTitle({ host, guests }, copy);
  return (
    <span
      className={`${styles.badge} ${styles.vm} ${className}`.trim()}
      title={title}
      aria-label={title}
    >
      <Icon icon={guests > 0 ? "mdi:server" : "mdi:cube-outline"} />
      {guests > 0 ? `${guests} VM` : "VM"}
    </span>
  );
}
