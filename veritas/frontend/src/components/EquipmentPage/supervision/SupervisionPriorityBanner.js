import { Icon } from "@iconify/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { fetchActiveClientPriorities } from "../../../api/equipment/equipmentMonitoringAlerts";
import { useSupervisionDisplaySettings } from "../../../hooks/useSupervisionDisplaySettings";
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

function usePrefersReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduce, setReduce] = useState(() => Boolean(window.matchMedia?.(query)?.matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const onChange = () => setReduce(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);
  return reduce;
}

/**
 * Défilement façon téléscripteur : la liste passe en boucle, sans à-coup (deux copies à la
 * suite, on recule d'une copie). Seulement s'il y a plusieurs clients ou si le texte déborde.
 * Renvoie la durée d'un tour (s) et le recul (px) ; durée 0 quand le bandeau reste fixe.
 */
function useMarquee(viewportRef, copyRef, speed, count, contentKey) {
  const [loop, setLoop] = useState({ duration: 0, shift: 0 });
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const copy = copyRef.current;
    if (!viewport || !copy || !(speed > 0)) {
      setLoop({ duration: 0, shift: 0 });
      return undefined;
    }
    const measure = () => {
      copy.style.minWidth = "";
      const natural = copy.offsetWidth;
      const visible = viewport.clientWidth;
      // Une copie couvre au moins toute la largeur visible : la boucle ne laisse pas de trou.
      copy.style.minWidth = `${visible}px`;
      const overflow = natural > visible + 1;
      const shift = Math.max(natural, visible);
      setLoop(
        count > 1 || overflow ? { duration: shift / speed, shift } : { duration: 0, shift: 0 },
      );
    };
    measure();
    // On observe la zone visible seulement : la copie, elle, change de taille à chaque mesure.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    document.fonts?.ready?.then(measure).catch?.(() => {});
    return () => observer?.disconnect();
  }, [viewportRef, copyRef, speed, count, contentKey]);
  return loop;
}

/**
 * « Clients prioritaires en ce moment » : nom, motif, fin de période, consigne au survol.
 * Défile en continu (vitesse réglée dans Administration › Alertes de supervision).
 * Rien quand personne n'est en priorité.
 */
export default function SupervisionPriorityBanner({
  priorities = [],
  copy = {},
  localeTag,
  onOpenClient,
  tv = false,
}) {
  const { priorityBannerSpeed } = useSupervisionDisplaySettings();
  const reduceMotion = usePrefersReducedMotion();
  const speed = reduceMotion ? 0 : Number(priorityBannerSpeed) || 0;
  const viewportRef = useRef(null);
  const copyRef = useRef(null);
  const contentKey = priorities
    .map((p) => `${p.clientId}|${p.reason}|${p.endsOn}|${tv ? p.instructions : ""}`)
    .join("§");
  const { duration, shift } = useMarquee(
    viewportRef,
    copyRef,
    speed,
    priorities.length,
    contentKey,
  );
  if (!priorities.length) return null;
  const scrolling = speed > 0;
  const moving = scrolling && duration > 0;

  const renderItems = (interactive) =>
    priorities.map((priority) => {
      const until = (copy.until || "jusqu’au {date}").replace(
        "{date}",
        formatDay(priority.endsOn, localeTag),
      );
      const hint = [priority.reason, until, priority.instructions].filter(Boolean).join("\n");
      const name = priority.clientName || priority.clientId;
      return (
        <li key={priority.clientId} className={styles.item} title={hint}>
          {onOpenClient && !tv && interactive ? (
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
    });

  return (
    <div
      className={`${styles.banner} ${tv ? styles.bannerTv : ""} ${scrolling ? styles.bannerScroll : ""}`}
      role="status"
    >
      <span className={styles.lead}>
        <Icon icon="mdi:flag-variant" aria-hidden />
        {copy.bannerTitle || "Clients prioritaires"}
      </span>
      {scrolling ? (
        <div ref={viewportRef} className={styles.viewport}>
          <div
            className={`${styles.track} ${moving ? styles.trackMoving : ""}`}
            style={
              moving
                ? { animationDuration: `${duration}s`, "--marquee-shift": `-${shift}px` }
                : undefined
            }
          >
            <ul ref={copyRef} className={styles.list}>
              {renderItems(true)}
            </ul>
            {moving ? (
              <ul className={styles.list} aria-hidden="true">
                {renderItems(false)}
              </ul>
            ) : null}
          </div>
        </div>
      ) : (
        <ul className={styles.list}>{renderItems(true)}</ul>
      )}
    </div>
  );
}
