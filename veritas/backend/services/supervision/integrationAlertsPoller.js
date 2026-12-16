/**
 * Relevé des sources tierces pour le centre de supervision (Bitdefender, HYCU, UniFi,
 * Mailinblack, OVH). Contrairement à Checkmk qui pousse par webhook, Veritas va chercher :
 *
 * - une source à la fois, un client à la fois (jamais en parallèle) ;
 * - cadence lente, réglable par source (`SUPERVISION_SOURCE_<SOURCE>_MINUTES`) :
 *   30 min pour l'état des postes / appareils / sauvegardes, 24 h pour les échéances ;
 * - appels « liste » paginés uniquement, aucun appel par appareil ;
 * - un client en erreur est sauté et relu au tour suivant (pas de relance en rafale).
 *
 * L'ouverture du centre de supervision ne déclenche aucun appel : il lit la base.
 */
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { getSettingsMap } from "../../utils/platform/settingsHelper.js";
import { INTEGRATION_ALERT_SOURCES } from "../../utils/supervision/integrationAlerts/index.js";

const TICK_MS = 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;
const lastRunAt = new Map();
const lastResult = new Map();

function settingKey(source) {
  return `SUPERVISION_SOURCE_${source.id.toUpperCase()}_MINUTES`;
}

async function intervalsMs() {
  const keys = INTEGRATION_ALERT_SOURCES.map(settingKey);
  let map = {};
  try {
    map = await getSettingsMap(keys);
  } catch {
    map = {};
  }
  const out = new Map();
  for (const source of INTEGRATION_ALERT_SOURCES) {
    const raw = map[settingKey(source)] ?? process.env[settingKey(source)];
    const n = Number.parseInt(String(raw ?? ""), 10);
    // 0 désactive la source ; minimum 10 min pour ménager les API.
    const minutes = Number.isFinite(n) ? (n === 0 ? 0 : Math.max(10, n)) : source.defaultMinutes;
    out.set(source.id, minutes * 60 * 1000);
  }
  return out;
}

async function runIntegrationAlertSource(source) {
  const started = Date.now();
  const summary = { clients: 0, open: 0, resolved: 0, errors: [] };
  const targets = await source.listTargets();
  for (const target of targets) {
    try {
      const result = await source.reconcileTarget(target);
      summary.clients += 1;
      summary.open += result?.open || 0;
      summary.resolved += result?.resolved || 0;
    } catch (err) {
      summary.errors.push({ clientId: target.clientId, error: String(err?.message || err) });
    }
  }
  summary.durationMs = Date.now() - started;
  lastResult.set(source.id, { at: new Date().toISOString(), ...summary });
  if (summary.errors.length) {
    console.warn(
      `[integration-alerts] ${source.id}: ${summary.errors.length} client(s) en erreur`,
      summary.errors.slice(0, 3),
    );
  }
  return summary;
}

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    if (!(await canRunAutoSchemaMigrations())) return;
    const intervals = await intervalsMs();
    const community = isCommunity();
    for (const source of INTEGRATION_ALERT_SOURCES) {
      // UniFi and HYCU are Pro integrations: skipped in Community.
      if (source.proOnly && community) continue;
      const interval = intervals.get(source.id);
      if (!interval) continue;
      if (Date.now() - (lastRunAt.get(source.id) || 0) < interval) continue;
      lastRunAt.set(source.id, Date.now());
      try {
        await runIntegrationAlertSource(source);
      } catch (err) {
        console.error(`[integration-alerts] ${source.id}`, err?.message || err);
      }
    }
  } finally {
    tickInFlight = false;
  }
}

export function startIntegrationAlertsPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
}

export function stopIntegrationAlertsPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}
