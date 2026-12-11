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

const OVERVIEW = [
  { kind: "cpu", service: /^CPU utili[sz]ation$/i, metrics: ["util"] },
  { kind: "cpu", service: /^CPU load$/i, metrics: ["load1"] },
  { kind: "memory", service: /^Memory$/i, metrics: ["mem_used_percent", "mem_used"] },
  { kind: "disk", service: /^Filesystem /i, metrics: ["fs_used_percent", "fs_used"] },
];
const MAX_DISKS = 4;

/**
 * Headline metric of the host's CPU, memory and filesystems, from its service list
 * ({ description, state, perf_data }). One CPU entry (utilisation before load), one
 * memory entry, then up to four filesystems, in that order.
 */
export function pickHostOverview(services) {
  const picked = [];
  const kinds = new Set();
  let disks = 0;
  for (const rule of OVERVIEW) {
    for (const service of services || []) {
      const description = String(service?.description || "");
      if (!rule.service.test(description)) continue;
      if (rule.kind !== "disk" && kinds.has(rule.kind)) continue;
      if (rule.kind === "disk" && disks >= MAX_DISKS) continue;
      const metrics = parsePerfData(service.perf_data);
      const metric = rule.metrics.map((name) => metrics.find((m) => m.name === name)).find(Boolean);
      if (!metric) continue;
      picked.push({ kind: rule.kind, service: description, state: service.state ?? null, metric });
      kinds.add(rule.kind);
      if (rule.kind === "disk") disks += 1;
    }
  }
  return picked;
}
