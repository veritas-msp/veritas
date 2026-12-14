/**
 * Hyper-V, AWS and Azure connections stored in v_b_virt_connections. Non-secret settings
 * live in `config`; the one secret per connection (AWS secret access key, Azure client
 * secret) is encrypted at rest and never returned to the browser.
 */
import { pool } from "../../../database/db.js";
import { decrypt, encrypt } from "../../../utils/auth/encryption.js";
import { ensureVirtSchema } from "../../../services/schema/ensureVirtSchema.js";

export const PROVIDERS = ["hyperv", "aws", "azure"];

const PUBLIC_COLUMNS = `c.id, c.provider, c.name, c.config, c.client_id, c.import_servers, c.enabled,
  c.backup_max_age_hours, c.storage_warn_percent, c.storage_crit_percent, c.checkpoint_max_age_days,
  c.pending_job_id, c.last_sync_at, c.last_sync_status, c.last_sync_error, c.created_at, c.updated_at,
  (c.secret_encrypted IS NOT NULL) AS has_secret, cl.name AS client_name,
  c.inventory->'summary' AS summary`;

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function mapConnection(row) {
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    config: row.config || {},
    hasSecret: Boolean(row.has_secret),
    clientId: row.client_id ?? null,
    clientName: row.client_name ?? null,
    importServers: Boolean(row.import_servers),
    enabled: Boolean(row.enabled),
    backupMaxAgeHours: row.backup_max_age_hours,
    storageWarnPercent: row.storage_warn_percent,
    storageCritPercent: row.storage_crit_percent,
    checkpointMaxAgeDays: row.checkpoint_max_age_days,
    pendingJobId: row.pending_job_id || null,
    summary: row.summary || null,
    lastSyncAt: row.last_sync_at,
    lastSyncStatus: row.last_sync_status,
    lastSyncError: row.last_sync_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const AWS_REGION = /^[a-z]{2}(-gov)?-[a-z]+-\d$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Provider settings from a request body. Returns { config, errors }. */
export function parseProviderConfig(provider, raw = {}, previous = {}) {
  const src = { ...previous, ...(raw && typeof raw === "object" ? raw : {}) };
  const errors = [];
  const config = {};
  if (provider === "aws") {
    config.accessKeyId = String(src.accessKeyId || "").trim();
    if (!/^(AKIA|ASIA)[A-Z0-9]{12,}$/.test(config.accessKeyId)) {
      errors.push("accessKeyId must look like AKIA…");
    }
    const regions = (
      Array.isArray(src.regions) ? src.regions : String(src.regions || "").split(/[\s,;]+/)
    )
      .map((r) => String(r).trim().toLowerCase())
      .filter(Boolean);
    config.regions = [...new Set(regions)].slice(0, 20);
    if (!config.regions.length) errors.push("at least one region is required");
    const bad = config.regions.filter((r) => !AWS_REGION.test(r));
    if (bad.length) errors.push(`unknown region: ${bad.join(", ")}`);
  } else if (provider === "azure") {
    for (const key of ["tenantId", "appId", "subscriptionId"]) {
      config[key] = String(src[key] || "").trim();
      if (!GUID.test(config[key])) errors.push(`${key} must be a GUID`);
    }
  } else if (provider === "hyperv") {
    config.agentId = String(src.agentId || "").trim();
    if (!GUID.test(config.agentId))
      errors.push("agentId (the RMM agent of the Hyper-V host) is required");
  } else {
    errors.push("unknown provider");
  }
  return { config, errors };
}

/** Validate a create/update body. `partial` keeps missing fields unchanged. */
export function parseConnectionInput(
  body = {},
  { partial = false, provider, previousConfig } = {},
) {
  const out = {};
  const errors = [];
  const prov = provider || String(body.provider || "").trim();
  if (!PROVIDERS.includes(prov)) errors.push("provider must be hyperv, aws or azure");
  else if (!partial) out.provider = prov;
  if (!partial || body.name !== undefined) {
    out.name = String(body.name || "")
      .trim()
      .slice(0, 120);
    if (!out.name) errors.push("name is required");
  }
  if (PROVIDERS.includes(prov) && (!partial || body.config !== undefined)) {
    const parsed = parseProviderConfig(prov, body.config, previousConfig || {});
    out.config = parsed.config;
    errors.push(...parsed.errors);
  }
  const secret = body.secret !== undefined ? String(body.secret).trim() : "";
  if (secret) out.secret = secret;
  else if (!partial && prov !== "hyperv") errors.push("secret is required");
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
  if (body.checkpointMaxAgeDays !== undefined) {
    out.checkpointMaxAgeDays = clampInt(body.checkpointMaxAgeDays, 1, 365, 7);
  }
  return { value: out, errors };
}

export async function listConnections(provider) {
  await ensureVirtSchema();
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS} FROM v_b_virt_connections c
       LEFT JOIN v_b_clients cl ON cl.id = c.client_id
      WHERE ($1::text IS NULL OR c.provider = $1)
      ORDER BY c.name`,
    [provider || null],
  );
  return rows.map(mapConnection);
}

export async function getConnection(id) {
  await ensureVirtSchema();
  const { rows } = await pool.query(
    `SELECT ${PUBLIC_COLUMNS} FROM v_b_virt_connections c
       LEFT JOIN v_b_clients cl ON cl.id = c.client_id
      WHERE c.id = $1`,
    [id],
  );
  return mapConnection(rows[0]);
}

/** The decrypted secret of a connection (server side only). */
export async function getConnectionSecret(id) {
  await ensureVirtSchema();
  const { rows } = await pool.query(
    `SELECT secret_encrypted, secret_iv, secret_auth_tag FROM v_b_virt_connections WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return decrypt(row.secret_encrypted, row.secret_iv, row.secret_auth_tag);
}

