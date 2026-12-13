import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { fetchCheckmkServiceInsight } from "../../../api/supervision/checkmkAssistant";
import { interpolate } from "../../../i18n/translate";
import { UiKitSlidingIndicator } from "../../UiKit";
import styles from "./SupervisionAlertMetrics.module.css";

const PERIODS = [1, 6, 24, 168];
const MEASURES_SHOWN = 8;
const TECHNICAL =
  /^(execution_time|user_time|system_time|children_user_time|children_system_time|cmk_time_\w+)$/;

const LABELS = {
  fr: {
    mem_used: "Mémoire utilisée",
    mem_used_percent: "Mémoire utilisée (%)",
    mem_lnx_page_tables: "Tables de pages",
    mem_lnx_shmem: "Mémoire partagée",
    swap_used: "Swap utilisé",
    util: "Utilisation CPU",
    load1: "Charge (1 min)",
    load5: "Charge (5 min)",
    load15: "Charge (15 min)",
    fs_used: "Espace utilisé",
    fs_used_percent: "Espace utilisé (%)",
    fs_free: "Espace libre",
    fs_size: "Taille",
    inodes_used: "Inodes utilisés",
    uptime: "Temps de fonctionnement",
    disk_utilization: "Occupation disque",
    disk_read_throughput: "Lecture disque",
    disk_write_throughput: "Écriture disque",
    in: "Entrant",
    out: "Sortant",
  },
  en: {
    mem_used: "Memory used",
    mem_used_percent: "Memory used (%)",
    mem_lnx_page_tables: "Page tables",
    mem_lnx_shmem: "Shared memory",
    swap_used: "Swap used",
    util: "CPU utilisation",
    load1: "Load (1 min)",
    load5: "Load (5 min)",
    load15: "Load (15 min)",
    fs_used: "Space used",
    fs_used_percent: "Space used (%)",
    fs_free: "Free space",
    fs_size: "Size",
    inodes_used: "Inodes used",
    uptime: "Uptime",
    disk_utilization: "Disk busy",
    disk_read_throughput: "Disk read",
    disk_write_throughput: "Disk write",
    in: "Inbound",
    out: "Outbound",
  },
};

