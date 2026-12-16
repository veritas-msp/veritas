import { useEffect, useState } from "react";

import {
  fetchCheckmkServiceSparkline,
  fetchProxmoxAlertSparkline,
} from "../../../api/supervision/checkmkAssistant";
import { formatMetricValue } from "./SupervisionAlertMetrics";
import { useVeritasEdition } from "../../../hooks/useVeritasEdition";
import styles from "./SupervisionAlertSparkline.module.css";

const WIDTH = 80;
const HEIGHT = 26;
const TTL_MS = 60 * 1000;
const cache = new Map();

/** One request per service and per minute, shared by every row that shows it. */
function loadSparkline(host, service, queueItemId) {
  // Proxmox storage alerts read the trend from Proxmox; the others from Checkmk.
  const proxmox = String(queueItemId || "").startsWith("pve:");
  const key = proxmox ? queueItemId : `${host}\u0000${service}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  const promise = (
    proxmox
      ? fetchProxmoxAlertSparkline(queueItemId)
      : fetchCheckmkServiceSparkline({ host, service })
  ).catch(() => null);
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

function levelOf(data) {
  if (data.crit !== null && data.value >= data.crit) return "crit";
  if (data.warn !== null && data.value >= data.warn) return "warn";
  return "ok";
}

function buildPaths(points, warn) {
  const values = points.map((p) => p[1]);
  const top = Math.max(...values, warn ?? 0) * 1.1 || 1;
  const t0 = points[0][0];
  const span = points[points.length - 1][0] - t0 || 1;
  const x = (t) => ((t - t0) / span) * WIDTH;
  const y = (v) => HEIGHT - 1 - (v / top) * (HEIGHT - 2);
  const line = points.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`);
  return {
    line: line.join(""),
    area: `${line.join("")}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`,
    warnY: warn !== null && warn !== undefined ? y(warn) : null,
  };
}

/**
 * Last 6 hours of the metric behind a Checkmk alert, drawn small in the alert row,
 * with its current value and the warning threshold dashed.
 */
export default function SupervisionAlertSparkline({
  hostName,
  serviceName,
  queueItemId,
  label,
  /** Affiché quand il n'y a pas de courbe (une fois le chargement fini). */
  fallback = null,
}) {
  const [data, setData] = useState(null);
  const [loaded, setLoaded] = useState(false);
  // Checkmk and Proxmox are Pro integrations: no curve to ask for in Community.
  const { isCommunity, loaded: editionLoaded } = useVeritasEdition();

  useEffect(() => {
    if (!editionLoaded) return undefined;
    if (isCommunity) {
      setData(null);
      setLoaded(true);
      return undefined;
    }
    let cancelled = false;
    loadSparkline(hostName, serviceName, queueItemId).then((result) => {
      if (cancelled) return;
      setData(result);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [hostName, serviceName, queueItemId, editionLoaded, isCommunity]);

  if (!data?.metric || !Array.isArray(data.points) || data.points.length < 2) {
    return loaded ? fallback : null;
  }
  const level = levelOf(data);
  const { line, area, warnY } = buildPaths(data.points, data.warn);
  const value = formatMetricValue(data.metric, data.unit, data.value, serviceName);

  return (
    <span className={`${styles.spark} ${styles[`level_${level}`]}`} title={label} aria-hidden>
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        <path d={area} className={styles.area} />
        {warnY !== null ? (
          <line x1="0" x2={WIDTH} y1={warnY} y2={warnY} className={styles.warn} />
        ) : null}
        <path d={line} className={styles.line} />
      </svg>
      <span className={styles.value}>{value}</span>
    </span>
  );
}
