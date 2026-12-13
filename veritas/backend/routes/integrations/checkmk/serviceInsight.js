import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import {
  downsamplePoints,
  historyPoints,
  parsePerfData,
  pickAlertGraphMetrics,
  pickFocusMetric,
} from "../../../utils/integrations/checkmkPerfData.js";
import { getCheckMKSettings, checkmkFetch } from "./utils.js";

const router = express.Router();

const ALLOWED_HOURS = new Set([1, 6, 24, 168]);
const SERVICE_COLUMNS = [
  "description",
  "state",
  "plugin_output",
  "long_plugin_output",
  "perf_data",
  "last_check",
  "last_state_change",
];

const isoSeconds = (date) => `${date.toISOString().slice(0, 19)}Z`;

async function readJson(response) {
  const text = await response.text().catch(() => "");
  try {
    return { ok: response.ok, status: response.status, body: JSON.parse(text) };
  } catch {
    return { ok: response.ok, status: response.status, body: null };
  }
}

/** Live row of one service: state, outputs and perf data. */
async function fetchServiceRow(settings, headers, hostName, serviceName) {
  const url = new URL(
    `${settings.apiUrl}/objects/host/${encodeURIComponent(hostName)}/collections/services`,
  );
  for (const column of SERVICE_COLUMNS) url.searchParams.append("columns", column);
  url.searchParams.set(
    "query",
    JSON.stringify({ op: "=", left: "description", right: serviceName }),
  );
  const res = await readJson(
    await checkmkFetch(url.toString(), { headers, verifyTls: settings.verifyTls }),
  );
  if (!res.ok) return { error: res.body?.detail || res.body?.title || `HTTP ${res.status}` };
  const row = (res.body?.value || [])[0];
  const attributes = row?.extensions || {};
  return { row: Object.keys(attributes).length ? attributes : null };
}

/** History of one metric over the last `hours`, as [epochSeconds, value] points. */
async function fetchMetricHistory(settings, headers, { hostName, serviceName, metric, hours }) {
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600 * 1000);
  const body = {
    time_range: { start: isoSeconds(start), end: isoSeconds(end) },
    reduce: "max",
    host_name: hostName,
    service_description: serviceName,
    type: "single_metric",
    metric_id: metric,
  };
  if (settings.site) body.site = settings.site;
  const res = await readJson(
    await checkmkFetch(`${settings.apiUrl}/domain-types/metric/actions/get/invoke`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      verifyTls: settings.verifyTls,
    }),
  );
  if (!res.ok) return { points: [], step: null, error: res.body?.detail || `HTTP ${res.status}` };
  return { points: historyPoints(res.body), step: Number(res.body?.step) || null };
}

/**
 * Everything the alert panel shows for one Checkmk service: live state and output,
 * current measurements with their thresholds, and the history of the main metrics.
 * GET /api/checkmk/service-insight?host=…&service=…&hours=24
 */
router.get("/service-insight", verifyJWT, async (req, res) => {
  const hostName = String(req.query.host || "").trim();
  const serviceName = String(req.query.service || "").trim();
  const requestedHours = Number.parseInt(String(req.query.hours || "24"), 10);
  const hours = ALLOWED_HOURS.has(requestedHours) ? requestedHours : 24;
  if (!hostName || !serviceName) {
    return res.status(400).json({ error: "host and service are required" });
  }
  const settings = await getCheckMKSettings();
  if (!settings?.apiUrl || !settings?.username || !settings?.password) {
    return res.status(409).json({ error: "Checkmk is not configured", code: "NOT_CONFIGURED" });
  }
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${settings.username} ${settings.password}`,
  };
  try {
    const live = await fetchServiceRow(settings, headers, hostName, serviceName);
    if (live.error) {
      return res.status(502).json({ error: live.error, code: "CHECKMK_ERROR" });
    }
    if (!live.row) {
      return res.status(404).json({ error: "Service not found", code: "SERVICE_NOT_FOUND" });
    }
    const metrics = parsePerfData(live.row.perf_data);
    const graphed = pickAlertGraphMetrics(metrics, serviceName);
    const histories = await Promise.all(
      graphed.map((m) =>
        fetchMetricHistory(settings, headers, { hostName, serviceName, metric: m.name, hours }),
      ),
    );
    res.json({
      host: hostName,
      service: serviceName,
      hours,
      state: live.row.state ?? null,
      output: live.row.plugin_output || "",
      longOutput: live.row.long_plugin_output || "",
      lastCheck: live.row.last_check || null,
      lastStateChange: live.row.last_state_change || null,
      metrics,
      history: graphed.map((m, i) => ({
        metric: m.name,
        unit: m.unit,
        warn: m.warn,
        crit: m.crit,
        max: m.max,
        step: histories[i].step,
        points: histories[i].points,
        error: histories[i].error || null,
      })),
    });
  } catch (error) {
    res.status(502).json({
      error: `Checkmk unreachable: ${error?.message || error}`,
      code: "CHECKMK_UNREACHABLE",
    });
  }
});

const SPARK_TTL_MS = 60 * 1000;
const sparkCache = new Map();

/**
 * Small curve for an alert row: the metric the alert is about over the last 6 hours,
 * reduced to about 48 points. Cached one minute per service: the list asks for every
 * visible alert at once.
 * GET /api/checkmk/service-sparkline?host=…&service=…
 */
router.get("/service-sparkline", verifyJWT, async (req, res) => {
  const hostName = String(req.query.host || "").trim();
  const serviceName = String(req.query.service || "").trim();
  if (!hostName || !serviceName) {
    return res.status(400).json({ error: "host and service are required" });
  }
  const key = `${hostName}\u0000${serviceName}`;
  const cached = sparkCache.get(key);
  if (cached && Date.now() - cached.at < SPARK_TTL_MS) return res.json(cached.body);
  const settings = await getCheckMKSettings();
  if (!settings?.apiUrl || !settings?.username || !settings?.password) {
    return res.status(409).json({ error: "Checkmk is not configured", code: "NOT_CONFIGURED" });
  }
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${settings.username} ${settings.password}`,
  };
  try {
    const live = await fetchServiceRow(settings, headers, hostName, serviceName);
    if (live.error) return res.status(502).json({ error: live.error, code: "CHECKMK_ERROR" });
    if (!live.row) {
      return res.status(404).json({ error: "Service not found", code: "SERVICE_NOT_FOUND" });
    }
    const metric = pickFocusMetric(parsePerfData(live.row.perf_data), serviceName);
    let points = [];
    if (metric) {
      const history = await fetchMetricHistory(settings, headers, {
        hostName,
        serviceName,
        metric: metric.name,
        hours: 6,
      });
      points = downsamplePoints(history.points, 48);
    }
    const body = metric
      ? {
          metric: metric.name,
          unit: metric.unit,
          value: metric.value,
          warn: metric.warn,
          crit: metric.crit,
          max: metric.max,
          points,
        }
      : { metric: null, points: [] };
    sparkCache.set(key, { at: Date.now(), body });
    if (sparkCache.size > 500) sparkCache.delete(sparkCache.keys().next().value);
    res.json(body);
  } catch (error) {
    res.status(502).json({
      error: `Checkmk unreachable: ${error?.message || error}`,
      code: "CHECKMK_UNREACHABLE",
    });
  }
});

export default router;
