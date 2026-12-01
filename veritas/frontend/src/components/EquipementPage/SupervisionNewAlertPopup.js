import { Icon } from "@iconify/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { interpolate } from "../../i18n/translate";
import styles from "./SupervisionNewAlertPopup.module.css";

const VISIBLE_MS = 12000;

function deviceOf(item) {
  return item?.equipment?.name || item?.alertState?.meta?.equipmentName || item?.hostName || null;
}

/** Le service en défaut ; à défaut, le titre de l'alerte (« Critical - Filesystem C:/ »). */
function serviceOf(item) {
  return item?.serviceName || item?.alertState?.meta?.serviceName || item?.title || null;
}

/**
 * « Nouvelle alerte ! » : grande carte en haut à droite, lisible de loin (écran TV).
 * Icône, titre et sous-titre, puis le périphérique et le service en gros. La carte entre
 * en glissant et tremble ; les alertes en rafale s'empilent, chacune part après 12 s.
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
          const device = deviceOf(item);
          const service = serviceOf(item);
          const severityLabel = n2?.severity?.[item.severity] || item.severity;
          const subtitle = [severityLabel, item.clientName].filter(Boolean).join(" · ");
          return (
            <div
              key={key}
              className={`${styles.card} ${critical ? styles.critical : styles.warning} ${leaving ? styles.leaving : ""}`}
              role="alert"
            >
              <button type="button" className={styles.body} onClick={() => onOpen?.(item, key)}>
                <span className={styles.head}>
                  <span className={styles.badge} aria-hidden>
                    <span className={styles.badgeRing} />
                    <Icon icon={critical ? "ph:siren-fill" : "ph:warning-fill"} />
                  </span>
                  <span className={styles.headText}>
                    <span className={styles.kicker}>{copy.title || "Nouvelle alerte !"}</span>
                    <span className={styles.subtitle}>{subtitle}</span>
                  </span>
                </span>

                {device ? (
                  <span className={styles.fact}>
                    <span className={styles.factLabel}>
                      <Icon icon="ph:hard-drives" aria-hidden />
                      {copy.device || "Périphérique"}
                    </span>
                    <span className={styles.device}>{device}</span>
                  </span>
                ) : null}
                {service ? (
                  <span className={styles.fact}>
                    <span className={styles.factLabel}>
                      <Icon icon="ph:pulse" aria-hidden />
                      {copy.service || "Service"}
                    </span>
                    <span className={styles.service}>{service}</span>
                  </span>
                ) : null}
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
