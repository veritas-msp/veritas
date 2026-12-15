import { Icon } from "@iconify/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { fetchSupervisionAlertsHistoryPage } from "../../../api/supervision/supervisionAlerts";
import { DAY_MS, computeLast24hKpis, computeTvKpis, historySortMs } from "./supervisionTvKpis";
import { formatAge } from "./supervisionViews";

import styles from "./SupervisionTvView.module.css";

/** Rafraîchissement des indicateurs 24 h (l'historique, lui, ne pousse rien). */
const LAST_24H_EVERY_MS = 2 * 60 * 1000;
/** L'historique se lit par pages de 500 : au-delà de 4 pages, la journée est déjà bien remplie. */
const HISTORY_PAGE_SIZE = 500;
const HISTORY_MAX_PAGES = 4;

/** Pause entre deux défilements de la file, et à chaque extrémité. */
const SCROLL_EVERY_MS = 9000;
/** Écran tactile : après un toucher, la file ne défile plus seule pendant ce délai. */
const TOUCH_HOLD_MS = 45 * 1000;
/** Volet d'une alerte laissé ouvert sans qu'on y touche : il se referme seul. */
const DETAIL_IDLE_MS = 2 * 60 * 1000;
/** Glisser vers la droite d'au moins cette distance (px) referme le volet. */
const SWIPE_CLOSE_PX = 90;

function useNow(everyMs = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/**
 * Alertes des 24 dernières heures, tous statuts : l'historique est trié de la plus récente à
 * la plus ancienne, on s'arrête dès qu'une page sort de la fenêtre.
 */
function useLast24hAlerts() {
  const [alerts, setAlerts] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const since = Date.now() - DAY_MS;
        const collected = [];
        for (let page = 0; page < HISTORY_MAX_PAGES; page += 1) {
          const { alerts: batch } = await fetchSupervisionAlertsHistoryPage({
            status: "all",
            limit: HISTORY_PAGE_SIZE,
            offset: page * HISTORY_PAGE_SIZE,
            signal: controller.signal,
          });
          collected.push(...batch);
          const last = batch[batch.length - 1];
          if (batch.length < HISTORY_PAGE_SIZE || !last || (historySortMs(last) ?? 0) < since) {
            break;
          }
        }
        setAlerts(collected);
      } catch {
        // Historique indisponible : les tuiles 24 h restent sur « — ».
      }
    };
    load();
    const timer = setInterval(load, LAST_24H_EVERY_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  return alerts;
}

/** Garde l'écran allumé tant que le mode TV est ouvert (si le navigateur le permet). */
function useWakeLock() {
  useEffect(() => {
    let lock = null;
    let cancelled = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock?.request?.("screen");
        if (cancelled) lock?.release?.();
      } catch {
        // Refusé (onglet caché, navigateur sans Wake Lock) : l'écran suit ses propres réglages.
      }
    };
    request();
    // Le verrou tombe quand l'onglet est caché : on le reprend au retour.
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release?.().catch?.(() => {});
    };
  }, []);
}

/**
 * Fait défiler la file d'un écran à l'autre, puis revient en haut. `isHeld()` le suspend :
 * volet ouvert, ou quelqu'un vient de toucher l'écran (il lit, on ne lui retire pas la ligne).
 */
function useAutoScroll(containerRef, isHeld) {
  useEffect(() => {
    const timer = setInterval(() => {
      if (isHeld?.()) return;
      const scroller = containerRef.current?.querySelector("[data-tv-scroll]");
      if (!scroller) return;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max <= 4) return;
      const atEnd = scroller.scrollTop >= max - 4;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      scroller.scrollTo({
        top: atEnd ? 0 : Math.min(max, scroller.scrollTop + scroller.clientHeight * 0.85),
        behavior: reduce ? "auto" : "smooth",
      });
    }, SCROLL_EVERY_MS);
    return () => clearInterval(timer);
  }, [containerRef, isHeld]);
}

/**
 * Glisser le volet vers la droite pour le refermer (écran tactile). Les zones où l'on fait
 * défiler ou sélectionner du texte (sortie de la sonde, champs) ne déclenchent rien.
 */
function useSwipeToClose(onClose) {
  const startRef = useRef(null);
  return {
    onPointerDown: (event) => {
      if (event.pointerType !== "touch") return;
      if (event.target.closest?.("pre, input, textarea, select, canvas, [data-tv-no-swipe]")) {
        return;
      }
      startRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    },
    onPointerUp: (event) => {
      const start = startRef.current;
      startRef.current = null;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = Math.abs(event.clientY - start.y);
      if (dx >= SWIPE_CLOSE_PX && dy < dx * 0.6) onClose?.();
    },
    onPointerCancel: () => {
      startRef.current = null;
    },
  };
}

