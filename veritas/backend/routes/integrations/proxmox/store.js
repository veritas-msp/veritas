/** Proxmox clusters stored in v_b_proxmox_clusters (token secret encrypted at rest). */
import { pool } from "../../../database/db.js";
import { decrypt, encrypt } from "../../../utils/auth/encryption.js";
import { ensureProxmoxSchema } from "../../../services/schema/ensureProxmoxSchema.js";
import { normalizeProxmoxUrl } from "./client.js";

const PUBLIC_COLUMNS = `c.id, c.name, c.api_url, c.token_id, c.verify_tls, c.client_id, c.import_servers,
  c.enabled, c.backup_max_age_hours, c.storage_warn_percent, c.storage_crit_percent,
  c.last_sync_at, c.last_sync_status, c.last_sync_error, c.created_at, c.updated_at,
  (c.token_secret_encrypted IS NOT NULL) AS has_secret, cl.name AS client_name`;

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function mapCluster(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    apiUrl: row.api_url,
    tokenId: row.token_id,
    hasSecret: Boolean(row.has_secret),
    verifyTls: Boolean(row.verify_tls),
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? null,
    importServers: Boolean(row.import_servers),
    enabled: Boolean(row.enabled),
    backupMaxAgeHours: row.backup_max_age_hours,
    storageWarnPercent: row.storage_warn_percent,
    storageCritPercent: row.storage_crit_percent,
    lastSyncAt: row.last_sync_at,
    lastSyncStatus: row.last_sync_status,
    lastSyncError: row.last_sync_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Validate and normalise a create/update body. `partial` keeps missing fields unchanged. */
export function parseClusterInput(body = {}, { partial = false } = {}) {
  const out = {};
  const errors = [];
  if (!partial || body.name !== undefined) {
    out.name = String(body.name || "")
      .trim()
      .slice(0, 120);
    if (!out.name) errors.push("name is required");
  }
  if (!partial || body.apiUrl !== undefined) {
    out.apiUrl = normalizeProxmoxUrl(body.apiUrl);
    if (!out.apiUrl) errors.push("apiUrl is required");
  }
  if (!partial || body.tokenId !== undefined) {
    out.tokenId = String(body.tokenId || "").trim();
    if (!/^[^@\s]+@[^!\s]+![^\s=]+$/.test(out.tokenId)) {
      errors.push("tokenId must look like user@realm!tokenname");
    }
  }
  if (body.tokenSecret !== undefined && String(body.tokenSecret).trim()) {
    out.tokenSecret = String(body.tokenSecret).trim();
  } else if (!partial) {
    errors.push("tokenSecret is required");
  }
  if (body.verifyTls !== undefined) out.verifyTls = Boolean(body.verifyTls);
  if (body.clientId !== undefined) {
    const id = Number.parseInt(String(body.clientId ?? ""), 10);
    out.clientId = Number.isFinite(id) && id > 0 ? id : null;
  }
  if (body.importServers !== undefined) out.importServers = Boolean(body.importServers);
  if (body.enabled !== undefined) out.enabled = Boolean(body.enabled);
  if (body.backupMaxAgeHours !== undefined) {
    out.backupMaxAgeHours = clampInt(body.backupMaxAgeHours, 1, 24 * 60, 48);
  }
  if (body.storageWarnPercent !== undefined) {
    out.storageWarnPercent = clampInt(body.storageWarnPercent, 1, 100, 85);
  }
  if (body.storageCritPercent !== undefined) {
    out.storageCritPercent = clampInt(body.storageCritPercent, 1, 100, 95);
  }
  return { value: out, errors };
}

export async function listClusters() {
  await ensureProxmoxSchema();
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS} FROM v_b_proxmox_clusters c
       LEFT JOIN v_b_clients cl ON cl.id = c.client_id
      ORDER BY c.name`,
  );
  return rows.map(mapCluster);
}

export async function getCluster(id) {
  await ensureProxmoxSchema();
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS} FROM v_b_proxmox_clusters c
       LEFT JOIN v_b_clients cl ON cl.id = c.client_id
      WHERE c.id = $1`,
    [id],
  );
  return mapCluster(rows[0]);
}

