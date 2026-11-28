import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../database/db.js";
import { canRunAutoSchemaMigrations } from "../utils/setupState.js";
import {
  ALL_PERMISSION_KEYS,
  defaultPermissionsForProfile,
  expandLegacyGrantedKeys,
  enforcePermissionDependencies,
} from "../config/permissionCatalog.js";
import { getPresetForProfile, SUPER_ADMIN_PROFILE_NAME } from "../config/permissionPresets.js";
import { ensureSuperAdminProfile } from "./ensureProfilesSchema.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const MIGRATION_FILE = "schema/patches/20260707_profile_permissions.sql";
let ensuredCatalogSize = -1;
async function tableExists(client, table) {
  const { rows } = await client.query(`SELECT to_regclass($1) AS reg`, [`public.${table}`]);
  return Boolean(rows[0]?.reg);
}
function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}
function hasAnyViewPermission(perms) {
  for (const key of perms) {
    if (String(key).endsWith(".view")) return true;
  }
  return false;
}
function normalizeGranted(set) {
  return enforcePermissionDependencies(set instanceof Set ? set : new Set(set));
}
async function writeProfileMatrix(client, name, grantedSet) {
  const normalized = normalizeGranted(grantedSet instanceof Set ? grantedSet : new Set(grantedSet));
  const values = [];
  const params = [];
  let i = 1;
  for (const key of ALL_PERMISSION_KEYS) {
    values.push(`($${i++}, $${i++}, $${i++})`);
    params.push(name, key, normalized.has(key));
  }
  await client.query(`DELETE FROM v_b_profile_permissions WHERE profile_name = $1`, [name]);
  await client.query(
    `INSERT INTO v_b_profile_permissions (profile_name, permission_key, allowed)
     VALUES ${values.join(", ")}`,
    params,
  );
}
export async function seedProfilePermissions(client, profileRow) {
  const name = profileRow?.name;
  if (!name) return;
  const { rows } = await client.query(
    `SELECT permission_key, allowed FROM v_b_profile_permissions WHERE profile_name = $1`,
    [name],
  );
  const hasRows = rows.length > 0;
  const preset = getPresetForProfile(name);
  const flagDefault = defaultPermissionsForProfile(profileRow);
  if (!hasRows) {
    await writeProfileMatrix(client, name, preset || flagDefault);
    return;
  }
  const currentAllowed = new Set(rows.filter((r) => r.allowed).map((r) => r.permission_key));
  const knownKeys = new Set(rows.map((r) => r.permission_key));
  const missingKeys = ALL_PERMISSION_KEYS.filter((k) => !knownKeys.has(k));
  if (preset) {
    if (!hasAnyViewPermission(currentAllowed) || setsEqual(currentAllowed, flagDefault)) {
      await writeProfileMatrix(client, name, preset);
      return;
    }
  }
  // Only fill brand-new catalog keys. Never re-force expansions onto keys the
  // admin already decided (e.g. sales.create must not re-enable home.create_sales).
  if (missingKeys.length > 0) {
    const legacyExpanded = expandLegacyGrantedKeys(currentAllowed);
    const merged = new Set(currentAllowed);
    const fillFrom = preset || flagDefault;
    for (const key of missingKeys) {
      if (legacyExpanded.has(key) || fillFrom.has(key)) merged.add(key);
    }
    await writeProfileMatrix(client, name, merged);
  }
}
export async function ensurePermissionsSchema() {
  if (!(await canRunAutoSchemaMigrations())) return;
  const client = await pool.connect();
  try {
    if (!(await tableExists(client, "v_b_users_profiles"))) {
      return;
    }
    await ensureSuperAdminProfile(client);
    if (!(await tableExists(client, "v_b_profile_permissions"))) {
      const filePath = path.join(root, MIGRATION_FILE);
      if (!fs.existsSync(filePath)) {
        console.warn("[permissions] Migration not found:", MIGRATION_FILE);
        return;
      }
      console.log("[permissions] Creating permissions table…");
      await client.query(fs.readFileSync(filePath, "utf8"));
      ensuredCatalogSize = -1;
    }
    const profiles = await client.query(`SELECT name, label,
              monitoring_enabled, infrastructure_enabled, cybersecurite_enabled, campaigns_enabled,
              planning_enabled, service_enabled, contrat_enabled, contact_enabled, prestataire_enabled,
              configurateur_enabled, tickets_enabled, dashboard_enabled, documents_enabled,
              equipment_inventory_enabled, knowledge_base_enabled
       FROM v_b_users_profiles`);
    const needsFullSeed = ensuredCatalogSize !== ALL_PERMISSION_KEYS.length;
    for (const profile of profiles.rows) {
      if (needsFullSeed || profile.name === SUPER_ADMIN_PROFILE_NAME) {
        await seedProfilePermissions(client, profile);
      }
    }
    ensuredCatalogSize = ALL_PERMISSION_KEYS.length;
  } catch (err) {
    console.error("[permissions] Automatic migration failed:", err.message);
  } finally {
    client.release();
  }
}