/**
 * Mode TV du centre de supervision : plein écran, gros caractères, compteurs et heure en
 * tête, la file défile seule. Échap (ou le bouton) le referme.
 *
 * Écran tactile : toucher une alerte ouvre son volet sur la droite (glisser vers la droite,
 * toucher à côté ou Échap le referme ; sans y toucher, il se referme seul au bout de 2 min).
 */
export default function SupervisionTvView({
  copy = {},
  title,
  counts = {},
  syncLabel = "",
  syncLate = false,
  /** Aucune alerte affichée : grand message « tout est au vert ». */
  empty = false,
  /** Alertes affichées : base des indicateurs de l'instant. */
  items = [],
  /** Bandeau « clients prioritaires », sous les indicateurs. */
  priorityBanner = null,
  /** Unités de durée (« min », « h », « j »). */
  ageUnits = {},
  localeTag,
  onExit,
  /** Volet de l'alerte touchée (rendu dans le plein écran), ou null. */
  detail = null,
  onCloseDetail,
  /**
   * Une fenêtre est ouverte par-dessus (suivi, pause) : Échap est pour elle, et le volet ne
   * se referme pas tout seul pendant qu'on y écrit.
   */
  holdDetail = false,
  /**
   * Reçoit le calque plein écran (null à la sortie) : les fenêtres de la page s'y ouvrent,
   * sinon le navigateur ne les montre pas tant que le calque est en plein écran.
   */
  onRootNode,
  children,
}) {
  const rootRef = useRef(null);
  const now = useNow();
  // Dernier toucher (doigt, souris, molette, clavier) : suspend le défilement automatique.
  const lastTouchRef = useRef(0);
  const detailOpen = Boolean(detail);
  const stateRef = useRef({ detailOpen, holdDetail, onCloseDetail });
  stateRef.current = { detailOpen, holdDetail, onCloseDetail };
  const isHeld = useCallback(
    () =>
      stateRef.current.detailOpen ||
      stateRef.current.holdDetail ||
      Date.now() - lastTouchRef.current < TOUCH_HOLD_MS,
    [],
  );
  const swipe = useSwipeToClose(() => stateRef.current.onCloseDetail?.());
  const clock = new Date(now).toLocaleTimeString(localeTag || undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const history = useLast24hAlerts();
  const day = history ? computeLast24hKpis(history, now) : null;
  const k = copy.kpi || {};
  const age = (minutes) => (minutes == null ? "—" : formatAge(Math.round(minutes), ageUnits));
  const kpis = computeTvKpis(items, now);
  const nowTiles = [
    {
      key: "toTake",
      icon: "mdi:hand-back-right-outline",
      value: kpis.toTake,
      label: k.toTake || "À prendre",
      tone: kpis.toTake > 0 ? "alert" : "ok",
    },
    {
      key: "oldest",
      icon: "mdi:timer-sand",
      value: age(kpis.oldestToTakeMinutes),
      label: k.oldest || "Attente max",
      title: k.oldestHint,
      tone: kpis.oldestToTakeMinutes >= 30 ? "alert" : "neutral",
    },
    {
      key: "inProgress",
      icon: "mdi:account-wrench-outline",
      value: kpis.inProgress,
      label: k.inProgress || "En cours",
    },
  ];
  // Le volume et la réactivité de l'équipe sur 24 h (délais médians).
  const dayTiles = [
    {
      key: "raised",
      icon: "mdi:bell-plus-outline",
      value: day ? day.raised : "—",
      label: k.raised || "Alertes",
    },
    {
      key: "closed",
      icon: "mdi:check-circle-outline",
      value: day ? day.closed : "—",
      label: k.closed || "Résolues",
      title:
        day && day.selfCleared
          ? (k.selfCleared || "dont {count} retombées seules").replace(
              "{count}",
              String(day.selfCleared),
            )
          : undefined,
      tone: "ok",
    },
    {
      key: "pickup",
      icon: "mdi:run-fast",
      value: day ? age(day.pickupMedianMinutes) : "—",
      label: k.pickup || "Délai de prise en charge",
      title: k.medianHint,
      // Tendance sur 24 h : une indication, pas une alarme.
      tone: day?.pickupMedianMinutes >= 30 ? "watch" : "neutral",
    },
    {
      key: "resolve",
      icon: "mdi:timer-check-outline",
      value: day ? age(day.resolveMedianMinutes) : "—",
      label: k.resolve || "Délai de résolution",
      title: k.medianHint,
    },
  ];
  const renderTile = (tile) => (
    <div
      key={tile.key}
      title={tile.title || undefined}
      className={`${styles.kpi} ${styles[`kpi_${tile.tone}`] || ""}`}
    >
      <Icon icon={tile.icon} aria-hidden />
      <strong title={typeof tile.value === "string" ? tile.value : undefined}>{tile.value}</strong>
      <span>
        {tile.label}
        {tile.hint ? <em className={styles.kpiHint}> · {tile.hint}</em> : null}
      </span>
    </div>
  );
  useWakeLock();
  useAutoScroll(rootRef, isHeld);

  useEffect(() => {
    onRootNode?.(rootRef.current);
    return () => onRootNode?.(null);
  }, [onRootNode]);

  // Tout toucher compte, y compris dans le volet et les fenêtres ouvertes dans le calque.
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const touched = () => {
      lastTouchRef.current = Date.now();
    };
    const events = ["pointerdown", "wheel", "keydown", "input"];
    events.forEach((name) => node.addEventListener(name, touched, { passive: true }));
    return () => events.forEach((name) => node.removeEventListener(name, touched));
  }, []);

  // Volet oublié ouvert : l'écran mural revient de lui-même à la file.
  useEffect(() => {
    if (!detailOpen) return undefined;
    lastTouchRef.current = Date.now();
    const timer = setInterval(() => {
      const { holdDetail: held, onCloseDetail: close } = stateRef.current;
      if (!held && Date.now() - lastTouchRef.current >= DETAIL_IDLE_MS) close?.();
    }, 5000);
    return () => clearInterval(timer);
  }, [detailOpen]);

  // Plein écran sur le calque lui-même ; sans l'API, il couvre quand même toute la fenêtre.
  useEffect(() => {
    const node = rootRef.current;
    node?.requestFullscreen?.().catch?.(() => {});
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) onExit?.();
    };
    // Échap : d'abord la fenêtre ouverte (elle se ferme seule), puis le volet, puis le mode TV.
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      const { detailOpen: open, holdDetail: held, onCloseDetail: close } = stateRef.current;
      if (held) return;
      if (open) close?.();
      else onExit?.();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("keydown", onKey);
      if (document.fullscreenElement === node) document.exitFullscreen?.().catch?.(() => {});
    };
  }, [onExit]);

  const critical = Number(counts.critical) || 0;
  const warning = Number(counts.warning) || 0;
  const allClear = Boolean(empty);

  // Rendu à la racine du document : rien de la page (menu, onglets) ne passe au-dessus.
  return createPortal(
    <div ref={rootRef} className={styles.tv} role="dialog" aria-modal="true" aria-label={title}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <Icon icon="mdi:radar" aria-hidden />
          <span>{title}</span>
        </div>
        <div className={styles.counts}>
          <span
            className={`${styles.count} ${styles.countCritical} ${critical ? "" : styles.countZero}`}
          >
            <Icon icon="mdi:alert-octagon" aria-hidden />
            <strong>{critical}</strong>
            <span>{copy.critical || "Critiques"}</span>
          </span>
          <span
            className={`${styles.count} ${styles.countWarning} ${warning ? "" : styles.countZero}`}
          >
            <Icon icon="mdi:alert" aria-hidden />
            <strong>{warning}</strong>
            <span>{copy.warning || "Avertissements"}</span>
          </span>
        </div>
        <div className={styles.meta}>
          {syncLabel ? (
            <span className={`${styles.sync} ${syncLate ? styles.syncLate : ""}`}>
              <Icon icon={syncLate ? "mdi:cloud-alert" : "mdi:cloud-check-outline"} aria-hidden />
              {syncLabel}
            </span>
          ) : null}
          <time className={styles.clock}>{clock}</time>
          <button
            type="button"
            className={styles.exit}
            onClick={() => onExit?.()}
            aria-label={copy.exit || "Quitter le mode TV"}
            title={copy.exitHint || copy.exit}
          >
            <Icon icon="mdi:fullscreen-exit" aria-hidden />
          </button>
        </div>
      </header>
      <div className={styles.kpiBands}>
        <section className={styles.kpiBand} aria-label={k.nowTitle || "Maintenant"}>
          <h2 className={styles.kpiBandTitle}>{k.nowTitle || "Maintenant"}</h2>
          <div className={styles.kpis}>{nowTiles.map(renderTile)}</div>
        </section>
        <section className={styles.kpiBand} aria-label={k.dayTitle || "24 dernières heures"}>
          <h2 className={styles.kpiBandTitle}>
            {k.dayTitle || "24 dernières heures"} · {k.medianNote || "délais médians"}
          </h2>
          <div className={styles.kpis}>{dayTiles.map(renderTile)}</div>
        </section>
      </div>
      {priorityBanner}
      <div className={styles.body}>
        {allClear ? (
          <div className={styles.allClear}>
            <Icon icon="mdi:check-circle-outline" aria-hidden />
            <strong>{copy.allClear || "Tout est au vert"}</strong>
            <span>{copy.allClearHint || "Aucune alerte en cours."}</span>
          </div>
        ) : (
          children
        )}
      </div>
      {detail ? (
        <div className={styles.detailLayer}>
          {/* Toucher à côté du volet le referme. */}
          <div className={styles.detailScrim} aria-hidden onClick={() => onCloseDetail?.()} />
          <div className={styles.detailDrawer} {...swipe}>
            {detail}
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
