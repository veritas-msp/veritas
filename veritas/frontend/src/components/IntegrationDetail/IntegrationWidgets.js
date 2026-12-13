import { useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { useAppFormatters } from "../../hooks/useAppGeneralSettings";
import { useIntegrationCopy } from "./IntegrationDetailShell";
import { interpolate } from "./integrationDetailI18n";
import styles from "./integrationDetail.module.css";

const cx = (...parts) => parts.filter(Boolean).join(" ");

export function Section({
  title,
  description,
  icon,
  action = null,
  flush = false,
  fill = false,
  className = "",
  children,
}) {
  return (
    <section className={cx(styles.section, fill && styles.sectionFill, className)}>
      {title || action ? (
        <div className={styles.sectionHead}>
          <div>
            <div className={styles.sectionTitleRow}>
              {icon ? (
                <span className={styles.sectionIcon} aria-hidden>
                  <Icon icon={icon} />
                </span>
              ) : null}
              {title ? <h2 className={styles.sectionTitle}>{title}</h2> : null}
            </div>
            {description ? <p className={styles.sectionDescription}>{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={flush ? styles.sectionBodyFlush : styles.sectionBody}>{children}</div>
    </section>
  );
}

export function KpiGrid({ min = 170, children, className = "" }) {
  return (
    <div className={cx(styles.kpiGrid, className)} style={{ "--kpi-min": `${min}px` }}>
      {children}
    </div>
  );
}

export function KpiTile({ icon, label, value, unit, sub, tone = "neutral", onClick, title }) {
  const content = (
    <>
      <span className={styles.kpiHead}>
        {icon ? (
          <span className={styles.kpiIcon} aria-hidden>
            <Icon icon={icon} />
          </span>
        ) : null}
        {label}
      </span>
      <span className={styles.kpiValue}>
        {value ?? "–"}
        {unit ? <span className={styles.kpiValueUnit}>{unit}</span> : null}
      </span>
      {sub ? <span className={styles.kpiSub}>{sub}</span> : null}
    </>
  );
  const className = cx(styles.kpi, styles[`tone_${tone}`]);
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} title={title}>
        {content}
      </button>
    );
  }
  return (
    <div className={className} title={title}>
      {content}
    </div>
  );
}

/** Jauge circulaire 0-100 (une seule mesure, valeur affichée au centre). */
export function Gauge({ value, label, caption, tone = "accent", size = 112, unit = "%" }) {
  const stroke = 10;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const safe = value == null ? 0 : Math.max(0, Math.min(100, Number(value)));
  const offset = circumference * (1 - safe / 100);
  const display = value == null ? "–" : Math.round(Number(value));
  return (
    <div className={styles.gauge}>
      <svg
        className={styles.gaugeSvg}
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${label || ""} ${display}${value == null ? "" : unit}`.trim()}
      >
        <circle
          className={styles.gaugeTrack}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
        />
        <circle
          className={cx(styles.gaugeArc, styles[`gaugeArc_${tone}`])}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          className={styles.gaugeValue}
        >
          {display}
          {value == null ? null : (
            <tspan className={styles.gaugeUnit} dx="2">
              {unit}
            </tspan>
          )}
        </text>
      </svg>
      {label || caption ? (
        <div className={styles.gaugeText}>
          {label ? <span className={styles.gaugeLabel}>{label}</span> : null}
          {caption ? <span className={styles.gaugeCaption}>{caption}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Barre d'usage (consommé / total), avec cible optionnelle. */
export function Meter({ label, value, max, tone, valueLabel, target = null }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, (Number(value) || 0) / max)) : 0;
  const autoTone = tone || (ratio >= 1 ? "danger" : ratio >= 0.9 ? "warn" : "neutral");
  return (
    <div className={styles.meter}>
      {label || valueLabel ? (
        <div className={styles.meterHead}>
          <span>{label}</span>
          <strong>{valueLabel ?? `${value ?? "–"} / ${max ?? "–"}`}</strong>
        </div>
      ) : null}
      <div
        className={styles.meterTrack}
        role="meter"
        aria-valuemin={0}
        aria-valuemax={max || 0}
        aria-valuenow={Number(value) || 0}
        aria-label={label}
      >
        <div
          className={cx(styles.meterFill, styles[`meterFill_${autoTone}`])}
          style={{ width: `${ratio * 100}%` }}
        />
        {target != null && max > 0 ? (
          <span
            className={styles.meterTarget}
            style={{ left: `${Math.min(100, (target / max) * 100)}%` }}
            aria-hidden
          />
        ) : null}
      </div>
    </div>
  );
}

/** Distribution d'une mesure par catégorie (barres horizontales, une seule teinte). */
export function BarList({ items = [], total = null, max = 8, onSelect, emptyLabel, otherLabel }) {
  const copy = useIntegrationCopy();
  const sorted = useMemo(
    () => [...items].filter((item) => item.value > 0).sort((a, b) => b.value - a.value),
    [items],
  );
  const list = useMemo(() => {
    if (sorted.length <= max) return sorted;
    const head = sorted.slice(0, max - 1);
    const rest = sorted.slice(max - 1).reduce((sum, item) => sum + item.value, 0);
    return [...head, { key: "__other", label: otherLabel || "…", value: rest, tone: "muted" }];
  }, [sorted, max, otherLabel]);
  const sum = total ?? sorted.reduce((acc, item) => acc + item.value, 0);
  const peak = Math.max(...list.map((item) => item.value), 1);
  if (!list.length) return <p className={styles.note}>{emptyLabel || copy.noData}</p>;
  return (
    <ul className={styles.barList}>
      {list.map((item) => {
        const share = sum > 0 ? Math.round((item.value / sum) * 100) : 0;
        const body = (
          <>
            <span className={styles.barLabel}>
              {item.icon ? <Icon icon={item.icon} width={16} height={16} aria-hidden /> : null}
              <span title={item.label}>{item.label}</span>
            </span>
            <span className={styles.barValue}>
              {item.value}
              <small>{share} %</small>
            </span>
            <span className={styles.barTrack} aria-hidden>
              <span
                className={cx(styles.barFill, item.tone && styles[`barFill_${item.tone}`])}
                style={{ width: `${(item.value / peak) * 100}%`, display: "block" }}
              />
            </span>
          </>
        );
        return (
          <li key={item.key || item.label} className={styles.barItem} title={item.title}>
            {onSelect && item.key !== "__other" ? (
              <button type="button" className={styles.barItemButton} onClick={() => onSelect(item)}>
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Pill({ tone = "neutral", icon, children, title }) {
  return (
    <span className={cx(styles.pill, styles[`pill_${tone}`])} title={title}>
      {icon ? <Icon icon={icon} aria-hidden /> : null}
      {children}
    </span>
  );
}

const INSIGHT_ICON = {
  danger: "mdi:alert-octagon-outline",
  warn: "mdi:alert-outline",
  info: "mdi:information-outline",
  good: "mdi:check-circle-outline",
};

/** Liste des points d'attention, triés par gravité par l'appelant. */
export function InsightList({ items = [], emptyTitle, emptyText }) {
  const copy = useIntegrationCopy();
  if (!items.length) {
    return (
      <div className={styles.allClear}>
        <Icon icon="mdi:shield-check-outline" aria-hidden />
        <span>
          <strong>{emptyTitle || copy.allClearTitle}</strong>
          {emptyText || copy.allClearText}
        </span>
      </div>
    );
  }
  return (
    <ul className={styles.insights}>
      {items.map((item) => (
        <li key={item.id} className={cx(styles.insight, styles[`insight_${item.tone}`])}>
          <span className={styles.insightIcon} aria-hidden>
            <Icon icon={item.icon || INSIGHT_ICON[item.tone] || INSIGHT_ICON.info} />
          </span>
          <span className={styles.insightText}>
            <span className={styles.insightTitle}>{item.title}</span>
            {item.detail ? <span className={styles.insightDetail}>{item.detail}</span> : null}
          </span>
          {item.onAction ? (
            <button type="button" className={styles.linkBtn} onClick={item.onAction}>
              {item.actionLabel || copy.see}
              <Icon icon="mdi:chevron-right" aria-hidden />
            </button>
          ) : (
            <span />
          )}
        </li>
      ))}
    </ul>
  );
}

export function KeyValueGrid({ items = [], min = 180 }) {
  return (
    <dl className={styles.kv} style={{ "--kv-min": `${min}px` }}>
      {items
        .filter((item) => item && !item.hidden)
        .map((item) => (
          <div key={item.key || item.label} className={styles.kvItem}>
            <dt>{item.label}</dt>
            <dd className={item.mono ? styles.mono : undefined} title={item.title}>
              {item.value == null || item.value === "" ? (
                <span className={styles.muted}>–</span>
              ) : (
                item.value
              )}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Journal chronologique groupé par jour. */
export function Timeline({ items = [], limit = 40, emptyLabel }) {
  const copy = useIntegrationCopy();
  const { formatDate, formatTime } = useAppFormatters();
  const [visible, setVisible] = useState(limit);
  const sorted = useMemo(
    () =>
      [...items]
        .map((item) => ({ ...item, ms: new Date(item.at).getTime() }))
        .filter((item) => Number.isFinite(item.ms))
        .sort((a, b) => b.ms - a.ms),
    [items],
  );
  const groups = useMemo(() => {
    const today = dayKey(Date.now());
    const yesterday = dayKey(Date.now() - 86400000);
    const map = new Map();
    for (const item of sorted.slice(0, visible)) {
      const key = dayKey(item.ms);
      if (!map.has(key)) {
        const label =
          key === today ? copy.today : key === yesterday ? copy.yesterday : formatDate(item.at);
        map.set(key, { key, label, items: [] });
      }
      map.get(key).items.push(item);
    }
    return [...map.values()];
  }, [sorted, visible, copy, formatDate]);
  if (!sorted.length) return <p className={styles.note}>{emptyLabel || copy.noData}</p>;
  return (
    <div className={styles.timeline}>
      {groups.map((group) => (
        <div key={group.key} className={styles.timelineDay}>
          <span className={styles.timelineDayLabel}>{group.label}</span>
          <ul className={styles.timelineItems}>
            {group.items.map((item) => (
              <li
                key={item.id}
                className={cx(styles.timelineItem, styles[`timeline_${item.tone || "neutral"}`])}
              >
                <span className={styles.timelineDot} aria-hidden>
                  <Icon icon={item.icon || "mdi:circle-small"} />
                </span>
                <span className={styles.timelineText}>
                  <span className={styles.timelineTitle}>{item.title}</span>
                  {item.detail ? (
                    <span className={styles.timelineDetail}>{item.detail}</span>
                  ) : null}
                </span>
                <span className={styles.timelineTime}>{formatTime(item.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {sorted.length > visible ? (
        <button
          type="button"
          className={styles.linkBtn}
          style={{ alignSelf: "flex-start" }}
          onClick={() => setVisible((v) => v + limit)}
        >
          {interpolate(copy.moreEvents, { count: sorted.length - visible })}
        </button>
      ) : null}
    </div>
  );
}

export { styles as integrationDetailStyles };