/** Connection details including the decrypted secret (server side only). */
export async function getClusterCredentials(id) {
  await ensureProxmoxSchema();
  const { rows } = await pool.query(
    `SELECT api_url, token_id, token_secret_encrypted, token_secret_iv, token_secret_auth_tag,
            verify_tls
       FROM v_b_proxmox_clusters WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    apiUrl: row.api_url,
    tokenId: row.token_id,
    secret: decrypt(row.token_secret_encrypted, row.token_secret_iv, row.token_secret_auth_tag),
    verifyTls: Boolean(row.verify_tls),
  };
}

export async function getClusterInventory(id) {
  await ensureProxmoxSchema();
  const { rows } = await pool.query(`SELECT inventory FROM v_b_proxmox_clusters WHERE id = $1`, [
    id,
  ]);
  return rows[0]?.inventory || null;
}

export async function createCluster(input) {
  await ensureProxmoxSchema();
  const enc = encrypt(input.tokenSecret);
  const { rows } = await pool.query(
    `INSERT INTO v_b_proxmox_clusters
       (name, api_url, token_id, token_secret_encrypted, token_secret_iv, token_secret_auth_tag,
        verify_tls, client_id, import_servers, enabled, backup_max_age_hours,
        storage_warn_percent, storage_crit_percent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      input.name,
      input.apiUrl,
      input.tokenId,
      enc?.encrypted ?? null,
      enc?.iv ?? null,
      enc?.authTag ?? null,
      input.verifyTls ?? false,
      input.clientId ?? null,
      input.importServers ?? true,
      input.enabled ?? true,
      input.backupMaxAgeHours ?? 48,
      input.storageWarnPercent ?? 85,
      input.storageCritPercent ?? 95,
    ],
  );
  return getCluster(rows[0].id);
}

const UPDATABLE = {
  name: "name",
  apiUrl: "api_url",
  tokenId: "token_id",
  verifyTls: "verify_tls",
  clientId: "client_id",
  importServers: "import_servers",
  enabled: "enabled",
  backupMaxAgeHours: "backup_max_age_hours",
  storageWarnPercent: "storage_warn_percent",
  storageCritPercent: "storage_crit_percent",
};

export async function updateCluster(id, input) {
  await ensureProxmoxSchema();
  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (input[key] === undefined) continue;
    values.push(input[key]);
    sets.push(`${column} = $${values.length}`);
  }
  if (input.tokenSecret) {
    const enc = encrypt(input.tokenSecret);
    values.push(enc.encrypted, enc.iv, enc.authTag);
    sets.push(
      `token_secret_encrypted = $${values.length - 2}`,
      `token_secret_iv = $${values.length - 1}`,
      `token_secret_auth_tag = $${values.length}`,
    );
  }
  if (sets.length) {
    values.push(id);
    await pool.query(
      `UPDATE v_b_proxmox_clusters SET ${sets.join(", ")}, updated_at = NOW()
        WHERE id = $${values.length}`,
      values,
    );
  }
  return getCluster(id);
}

export async function deleteCluster(id) {
  await ensureProxmoxSchema();
  const { rowCount } = await pool.query(`DELETE FROM v_b_proxmox_clusters WHERE id = $1`, [id]);
  return rowCount > 0;
}

export async function saveSyncResult(id, { inventory, status, error }) {
  await ensureProxmoxSchema();
  await pool.query(
    `UPDATE v_b_proxmox_clusters
        SET inventory = COALESCE($2::jsonb, inventory),
            last_sync_at = NOW(),
            last_sync_status = $3,
            last_sync_error = $4
      WHERE id = $1`,
    [id, inventory ? JSON.stringify(inventory) : null, status, error || null],
  );
}

export async function listEnabledClusterIds() {
  await ensureProxmoxSchema();
  const { rows } = await pool.query(
    `SELECT id FROM v_b_proxmox_clusters WHERE enabled = TRUE ORDER BY id`,
  );
  return rows.map((r) => r.id);
}
