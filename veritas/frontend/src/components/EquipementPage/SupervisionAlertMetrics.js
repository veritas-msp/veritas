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

import { fetchCheckmkHostOverview, fetchCheckmkServiceInsight } from "../../api/checkmkAssistant";
import { interpolate } from "../../i18n/translate";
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

function MetricChart({ series, current, hours, localeTag, d, serviceName }) {
  const data = series.points.map(([t, v]) => ({ t, v }));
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
                contentStyle={{ fontSize: 12, borderRadius: 8 }}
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

function overviewLabel(item, d) {
  if (item.kind === "cpu") return d.overview_cpu;
  if (item.kind === "memory") return d.overview_memory;
  const name = String(item.service).replace(/^Filesystem\s+/i, "");
  return interpolate(d.overview_disk, { name });
}

/** Small card: headline value of CPU, memory or a disk, with a sparkline. */
function OverviewCard({ item, d }) {
  const data = (item.points || []).map(([t, v]) => ({ t, v }));
  const level = levelOf(item);
  const format = (v) => formatMetricValue(item.metric, item.unit, v, item.service);
  const percent = gaugePercent({
    name: item.metric,
    unit: item.unit,
    value: item.value,
    max: item.max,
  });
  return (
    <div className={styles.overviewCard} title={item.service}>
      <div className={styles.overviewHead}>
        <span className={styles.overviewLabel}>{overviewLabel(item, d)}</span>
        <span className={`${styles.overviewValue} ${styles[`level_${level}`]}`}>
          {format(item.value)}
        </span>
      </div>
      {data.length > 1 ? (
        <ResponsiveContainer width="100%" height={42}>
          <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <YAxis
              hide
              domain={[0, percent !== null && /percent|^util$/.test(item.metric) ? 100 : "auto"]}
            />
            <XAxis hide dataKey="t" type="number" domain={["dataMin", "dataMax"]} />
            {item.warn !== null ? (
              <ReferenceLine y={item.warn} stroke="#d97706" strokeDasharray="3 3" />
            ) : null}
            <Area
              type="monotone"
              dataKey="v"
              stroke={
                level === "crit"
                  ? "#dc2626"
                  : level === "warn"
                    ? "#d97706"
                    : "var(--msp-accent, #2b5fab)"
              }
              strokeWidth={1.4}
              fill={
                level === "ok"
                  ? "var(--msp-accent, #2b5fab)"
                  : level === "warn"
                    ? "#d97706"
                    : "#dc2626"
              }
              fillOpacity={0.12}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      ) : percent !== null ? (
        <span className={styles.gauge} aria-hidden>
          <span
            className={`${styles.gaugeFill} ${styles[`gauge_${level}`]}`}
            style={{ width: `${percent}%` }}
          />
        </span>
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
  const [overview, setOverview] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setOverview((prev) => ({ ...prev, loading: true, error: null }));
    fetchCheckmkHostOverview({ host: hostName, hours })
      .then((data) => {
        if (!cancelled) setOverview({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (!cancelled) setOverview({ loading: false, data: null, error: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [hostName, hours]);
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
          <h3>{d.hostOverview}</h3>
          <div className={styles.periods} role="group" aria-label={d.hostOverview}>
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
        {overview.loading && !overview.data ? (
          <p className={styles.muted}>{d.loadingMetrics}</p>
        ) : null}
        {overview.error ? (
          <p className={styles.muted}>{interpolate(d.metricsError, { error: overview.error })}</p>
        ) : null}
        {overview.data && !overview.data.items?.length ? (
          <p className={styles.muted}>{d.noOverview}</p>
        ) : null}
        <div className={`${styles.overviewGrid} ${overview.loading ? styles.loading : ""}`}>
          {(overview.data?.items || []).map((item) => (
            <OverviewCard key={item.service} item={item} d={d} />
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <h3>{interpolate("{trend} · {service}", { trend: d.trend, service: serviceName })}</h3>
        {loading && !data ? <p className={styles.muted}>{d.loadingMetrics}</p> : null}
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
