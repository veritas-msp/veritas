/**
 * Static permission coverage: for every API route, which permission check protects it
 * (route or router level, or the module guard in middleware/moduleGuards.js).
 * Prints the routes with no permission check at all, by method, for review.
 *
 * Usage: node scripts/permission-coverage.mjs [--all]
 */
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { MODULE_GUARDS } from "../middleware/moduleGuards.js";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const routes = JSON.parse(
  execFileSync(process.execPath, [path.join(backendDir, "scripts", "list-routes.mjs")], {
    cwd: backendDir,
    maxBuffer: 50 * 1024 * 1024,
  }).toString(),
);
const prefixes = Object.keys(MODULE_GUARDS).sort((a, b) => b.length - a.length);
function moduleGuardFor(route) {
  const prefix = prefixes.find((p) => route.path === p || route.path.startsWith(`${p}/`));
  if (!prefix) return null;
  const keys = route.method === "GET" ? MODULE_GUARDS[prefix].read : MODULE_GUARDS[prefix].write;
  return keys;
}
const rows = routes.map((r) => ({
  ...r,
  module: moduleGuardFor(r),
  guarded: r.permissions.length > 0 || Boolean(moduleGuardFor(r)?.length),
}));
const unguarded = rows.filter((r) => !r.guarded);
const byMethod = {};
for (const r of rows) {
  byMethod[r.method] ??= { total: 0, guarded: 0 };
  byMethod[r.method].total++;
  if (r.guarded) byMethod[r.method].guarded++;
}
console.log(JSON.stringify(byMethod));
const list = process.argv.includes("--all")
  ? unguarded
  : unguarded.filter((r) => r.method !== "GET");
for (const r of list) console.log(`${r.method.padEnd(6)} ${r.path}`);
