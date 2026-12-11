/**
 * Checkmk performance data ("perf_data"): `name=value[unit];warn;crit;min;max` entries
 * separated by spaces. Used by the alert panel to show current values against their
 * thresholds and to pick which metrics are worth a history graph.
 */

const NUMBER = /^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(.*)$/i;

function toNumber(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number.parseFloat(String(raw));
  return Number.isFinite(n) ? n : null;
}

/** Split perf_data into entries; quoted names ('my metric'=1) keep their spaces. */
function splitEntries(perfData) {
  const entries = [];
  const text = String(perfData || "").trim();
  let current = "";
  let quoted = false;
  for (const char of text) {
    if (char === "'") quoted = !quoted;
    if (char === " " && !quoted) {
      if (current) entries.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) entries.push(current);
  return entries;
}

/**
 * @param {string} perfData
 * @returns {{ name: string, value: number, unit: string, warn: number|null, crit: number|null, min: number|null, max: number|null }[]}
 */
export function parsePerfData(perfData) {
  const metrics = [];
  for (const entry of splitEntries(perfData)) {
    const eq = entry.lastIndexOf("=");
    if (eq <= 0) continue;
    const name = entry.slice(0, eq).replace(/^'|'$/g, "");
    const [rawValue, warn, crit, min, max] = entry.slice(eq + 1).split(";");
    const match = NUMBER.exec(String(rawValue || "").trim());
    if (!match) continue;
    const value = Number.parseFloat(match[1]);
    if (!Number.isFinite(value)) continue;
    metrics.push({
      name,
      value,
      unit: (match[2] || "").trim(),
      warn: toNumber(warn),
      crit: toNumber(crit),
      min: toNumber(min),
      max: toNumber(max),
    });
  }
  return metrics;
}

/** Metrics that only describe the check itself, never worth a graph. */
const TECHNICAL =
  /^(execution_time|user_time|system_time|children_user_time|children_system_time|cmk_time_\w+)$/;

/**
 * Up to `limit` metrics for the history graph: those with a threshold first (what the
 * alert is about), then percentages, then the rest, in Checkmk's order.
 */
export function pickGraphMetrics(metrics, limit = 3) {
  const names = new Set((metrics || []).map((m) => m.name));
  // "mem_used" and "mem_used_percent" tell the same story: keep the percentage.
  const useful = (metrics || []).filter(
    (m) => !TECHNICAL.test(m.name) && !names.has(`${m.name}_percent`),
  );
  const score = (m) =>
    (m.warn !== null || m.crit !== null ? 0 : 2) + (/percent|util/i.test(m.name) ? 0 : 1);
  return useful
    .map((m, index) => ({ m, index }))
    .sort((a, b) => score(a.m) - score(b.m) || a.index - b.index)
    .slice(0, limit)
    .map(({ m }) => m);
}

/** State of a value against its thresholds: ok, warn or crit (thresholds are "above"). */
export function thresholdState(metric) {
  if (!metric) return "ok";
  if (metric.crit !== null && metric.value >= metric.crit) return "crit";
  if (metric.warn !== null && metric.value >= metric.warn) return "warn";
  return "ok";
}

/**
 * Checkmk history answer → compact points [epochSeconds, value], nulls dropped.
 * @param {{ time_range?: { start?: string }, step?: number, metrics?: { data_points?: (number|null)[] }[] }} body
 */
export function historyPoints(body) {
  const startMs = Date.parse(body?.time_range?.start || "");
  const step = Number(body?.step) || 0;
  const values = body?.metrics?.[0]?.data_points;
  if (!Number.isFinite(startMs) || !step || !Array.isArray(values)) return [];
  const points = [];
  values.forEach((value, i) => {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return;
    points.push([Math.round(startMs / 1000) + i * step, Number(value)]);
  });
  return points;
}

/** Headline metric of a service, by what it watches (CPU, memory, disk, network). */
const HEADLINE = [
  { service: /cpu utili[sz]ation|^cpu$/i, metrics: ["util", "user"] },
  { service: /cpu load|load average/i, metrics: ["load1", "load5"] },
  { service: /memory|^ram$|mem\b/i, metrics: ["mem_used_percent", "mem_used"] },
  { service: /filesystem|disk|volume|^df/i, metrics: ["fs_used_percent", "fs_used"] },
  { service: /^interface|nic|network/i, metrics: ["in", "out"] },
];

/**
 * The metric an alert is about: the one furthest past its threshold, else the service's
 * headline metric (CPU usage, memory used, disk used…), else the first useful one.
 */
export function pickFocusMetric(metrics, serviceName = "") {
  const list = metrics || [];
  let breached = null;
  let worst = 0;
  for (const m of list) {
    const limit = m.crit ?? m.warn;
    if (limit === null || limit === undefined || limit <= 0 || m.warn === null) continue;
    if (m.value < m.warn) continue;
    const ratio = m.value / limit;
    if (ratio > worst) {
      worst = ratio;
      breached = m;
    }
  }
  if (breached) return breached;
  for (const rule of HEADLINE) {
    if (!rule.service.test(String(serviceName))) continue;
    const found = rule.metrics.map((name) => list.find((m) => m.name === name)).find(Boolean);
    if (found) return found;
  }
  return pickGraphMetrics(list, 1)[0] || null;
}

/**
 * Metrics graphed in the alert panel: the focus metric first, then the service's
 * headline metric when it differs, at most `limit`.
 */
export function pickAlertGraphMetrics(metrics, serviceName = "", limit = 2) {
  const focus = pickFocusMetric(metrics, serviceName);
  if (!focus) return [];
  const picked = [focus];
  for (const rule of HEADLINE) {
    if (!rule.service.test(String(serviceName))) continue;
    const headline = rule.metrics
      .map((name) => (metrics || []).find((m) => m.name === name))
      .find(Boolean);
    if (headline && headline.name !== focus.name) picked.push(headline);
    break;
  }
  for (const m of pickGraphMetrics(metrics, limit + 1)) {
    if (picked.length >= limit) break;
    if (!picked.some((p) => p.name === m.name) && m.warn !== null) picked.push(m);
  }
  return picked.slice(0, limit);
}

/** Keep about `max` points, each bucket reduced to its highest value. */
export function downsamplePoints(points, max = 48) {
  if (!Array.isArray(points) || points.length <= max) return points || [];
  const size = Math.ceil(points.length / max);
  const out = [];
  for (let i = 0; i < points.length; i += size) {
    const bucket = points.slice(i, i + size);
    out.push(bucket.reduce((best, p) => (p[1] > best[1] ? p : best), bucket[0]));
  }
  return out;
}
