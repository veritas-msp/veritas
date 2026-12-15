/**
 * What Hyper-V, AWS and Azure share once their inventory is read: import the hosts and
 * VMs as servers of the linked company (matched by reference, then name, then IP), and
 * open or close supervision alerts (queue ids virt:<connection>:<equipment>:<key>).
 *
 * A provider returns a normalised inventory:
 *   hosts:    [{ ref, name, status: "online"|"offline", ip, os, vcpu, memBytes, diskBytes, memPercent, cpuPercent }]
 *   guests:   [{ ref, id, name, kind, status: "running"|"stopped"|"paused"|"other", statusLabel,
 *                location, ip, os, vcpu, memBytes, diskBytes, instanceType, memPercent, cpuPercent,
 *                health: "ok"|"warning"|"critical", healthDetail,
 *                backupCovered, lastBackupAt, lastBackupError, backupStatus,
 *                checkpoints: { count, oldestAt } | null }]
 *   storages: [{ name, hostRef, used, total, usedPercent }]
 *   account, warnings, readAt
 */
import crypto from "crypto";
import { pool } from "../../../database/db.js";

const FAMILY = "servers";

/** Integration blocks a server row may carry; a row linked to one is never re-matched by name. */
const INTEGRATION_KEYS = ["proxmox", "hyperv", "aws", "azure"];

export function integrationRef(row) {
  for (const key of INTEGRATION_KEYS) {
    const ref = row?.data?.[key]?.ref;
    if (ref) return ref;
  }
  return null;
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

/** Size in GiB as the server form stores it ("2", "31.5"): the table adds the unit. */
function toGiB(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;
  return String(Math.round((n / 1024 ** 3) * 10) / 10);
}

function formatAge(ms) {
  const hours = Math.round(ms / 3600_000);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

/**
 * ok: recent backup; stale: older than the limit; missing: protected but never backed up;
 * failed: the last backup job failed; uncovered: not protected at all.
 */
export function backupStatusOf({
  covered,
  lastBackupAt,
  lastFailedAt = null,
  maxAgeHours,
  now = Date.now(),
}) {
  const lastMs = lastBackupAt ? new Date(lastBackupAt).getTime() : null;
  const failMs = lastFailedAt ? new Date(lastFailedAt).getTime() : null;
  if (failMs && (!lastMs || failMs > lastMs)) return "failed";
  if (!covered) return lastMs && now - lastMs <= maxAgeHours * 3600_000 ? "ok" : "uncovered";
  if (!lastMs) return "missing";
  return now - lastMs > maxAgeHours * 3600_000 ? "stale" : "ok";
}

const SPEC_FIELDS = ["ip", "type", "systeme", "processeur", "memoire", "stockage"];

/**
 * Value to keep for one field: what the operator typed wins. The integration writes a
 * field only when it is empty or still holds the value it wrote last time (recorded in
 * data.<provider>.filled).
 */
function mergeField(prev, key, next, block) {
  const current = prev[key];
  const filled = block?.filled || {};
  const empty = current === undefined || current === null || String(current).trim() === "";
  if (empty || (key in filled && String(filled[key]) === String(current))) {
    return { value: next ?? (empty ? current : null), filled: next != null };
  }
  return { value: current, filled: false };
}

/**
 * Server rows to write. `entries` are [{ ref, name, spec, meta }]; `existing` the company's
 * server rows ({ id, name, data }). Returns { updates, inserts, refToId }.
 */
export function planInventoryImport({
  provider,
  connectionId,
  connectionName,
  entries,
  existing,
  now,
  markMissing = true,
}) {
  const byRef = new Map();
  const byName = new Map();
  const byIp = new Map();
  for (const row of existing || []) {
    const ref = integrationRef(row);
    if (ref) {
      byRef.set(ref, row);
      continue;
    }
    const key = String(row?.name || row?.data?.name || "")
      .trim()
      .toLowerCase();
    if (key && !byName.has(key)) byName.set(key, row);
    const ip = String(row?.data?.ip || "").trim();
    if (ip && !byIp.has(ip)) byIp.set(ip, row);
  }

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
      match = free(byName.get(String(entry.name).trim().toLowerCase()));
      if (match) matchedBy = "name";
    }
    if (!match && entry.spec.ip) {
      match = free(byIp.get(entry.spec.ip));
      if (match) matchedBy = "ip";
    }
    if (match) usedIds.add(String(match.id));

    const prev = match?.data && typeof match.data === "object" ? match.data : {};
    const prevBlock = prev[provider] && typeof prev[provider] === "object" ? prev[provider] : null;
    const data = { ...prev, name: prev.name || entry.name };
    const filled = {};
    for (const key of SPEC_FIELDS) {
      const { value, filled: wrote } = mergeField(prev, key, entry.spec[key], prevBlock);
      if (value === null || value === undefined || value === "") delete data[key];
      else data[key] = value;
      if (wrote) filled[key] = entry.spec[key];
    }
    data[provider] = {
      ...entry.meta,
      ref: entry.ref,
      connectionId,
      connectionName,
      syncedAt: now,
      filled,
      matchedBy: prevBlock?.matchedBy || matchedBy || "created",
    };
    if (match) {
      updates.push({ id: match.id, name: match.name || entry.name, data });
      refToId.set(entry.ref, String(match.id));
    } else {
      inserts.push({ name: entry.name, data, ref: entry.ref });
    }
  }

  // Gone from the source: kept in Veritas, flagged.
  const prefix = `${provider}:${connectionId}:`;
  for (const row of markMissing ? existing || [] : []) {
    const block = row?.data?.[provider];
    const ref = block?.ref;
    if (!ref || !ref.startsWith(prefix) || seenRefs.has(ref) || block.missing) continue;
    updates.push({
      id: row.id,
      name: row.name,
      data: { ...row.data, [provider]: { ...block, missing: true, syncedAt: now } },
    });
  }
  return { updates, inserts, refToId };
}

