import { pool } from "../../database/db.js";
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_CATALOG_NORMALIZED,
  MODULE_FLAG_TO_GROUPS,
  defaultPermissionsForProfile,
  permissionKey,
  enforcePermissionDependencies,
  resolvePermissionCheckKeys,
} from "../../config/permissionCatalog.js";
import { getPresetForProfile, isSuperAdminPresetProfile } from "../../config/permissionPresets.js";
import { resolveEffectiveProfile } from "./profilePermissions.js";
import type { ProfileRow, SessionUser } from "../../types/session.ts";

type PermissionSet = ReadonlySet<string>;
const ALL_PERMISSIONS_SET: PermissionSet = new Set<string>(ALL_PERMISSION_KEYS);
/** permission group → page flag that must be enabled on the profile ("Accès pages"). */
const GROUP_TO_MODULE_FLAG = new Map<string, string>();
for (const [flag, groups] of Object.entries(MODULE_FLAG_TO_GROUPS)) {
  for (const group of groups) GROUP_TO_MODULE_FLAG.set(group, flag);
}
for (const group of PERMISSION_CATALOG_NORMALIZED) {
  if (group.moduleFlag && !GROUP_TO_MODULE_FLAG.has(group.group)) {
    GROUP_TO_MODULE_FLAG.set(group.group, group.moduleFlag);
  }
}
/**
 * Bound a matrix by the profile's page access: a right on a module whose page is
 * disabled for the profile is not granted, whatever the matrix says.
 */
function boundByPageAccess(perms: Iterable<string>, profileRow: ProfileRow | null): Set<string> {
  // A profile that no longer exists grants nothing.
  if (!profileRow) return new Set();
  const bounded = new Set<string>();
  for (const key of perms) {
    const flag = GROUP_TO_MODULE_FLAG.get(String(key).split(".")[0] ?? "");
    if (!flag || profileRow[flag]) bounded.add(key);
  }
  return bounded;
}
/** Only the built-in admin role and the protected Super Admin profile bypass the matrix. */
function bypassesMatrix(
  user: Pick<SessionUser, "role" | "profile"> | null | undefined,
  profileName?: string | null,
): boolean {
  return (
    String(user?.role || "").toLowerCase() === "admin" ||
    isSuperAdminPresetProfile(profileName ?? user?.profile)
  );
}
const CACHE_TTL_MS = 60 * 1000;
const cache = new Map<string, { perms: Set<string>; expires: number }>();
export function invalidateProfilePermissions(name?: string | null): void {
  if (name) cache.delete(String(name));
  else cache.clear();
}
export function invalidateAllPermissions(): void {
  cache.clear();
}
function hasAnyViewPermission(perms: Iterable<string>): boolean {
  for (const key of perms) {
    if (String(key).endsWith(".view")) return true;
  }
  return false;
}
/**
 * Normalize a granted set for runtime use (read / save / checks).
 * Do NOT expand legacy coarse keys here — that re-forces fine matrix rows
 * (e.g. sales.create → home.create_sales) and prevents admins from saving
 * independent toggles. Legacy compatibility is handled by
 * resolvePermissionCheckKeys() and by one-shot migration in ensurePermissionsSchema.
 */
function normalizeGrantedSet(rawSet: Iterable<string>): Set<string> {
  return enforcePermissionDependencies(rawSet instanceof Set ? rawSet : new Set(rawSet));
}
async function persistProfileMatrix(name: string, grantedSet: Iterable<string>): Promise<void> {
  const normalized = normalizeGrantedSet(grantedSet);
  const client = await pool.connect();
  try {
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
  } finally {
    client.release();
  }
}
export async function getProfilePermissions(
  profileName: string | null | undefined,
): Promise<Set<string>> {
  const name = String(profileName || "").trim();
  if (!name) return new Set();
  const cached = cache.get(name);
  if (cached && cached.expires > Date.now()) return cached.perms;
  let perms: Set<string>;
  try {
    const { rows } = await pool.query(
      `SELECT permission_key, allowed FROM v_b_profile_permissions WHERE profile_name = $1`,
      [name],
    );
    const preset = getPresetForProfile(name);
    if (rows.length === 0) {
      if (preset) {
        perms = normalizeGrantedSet(preset);
        persistProfileMatrix(name, perms).catch((err) =>
          console.warn("[permissions] Persist preset failed:", err.message),
        );
      } else {
        const effective = await resolveEffectiveProfile(name);
        perms = effective
          ? normalizeGrantedSet(defaultPermissionsForProfile(effective))
          : new Set();
      }
    } else {
      perms = normalizeGrantedSet(
        new Set(rows.filter((r) => r.allowed).map((r) => r.permission_key)),
      );
      if (preset && !hasAnyViewPermission(perms)) {
        perms = normalizeGrantedSet(preset);
        persistProfileMatrix(name, perms).catch((err) =>
          console.warn("[permissions] Heal preset failed:", err.message),
        );
      } else if (preset) {
        // New catalog keys absent from an older matrix → inherit from preset (do not override explicit denies).
        let changed = false;
        const knownKeys = new Set(rows.map((r) => r.permission_key));
        for (const key of preset) {
          if (!knownKeys.has(key) && !perms.has(key)) {
            perms.add(key);
            changed = true;
          }
        }
        if (changed) {
          perms = normalizeGrantedSet(perms);
          persistProfileMatrix(name, perms).catch((err) =>
            console.warn("[permissions] Heal new keys failed:", err.message),
          );
        }
      }
    }
  } catch (err) {
    console.error("[permissions] Profile resolution failed:", (err as Error).message);
    perms = new Set();
  }
  try {
    perms = boundByPageAccess(perms, await resolveEffectiveProfile(name));
  } catch (err) {
    console.error("[permissions] Page access resolution failed:", (err as Error).message);
    perms = new Set();
  }
  cache.set(name, {
    perms,
    expires: Date.now() + CACHE_TTL_MS,
  });
  return perms;
}
/**
 * Role and profile as stored now: the token may predate a demotion or a deletion, so it
 * is only a fallback when the database cannot be queried.
 */
