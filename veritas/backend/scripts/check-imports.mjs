/**
 * CI smoke test: load every backend module once, without starting the server.
 * Catches broken imports, missing exports and syntax errors that plain linting misses.
 * Exits non-zero if any module fails to load.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set(["node_modules", "scripts", "uploads", "schema", "tests"]);
// server.js listens on a port and starts pollers; its imports are covered below.
const SKIP_FILES = new Set(["server.js"]);

function collect(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!(dir === backendDir && SKIP_DIRS.has(entry.name))) files.push(...collect(full));
    } else if (
      /\.(m?js|ts)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts") &&
      !SKIP_FILES.has(entry.name)
    ) {
      files.push(full);
    }
  }
  return files;
}

const files = collect(backendDir).sort();
const failures = [];
for (const file of files) {
  try {
    await import(pathToFileURL(file).href);
  } catch (err) {
    failures.push({ file: path.relative(backendDir, file), message: err?.message || String(err) });
  }
}

for (const { file, message } of failures) console.error(`✗ ${file}: ${message}`);
console.log(`${files.length - failures.length}/${files.length} backend modules loaded.`);
process.exit(failures.length ? 1 : 0);
