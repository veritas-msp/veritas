/**
 * UniFi → centre de supervision : appareils hors ligne.
 *
 * Budget par client et par relevé : 1 appel (liste des appareils du site ou de la console,
 * paginée par 200). Une console partagée entre plusieurs clients n'est lue qu'une fois par
 * relevé. Les appareils sont rattachés aux équipements Veritas importés (switch, borne
 * Wi-Fi, routeur) par identifiant UniFi ou adresse MAC.
 */
import { pool } from "../../../database/db.js";
import { decrypt } from "../../auth/encryption.js";
import { isUnifiIntegrationEnabled } from "../../integrations/unifiIntegrationStatus.js";
import {
  fetchLocalNetworkDevices,
  fetchNetworkDevicesViaConnector,
  getUnifiApiKeys,
  listDevicesForHost,
  normalizeUnifiDevice,
} from "../../../routes/integrations/unifi/utils.js";
import { buildIntegrationAlert, reconcileIntegrationAlerts } from "./reconcile.js";

const UNIFI_PREFIX = "unifi:";
const SOURCE = "unifi";
const EQUIPMENT_TABLES = [
  ["switch", "v_b_clients_m_switch"],
  ["wifi", "v_b_clients_m_wifi"],
  ["routeur", "v_b_clients_m_routeur"],
];

function normalizeMacKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^0-9a-f]/g, "");
}

/** Vrai si l'état UniFi indique un appareil injoignable. */
export function isUnifiDeviceOffline(status) {
  if (status === 0 || status === "0") return true;
  const s = String(status ?? "")
    .trim()
    .toLowerCase();
  return ["offline", "disconnected", "heartbeat_missed", "lost", "unreachable"].includes(s);
}

/** Alertes d'un client à partir des appareils UniFi relus (pure). */
export function buildUnifiAlerts({ clientId, clientName, devices = [], equipmentIndex }) {
  const alerts = [];
  for (const device of devices) {
    if (!isUnifiDeviceOffline(device.status)) continue;
    const mac = normalizeMacKey(device.mac);
    const match =
      (device.id && equipmentIndex?.byUnifiId.get(String(device.id))) ||
      (mac && equipmentIndex?.byMac.get(mac)) ||
      null;
    const name = match?.name || device.name || device.mac || "Appareil UniFi";
    const gateway = /gateway|udm|usg|uxg|router|routeur/i.test(
      `${device.category || ""} ${device.moduleKey || ""} ${device.model || ""}`,
    );
    alerts.push(
      buildIntegrationAlert({
        prefix: UNIFI_PREFIX,
        source: SOURCE,
        clientId,
        clientName,
        scope: `dev-${mac || device.id}`,
        key: "offline",
        severity: gateway ? "critical" : "warning",
        service: "UniFi : appareil hors ligne",
        output: `${name}${device.model ? ` (${device.model})` : ""} est hors ligne dans UniFi`,
        equipmentId: match?.id || null,
        equipmentName: name,
        family: match?.family || device.moduleKey || null,
        criterionKey: "device_offline",
        meta: {
          unifiDeviceId: device.id || null,
          mac: device.mac || null,
          model: device.model || null,
          ip: device.ip || null,
        },
      }),
    );
  }
  return alerts;
}

async function equipmentIndexFor(clientId) {
  const byUnifiId = new Map();
  const byMac = new Map();
  for (const [family, table] of EQUIPMENT_TABLES) {
    const { rows } = await pool
      .query(
        `SELECT id, name, data FROM ${table}
          WHERE client_id = $1 AND COALESCE(is_active, TRUE) = TRUE`,
        [clientId],
      )
      .catch(() => ({ rows: [] }));
    for (const row of rows) {
      const data = row.data && typeof row.data === "object" ? row.data : {};
      const entry = { id: row.id, name: row.name || data.nom || null, family };
      if (data.unifiId) byUnifiId.set(String(data.unifiId), entry);
      for (const mac of [data.unifiMac, data.mac, data.adresseMac]) {
        const key = normalizeMacKey(mac);
        if (key) byMac.set(key, entry);
      }
    }
  }
  return { byUnifiId, byMac };
}

let hostCache = new Map();

async function devicesFor(target, keys) {
  if (target.mode === "dedicated") {
    if (!target.dedicatedUrl || !target.dedicatedKey) return null;
    const apiKey = decrypt(target.dedicatedKey, target.dedicatedIv, target.dedicatedTag);
    if (!apiKey) return null;
    const raw = await fetchLocalNetworkDevices({
      apiUrl: target.dedicatedUrl,
      apiKey,
      siteId: target.dedicatedSite || "default",
      rejectUnauthorized: Boolean(target.rejectUnauthorized),
    });
    // Contrôleur local (stat/device) : state 1 = connecté, 0 = déconnecté (perdu par
    // normalizeUnifiDevice car falsy).
    return raw.map((d) => (d?.raw?.state === 0 && !d.status ? { ...d, status: "offline" } : d));
  }
  if (!target.hostId) return null;
  if (target.siteId && keys.network) {
    const raw = await fetchNetworkDevicesViaConnector({
      networkApiKey: keys.network,
      hostId: target.hostId,
      siteId: target.siteId,
    }).catch(() => []);
    if (raw.length) {
      return raw.map((d) =>
        normalizeUnifiDevice(d, { hostId: target.hostId, siteId: target.siteId }),
      );
    }
  }
  if (!keys.siteManager) return null;
  if (!hostCache.has(target.hostId)) {
    const raw = await listDevicesForHost(keys.siteManager, target.hostId);
    hostCache.set(
      target.hostId,
      raw.map((d) => normalizeUnifiDevice(d, { hostId: target.hostId })),
    );
  }
  return hostCache.get(target.hostId);
}

async function listUnifiTargets() {
  if (!(await isUnifiIntegrationEnabled().catch(() => false))) return [];
  hostCache = new Map();
  const { rows } = await pool.query(
    `SELECT u.*, c.name AS client_name
       FROM v_b_clients_unifi u
       JOIN v_b_clients c ON c.id = u.client_id`,
  );
  return rows.map((row) => ({
    clientId: row.client_id,
    clientName: row.client_name,
    mode: row.mapping_mode || "global",
    hostId: row.host_id || null,
    siteId: row.site_id || null,
    dedicatedUrl: row.dedicated_api_url || null,
    dedicatedKey: row.dedicated_api_key_encrypted || null,
    dedicatedIv: row.dedicated_iv || null,
    dedicatedTag: row.dedicated_auth_tag || null,
    dedicatedSite: row.dedicated_network_site || null,
    rejectUnauthorized: row.dedicated_reject_unauthorized,
  }));
}

async function reconcileUnifiTarget(target) {
  const keys = await getUnifiApiKeys();
  const devices = await devicesFor(target, keys);
  // Pas de lecture possible (identifiants absents) : on ne touche à rien.
  if (!devices) return { open: 0, resolved: 0 };
  const equipmentIndex = await equipmentIndexFor(target.clientId);
  const desired = buildUnifiAlerts({ ...target, devices, equipmentIndex });
  return reconcileIntegrationAlerts({
    prefix: UNIFI_PREFIX,
    clientId: target.clientId,
    desired,
    reason: "unifi_ok",
  });
}

export const unifiAlertSource = {
  id: "unifi",
  defaultMinutes: 30,
  listTargets: listUnifiTargets,
  reconcileTarget: reconcileUnifiTarget,
};