export async function getConnectionInventory(id) {
  await ensureVirtSchema();
  const { rows } = await pool.query(`SELECT inventory FROM v_b_virt_connections WHERE id = $1`, [
    id,
  ]);
  return rows[0]?.inventory || null;
}

export async function createConnection(input) {
  await ensureVirtSchema();
  const enc = input.secret ? encrypt(input.secret) : null;
  const { rows } = await pool.query(
    `INSERT INTO v_b_virt_connections
       (provider, name, config, secret_encrypted, secret_iv, secret_auth_tag, client_id,
        import_servers, enabled, backup_max_age_hours, storage_warn_percent,
        storage_crit_percent, checkpoint_max_age_days)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id`,
    [
      input.provider,
      input.name,
      JSON.stringify(input.config || {}),
      enc?.encrypted ?? null,
      enc?.iv ?? null,
      enc?.authTag ?? null,
      input.clientId ?? null,
      input.importServers ?? true,
      input.enabled ?? true,
      input.backupMaxAgeHours ?? 48,
      input.storageWarnPercent ?? 85,
      input.storageCritPercent ?? 95,
      input.checkpointMaxAgeDays ?? 7,
    ],
  );
  return getConnection(rows[0].id);
}

const UPDATABLE = {
  name: "name",
  clientId: "client_id",
  importServers: "import_servers",
  enabled: "enabled",
  backupMaxAgeHours: "backup_max_age_hours",
  storageWarnPercent: "storage_warn_percent",
  storageCritPercent: "storage_crit_percent",
  checkpointMaxAgeDays: "checkpoint_max_age_days",
};

export async function updateConnection(id, input) {
  await ensureVirtSchema();
  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(UPDATABLE)) {
    if (input[key] === undefined) continue;
    values.push(input[key]);
    sets.push(`${column} = $${values.length}`);
  }
  if (input.config !== undefined) {
    values.push(JSON.stringify(input.config));
    sets.push(`config = $${values.length}::jsonb`);
  }
  if (input.secret) {
    const enc = encrypt(input.secret);
    values.push(enc.encrypted, enc.iv, enc.authTag);
    sets.push(
      `secret_encrypted = $${values.length - 2}`,
      `secret_iv = $${values.length - 1}`,
      `secret_auth_tag = $${values.length}`,
    );
  }
  if (sets.length) {
    values.push(id);
    await pool.query(
      `UPDATE v_b_virt_connections SET ${sets.join(", ")}, updated_at = NOW()
        WHERE id = $${values.length}`,
      values,
    );
  }
  return getConnection(id);
}

export async function deleteConnection(id) {
  await ensureVirtSchema();
  const { rowCount } = await pool.query(`DELETE FROM v_b_virt_connections WHERE id = $1`, [id]);
  return rowCount > 0;
}

export async function setPendingJob(id, jobId) {
  await pool.query(`UPDATE v_b_virt_connections SET pending_job_id = $2 WHERE id = $1`, [
    id,
    jobId || null,
  ]);
}

export async function saveSyncResult(id, { inventory, status, error }) {
  await ensureVirtSchema();
  await pool.query(
    `UPDATE v_b_virt_connections
        SET inventory = COALESCE($2::jsonb, inventory),
            last_sync_at = NOW(),
            last_sync_status = $3,
            last_sync_error = $4
      WHERE id = $1`,
    [id, inventory ? JSON.stringify(inventory) : null, status, error || null],
  );
}

export async function listEnabledConnectionIds() {
  await ensureVirtSchema();
  const { rows } = await pool.query(
    `SELECT id FROM v_b_virt_connections WHERE enabled = TRUE ORDER BY id`,
  );
  return rows.map((r) => r.id);
}
