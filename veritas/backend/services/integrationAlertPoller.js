/**
 * Alertes des intégrations dans le centre de supervision (toutes les 30 min).
 *
 * 1. Relance la synchro des jobs de sauvegarde (Checkmk, HYCU) si l'alerte « sauvegarde en
 *    retard » est active, pour que la date de dernière sauvegarde soit fraîche.
 * 2. Relève les équipements UniFi hors ligne si l'alerte est active.
 * 3. Réconcilie les alertes (antivirus, antispam, Microsoft 365 se lisent dans les données
 *    déjà synchronisées : aucun appel externe pour elles).
 */
import { pool } from "../database/db.js";
import { canRunAutoSchemaMigrations } from "../utils/setupState.js";
import { decrypt } from "../utils/encryption.js";
import { isCheckmkIntegrationEnabled } from "../utils/checkmkIntegrationStatus.js";
import { getCheckmkMonitoringSettings } from "../utils/checkmkMonitoringSettings.js";
import { isHycuIntegrationEnabled } from "../utils/hycuIntegrationStatus.js";
import { isUnifiIntegrationEnabled } from "../utils/unifiIntegrationStatus.js";
import {
  getSupervisionAlertRules,
  isSupervisionCriterionEnabled,
} from "../utils/supervisionAlertRules.js";
import {
  markBackupProviderSynced,
  reconcileIntegrationSupervisionAlerts,
  setUnifiLiveSnapshot,
} from "../utils/integrationSupervisionReconcile.js";

const TICK_MS = 30 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 90 * 1000;
const BACKUP_SYNC_MIN_INTERVAL_MS = 60 * 60 * 1000;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;
const lastBackupSyncAt = { checkmk: 0, hycu: 0 };

/** États UniFi qui veulent dire « hors ligne » (Site Manager : texte, Network : 0). */
export function isUnifiOfflineStatus(status) {
  const s = String(status ?? "")
    .trim()
    .toLowerCase();
  return s === "offline" || s === "disconnected" || s === "0";
}

async function syncBackups() {
  const now = Date.now();
  if (now - lastBackupSyncAt.checkmk >= BACKUP_SYNC_MIN_INTERVAL_MS) {
    lastBackupSyncAt.checkmk = now;
    try {
      const [enabled, settings] = await Promise.all([
        isCheckmkIntegrationEnabled(),
        getCheckmkMonitoringSettings(),
      ]);
      if (enabled && !settings?.surveillanceSuspended) {
        const { runSaveJobsSync } = await import("../routes/integrations/checkmk/saveJobsSync.js");
        await runSaveJobsSync({});
        markBackupProviderSynced("checkmk");
      }
    } catch (err) {
      console.warn("[integration-alert-poller] checkmk backups:", err?.message || err);
    }
  }
  if (now - lastBackupSyncAt.hycu >= BACKUP_SYNC_MIN_INTERVAL_MS) {
    lastBackupSyncAt.hycu = now;
    try {
      if (await isHycuIntegrationEnabled()) {
        const { runHycuSaveJobsSync } = await import("../routes/integrations/hycu/saveJobsSync.js");
        await runHycuSaveJobsSync({});
        markBackupProviderSynced("hycu");
      }
    } catch (err) {
      console.warn("[integration-alert-poller] hycu backups:", err?.message || err);
    }
  }
}

/**
 * Équipements UniFi hors ligne, par entreprise reliée.
 * @returns {Promise<Map<number, { ok: boolean, offline: any[] }>>}
 */
