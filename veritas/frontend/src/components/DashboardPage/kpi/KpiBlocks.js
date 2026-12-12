import { Icon } from "@iconify/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { scoreLevel } from "./kpiInsights";
import styles from "./kpi.module.css";

const LEVEL_ICON = {
  critical: "mdi:alert-octagon",
  warning: "mdi:alert",
  info: "mdi:information",
  good: "mdi:check-circle",
};

export function fmtNumber(value, locale = "fr-FR") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return Number(value).toLocaleString(locale, { maximumFractionDigits: 1 });
}

/** Évolution vs période précédente ; `invert` quand une baisse est une bonne nouvelle. */
export function Delta({ value, invert = false, label }) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const v = Number(value);
  const better = invert ? v < 0 : v > 0;
  const tone = Math.abs(v) < 0.5 ? "flat" : better ? "up" : "down";
  return (
    <span className={`${styles.delta} ${styles[`delta_${tone}`]}`} title={label}>
      <Icon icon={v > 0 ? "mdi:arrow-up" : v < 0 ? "mdi:arrow-down" : "mdi:minus"} aria-hidden />
      {Math.abs(Math.round(v))} %
    </span>
  );
}

export function KpiTile({ icon, label, value, unit, delta, invert, foot, level, deltaLabel }) {
  return (
    <div className={`${styles.tile} ${level ? styles[`tile_${level}`] : ""}`}>
      <div className={styles.tileTop}>
        <span className={styles.tileIcon}>
          <Icon icon={icon} aria-hidden />
        </span>
        {label}
      </div>
      <div className={styles.tileValue}>
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      <div className={styles.tileFoot}>
        <Delta value={delta} invert={invert} label={deltaLabel} />
        {foot}
      </div>
    </div>
  );
}

export function Card({ icon, title, note, children, className = "" }) {
  return (
    <section className={`${styles.card} ${className}`}>
      <header className={styles.cardHead}>
        {icon ? <Icon icon={icon} aria-hidden /> : null}
        {title}
        {note ? <span className={styles.cardNote}>{note}</span> : null}
      </header>
      <div className={styles.cardBody}>{children}</div>
    </section>
  );
}

export function SectionHead({ icon, title, hint }) {
  return (
    <h2 className={styles.sectionHead}>
      <Icon icon={icon} aria-hidden />
      {title}
      {hint ? <small>· {hint}</small> : null}
    </h2>
  );
}

export function Empty({ children }) {
  return <div className={styles.empty}>{children}</div>;
}