/** Entries for planInventoryImport from a normalised inventory. */
export function inventoryEntries(inventory) {
  const hosts = (inventory.hosts || []).map((h) => ({
    ref: h.ref,
    name: h.name,
    spec: {
      ip: h.ip || null,
      type: "physique",
      systeme: h.os || null,
      processeur: h.vcpu ? String(h.vcpu) : null,
      memoire: toGiB(h.memBytes),
      stockage: toGiB(h.diskBytes),
    },
    meta: {
      kind: "host",
      status: h.status,
      cpuPercent: h.cpuPercent ?? null,
      memPercent: h.memPercent ?? null,
    },
  }));
  const guests = (inventory.guests || []).map((g) => ({
    ref: g.ref,
    name: g.name,
    spec: {
      ip: g.ip || null,
      type: "virtuel",
      systeme: g.os || null,
      processeur: g.vcpu ? String(g.vcpu) : null,
      memoire: toGiB(g.memBytes),
      stockage: toGiB(g.diskBytes),
    },
    meta: {
      kind: g.kind,
      id: g.id,
      status: g.status,
      location: g.location || null,
      instanceType: g.instanceType || null,
      health: g.health || "ok",
      healthDetail: g.healthDetail || null,
      lastBackupAt: g.lastBackupAt || null,
      lastBackupError: g.lastBackupError || null,
      backupStatus: g.backupStatus || null,
      backupCovered: g.backupCovered ?? null,
    },
  }));
  return [...hosts, ...guests];
}

