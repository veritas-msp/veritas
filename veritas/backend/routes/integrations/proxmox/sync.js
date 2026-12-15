/**
 * Proxmox synchronisation: read a cluster, import its nodes and guests as servers of the
 * linked company, and open or close supervision alerts (node offline, storage full,
 * backups failed or too old).
 */
import crypto from "crypto";
import { pool } from "../../../database/db.js";
import { createProxmoxClient, readProxmoxInventory } from "./client.js";
import { getCluster, getClusterCredentials, saveSyncResult } from "./store.js";
import { integrationRef } from "../virt/shared.js";

const FAMILY = "servers";
const running = new Map();

export function nodeRef(clusterId, node) {
  return `pve:${clusterId}:node:${node}`;
}

export function guestRef(clusterId, vmid) {
  return `pve:${clusterId}:vm:${vmid}`;
}

function slug(value, max = 60) {
  return (
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max) || "x"
  );
}

function formatAge(ms) {
  const hours = Math.round(ms / 3600_000);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

/**
 * Server rows to write for a cluster inventory. `existing` are the company's current
 * server rows ({ id, name, data }). A row is matched by its Proxmox reference first, then
 * by name (an existing server, e.g. already linked to Checkmk, keeps its id and fields).
 * Returns { updates: [{ id, name, data }], inserts: [{ name, data, ref }], refToId }.
 */
/** Size in GiB as the server form stores it ("2", "31.5"): the table adds the unit. */
function toGiB(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;
  return String(Math.round((n / 1024 ** 3) * 10) / 10);
}

/** Fields Proxmox may fill on a server row. */
const SPEC_FIELDS = ["ip", "type", "systeme", "processeur", "memoire", "stockage"];

/**
 * Value to keep for one field: what the operator typed wins. Proxmox writes a field only
 * when it is empty or still holds the value Proxmox wrote last time (recorded in
 * data.proxmox.filled), so a VM given more RAM is followed but a hand-typed value is not
 * overwritten.
 */
function mergeField(prev, key, next) {
  const current = prev[key];
  const filled = prev?.proxmox?.filled || {};
  const legacyOwned =
    prev?.proxmox && !prev.proxmox.filled && legacyProxmoxValue(key, current, prev.proxmox);
  const owned = current === undefined || current === null || String(current).trim() === "";
  if (owned || legacyOwned || (key in filled && String(filled[key]) === String(current))) {
    return { value: next ?? (owned ? current : null), filled: next != null };
  }
  return { value: current, filled: false };
}

/** Values written by the first Proxmox import (2.0.87), before data.proxmox.filled existed. */
function legacyProxmoxValue(key, value, proxmox) {
  const v = String(value ?? "");
  if (key === "memoire") return /^\d+(\.\d+)? GB$/.test(v);
  if (key === "systeme") return v === "Conteneur LXC" || /^Proxmox VE/.test(v);
  if (key === "type") return (v === "virtuel" || v === "physique") && Boolean(proxmox?.ref);
  return false;
}

/**
 * Server rows to write for a cluster inventory. `existing` are the company's current
 * server rows ({ id, name, data }). A row is matched by its Proxmox reference first, then
 * by name, then by IP address (an existing server keeps its id, Checkmk link and fields).
 * Returns { updates: [{ id, name, data }], inserts: [{ name, data, ref }], refToId }.
 */
export function planServerImport({ clusterId, clusterName, inventory, existing, now }) {
  const byRef = new Map();
  const byName = new Map();
  const byIp = new Map();
  for (const row of existing || []) {
    const ref = row?.data?.proxmox?.ref;
    if (ref) {
      byRef.set(ref, row);
      continue;
    }
    // Linked to Hyper-V, AWS or Azure: not a candidate for a Proxmox match.
    if (integrationRef(row)) continue;
    const key = String(row?.name || row?.data?.name || "")
      .trim()
      .toLowerCase();
    if (key && !byName.has(key)) byName.set(key, row);
    const ip = String(row?.data?.ip || "").trim();
    if (ip && !byIp.has(ip)) byIp.set(ip, row);
  }

  const entries = [
    ...(inventory.nodes || []).map((n) => ({
      ref: nodeRef(clusterId, n.node),
      name: n.node,
      spec: {
        ip: n.ip || null,
        type: "physique",
        systeme: inventory.version ? `Proxmox VE ${inventory.version}` : "Proxmox VE",
        processeur: n.maxcpu ? String(n.maxcpu) : null,
        memoire: toGiB(n.maxmem),
        stockage: null,
      },
      proxmox: {
        kind: "node",
        node: n.node,
        status: n.status,
        cpu: n.cpu,
        maxcpu: n.maxcpu,
        memPercent: n.memPercent,
        maxmem: n.maxmem,
        uptime: n.uptime,
      },
    })),
    ...(inventory.guests || []).map((g) => ({
      ref: guestRef(clusterId, g.vmid),
      name: g.name,
      spec: {
        ip: g.ip || null,
        type: "virtuel",
        systeme: g.osLabel || (g.type === "lxc" ? "Conteneur LXC" : "Machine virtuelle"),
        processeur: g.maxcpu ? String(g.maxcpu) : null,
        memoire: toGiB(g.maxmem),
        stockage: toGiB(g.maxdisk),
      },
      proxmox: {
        kind: g.type,
        vmid: g.vmid,
        node: g.node,
        status: g.status,
        ostype: g.ostype || null,
        cpu: g.cpu,
        maxcpu: g.maxcpu,
        memPercent: g.memPercent,
        maxmem: g.maxmem,
        maxdisk: g.maxdisk,
        uptime: g.uptime,
        tags: g.tags,
        lastBackupAt: g.lastBackupAt,
        lastBackupSize: g.lastBackupSize,
        lastBackupStorage: g.lastBackupStorage,
        lastBackupError: g.lastBackupError,
        backupCovered: g.backupCovered,
        backupStatus: g.backupStatus,
      },
    })),
  ];

  const updates = [];
  const inserts = [];
  const refToId = new Map();
  const seenRefs = new Set();
  const usedIds = new Set();
  const free = (row) => (row && !usedIds.has(String(row.id)) ? row : null);
  for (const entry of entries) {
    seenRefs.add(entry.ref);
    let matchedBy = null;
    let match = free(byRef.get(entry.ref));
    if (match) matchedBy = "ref";
    if (!match) {
      match = free(byName.get(entry.name.trim().toLowerCase()));
      if (match) matchedBy = "name";
    }
    if (!match && entry.spec.ip) {
      match = free(byIp.get(entry.spec.ip));
      if (match) matchedBy = "ip";
    }
    if (match) usedIds.add(String(match.id));

    const prev = match?.data && typeof match.data === "object" ? match.data : {};
    const data = { ...prev, name: prev.name || entry.name };
    const filled = {};
    for (const key of SPEC_FIELDS) {
      const { value, filled: wrote } = mergeField(prev, key, entry.spec[key]);
      if (value === null || value === undefined || value === "") delete data[key];
      else data[key] = value;
      if (wrote) filled[key] = entry.spec[key];
    }
    data.proxmox = {
      ...entry.proxmox,
      ref: entry.ref,
      clusterId,
      clusterName,
      syncedAt: now,
      filled,
      matchedBy: prev?.proxmox?.matchedBy || matchedBy || "created",
    };
    if (match) {
      updates.push({ id: match.id, name: match.name || entry.name, data });
      refToId.set(entry.ref, String(match.id));
    } else {
      inserts.push({ name: entry.name, data, ref: entry.ref });
    }
  }

  // Guests gone from the cluster stay in Veritas, flagged.
  for (const row of existing || []) {
    const ref = row?.data?.proxmox?.ref;
    if (!ref || !ref.startsWith(`pve:${clusterId}:`) || seenRefs.has(ref)) continue;
    if (row.data.proxmox.missing) continue;
    updates.push({
      id: row.id,
      name: row.name,
      data: { ...row.data, proxmox: { ...row.data.proxmox, missing: true, syncedAt: now } },
    });
  }
  return { updates, inserts, refToId };
}

async function importServers(cluster, inventory) {
  const now = new Date().toISOString();
  const { rows: existing } = await pool.query(
    `SELECT id, name, data FROM v_b_clients_m_servers WHERE client_id = $1`,
    [cluster.clientId],
  );
  const plan = planServerImport({
    clusterId: cluster.id,
    clusterName: inventory.clusterName || cluster.name,
    inventory,
    existing,
    now,
  });
  const client = await pool.connect();
  let inserted = 0;
  try {
    await client.query("BEGIN");
    for (const u of plan.updates) {
      await client.query(
        `UPDATE v_b_clients_m_servers SET data = $2::jsonb, updated_at = NOW() WHERE id = $1`,
        [u.id, JSON.stringify(u.data)],
      );
    }
    for (const ins of plan.inserts) {
      const { rows } = await client.query(
        `INSERT INTO v_b_clients_m_servers (client_id, item_key, name, data, is_active)
         VALUES ($1, $2, $3, $4::jsonb, TRUE) RETURNING id`,
        [
          cluster.clientId,
          `${slug(ins.name)}-${crypto.randomUUID()}`,
          ins.name,
          JSON.stringify(ins.data),
        ],
      );
      plan.refToId.set(ins.ref, String(rows[0].id));
      inserted += 1;
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return { refToId: plan.refToId, inserted, updated: plan.updates.length };
}

/**
 * Alerts wanted for a cluster inventory, attached to the imported servers.
 * Queue ids: pve:<cluster>:<equipment>:<key>.
 */
export function buildProxmoxAlerts({ cluster, inventory, refToId, clientName, now = Date.now() }) {
  const alerts = [];
  const push = ({ ref, key, severity, service, output, equipmentName }) => {
    const equipmentId = refToId.get(ref);
    if (!equipmentId) return;
    const label = severity === "critical" ? "Critical" : "Warning";
    const queueItemId = `pve:${cluster.id}:${equipmentId}:${slug(key, 100)}`;
    const title = `${label} - ${service}`;
    alerts.push({
      id: queueItemId,
      queueItemId,
      domain: "devices",
      severity,
      clientId: cluster.clientId,
      equipmentId,
      title,
      label: title,
      subtitle: equipmentName,
      raisedAt: null,
      meta: {
        criterionKey: severity === "critical" ? "monitor_critical" : "monitor_warning",
        family: FAMILY,
        serviceName: service,
        serviceKey: key,
        fingerprint: `${severity}|${key}`,
        pluginOutput: output,
        clientName: clientName || null,
        equipmentName,
        source: "proxmox",
        proxmoxClusterId: cluster.id,
      },
    });
  };

  for (const n of inventory.nodes || []) {
    if (n.status !== "online") {
      push({
        ref: nodeRef(cluster.id, n.node),
        key: "node-status",
        severity: "critical",
        service: "Proxmox node",
        output: `Node ${n.node} is ${n.status} in Proxmox`,
        equipmentName: n.node,
      });
    }
  }

  const seenShared = new Set();
  for (const s of inventory.storages || []) {
    if (s.usedPercent === null || s.usedPercent === undefined) continue;
    if (s.shared) {
      if (seenShared.has(s.storage)) continue;
      seenShared.add(s.storage);
    }
    const severity =
      s.usedPercent >= cluster.storageCritPercent
        ? "critical"
        : s.usedPercent >= cluster.storageWarnPercent
          ? "warning"
          : null;
    if (!severity) continue;
    push({
      ref: nodeRef(cluster.id, s.node),
      // The severity is part of the key: a warning that turns critical opens a new alert.
      key: `storage-${s.storage}-${severity}`,
      severity,
      service: `Storage ${s.storage}`,
      output: `${s.usedPercent}% used (warn/crit at ${cluster.storageWarnPercent}%/${cluster.storageCritPercent}%)`,
      equipmentName: s.node,
    });
  }

  for (const g of inventory.guests || []) {
    const ref = guestRef(cluster.id, g.vmid);
    const age = g.lastBackupAt ? now - new Date(g.lastBackupAt).getTime() : null;
    if (g.backupStatus === "failed") {
      push({
        ref,
        key: "backup-failed",
        severity: "critical",
        service: "Proxmox backup",
        output:
          g.lastBackupError && g.lastBackupError !== "failed"
            ? `The last backup of ${g.name} (${g.vmid}) failed: ${g.lastBackupError}`
            : `The last backup of ${g.name} (${g.vmid}) failed`,
        equipmentName: g.name,
      });
    } else if (g.backupStatus === "stale") {
      push({
        ref,
        key: "backup-stale",
        severity: "warning",
        service: "Proxmox backup",
        output: `Last backup ${formatAge(age)} ago (limit ${g.backupMaxAgeHours || cluster.backupMaxAgeHours} h)`,
        equipmentName: g.name,
      });
    } else if (g.backupStatus === "missing") {
      push({
        ref,
        key: "backup-missing",
        severity: "warning",
        service: "Proxmox backup",
        output: `${g.name} (${g.vmid}) is in a backup job but has no backup yet`,
        equipmentName: g.name,
      });
    }
  }
  return alerts;
}

async function reconcileAlerts(cluster, desired) {
  const { autoResolveSupervisionAlertsByQueueItemIds, ensureSupervisionAlertsSeen } =
    await import("../../../utils/supervision/supervisionAlerts.js");
  const { getClientMonitoringAlertPolicy, isClientMonitoringAlertsSuspended } =
    await import("../../../utils/supervision/clientMonitoringAlerts.js");
  const { areMonitoringAlertsEnabled, getEquipmentAlertSettings } =
    await import("../../../utils/supervision/equipmentMonitoringAlerts.js");

  const {
    getSupervisionAlertRules,
    isSupervisionAlertAllowedBySource,
    isSupervisionFamilyMonitored,
  } = await import("../../../utils/supervision/supervisionAlertRules.js");

  let wanted = desired;
  const policy = await getClientMonitoringAlertPolicy(cluster.clientId).catch(() => null);
  if (policy && isClientMonitoringAlertsSuspended(policy)) wanted = [];
  // Serveurs non surveillés (Règles d'alerte) : rien à ouvrir, les alertes ouvertes se résolvent.
  const rules = await getSupervisionAlertRules().catch(() => null);
  if (rules && !isSupervisionFamilyMonitored(FAMILY, rules)) wanted = [];
  // Proxmox coupé ou réglé sur « critiques seulement » (Règles d'alerte › Par provenance).
  if (rules) wanted = wanted.filter((a) => isSupervisionAlertAllowedBySource(a, rules));
  if (wanted.length) {
    const muted = new Set();
    for (const equipmentId of new Set(wanted.map((a) => a.equipmentId))) {
      const settings = await getEquipmentAlertSettings(cluster.clientId, equipmentId, FAMILY).catch(
        () => null,
      );
      if (settings && !areMonitoringAlertsEnabled(settings)) muted.add(equipmentId);
    }
    wanted = wanted.filter((a) => !muted.has(a.equipmentId));
  }

  if (wanted.length) await ensureSupervisionAlertsSeen(wanted);
  const wantedIds = new Set(wanted.map((a) => a.queueItemId));
  const { rows } = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE queue_item_id LIKE $1 AND status = ANY($2) AND deleted_at IS NULL`,
    [`pve:${cluster.id}:%`, ["open", "acked", "linked"]],
  );
  const stale = rows.map((r) => r.queue_item_id).filter((id) => !wantedIds.has(id));
  const resolved = stale.length
    ? await autoResolveSupervisionAlertsByQueueItemIds(stale, { reason: "proxmox_ok" })
    : 0;
  return { open: wanted.length, resolved };
}

/** Read one cluster and apply the result. Never throws: the outcome is stored and returned. */
export async function runProxmoxClusterSync(clusterId) {
  if (running.has(clusterId)) return running.get(clusterId);
  const job = (async () => {
    const cluster = await getCluster(clusterId);
    if (!cluster) return { ok: false, error: "Cluster not found" };
    try {
      const credentials = await getClusterCredentials(clusterId);
      if (!credentials?.secret) throw new Error("API token secret missing");
      const inventory = await readProxmoxInventory(createProxmoxClient(credentials), {
        maxAgeHours: cluster.backupMaxAgeHours,
      });
      let servers = null;
      let alerts = null;
      if (cluster.clientId && cluster.importServers) {
        servers = await importServers(cluster, inventory);
        const refToId = servers.refToId;
        for (const n of inventory.nodes)
          n.equipmentId = refToId.get(nodeRef(cluster.id, n.node)) || null;
        for (const g of inventory.guests)
          g.equipmentId = refToId.get(guestRef(cluster.id, g.vmid)) || null;
        const desired = buildProxmoxAlerts({
          cluster,
          inventory,
          refToId,
          clientName: cluster.clientName,
        });
        alerts = await reconcileAlerts(cluster, desired);
      }
      inventory.summary = {
        nodes: inventory.nodes.length,
        guests: inventory.guests.length,
        serversInserted: servers?.inserted ?? 0,
        serversUpdated: servers?.updated ?? 0,
        alertsOpen: alerts?.open ?? 0,
        alertsResolved: alerts?.resolved ?? 0,
      };
      const status = inventory.warnings.length ? "partial" : "ok";
      await saveSyncResult(clusterId, {
        inventory,
        status,
        error: inventory.warnings.join("\n") || null,
      });
      return { ok: true, status, summary: inventory.summary, warnings: inventory.warnings };
    } catch (error) {
      const message = error?.message || String(error);
      await saveSyncResult(clusterId, { inventory: null, status: "error", error: message }).catch(
        () => {},
      );
      return { ok: false, error: message };
    }
  })();
  running.set(clusterId, job);
  try {
    return await job;
  } finally {
    running.delete(clusterId);
  }
}