export function BarList({ items, emptyLabel, labelFor = (k) => k, secondary, max = 8 }) {
  const list = (items || []).slice(0, max);
  if (!list.length) return <Empty>{emptyLabel}</Empty>;
  const top = Math.max(...list.map((i) => Number(i.value) || 0), 1);
  return (
    <div className={styles.barList}>
      {list.map((item) => (
        <div key={item.key} className={styles.barRow}>
          <span className={styles.barLabel} title={labelFor(item.key)}>
            {labelFor(item.key)}
          </span>
          <span className={styles.barValue}>
            {item.value}
            {secondary && Number(item[secondary.field]) > 0 ? (
              <small>
                {item[secondary.field]} {secondary.label}
              </small>
            ) : null}
          </span>
          <span className={styles.barTrack}>
            <span
              className={styles.barFill}
              style={{ width: `${Math.max(3, ((Number(item.value) || 0) / top) * 100)}%` }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

export function ScoreRing({ score, size = 64, stroke = 7 }) {
  const level = scoreLevel(score);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const value = Number.isFinite(Number(score)) ? Number(score) : 0;
  const color =
    level === "good"
      ? "#16a34a"
      : level === "warning"
        ? "#d97706"
        : level === "critical"
          ? "#dc2626"
          : "#8a99ad";
  return (
    <div className={styles.scoreRing} style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(138,153,173,0.25)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(value / 100) * c} ${c}`}
        />
      </svg>
      <span className={styles.scoreValue} style={{ fontSize: size * 0.3 }}>
        {level === "none" ? "—" : Math.round(value)}
      </span>
    </div>
  );
}

export function FindingList({ findings, domainLabels, emptyLabel, limit }) {
  const list = limit ? (findings || []).slice(0, limit) : findings || [];
  if (!list.length) return <Empty>{emptyLabel}</Empty>;
  return (
    <div className={styles.findings}>
      {list.map((f, i) => (
        <div
          key={`${f.domain}-${i}`}
          className={`${styles.finding} ${styles[`finding_${f.level}`]}`}
        >
          <Icon icon={LEVEL_ICON[f.level]} className={styles.findingIcon} aria-hidden />
          <div className={styles.findingTitle}>
            {f.title}
            {domainLabels ? (
              <span className={styles.findingDomain}>{domainLabels[f.domain]}</span>
            ) : null}
          </div>
          {f.detail ? <div className={styles.findingDetail}>{f.detail}</div> : null}
          {f.action ? (
            <div className={styles.findingAction}>
              <Icon icon="mdi:arrow-right-circle-outline" aria-hidden />
              <span>{f.action}</span>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function bucketLabel(value, bucket, localeTag) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  if (bucket === "month")
    return date.toLocaleDateString(localeTag, { month: "short", year: "2-digit" });
  return date.toLocaleDateString(localeTag, { day: "2-digit", month: "short" });
}

/** Fusionne plusieurs séries `{bucket, value}` sur un même axe de temps. */
export function mergeSeries(series) {
  const map = new Map();
  Object.entries(series).forEach(([name, rows]) => {
    (rows || []).forEach((row) => {
      const key = new Date(row.bucket).toISOString();
      const entry = map.get(key) || { bucket: key };
      entry[name] = (entry[name] || 0) + (Number(row.value ?? row[name]) || 0);
      map.set(key, entry);
    });
  });
  return [...map.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
}

function ChartTip({ active, payload, label, labelFormatter, names }) {
  if (!active || !payload?.length) return null;
  return (
    <div className={styles.chartTooltip}>
      <strong>{labelFormatter(label)}</strong>
      {payload.map((p) => (
        <div key={p.dataKey} style={{ color: p.color }}>
          {names?.[p.dataKey] || p.dataKey} : <b>{p.value}</b>
        </div>
      ))}
    </div>
  );
}

const SERIES_COLORS = ["#3b82f6", "#16a34a", "#dc2626", "#d97706"];

export function TrendChart({
  rows,
  keys,
  names,
  bucket,
  localeTag,
  emptyLabel,
  height = 190,
  stacked = false,
  bars = false,
  colors = SERIES_COLORS,
  width,
  yDomain,
  ySuffix = "",
}) {
  if (!rows?.length) return <Empty>{emptyLabel}</Empty>;
  const fmt = (v) => bucketLabel(v, bucket, localeTag);
  // Recharts 2 ne parcourt pas les fragments : les enfants communs sont passés en tableau.
  const common = [
    <CartesianGrid key="grid" vertical={false} stroke="#8a99ad" strokeOpacity={0.25} />,
    <XAxis
      key="x"
      dataKey="bucket"
      tickFormatter={fmt}
      tick={{ fontSize: 10, fill: "#8a99ad" }}
      tickLine={false}
      axisLine={false}
      minTickGap={18}
    />,
    <YAxis
      key="y"
      allowDecimals={false}
      domain={yDomain}
      tickFormatter={(v) => `${v}${ySuffix}`}
      width={ySuffix ? 46 : 30}
      tick={{ fontSize: 10, fill: "#8a99ad" }}
      tickLine={false}
      axisLine={false}
    />,
    width ? null : (
      <Tooltip
        key="tip"
        content={<ChartTip labelFormatter={fmt} names={names} />}
        cursor={{ fill: "rgba(127,127,127,0.08)" }}
      />
    ),
  ];
  const chart = bars ? (
    <BarChart
      data={rows}
      width={width}
      height={height}
      margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
    >
      {common}
      {keys.map((k, i) => (
        <Bar
          key={k}
          dataKey={k}
          stackId={stacked ? "s" : undefined}
          fill={colors[i % colors.length]}
          radius={stacked && i < keys.length - 1 ? 0 : [4, 4, 0, 0]}
          maxBarSize={28}
          isAnimationActive={!width}
        />
      ))}
    </BarChart>
  ) : (
    <AreaChart
      data={rows}
      width={width}
      height={height}
      margin={{ top: 6, right: 6, left: 0, bottom: 0 }}
    >
      {common}
      {keys.map((k, i) => (
        <Area
          key={k}
          type="monotone"
          dataKey={k}
          stroke={colors[i % colors.length]}
          fill={colors[i % colors.length]}
          fillOpacity={0.14}
          strokeWidth={2}
          isAnimationActive={!width}
        />
      ))}
    </AreaChart>
  );
  if (width) return chart;
  return (
    <ResponsiveContainer width="100%" height={height}>
      {chart}
    </ResponsiveContainer>
  );
}

export function Stat({ label, value }) {
  return (
    <div className={styles.stat}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function HourHeatmap({ rows }) {
  const counts = Array.from(
    { length: 24 },
    (_, h) => Number(rows?.find((r) => r.hour === h)?.value) || 0,
  );
  const max = Math.max(...counts, 1);
  return (
    <div>
      <div className={styles.hourGrid}>
        {counts.map((v, h) => (
          <span
            key={h}
            className={styles.hourCell}
            style={{ opacity: v ? 0.15 + (v / max) * 0.85 : 0.06 }}
            title={`${h} h : ${v}`}
          />
        ))}
      </div>
      <div className={styles.hourLabels}>
        {counts.map((_, h) => (
          <span key={h}>{h % 3 === 0 ? h : ""}</span>
        ))}
      </div>
    </div>
  );
}