export async function writeServerPlan(clientId, plan) {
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
        [clientId, `${slug(ins.name)}-${crypto.randomUUID()}`, ins.name, JSON.stringify(ins.data)],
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

const SERVICE = {
  hyperv: {
    host: "Hyper-V host",
    health: "Hyper-V VM",
    backup: "Backup",
    checkpoint: "Hyper-V checkpoints",
  },
  aws: { host: "AWS", health: "EC2 status checks", backup: "AWS Backup", checkpoint: "Snapshots" },
  azure: { host: "Azure", health: "Azure VM", backup: "Azure Backup", checkpoint: "Snapshots" },
};

/** Alerts wanted for an inventory, attached to the imported servers. */
export function buildVirtAlerts({ connection, inventory, refToId, now = Date.now() }) {
  const names = SERVICE[connection.provider] || SERVICE.hyperv;
  const alerts = [];
  const push = ({ ref, key, severity, service, output, equipmentName }) => {
    const equipmentId = refToId.get(ref);
    if (!equipmentId) return;
    const label = severity === "critical" ? "Critical" : "Warning";
    const queueItemId = `virt:${connection.id}:${equipmentId}:${slug(key, 100)}`;
    const title = `${label} - ${service}`;
    alerts.push({
      id: queueItemId,
      queueItemId,
      domain: "devices",
      severity,
      clientId: connection.clientId,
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
        clientName: connection.clientName || null,
        equipmentName,
        source: connection.provider,
        virtConnectionId: connection.id,
      },
    });
  };

  for (const h of inventory.hosts || []) {
    if (h.status === "offline") {
      push({
        ref: h.ref,
        key: "host-status",
        severity: "critical",
        service: names.host,
        output: h.statusDetail || `${h.name} does not answer`,
        equipmentName: h.name,
      });
    }
  }

  for (const s of inventory.storages || []) {
    if (s.usedPercent === null || s.usedPercent === undefined) continue;
    const severity =
      s.usedPercent >= connection.storageCritPercent
        ? "critical"
        : s.usedPercent >= connection.storageWarnPercent
          ? "warning"
          : null;
    if (!severity) continue;
    const host = (inventory.hosts || []).find((h) => h.ref === s.hostRef);
    push({
      ref: s.hostRef,
      key: `storage-${s.name}-${severity}`,
      severity,
      service: `Volume ${s.name}`,
      output: `${s.usedPercent}% used (warn/crit at ${connection.storageWarnPercent}%/${connection.storageCritPercent}%)`,
      equipmentName: host?.name || s.name,
    });
  }

  for (const g of inventory.guests || []) {
    if (g.health === "critical" || g.health === "warning") {
      push({
        ref: g.ref,
        key: `health-${g.health}`,
        severity: g.health,
        service: names.health,
        output: g.healthDetail || `${g.name} reports a ${g.health} state`,
        equipmentName: g.name,
      });
    }
    const age = g.lastBackupAt ? now - new Date(g.lastBackupAt).getTime() : null;
    if (g.backupStatus === "failed") {
      push({
        ref: g.ref,
        key: "backup-failed",
        severity: "critical",
        service: names.backup,
        output: g.lastBackupError
          ? `The last backup of ${g.name} failed: ${g.lastBackupError}`
          : `The last backup of ${g.name} failed`,
        equipmentName: g.name,
      });
    } else if (g.backupStatus === "stale") {
      push({
        ref: g.ref,
        key: "backup-stale",
        severity: "warning",
        service: names.backup,
        output: `Last backup ${formatAge(age)} ago (limit ${connection.backupMaxAgeHours} h)`,
        equipmentName: g.name,
      });
    } else if (g.backupStatus === "missing") {
      push({
        ref: g.ref,
        key: "backup-missing",
        severity: "warning",
        service: names.backup,
        output: `${g.name} is protected but has no backup yet`,
        equipmentName: g.name,
      });
    }
    const oldest = g.checkpoints?.oldestAt ? new Date(g.checkpoints.oldestAt).getTime() : null;
    const maxDays = connection.checkpointMaxAgeDays || 7;
    if (oldest && now - oldest > maxDays * 86_400_000) {
      push({
        ref: g.ref,
        key: "checkpoint-old",
        severity: "warning",
        service: names.checkpoint,
        output: `${g.checkpoints.count} checkpoint(s), the oldest is ${formatAge(now - oldest)} old (limit ${maxDays} days)`,
        equipmentName: g.name,
      });
    }
  }
  return alerts;
}

/** Open the wanted alerts, resolve the connection's other open ones. */
export async function reconcileVirtAlerts(connection, desired) {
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
  const policy = await getClientMonitoringAlertPolicy(connection.clientId).catch(() => null);
  if (policy && isClientMonitoringAlertsSuspended(policy)) wanted = [];
  // Règles d'alerte : serveurs non surveillés, ou virtualisation coupée / critiques seulement.
  const rules = await getSupervisionAlertRules().catch(() => null);
  if (rules && !isSupervisionFamilyMonitored(FAMILY, rules)) wanted = [];
  if (rules) wanted = wanted.filter((a) => isSupervisionAlertAllowedBySource(a, rules));
  if (wanted.length) {
    const muted = new Set();
    for (const equipmentId of new Set(wanted.map((a) => a.equipmentId))) {
      const settings = await getEquipmentAlertSettings(
        connection.clientId,
        equipmentId,
        FAMILY,
      ).catch(() => null);
      if (settings && !areMonitoringAlertsEnabled(settings)) muted.add(equipmentId);
    }
    wanted = wanted.filter((a) => !muted.has(a.equipmentId));
  }

  if (wanted.length) await ensureSupervisionAlertsSeen(wanted);
  const wantedIds = new Set(wanted.map((a) => a.queueItemId));
  const { rows } = await pool.query(
    `SELECT queue_item_id FROM v_b_supervision_alerts
      WHERE queue_item_id LIKE $1 AND status = ANY($2) AND deleted_at IS NULL`,
    [`virt:${connection.id}:%`, ["open", "acked", "linked"]],
  );
  const stale = rows.map((r) => r.queue_item_id).filter((id) => !wantedIds.has(id));
  const resolved = stale.length
    ? await autoResolveSupervisionAlertsByQueueItemIds(stale, {
        reason: `${connection.provider}_ok`,
      })
    : 0;
  return { open: wanted.length, resolved };
}
