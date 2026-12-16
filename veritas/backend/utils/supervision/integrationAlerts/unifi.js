/**
 * UniFi → centre de supervision : appareils hors ligne.
 *
 * Chaque entreprise est liée à un site d'une console UniFi. Les appareils sont lus site par
 * site (`loadUnifiSiteDevices`) : API Network via le connecteur cloud quand elle répond,
 * sinon la liste Site Manager de la console seule. Sur une console multi-sites que l'API
 * Network ne permet pas de filtrer, seuls les appareils déjà importés dans le matériel de
 * l'entreprise (identifiant UniFi ou MAC) sont attribués : jamais l'appareil d'un autre
 * client.
 *
 * Budget par relevé : sites du tenant 1 fois, sites Network 1 fois par console, appareils
 * 1 fois par site lié (ou par console en repli).
 */
import { pool } from "../../../database/db.js";
import { decrypt } from "../../auth/encryption.js";
import { isUnifiIntegrationEnabled } from "../../integrations/unifiIntegrationStatus.js";
import {
  fetchLocalNetworkDevices,
  getUnifiApiKeys,
} from "../../../routes/integrations/unifi/utils.js";
import {
  createUnifiLookupCache,
  loadUnifiSiteDevices,
} from "../../../routes/integrations/unifi/siteDevices.js";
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
  return [
    "offline",
    "disconnected",
    "heartbeat_missed",
    "lost",
    "unreachable",
    "connection_interrupted",
  ].includes(s);
}

function matchEquipment(device, equipmentIndex) {
  const mac = normalizeMacKey(device.mac);
  return (
    (device.id && equipmentIndex?.byUnifiId.get(String(device.id))) ||
    (mac && equipmentIndex?.byMac.get(mac)) ||
    null
  );
}

/**
 * Alertes d'un client à partir des appareils UniFi relus (pure).
 * `scope: "console"` : seuls les appareils rattachés au matériel du client comptent.
 */