function metricLabel(name, localeTag) {
  const lang = String(localeTag || "fr")
    .toLowerCase()
    .startsWith("fr")
    ? "fr"
    : "en";
  if (LABELS[lang][name]) return LABELS[lang][name];
  const text = String(name).replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatBytes(bytes) {
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let value = Math.abs(bytes);
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${(Math.sign(bytes) * value).toFixed(value >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days > 0) return `${days} j ${hours} h`;
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

function round(value) {
  const abs = Math.abs(value);
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 10) return value.toFixed(1);
  return value.toFixed(2).replace(/\.?0+$/, "");
}

/** Readable value for a Checkmk metric: %, bytes, durations or a plain number. */
export function formatMetricValue(name, unit, value, serviceName = "") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const v = Number(value);
  // The Memory service reports its many counters (active, cached, slab…) in bytes.
  const memoryService = /memory/i.test(serviceName);
  if (unit === "%" || /percent|^util$|utilization/.test(name)) return `${round(v)} %`;
  if (name === "uptime") return formatDuration(v);
  if (/throughput/.test(name)) return `${formatBytes(v)}/s`;
  if (/^(in|out)$/.test(name)) return `${formatBytes(v)}/s`;
  if (/^fs_(used|free|size)$/.test(name)) return formatBytes(v * 1024 * 1024);
  if (unit === "B" || /^(mem_|swap_)/.test(name) || (memoryService && !unit)) {
    return formatBytes(v);
  }
  if (unit === "s" || /_wait$|_time$/.test(name)) return `${round(v)} s`;
  return `${round(v)}${unit ? ` ${unit}` : ""}`;
}

function levelOf(metric) {
  if (metric.crit !== null && metric.value >= metric.crit) return "crit";
  if (metric.warn !== null && metric.value >= metric.warn) return "warn";
  return "ok";
}

/** Fill of the gauge, 0–100, when the metric has a known ceiling. */
function gaugePercent(metric) {
  if (metric.unit === "%" || /percent|^util$/.test(metric.name)) {
    return Math.min(100, Math.max(0, metric.value));
  }
  if (metric.max && metric.max > 0) return Math.min(100, (metric.value / metric.max) * 100);
  return null;
}

function timeTick(hours, localeTag) {
  return (seconds) => {
    const date = new Date(seconds * 1000);
    return hours > 24
      ? date.toLocaleDateString(localeTag, { day: "2-digit", month: "2-digit" })
      : date.toLocaleTimeString(localeTag, { hour: "2-digit", minute: "2-digit" });
  };
}

/**
 * L'historique Checkmk peut venir dans une autre unité que la valeur courante (fs_used :
 * octets dans le graphe, Mo dans les perf data). On ramène les points à l'unité courante
 * quand l'écart vaut 1024 ou 1024², sinon l'axe affiche des « To » pour quelques Go.
 */
export function historyScale(points, currentValue) {
  const last = points.length ? Number(points[points.length - 1][1]) : NaN;
  const cur = Number(currentValue);
  if (!Number.isFinite(last) || !Number.isFinite(cur) || last <= 0 || cur <= 0) return 1;
  const exp = Math.log2(last / cur);
  if (Math.abs(exp - 20) < 1.5) return 1 / 1048576;
  if (Math.abs(exp - 10) < 1.5) return 1 / 1024;
  return 1;
}

function MetricChart({ series, current, hours, localeTag, d, serviceName }) {
  const scale = historyScale(series.points, current?.value);
  const data = series.points.map(([t, v]) => ({ t, v: v == null ? v : v * scale }));
  const level = current ? levelOf(current) : "ok";
  const format = (v) => formatMetricValue(series.metric, series.unit, v, serviceName);
  return (
    <div className={styles.chartCard}>
      <div className={styles.chartHead}>
        <span className={styles.chartLabel}>{metricLabel(series.metric, localeTag)}</span>
        {current ? (
          <span className={`${styles.chartValue} ${styles[`level_${level}`]}`}>
            {format(current.value)}
          </span>
        ) : null}
      </div>
      {data.length > 1 ? (
        <div className={styles.chart}>
          <ResponsiveContainer width="100%" height={110}>
            <AreaChart data={data} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={`fill-${series.metric}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--msp-accent, #2b5fab)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--msp-accent, #2b5fab)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="var(--msp-border, #dbe3ee)"
                strokeOpacity={0.6}
              />
              <XAxis
                dataKey="t"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={timeTick(hours, localeTag)}
                tick={{ fontSize: 10, fill: "var(--msp-muted, #5c6b82)" }}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
              />
              <YAxis
                width={58}
                tickFormatter={format}
                tick={{ fontSize: 10, fill: "var(--msp-muted, #5c6b82)" }}
                tickLine={false}
                axisLine={false}
                domain={[0, "auto"]}
              />
              <Tooltip
                formatter={(v) => [format(v), metricLabel(series.metric, localeTag)]}
                labelFormatter={(t) =>
                  new Date(t * 1000).toLocaleString(localeTag, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })
                }
                contentStyle={{
                  fontSize: 12,
                  borderRadius: 8,
                  background: "var(--msp-surface, #fff)",
                  border: "1px solid var(--msp-border, #dbe3ee)",
                  color: "var(--msp-text, #1c2b42)",
                  boxShadow: "0 6px 18px rgba(0, 0, 0, 0.25)",
                }}
                labelStyle={{ color: "var(--msp-muted, #5c6b82)", marginBottom: 2 }}
                itemStyle={{ color: "var(--msp-text, #1c2b42)", fontWeight: 650 }}
              />
              {series.warn !== null ? (
                <ReferenceLine
                  y={series.warn}
                  stroke="#d97706"
                  strokeDasharray="4 3"
                  ifOverflow="extendDomain"
                />
              ) : null}
              {series.crit !== null ? (
                <ReferenceLine
                  y={series.crit}
                  stroke="#dc2626"
                  strokeDasharray="4 3"
                  ifOverflow="extendDomain"
                />
              ) : null}
              <Area
                type="monotone"
                dataKey="v"
                stroke="var(--msp-accent, #2b5fab)"
                strokeWidth={1.6}
                fill={`url(#fill-${series.metric})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className={styles.muted}>{d.noHistory}</p>
      )}
      {series.warn !== null || series.crit !== null ? (
        <p className={styles.thresholds}>
          {[
            series.warn !== null ? interpolate(d.warnAt, { value: format(series.warn) }) : null,
            series.crit !== null ? interpolate(d.critAt, { value: format(series.crit) }) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Measurements of the Checkmk service behind an alert: history graphs of the main
 * metrics (with their alert thresholds), every current value, and the long output.
 */
export default function SupervisionAlertMetrics({ hostName, serviceName, localeTag, d }) {
  const [hours, setHours] = useState(24);
  const [allMeasures, setAllMeasures] = useState(false);
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    fetchCheckmkServiceInsight({ host: hostName, service: serviceName, hours })
      .then((data) => {
        if (!cancelled) setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, data: null, error: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [hostName, serviceName, hours]);

  const { loading, data, error } = state;
  const metrics = (data?.metrics || []).filter((m) => !TECHNICAL.test(m.name));
  const byName = new Map(metrics.map((m) => [m.name, m]));
  // Graphed metrics and those with a threshold or a ceiling first, then the rest.
  const graphedNames = new Set((data?.history || []).map((h) => h.metric));
  const rank = (m) =>
    (graphedNames.has(m.name) ? 0 : 2) + (m.warn !== null || m.crit !== null || m.max ? 0 : 1);
  const ordered = metrics
    .map((m, index) => ({ m, index }))
    .sort((a, b) => rank(a.m) - rank(b.m) || a.index - b.index)
    .map(({ m }) => m);
  const shown = allMeasures ? ordered : ordered.slice(0, MEASURES_SHOWN);

  return (
    <>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h3>{d.trend}</h3>
          <div className={styles.periods} role="group" aria-label={d.trend}>
            <UiKitSlidingIndicator
              variant="none"
              selector='[aria-pressed="true"]'
              className={styles.periodIndicator}
            />
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={`${styles.period} ${p === hours ? styles.periodActive : ""}`}
                aria-pressed={p === hours}
                onClick={() => setHours(p)}
              >
                {d[`period_${p}`]}
              </button>
            ))}
          </div>
        </div>
        {loading ? (
          // Premier chargement : graphique fantôme animé. Changement de période : barre fine.
          !data ? (
            <div className={styles.metricsLoading} role="status" aria-live="polite">
              {[0, 1].map((i) => (
                <div key={i} className={styles.skeletonCard} aria-hidden>
                  <span className={styles.skeletonTitle} />
                  <svg
                    className={styles.skeletonChart}
                    viewBox="0 0 200 48"
                    preserveAspectRatio="none"
                  >
                    <path
                      className={styles.skeletonLine}
                      pathLength="1"
                      d="M0 34 L20 30 L38 36 L58 22 L76 26 L96 14 L116 24 L134 18 L154 28 L172 20 L200 24"
                    />
                  </svg>
                </div>
              ))}
              <span className={styles.loadingLabel}>
                <span className={styles.spinner} aria-hidden />
                {d.loadingMetrics}
              </span>
            </div>
          ) : (
            <span className={styles.progressBar} role="status" aria-label={d.loadingMetrics} />
          )
        ) : null}
        {error ? <p className={styles.muted}>{interpolate(d.metricsError, { error })}</p> : null}
        {data && !data.history?.length ? <p className={styles.muted}>{d.noMetrics}</p> : null}
        <div className={`${styles.charts} ${loading ? styles.loading : ""}`}>
          {(data?.history || []).map((series) => (
            <MetricChart
              key={series.metric}
              series={series}
              current={byName.get(series.metric)}
              hours={data.hours}
              localeTag={localeTag}
              d={d}
              serviceName={serviceName}
            />
          ))}
        </div>
      </section>

      {metrics.length ? (
        <section className={styles.section}>
          <h3>{d.measures}</h3>
          <ul className={styles.measures}>
            {shown.map((m) => {
              const percent = gaugePercent(m);
              const level = levelOf(m);
              return (
                <li key={m.name}>
                  <span className={styles.measureLabel}>{metricLabel(m.name, localeTag)}</span>
                  <span className={`${styles.measureValue} ${styles[`level_${level}`]}`}>
                    {formatMetricValue(m.name, m.unit, m.value, serviceName)}
                  </span>
                  {percent !== null ? (
                    <span className={styles.gauge} aria-hidden>
                      <span
                        className={`${styles.gaugeFill} ${styles[`gauge_${level}`]}`}
                        style={{ width: `${percent}%` }}
                      />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {ordered.length > MEASURES_SHOWN ? (
            <button type="button" className={styles.more} onClick={() => setAllMeasures((v) => !v)}>
              {allMeasures
                ? d.fewerMeasures
                : interpolate(d.moreMeasures, { count: String(ordered.length - MEASURES_SHOWN) })}
            </button>
          ) : null}
        </section>
      ) : null}

      {data?.longOutput ? (
        <section className={styles.section}>
          <h3>{d.details}</h3>
          <pre className={styles.longOutput}>{data.longOutput.replace(/\\n/g, "\n")}</pre>
        </section>
      ) : null}
    </>
  );
}
