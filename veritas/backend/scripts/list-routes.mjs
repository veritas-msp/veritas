/**
 * Lists every API route (method + full path) by reading the routers mounted in server.js.
 * Used by the permission test harness; prints JSON to stdout.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverSource = fs.readFileSync(path.join(backendDir, "server.js"), "utf8");

// import fooRouter from "./routes/x.js";  |  import { a as b } from "./routes/x.js";
const imports = new Map();
for (const m of serverSource.matchAll(
  /import\s+(\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s+"(\.\/routes\/[^"]+)"/g,
)) {
  imports.set(m[1], { file: m[2], exportName: "default" });
}
for (const m of serverSource.matchAll(
  /import\s+(?:\w+\s*,\s*)?\{([^}]+)\}\s+from\s+"(\.\/routes\/[^"]+)"/g,
)) {
  for (const part of m[1].split(",")) {
    const [orig, alias] = part.trim().split(/\s+as\s+/);
    if (orig) imports.set((alias || orig).trim(), { file: m[2], exportName: orig.trim() });
  }
}

const mounts = [];
for (const m of serverSource.matchAll(/app\.use\(\s*"(\/api[^"]*)"\s*,([^;]+)\);/g)) {
  const args = m[2]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const routerVar = args[args.length - 1];
  if (imports.has(routerVar)) {
    mounts.push({ prefix: m[1], routerVar, middlewares: args.slice(0, -1) });
  }
}

function joinPath(a, b) {
  const joined = `${a}/${b}`.replace(/\/+/g, "/");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

function walk(stack, prefix, out, inherited = []) {
  const guards = [...inherited];
  for (const layer of stack || []) {
    if (!layer.route && layer.handle?.requiredPermissions) {
      guards.push(layer.handle.requiredPermissions); // router.use(requirePermission(...))
      continue;
    }
    if (layer.route) {
      const routeGuards = [
        ...guards,
        ...layer.route.stack.map((l) => l.handle?.requiredPermissions).filter(Boolean),
      ];
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      for (const p of paths) {
        if (typeof p !== "string") continue;
        for (const method of Object.keys(layer.route.methods)) {
          if (method === "_all") continue;
          out.push({
            method: method.toUpperCase(),
            path: joinPath(prefix, p),
            permissions: routeGuards,
          });
        }
      }
    } else if (layer.handle?.stack) {
      // Nested router: express 4 keeps its mount path only as a regexp.
      const src = layer.regexp?.source || "";
      const sub = src
        .replace(/^\^\\\//, "/")
        .replace(/\\\/\?\(\?=\\\/\|\$\)$/i, "")
        .replace(/\\\//g, "/")
        .replace(/\/\?\(\?=\/\|\$\)/g, "") // router.use("/", sub)
        .replace(/\(\?:\/\(\[\^\/\]\+\?\)\)/g, "/:id") // router.use("/:id", sub)
        .replace(/^\^/, "");
      walk(layer.handle.stack, joinPath(prefix, sub === "^" ? "" : sub), out, guards);
    }
  }
}

const routes = [];
for (const mount of mounts) {
  const { file, exportName } = imports.get(mount.routerVar);
  const mod = await import(pathToFileURL(path.join(backendDir, file)).href);
  const router = mod[exportName];
  if (!router?.stack) continue;
  const found = [];
  walk(router.stack, mount.prefix, found);
  for (const r of found) routes.push({ ...r, mountMiddlewares: mount.middlewares });
}
const seen = new Set();
const unique = routes.filter((r) => {
  const k = `${r.method} ${r.path}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});
process.stdout.write(JSON.stringify(unique, null, 1));
process.exit(0);
