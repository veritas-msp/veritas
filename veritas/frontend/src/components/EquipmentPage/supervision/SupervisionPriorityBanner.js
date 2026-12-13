import { Icon } from "@iconify/react";
import { useCallback, useEffect, useState } from "react";

import { fetchActiveClientPriorities } from "../../../api/equipment/equipmentMonitoringAlerts";
import styles from "./SupervisionPriorityBanner.module.css";

/** Toutes les 5 min : une période qui commence ou finit à minuit apparaît sans recharger. */
const REFRESH_MS = 5 * 60 * 1000;

/**
 * Entreprises en période de priorité aujourd'hui. `refreshKey` force un rechargement
 * (période modifiée depuis une fiche entreprise, reçue en direct).
 */
export function useActiveClientPriorities(refreshKey = 0) {
  const [priorities, setPriorities] = useState([]);
  const load = useCallback(async (signal) => {
    try {
      const list = await fetchActiveClientPriorities({ signal });
      if (!signal?.aborted) setPriorities(list);
    } catch (err) {
      if (err?.name !== "AbortError") setPriorities([]);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load, refreshKey]);
  return priorities;
}

function formatDay(iso, localeTag) {
  const [y, m, d] = String(iso || "")
    .split("-")
    .map(Number);
  if (!y || !m || !d) return iso || "";
  return new Date(y, m - 1, d).toLocaleDateString(localeTag || undefined, {
    day: "2-digit",
    month: "2-digit",
  });
}

/**
 * « Clients prioritaires en ce moment » : nom, motif, fin de période, consigne au survol.
 * Rien quand personne n'est en priorité.
 */
export default function SupervisionPriorityBanner({
  priorities = [],
  copy = {},
  localeTag,
  onOpenClient,
  tv = false,
}) {
  if (!priorities.length) return null;
  return (
    <div className={`${styles.banner} ${tv ? styles.bannerTv : ""}`} role="status">
      <span className={styles.lead}>
        <Icon icon="mdi:flag-variant" aria-hidden />
        {copy.bannerTitle || "Clients prioritaires"}
      </span>
      <ul className={styles.list}>
        {priorities.map((priority) => {
          const until = (copy.until || "jusqu’au {date}").replace(
            "{date}",
            formatDay(priority.endsOn, localeTag),
          );
          const hint = [priority.reason, until, priority.instructions].filter(Boolean).join("\n");
          const name = priority.clientName || priority.clientId;
          return (
            <li key={priority.clientId} className={styles.item} title={hint}>
              {onOpenClient && !tv ? (
                <button
                  type="button"
                  className={styles.name}
                  onClick={() => onOpenClient({ clientId: priority.clientId, clientName: name })}
                >
                  {name}
                </button>
              ) : (
                <strong className={styles.name}>{name}</strong>
              )}
              <span className={styles.reason}>{priority.reason}</span>
              <span className={styles.until}>{until}</span>
              {tv && priority.instructions ? (
                <span className={styles.instructions}>{priority.instructions}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