export async function collectUnifiOffline() {
  const clients = new Map();
  const result = await pool.query(`SELECT * FROM v_b_clients_unifi`).catch((err) => {
    if (err?.code === "42P01") return { rows: [] };
    throw err;
  });
  if (!result.rows.length) return clients;
  const utils = await import("../routes/integrations/unifi/utils.js");

  const globalRows = result.rows.filter(
    (row) => String(row.mapping_mode || "global").toLowerCase() !== "dedicated" && row.host_id,
  );
  let hostsById = null;
  let siteManagerKey = null;
  if (globalRows.length) {
    try {
      const keys = await utils.getUnifiApiKeys();
      siteManagerKey = keys.siteManager || null;
      if (siteManagerKey) {
        const hosts = await utils.listAllHosts(siteManagerKey);
        hostsById = new Map(hosts.map((h) => [String(h.id || h.hostId || h.host_id), h]));
      }
    } catch (err) {
      console.warn("[integration-alert-poller] unifi hosts:", err?.message || err);
    }
  }

  for (const row of result.rows) {
    const clientId = Number(row.client_id);
    if (!Number.isFinite(clientId)) continue;
    const mode = String(row.mapping_mode || "global").toLowerCase();
    try {
      if (mode === "dedicated") {
        if (!row.dedicated_api_url || !row.dedicated_api_key_encrypted) continue;
        const apiKey = decrypt(
          row.dedicated_api_key_encrypted,
          row.dedicated_iv,
          row.dedicated_auth_tag,
        );
        if (!apiKey) throw new Error("clé UniFi illisible");
        const devices = await utils.fetchLocalNetworkDevices({
          apiUrl: row.dedicated_api_url,
          apiKey,
          siteId: row.dedicated_network_site || "default",
          rejectUnauthorized: row.dedicated_reject_unauthorized === true,
        });
        clients.set(clientId, {
          ok: true,
          offline: devices
            .filter((d) => isUnifiOfflineStatus(d.status))
            .map((d) => ({ ...d, raw: undefined, kind: "device" })),
        });
        continue;
      }
      if (!row.host_id) continue;
      const host = hostsById?.get(String(row.host_id));
      if (!host || !siteManagerKey) {
        clients.set(clientId, { ok: false, offline: [] });
        continue;
      }
      const hostOnline =
        host.reportedState?.deviceState === "ONLINE" ||
        host.isOnline === true ||
        host.status === "online";
      if (!hostOnline) {
        clients.set(clientId, {
          ok: true,
          offline: [
            {
              kind: "console",
              id: String(row.host_id),
              name: host.reportedState?.hostname || host.hostname || host.name || row.host_id,
              model: host.reportedState?.hardware?.model || host.model || "",
              ip: host.reportedState?.ipAddrs?.[0] || host.ipAddress || "",
            },
          ],
        });
        continue;
      }
      const raw = await utils.listDevicesForHost(siteManagerKey, row.host_id);
      const devices = raw
        .map((d) => utils.normalizeUnifiDevice(d, { hostId: row.host_id }))
        .filter((d) => !row.site_id || !d.siteId || String(d.siteId) === String(row.site_id));
      clients.set(clientId, {
        ok: true,
        offline: devices
          .filter((d) => isUnifiOfflineStatus(d.status))
          .map((d) => ({ ...d, raw: undefined, kind: "device" })),
      });
    } catch (err) {
      console.warn(`[integration-alert-poller] unifi client ${clientId}:`, err?.message || err);
      clients.set(clientId, { ok: false, offline: [] });
    }
  }
  return clients;
}

export async function runIntegrationAlertTick() {
  const rules = await getSupervisionAlertRules({ fresh: true });
  if (isSupervisionCriterionEnabled("sauvegardes", "backup_late", rules)) {
    await syncBackups();
  }
  if (isSupervisionCriterionEnabled("unifi", "unifi_offline", rules)) {
    try {
      setUnifiLiveSnapshot(
        (await isUnifiIntegrationEnabled()) ? await collectUnifiOffline() : new Map(),
      );
    } catch (err) {
      console.warn("[integration-alert-poller] unifi:", err?.message || err);
    }
  } else {
    // Règle coupée : relevé vide → les alertes UniFi ouvertes se ferment.
    setUnifiLiveSnapshot(new Map());
  }
  return reconcileIntegrationSupervisionAlerts({ force: true });
}

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    if (!(await canRunAutoSchemaMigrations())) return;
    await runIntegrationAlertTick();
  } catch (err) {
    console.error("[integration-alert-poller]", err?.message || err);
  } finally {
    tickInFlight = false;
  }
}

export function startIntegrationAlertPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(runTick, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
  timer.unref?.();
  firstRunTimer.unref?.();
}

export function stopIntegrationAlertPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}