export function buildUnifiAlerts({
  clientId,
  clientName,
  devices = [],
  equipmentIndex,
  scope = "site",
  hostName = null,
  siteName = null,
}) {
  const alerts = [];
  const where = [hostName ? `console ${hostName}` : null, siteName ? `site ${siteName}` : null]
    .filter(Boolean)
    .join(", ");
  for (const device of devices) {
    if (!isUnifiDeviceOffline(device.status)) continue;
    const match = matchEquipment(device, equipmentIndex);
    if (scope === "console" && !match) continue;
    const mac = normalizeMacKey(device.mac);
    const name = match?.name || device.name || device.mac || "Appareil UniFi";
    const gateway =
      device.category === "gateway" ||
      device.category === "router" ||
      /gateway|udm|usg|uxg|ucg|router|routeur/i.test(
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
        output: `${name}${device.model ? ` (${device.model})` : ""} est hors ligne dans UniFi${
          where ? ` — ${where}` : ""
        }`,
        equipmentId: match?.id || null,
        equipmentName: name,
        family: match?.family || device.moduleKey || null,
        criterionKey: "device_offline",
        meta: {
          unifiDeviceId: device.id || null,
          mac: device.mac || null,
          model: device.model || null,
          ip: device.ip || null,
          unifiHostId: device.hostId || null,
          unifiHostName: hostName,
          unifiSiteName: siteName,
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

let lookupCache = createUnifiLookupCache();

async function devicesFor(target, keys, cache) {
  if (target.mode === "dedicated") {
    if (!target.dedicatedUrl || !target.dedicatedKey) return null;
    const apiKey = decrypt(target.dedicatedKey, target.dedicatedIv, target.dedicatedTag);
    if (!apiKey) return null;
    const devices = await fetchLocalNetworkDevices({
      apiUrl: target.dedicatedUrl,
      apiKey,
      siteId: target.dedicatedSite || "default",
      rejectUnauthorized: Boolean(target.rejectUnauthorized),
    });
    // Contrôleur propre au client, site choisi : la liste est celle du client.
    return { devices, scope: "site", siteName: target.dedicatedSite || "default" };
  }
  if (!target.hostId || !target.siteId) return null;
  return loadUnifiSiteDevices({
    keys,
    hostId: target.hostId,
    siteId: target.siteId,
    siteName: target.siteName,
    cache,
  });
}

function mapTarget(row) {
  return {
    clientId: row.client_id,
    clientName: row.client_name,
    mode: row.mapping_mode || "global",
    hostId: row.host_id || null,
    hostName: row.host_name || null,
    siteId: row.site_id || null,
    siteName: row.site_name || null,
    dedicatedUrl: row.dedicated_api_url || null,
    dedicatedKey: row.dedicated_api_key_encrypted || null,
    dedicatedIv: row.dedicated_iv || null,
    dedicatedTag: row.dedicated_auth_tag || null,
    dedicatedSite: row.dedicated_network_site || null,
    rejectUnauthorized: row.dedicated_reject_unauthorized,
  };
}

async function listUnifiTargets() {
  if (!(await isUnifiIntegrationEnabled().catch(() => false))) return [];
  lookupCache = createUnifiLookupCache();
  const { rows } = await pool.query(
    `SELECT u.*, c.name AS client_name
       FROM v_b_clients_unifi u
       JOIN v_b_clients c ON c.id = u.client_id`,
  );
  return rows.map(mapTarget);
}

async function reconcileUnifiTarget(target, cache = lookupCache) {
  const keys = await getUnifiApiKeys();
  const result = await devicesFor(target, keys, cache);
  // Pas de lecture possible (identifiants absents) : on ne touche à rien.
  if (!result) return { open: 0, resolved: 0 };
  const equipmentIndex = await equipmentIndexFor(target.clientId);
  const desired = buildUnifiAlerts({
    clientId: target.clientId,
    clientName: target.clientName,
    devices: result.devices,
    equipmentIndex,
    scope: result.scope,
    hostName: target.mode === "dedicated" ? null : target.hostName,
    siteName: result.siteName || target.siteName,
  });
  return reconcileIntegrationAlerts({
    prefix: UNIFI_PREFIX,
    clientId: target.clientId,
    desired,
    reason: "unifi_ok",
  });
}

/**
 * Ferme tout de suite les alertes UniFi ouvertes d'une entreprise (lien retiré) : sans
 * lien, le relevé ne la relit plus et ses alertes resteraient ouvertes.
 */
export async function closeUnifiAlertsForClient(clientId, reason = "unifi_unlinked") {
  const { autoResolveSupervisionAlertsByQueueItemIds } = await import("../supervisionAlerts.js");
  const { rows } = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE queue_item_id LIKE $1 AND status = ANY($2) AND deleted_at IS NULL`,
    [`${UNIFI_PREFIX}${Number(clientId)}:%`, ["open", "acked", "linked"]],
  );
  if (!rows.length) return 0;
  return autoResolveSupervisionAlertsByQueueItemIds(
    rows.map((row) => row.queue_item_id),
    { reason, immediate: true },
  );
}

/**
 * Relit tout de suite une entreprise après un changement de lien : les alertes de
 * l'ancien site se ferment, celles du nouveau s'ouvrent, sans attendre le relevé.
 */
export async function refreshUnifiAlertsForClient(clientId) {
  if (!(await isUnifiIntegrationEnabled().catch(() => false))) return null;
  const { rows } = await pool.query(
    `SELECT u.*, c.name AS client_name
       FROM v_b_clients_unifi u
       JOIN v_b_clients c ON c.id = u.client_id
      WHERE u.client_id = $1`,
    [clientId],
  );
  if (!rows[0]) return closeUnifiAlertsForClient(clientId);
  return reconcileUnifiTarget(mapTarget(rows[0]), createUnifiLookupCache());
}

export const unifiAlertSource = {
  id: "unifi",
  proOnly: true,
  defaultMinutes: 30,
  listTargets: listUnifiTargets,
  reconcileTarget: (target) => reconcileUnifiTarget(target),
};
