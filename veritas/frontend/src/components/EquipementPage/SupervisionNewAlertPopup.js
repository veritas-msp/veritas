import { Icon } from "@iconify/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { interpolate } from "../../i18n/translate";
import styles from "./SupervisionNewAlertPopup.module.css";

const VISIBLE_MS = 12000;

function deviceOf(item) {
  return item?.equipment?.name || item?.alertState?.meta?.equipmentName || item?.hostName || null;
}

/**
 * « Nouvelle alerte ! » : grande carte en haut à droite, lisible de loin (écran TV).
 * Les alertes arrivées en rafale s'empilent ; chacune part seule après quelques secondes.
 */
export default function SupervisionNewAlertPopup({ arrivals = [], n2, onDismiss, onOpen }) {
  const copy = n2?.newAlert || {};
  const shown = arrivals.slice(0, 3);
  const hidden = arrivals.length - shown.length;

  useEffect(() => {
    if (!arrivals.length) return undefined;
    const timers = arrivals
      .filter((entry) => !entry.leaving)
      .map((entry) =>
        setTimeout(() => onDismiss?.(entry.key), Math.max(0, entry.at + VISIBLE_MS - Date.now())),
      );
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [arrivals, onDismiss]);

  // Alerte critique toute fraîche : un éclair rouge sur les bords de l'écran, visible
  // même de l'autre bout de la pièce. Une nouvelle clé rejoue l'animation.
  const freshCritical = arrivals.find(
    (entry) =>
      !entry.leaving && entry.item?.severity === "critical" && Date.now() - entry.at < 3000,
  );

  if (!shown.length) return null;
  return createPortal(
    <>
      {freshCritical ? <div key={freshCritical.key} className={styles.flash} aria-hidden /> : null}
      <div className={styles.stack} role="status" aria-live="assertive">
        {shown.map(({ key, item, leaving }) => {
          const critical = item.severity === "critical";
          const where = [deviceOf(item), item.clientName].filter(Boolean).join(" · ");
          return (
            <div
              key={key}
              className={`${styles.card} ${critical ? styles.critical : styles.warning} ${leaving ? styles.leaving : ""}`}
              role="alert"
            >
              <span className={styles.icon} aria-hidden>
                <Icon icon={critical ? "mdi:alert-octagon" : "mdi:alert"} />
              </span>
              <button type="button" className={styles.body} onClick={() => onOpen?.(item, key)}>
                <span className={styles.kicker}>
                  {copy.title || "Nouvelle alerte !"}
                  <span className={styles.severity}>
                    {n2?.severity?.[item.severity] || item.severity}
                  </span>
                </span>
                <span className={styles.title}>{item.title}</span>
                {where ? <span className={styles.where}>{where}</span> : null}
                {item.pluginOutput ? (
                  <span className={styles.output}>{item.pluginOutput}</span>
                ) : null}
              </button>
              <button
                type="button"
                className={styles.close}
                onClick={() => onDismiss?.(key)}
                aria-label={copy.close || "Fermer"}
              >
                <Icon icon="mdi:close" aria-hidden />
              </button>
              <span className={styles.timer} style={{ animationDuration: `${VISIBLE_MS}ms` }} />
            </div>
          );
        })}
        {hidden > 0 ? (
          <div className={styles.more}>
            {interpolate(copy.more || "+{count}", { count: String(hidden) })}
          </div>
        ) : null}
      </div>
    </>,
    document.body,
  );
}
