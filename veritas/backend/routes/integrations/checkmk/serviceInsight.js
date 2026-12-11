import express from "express";
import verifyJWT from "../../../middleware/auth.js";
import {
  historyPoints,
  parsePerfData,
  pickGraphMetrics,
  pickHostOverview,
} from "../../../utils/checkmkPerfData.js";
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
    const graphed = pickGraphMetrics(metrics);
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

/** All services of a host with their state and perf data. */
async function fetchHostServices(settings, headers, hostName) {
  const url = new URL(
    `${settings.apiUrl}/objects/host/${encodeURIComponent(hostName)}/collections/services`,
  );
  for (const column of ["description", "state", "perf_data"]) {
    url.searchParams.append("columns", column);
  }
  const res = await readJson(
    await checkmkFetch(url.toString(), { headers, verifyTls: settings.verifyTls }),
  );
  if (!res.ok) return { error: res.body?.detail || res.body?.title || `HTTP ${res.status}` };
  return { services: (res.body?.value || []).map((row) => row?.extensions || {}) };
}

/**
 * Overview of a host for the alert panel: CPU, memory and each filesystem, with the
 * current value, thresholds and history of one headline metric each.
 * GET /api/checkmk/host-overview?host=…&hours=24
 */
router.get("/host-overview", verifyJWT, async (req, res) => {
  const hostName = String(req.query.host || "").trim();
  const requestedHours = Number.parseInt(String(req.query.hours || "24"), 10);
  const hours = ALLOWED_HOURS.has(requestedHours) ? requestedHours : 24;
  if (!hostName) return res.status(400).json({ error: "host is required" });
  const settings = await getCheckMKSettings();
  if (!settings?.apiUrl || !settings?.username || !settings?.password) {
    return res.status(409).json({ error: "Checkmk is not configured", code: "NOT_CONFIGURED" });
  }
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${settings.username} ${settings.password}`,
  };
  try {
    const live = await fetchHostServices(settings, headers, hostName);
    if (live.error) return res.status(502).json({ error: live.error, code: "CHECKMK_ERROR" });
    const picked = pickHostOverview(live.services);
    const histories = await Promise.all(
      picked.map((item) =>
        fetchMetricHistory(settings, headers, {
          hostName,
          serviceName: item.service,
          metric: item.metric.name,
          hours,
        }),
      ),
    );
    res.json({
      host: hostName,
      hours,
      items: picked.map((item, i) => ({
        kind: item.kind,
        service: item.service,
        state: item.state,
        metric: item.metric.name,
        unit: item.metric.unit,
        value: item.metric.value,
        warn: item.metric.warn,
        crit: item.metric.crit,
        max: item.metric.max,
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

export default router;