async function resolveUserAccess(
  user: SessionUser,
): Promise<{ role: string | null; profile: string | null }> {
  if (user?.id) {
    try {
      const { rows } = await pool.query(`SELECT role, profile FROM v_b_users WHERE id = $1`, [
        user.id,
      ]);
      // A deleted account keeps nothing, whatever its token says.
      if (!rows[0]) return { role: null, profile: null };
      return {
        role: rows[0].role ?? null,
        profile: rows[0].profile ? String(rows[0].profile) : null,
      };
    } catch {}
  }
  return { role: user.role ?? null, profile: user.profile ? String(user.profile) : null };
}
/** True for the admin role and the Super Admin profile, as stored now. */
export async function userBypassesMatrix(user: SessionUser | null | undefined): Promise<boolean> {
  if (!user) return false;
  const { role, profile } = await resolveUserAccess(user);
  return bypassesMatrix({ role }, profile);
}
export async function getUserPermissions(
  user: SessionUser | null | undefined,
): Promise<PermissionSet> {
  if (!user) return new Set();
  const { role, profile } = await resolveUserAccess(user);
  if (bypassesMatrix({ role }, profile)) return ALL_PERMISSIONS_SET;
  if (!profile) return new Set();
  return getProfilePermissions(profile);
}
function setHasPermission(perms: PermissionSet, key: string): boolean {
  return resolvePermissionCheckKeys(key).some((k: string) => perms.has(k));
}
export async function userHasAllPermissions(
  user: SessionUser | null | undefined,
  keys: readonly string[],
): Promise<boolean> {
  const perms = await getUserPermissions(user);
  return keys.every((k) => setHasPermission(perms, k));
}
export async function userHasAnyPermission(
  user: SessionUser | null | undefined,
  keys: readonly string[],
): Promise<boolean> {
  const perms = await getUserPermissions(user);
  return keys.some((k) => setHasPermission(perms, k));
}
export function sanitizeGrantedPermissions(
  input: readonly string[] | Record<string, unknown> | null | undefined,
): Set<string> {
  const grantedSet = Array.isArray(input)
    ? new Set(input.filter((k) => ALL_PERMISSION_KEYS.includes(k)))
    : new Set(
        Object.entries(input || {})
          .filter(([k, v]) => ALL_PERMISSION_KEYS.includes(k) && Boolean(v))
          .map(([k]) => k),
      );
  return normalizeGrantedSet(grantedSet);
}
export async function syncPermissionsFromModuleFlag(
  profileName: string,
  flagKey: string,
  enabled: boolean,
): Promise<void> {
  const name = String(profileName || "").trim();
  const groups: string[] | undefined =
    MODULE_FLAG_TO_GROUPS[flagKey as keyof typeof MODULE_FLAG_TO_GROUPS];
  if (!name || !groups?.length) return;
  // Turning a page off keeps the matrix as configured: getProfilePermissions bounds it
  // by page access, so the rights come back unchanged if the page is turned on again.
  if (!enabled) {
    invalidateAllPermissions();
    return;
  }
  const allKeys: string[] = [];
  const viewKeys: string[] = [];
  for (const groupName of groups) {
    const group = PERMISSION_CATALOG_NORMALIZED.find((g) => g.group === groupName);
    if (!group || group.adminOnly) continue;
    for (const action of group.actions) {
      const key = permissionKey(group.group, action.action);
      allKeys.push(key);
      if (action.action === "view" || group.group === "admin_panel") viewKeys.push(key);
    }
  }
  if (allKeys.length === 0) return;
  const keysToUpsert = enabled ? viewKeys : allKeys;
  if (keysToUpsert.length === 0) return;
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      `SELECT 1 FROM v_b_profile_permissions WHERE profile_name = $1 LIMIT 1`,
      [name],
    );
    if (rows.length === 0) {
      const preset = getPresetForProfile(name);
      const effective = await resolveEffectiveProfile(name);
      const granted = preset
        ? new Set(preset)
        : effective
          ? defaultPermissionsForProfile(effective)
          : new Set();
      if (enabled) {
        for (const key of viewKeys) granted.add(key);
      } else {
        for (const key of allKeys) granted.delete(key);
      }
      const values = [];
      const params = [];
      let i = 1;
      for (const key of ALL_PERMISSION_KEYS) {
        values.push(`($${i++}, $${i++}, $${i++})`);
        params.push(name, key, granted.has(key));
      }
      await client.query(
        `INSERT INTO v_b_profile_permissions (profile_name, permission_key, allowed)
         VALUES ${values.join(", ")}`,
        params,
      );
    } else {
      for (const key of keysToUpsert) {
        await client.query(
          `INSERT INTO v_b_profile_permissions (profile_name, permission_key, allowed)
           VALUES ($1, $2, $3)
           ON CONFLICT (profile_name, permission_key)
           DO UPDATE SET allowed = EXCLUDED.allowed, updated_at = NOW()`,
          [name, key, Boolean(enabled)],
        );
      }
    }
    invalidateProfilePermissions(name);
  } finally {
    client.release();
  }
}
