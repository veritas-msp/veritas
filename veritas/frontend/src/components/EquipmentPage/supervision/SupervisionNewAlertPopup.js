import { Icon } from "@iconify/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { interpolate } from "../../../i18n/translate";
import { resolveQueueClientName } from "./supervisionQueueUtils";
import SupervisionAlertSource from "./SupervisionAlertSource";
import styles from "./SupervisionNewAlertPopup.module.css";
import { alertAnimationClass } from "./alertPopupAnimations";

const VISIBLE_MS = 12000;

function deviceOf(item) {
  return item?.equipment?.name || item?.alertState?.meta?.equipmentName || item?.hostName || null;
}

/** Le service en défaut ; à défaut, le titre de l'alerte (« Critical - Filesystem C:/ »). */
/** Sortie du contrôle CheckMK (« CRIT - 97.4% used… »), où qu'elle soit rangée. */
function outputOf(item) {
  const meta = item?.alertState?.meta || item?.meta || {};
  return item?.pluginOutput || meta.pluginOutput || meta.output || null;
}

function serviceOf(item) {
  return item?.serviceName || item?.alertState?.meta?.serviceName || item?.title || null;
}

/**
 * « Nouvelle alerte ! » : carte centrée à l'écran, lisible de loin (écran TV), sans
 * dramatiser : fond clair, la couleur de la sévérité sur le liseré et l'icône seulement,
 * une légère secousse à l'arrivée. Les alertes en rafale s'empilent, chacune part après 12 s.
 */
export default function SupervisionNewAlertPopup({
  arrivals = [],
  liveItems = [],
  n2,
  animation,
  onDismiss,
  onOpen,
}) {
  const animationClass = alertAnimationClass(animation);
  const liveById = new Map((Array.isArray(liveItems) ? liveItems : []).map((i) => [i.id, i]));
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

  if (!shown.length) return null;
  return createPortal(
    <>
      <div className={styles.stack} role="status" aria-live="assertive">
        {shown.map(({ key, item: arrived, leaving }) => {
          // L'alerte arrive parfois incomplète (flux temps réel) puis se complète au
          // rechargement de la file : on affiche toujours sa version la plus récente.
          const live = liveById.get(arrived.id);
          const item = live ? { ...arrived, ...live } : arrived;
          const output = outputOf(item);
          const critical = item.severity === "critical";
          const device = deviceOf(item);
          const service = serviceOf(item);
          const title =
            copy.titleBySeverity?.[item.severity] ||
            (critical ? "Nouvelle alerte critique !" : copy.title || "Nouvelle alerte !");
          const company = resolveQueueClientName(item, item?.equipment, item?.alertState);
          return (
            <div
              key={key}
              className={`${styles.card} ${animationClass} ${critical ? styles.critical : styles.warning} ${leaving ? styles.leaving : ""}`}
              role="alert"
            >
              <button type="button" className={styles.body} onClick={() => onOpen?.(item, key)}>
                <span className={styles.head}>
                  <span className={styles.badge} aria-hidden>
                    <Icon icon={"ph:bell-simple-fill"} />
                  </span>
                  <span className={styles.headText}>
                    <span className={styles.kicker}>{title}</span>
                    {company ? (
                      <span className={styles.company} title={copy.company || "Entreprise"}>
                        <Icon icon="ph:buildings-bold" aria-hidden />
                        <span>{company}</span>
                      </span>
                    ) : null}
                    <SupervisionAlertSource
                      alert={item}
                      variant="inline"
                      className={styles.source}
                    />
                  </span>
                </span>

                <span className={styles.content}>
                  {device ? (
                    <span className={styles.device} title={copy.device || "Périphérique"}>
                      <Icon icon="ph:hard-drives-bold" aria-hidden />
                      <span>{device}</span>
                    </span>
                  ) : null}
                  {service ? (
                    <span className={styles.service} title={copy.service || "Service"}>
                      <Icon icon="ph:pulse-bold" aria-hidden />
                      <span>{service}</span>
                    </span>
                  ) : null}
                  {output ? (
                    <span className={styles.output} title={output}>
                      {output}
                    </span>
                  ) : null}
                </span>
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
