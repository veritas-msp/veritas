import { Icon } from "@iconify/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { interpolate } from "../../../i18n/translate";
import { resolveQueueClientName } from "./supervisionQueueUtils";
import { normalizeResolvedNotice } from "./resolvedNoticeSettings";
import styles from "./SupervisionResolvedNotice.module.css";

const MAX_VISIBLE = 4;

function deviceOf(item) {
  return item?.equipment?.name || item?.alertState?.meta?.equipmentName || item?.hostName || null;
}

function serviceOf(item) {
  return item?.serviceName || item?.alertState?.meta?.serviceName || item?.title || null;
}

function sideOf(position) {
  return String(position || "").endsWith("left") ? "left" : "right";
}

/** Classes d'apparition et de sortie : on glisse depuis le bord le plus proche. */
function motionClass(animation, position, leaving) {
  const side = sideOf(position);
  if (leaving) {
    return animation === "slide"
      ? side === "left"
        ? styles.leaveLeft
        : styles.leaveRight
      : styles.leaveFade;
  }
  if (animation === "slide") return side === "left" ? styles.slideLeft : styles.slideRight;
  if (animation === "fade") return styles.fade;
  return "";
}

/**
 * Carte « Alerte résolue » : flèche verte sortante, le périphérique et le service retombés,
 * l'entreprise. Partagée avec l'aperçu de l'administration.
 */
export function ResolvedNoticeCard({
  item,
  copy = {},
  durationMs,
  animation = "slide",
  position = "bottom-right",
  leaving = false,
  timeLabel = null,
  onDismiss,
}) {
  const device = deviceOf(item);
  const service = serviceOf(item);
  const company = resolveQueueClientName(item, item?.equipment, item?.alertState);
  return (
    <div className={`${styles.card} ${motionClass(animation, position, leaving)}`} role="status">
      <span className={styles.badge} aria-hidden>
        <Icon icon="ph:arrow-up-right-bold" />
      </span>
      <span className={styles.text}>
        <span className={styles.kicker}>
          {copy.title || "Alerte résolue"}
          {timeLabel ? <span className={styles.time}>{timeLabel}</span> : null}
        </span>
        <span className={styles.what} title={[device, service].filter(Boolean).join(" — ")}>
          {device ? <strong>{device}</strong> : null}
          {device && service && service !== device ? " — " : null}
          {service && service !== device ? service : null}
        </span>
        {company ? <span className={styles.company}>{company}</span> : null}
      </span>
      {onDismiss ? (
        <button
          type="button"
          className={styles.close}
          onClick={onDismiss}
          aria-label={copy.close || "Fermer"}
        >
          <Icon icon="mdi:close" aria-hidden />
        </button>
      ) : null}
      {durationMs ? (
        <span className={styles.timer} style={{ animationDuration: `${durationMs}ms` }} />
      ) : null}
    </div>
  );
}

/**
 * Avis discrets des alertes qui retombent, empilés dans le coin choisi dans Administration ›
 * Paramètres des alertes (en bas à droite par défaut). Chacun repart seul au bout du délai.
 */
export default function SupervisionResolvedNotice({
  notices = [],
  settings,
  copy = {},
  localeTag,
  onDismiss,
}) {
  const s = normalizeResolvedNotice(settings);
  const durationMs = s.durationSeconds * 1000;

  useEffect(() => {
    if (!notices.length) return undefined;
    const timers = notices
      .filter((entry) => !entry.leaving)
      .map((entry) =>
        setTimeout(() => onDismiss?.(entry.key), Math.max(0, entry.at + durationMs - Date.now())),
      );
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [notices, durationMs, onDismiss]);

  if (!notices.length) return null;
  const shown = notices.slice(0, MAX_VISIBLE);
  const hidden = notices.length - shown.length;
  const top = s.position.startsWith("top");
  return createPortal(
    <div
      className={`${styles.stack} ${styles[s.position] || ""} ${top ? styles.stackTop : styles.stackBottom}`}
      aria-live="polite"
    >
      {shown.map(({ key, item, at, leaving }) => (
        <ResolvedNoticeCard
          key={key}
          item={item}
          copy={copy}
          durationMs={durationMs}
          animation={s.animation}
          position={s.position}
          leaving={leaving}
          timeLabel={new Date(at).toLocaleTimeString(localeTag || undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
          onDismiss={() => onDismiss?.(key)}
        />
      ))}
      {hidden > 0 ? (
        <div className={styles.more}>
          {interpolate(copy.more || "+{count}", { count: String(hidden) })}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
