import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import styles from "./PlanningTourView.module.css";
import { clampZoom, fitBounds, panBy, toViewport, visibleTiles, zoomAround } from "./tourMapMath";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const DRAG_THRESHOLD_PX = 4;

function tileUrl(tile) {
  return TILE_URL.replace("{z}", String(tile.z))
    .replace("{x}", String(tile.x))
    .replace("{y}", String(tile.y));
}

/**
 * Map of the round: OpenStreetMap tiles, the route in order (dashed back to the departure),
 * numbered stops, and the located tickets still to schedule as small pins.
 *
 * `fitKey` changes when the set of places changes: the map then frames them again; in
 * between, the user's pan and zoom are kept.
 */
export default function TourMap({
  origin,
  stops,
  candidates = [],
  returnToStart,
  selectedKey,
  highlightedCandidateKey,
  onSelectStop,
  onSelectCandidate,
  onAddCandidate,
  fitKey,
  copy,
}) {
  const containerRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [popupKey, setPopupKey] = useState(null);
  const dragRef = useRef(null);
  const fittedKeyRef = useRef(null);

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    const update = () => {
      const rect = node.getBoundingClientRect();
      setSize((prev) =>
        Math.round(prev.width) === Math.round(rect.width) &&
        Math.round(prev.height) === Math.round(rect.height)
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const routePoints = useMemo(() => {
    const points = [];
    if (origin) points.push(origin);
    stops.forEach((stop) => points.push(stop));
    return points;
  }, [origin, stops]);

  const fitTo = useCallback(
    (points) => {
      if (!size.width || !size.height) return;
      setView(fitBounds(points, size.width, size.height));
    },
    [size.width, size.height],
  );

  // Frame the round when its places change (or when the map gets its size).
  useEffect(() => {
    if (!size.width || !size.height) return;
    const key = `${fitKey}|${size.width > 0}`;
    if (fittedKeyRef.current === key && view) return;
    fittedKeyRef.current = key;
    fitTo(routePoints.length ? routePoints : candidates);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only on a new fitKey
  }, [fitKey, size.width, size.height]);

  // Bring the selected stop into view when it is outside.
  useEffect(() => {
    if (!view || !selectedKey || !size.width) return;
    const stop = stops.find((entry) => entry.key === selectedKey);
    if (!stop) return;
    const { x, y } = toViewport(stop, view.center, view.zoom, size.width, size.height);
    const margin = 30;
    if (x < margin || y < margin || x > size.width - margin || y > size.height - margin) {
      setView((prev) =>
        prev
          ? { center: { latitude: stop.latitude, longitude: stop.longitude }, zoom: prev.zoom }
          : prev,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the selection changes
  }, [selectedKey]);

  const zoomBy = useCallback(
    (delta, anchor) => {
      setView((prev) => {
        if (!prev) return prev;
        const ax = anchor?.x ?? size.width / 2;
        const ay = anchor?.y ?? size.height / 2;
        return zoomAround(
          prev.center,
          prev.zoom,
          prev.zoom + delta,
          ax,
          ay,
          size.width,
          size.height,
        );
      });
    },
    [size.width, size.height],
  );

  // Wheel zoom (non-passive listener so the page does not scroll under the map).
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const step = Math.max(-1, Math.min(1, -event.deltaY / 240));
      if (!step) return;
      zoomBy(step, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const onPointerDown = (event) => {
    if (event.button !== 0 || event.target.closest("[data-map-interactive]")) return;
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false, id: event.pointerId };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    if (!drag.moved) setDragging(true);
    drag.moved = true;
    drag.x = event.clientX;
    drag.y = event.clientY;
    setView((prev) =>
      prev ? { center: panBy(prev.center, prev.zoom, dx, dy), zoom: prev.zoom } : prev,
    );
  };
  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (!drag.moved) setPopupKey(null);
  };
  const onDoubleClick = (event) => {
    if (event.target.closest("[data-map-interactive]")) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomBy(1, { x: event.clientX - rect.left, y: event.clientY - rect.top });
  };
  const onKeyDown = (event) => {
    if (!view) return;
    const pan = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[
      event.key
    ];
    if (pan) {
      event.preventDefault();
      setView((prev) =>
        prev ? { center: panBy(prev.center, prev.zoom, pan[0], pan[1]), zoom: prev.zoom } : prev,
      );
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomBy(1);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomBy(-1);
    }
  };

  const ready = Boolean(view && size.width && size.height);
  const position = (point) =>
    ready ? toViewport(point, view.center, view.zoom, size.width, size.height) : { x: 0, y: 0 };
  const tiles = ready ? visibleTiles(view.center, view.zoom, size.width, size.height) : [];

  const routeLine = ready ? routePoints.map(position) : [];
  const returnLine =
    ready && returnToStart && origin && stops.length
      ? [position(stops[stops.length - 1]), position(origin)]
      : null;
  const popupCandidate = popupKey ? candidates.find((entry) => entry.key === popupKey) : null;

  return (
    <div
      ref={containerRef}
      className={`${styles.map} ${dragging ? styles.mapDragging : ""}`}
      role="region"
      aria-label={copy.aria}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    >
      {tiles.map((tile) => (
        <img
          key={tile.key}
          className={styles.tile}
          src={tileUrl(tile)}
          alt=""
          draggable={false}
          decoding="async"
          style={{
            left: Math.round(tile.left),
            top: Math.round(tile.top),
            width: Math.ceil(tile.size) + 1,
            height: Math.ceil(tile.size) + 1,
          }}
        />
      ))}

      {ready && (
        <svg className={styles.mapSvg} aria-hidden>
          {routeLine.length > 1 && (
            <polyline
              points={routeLine.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke="var(--msp-accent, #2563eb)"
              strokeWidth="3.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity="0.85"
            />
          )}
          {returnLine && (
            <polyline
              points={returnLine.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke="var(--msp-accent, #2563eb)"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              opacity="0.7"
            />
          )}
        </svg>
      )}

      {ready &&
        candidates.map((candidate) => {
          const { x, y } = position(candidate);
          const active = candidate.key === highlightedCandidateKey || candidate.key === popupKey;
          return (
            <button
              key={`c-${candidate.key}`}
              type="button"
              data-map-interactive
              className={`${styles.marker} ${styles.markerCandidate} ${active ? styles.markerCandidateActive : ""}`}
              style={{ left: x, top: y }}
              title={candidate.title}
              aria-label={candidate.title}
              onClick={() => {
                setPopupKey((prev) => (prev === candidate.key ? null : candidate.key));
                onSelectCandidate?.(candidate.key);
              }}
            />
          );
        })}

      {ready && origin && (
        <span
          className={`${styles.marker} ${styles.markerStart}`}
          style={{ left: position(origin).x, top: position(origin).y }}
          title={origin.label || copy.departure}
        >
          <Icon icon="mdi:home-variant" aria-hidden />
        </span>
      )}

      {ready &&
        stops.map((stop) => {
          const { x, y } = position(stop);
          const statusClass =
            stop.status === "done"
              ? styles.markerDone
              : stop.status === "skipped"
                ? styles.markerSkipped
                : "";
          return (
            <button
              key={stop.key}
              type="button"
              data-map-interactive
              className={`${styles.marker} ${statusClass} ${stop.key === selectedKey ? styles.markerSelected : ""}`}
              style={{ left: x, top: y }}
              title={stop.label}
              aria-label={`${stop.number}. ${stop.label}`}
              onClick={() => onSelectStop?.(stop.key)}
            >
              {stop.number}
            </button>
          );
        })}

      {ready && popupCandidate && (
        <div
          className={styles.mapPopup}
          data-map-interactive
          style={{ left: position(popupCandidate).x, top: position(popupCandidate).y }}
        >
          <span className={styles.mapPopupTitle}>{popupCandidate.title}</span>
          {popupCandidate.subtitle ? (
            <span className={styles.mapPopupSub}>{popupCandidate.subtitle}</span>
          ) : null}
          <span className={styles.mapPopupActions}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnSmall}`}
              onClick={() => setPopupKey(null)}
            >
              {copy.close}
            </button>
            {onAddCandidate ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.btnSmall} ${styles.btnPrimary}`}
                onClick={() => {
                  onAddCandidate(popupCandidate.key);
                  setPopupKey(null);
                }}
              >
                <Icon icon="mdi:plus" aria-hidden />
                {copy.addToTour}
              </button>
            ) : null}
          </span>
        </div>
      )}

      {!routePoints.length && !candidates.length ? (
        <span className={styles.mapEmpty}>{copy.noPoints}</span>
      ) : null}

      <div className={styles.mapControls} data-map-interactive>
        <button
          type="button"
          className={styles.mapControlBtn}
          onClick={() => zoomBy(1)}
          aria-label={copy.zoomIn}
          title={copy.zoomIn}
          disabled={!ready || clampZoom(view.zoom + 1) === view.zoom}
        >
          <Icon icon="mdi:plus" aria-hidden />
        </button>
        <button
          type="button"
          className={styles.mapControlBtn}
          onClick={() => zoomBy(-1)}
          aria-label={copy.zoomOut}
          title={copy.zoomOut}
          disabled={!ready || clampZoom(view.zoom - 1) === view.zoom}
        >
          <Icon icon="mdi:minus" aria-hidden />
        </button>
        <button
          type="button"
          className={styles.mapControlBtn}
          onClick={() => fitTo(routePoints.length ? routePoints : candidates)}
          aria-label={copy.fit}
          title={copy.fit}
        >
          <Icon icon="mdi:fit-to-screen-outline" aria-hidden />
        </button>
      </div>

      <span className={styles.mapAttribution} data-map-interactive>
        ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          OpenStreetMap
        </a>
      </span>
    </div>
  );
}
