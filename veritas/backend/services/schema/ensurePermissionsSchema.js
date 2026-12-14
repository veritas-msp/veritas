import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../../database/db.js";
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import {
  ALL_PERMISSION_KEYS,
  defaultPermissionsForProfile,
  expandLegacyGrantedKeys,
  enforcePermissionDependencies,
} from "../../config/permissionCatalog.js";
import {
  getPresetForProfile,
  SUPER_ADMIN_PROFILE_NAME,
  isAdminLevelProfile,
  isSuperAdminPresetProfile,
} from "../../config/permissionPresets.js";
import { PROFILE_PERMISSION_FLAGS } from "../auth/profilePermissions.js";
import { ensureSuperAdminProfile } from "./ensureProfilesSchema.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..", "..");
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
async function seedProfilePermissions(client, profileRow) {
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
const BOUNDED_RIGHTS_MARKER = "permissions_bounded_rights_v1";
/**
 * One-shot: admin-level profiles other than Super Admin ("Administrateur", "Admin"…)
 * used to receive every permission whatever their matrix and page access said. They
 * now follow both, so give them once the full set their users actually had; later
 * edits in "Accès pages" and "Permissions" then apply as for any profile.
 */
async function migrateToBoundedRights(client) {
  if (!(await tableExists(client, "v_b_settings"))) return;
  const done = await client.query(`SELECT 1 FROM v_b_settings WHERE key = $1`, [
    BOUNDED_RIGHTS_MARKER,
  ]);
  if (done.rowCount > 0) return;
  const { rows } = await client.query(`SELECT name FROM v_b_users_profiles`);
  for (const { name } of rows) {
    if (!isAdminLevelProfile(name) || isSuperAdminPresetProfile(name)) continue;
    await client.query(
      `UPDATE v_b_users_profiles SET ${PROFILE_PERMISSION_FLAGS.map((f) => `${f} = TRUE`).join(", ")}
       WHERE name = $1`,
      [name],
    );
    await writeProfileMatrix(client, name, new Set(ALL_PERMISSION_KEYS));
    console.log(`[permissions] Profile "${name}" aligned on the rights it had (all).`);
  }
  await client.query(
    `INSERT INTO v_b_settings (key, value, section, label)
     VALUES ($1, '1', 'system', 'Permissions bounded by page access')
     ON CONFLICT (key) DO NOTHING`,
    [BOUNDED_RIGHTS_MARKER],
  );
}
const KB_PRESETS_MARKER = "permissions_knowledge_base_presets_v1";
/**
 * One-shot: the standard profiles (Lecture, Collaborateur, Agent, Superviseur) had no access
 * to the knowledge base. Now that it is collaborative, add once the rights their preset gives
 * (view, plus create/edit, plus delete for supervisors) and the page access. Nothing is removed,
 * and later admin edits are kept since the marker prevents a second run.
 */
async function migrateKnowledgeBasePresets(client) {
  if (!(await tableExists(client, "v_b_settings"))) return;
  const done = await client.query(`SELECT 1 FROM v_b_settings WHERE key = $1`, [KB_PRESETS_MARKER]);
  if (done.rowCount > 0) return;
  const { rows } = await client.query(`SELECT name FROM v_b_users_profiles`);
  for (const { name } of rows) {
    if (isAdminLevelProfile(name)) continue;
    const kbKeys = [...(getPresetForProfile(name) || [])].filter((k) =>
      k.startsWith("knowledge_base."),
    );
    if (kbKeys.length === 0) continue;
    await client.query(
      `UPDATE v_b_users_profiles SET knowledge_base_enabled = TRUE WHERE name = $1`,
      [name],
    );
    await client.query(
      `UPDATE v_b_profile_permissions SET allowed = TRUE
        WHERE profile_name = $1 AND permission_key = ANY($2::text[])`,
      [name, kbKeys],
    );
    console.log(
      `[permissions] Profile "${name}" given knowledge base access (${kbKeys.join(", ")}).`,
    );
  }
  await client.query(
    `INSERT INTO v_b_settings (key, value, section, label)
     VALUES ($1, '1', 'system', 'Knowledge base rights for standard profiles')
     ON CONFLICT (key) DO NOTHING`,
    [KB_PRESETS_MARKER],
  );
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
              equipment_inventory_enabled, knowledge_base_enabled,
              COALESCE(projects_enabled, FALSE) AS projects_enabled
       FROM v_b_users_profiles`);
    const needsFullSeed = ensuredCatalogSize !== ALL_PERMISSION_KEYS.length;
    for (const profile of profiles.rows) {
      if (needsFullSeed || profile.name === SUPER_ADMIN_PROFILE_NAME) {
        await seedProfilePermissions(client, profile);
      }
    }
    ensuredCatalogSize = ALL_PERMISSION_KEYS.length;
    await migrateToBoundedRights(client);
    await migrateKnowledgeBasePresets(client);
  } catch (err) {
    console.error("[permissions] Automatic migration failed:", err.message);
  } finally {
    client.release();
  }
}
