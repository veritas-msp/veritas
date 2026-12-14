import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { readMsiAgentVersion } from "../platform/msiVersion.js";

/**
 * RMM agent packages served to admins (install) and to agents (self-update).
 *
 * Each build drops its packages + a manifest.json in a dist/ folder:
 *   RMM/Agents/windows/dist/manifest.json → VeritasAgent-Windows-Setup.msi
 *   RMM/Agents/unix/dist/manifest.json    → VeritasAgent-linux-x64.tar.gz, VeritasAgent-macos-arm64.tar.gz…
 * The manifest gives version + SHA-256, so publishing a new agent version is: build, copy dist/, done.
 * Agents check the hash before installing. The hash announced to them is always the one of the
 * file this server streams: a manifest.json left from another build (same size, other bytes) is
 * only reported in the logs, never announced, or every update would fail with "checksum mismatch".
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, "..", "..");
const VERITAS_ROOT = path.resolve(BACKEND_DIR, "..");
const WINDOWS_MSI_FILE = "VeritasAgent-Windows-Setup.msi";

export const AGENT_PLATFORMS = ["windows", "linux", "macos"];
const PLATFORM_DIRS = { windows: "windows", linux: "unix", macos: "unix" };
const PLATFORM_ARCHES = { windows: ["x64"], linux: ["x64", "arm64"], macos: ["arm64", "x64"] };

export function normalizePlatform(value) {
  const v = String(value || "")
    .trim()
    .toLowerCase();
  if (v === "linux") return "linux";
  if (v === "macos" || v === "darwin" || v === "osx" || v === "mac") return "macos";
  return "windows";
}

export function normalizeArch(value, platform = "windows") {
  const v = String(value || "")
    .trim()
    .toLowerCase();
  if (v === "arm64" || v === "aarch64") return "arm64";
  if (v === "x64" || v === "amd64" || v === "x86_64") return "x64";
  return PLATFORM_ARCHES[normalizePlatform(platform)]?.[0] || "x64";
}

function resolveAgentsRoot() {
  const fromEnv = String(process.env.VERITAS_RMM_AGENT_ROOT || "").trim();
  if (fromEnv) {
    const resolved = path.resolve(fromEnv);
    // Historically pointed at RMM/Agents/windows.
    return path.basename(resolved).toLowerCase() === "windows" ? path.dirname(resolved) : resolved;
  }
  const candidates = [
    path.resolve(VERITAS_ROOT, "RMM/Agents"),
    // Docker: backend lives in /app ; compose mounts host RMM at /RMM
    "/RMM/Agents",
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function distDir(platform) {
  return path.join(resolveAgentsRoot(), PLATFORM_DIRS[normalizePlatform(platform)], "dist");
}

function parseVersionParts(version) {
  return String(version || "")
    .replace(/^v/i, "")
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((part) => Number.parseInt(part, 10) || 0);
}

/** True when `current` is strictly older than `latest` (semver-ish). */
export function isAgentVersionOlderThan(current, latest) {
  if (!latest) return false;
  const left = parseVersionParts(current);
  const right = parseVersionParts(latest);
  if (!left.length || !right.length)
    return Boolean(current && latest && String(current) !== String(latest));
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const a = left[i] || 0;
    const b = right[i] || 0;
    if (a < b) return true;
    if (a > b) return false;
  }
  return false;
}

// ---------- manifests ----------

const manifestCache = new Map(); // dir → { mtimeMs, packages }
const hashCache = new Map(); // file → { stamp, sha256 }
const msiVersionCache = new Map(); // file → { stamp, version }
const warned = new Set();

/**
 * Identity of a file's current bytes. ctime and inode change whenever the file is rewritten or
 * replaced, even by a copy that keeps the original modification time (cp -p, rsync -t, WinSCP).
 */
function fileStamp(stat) {
  return `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
}

/** Logs a warning once per message (getAgentPackage runs on every agent heartbeat). */
function warnOnce(message) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

function readManifest(dir) {
  const file = path.join(dir, "manifest.json");
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    manifestCache.delete(dir);
    return null;
  }
  const cached = manifestCache.get(dir);
  if (cached && cached.mtimeMs === stat.mtimeMs) return cached.packages;
  try {
    const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    const packages = (Array.isArray(parsed?.packages) ? parsed.packages : [])
      .filter((p) => p && p.file && p.version)
      .map((p) => ({
        platform: normalizePlatform(p.platform),
        arch: normalizeArch(p.arch, p.platform),
        version: String(p.version),
        format: p.format || (String(p.file).endsWith(".msi") ? "msi" : "tar.gz"),
        file: String(p.file),
        sha256: p.sha256 ? String(p.sha256).toLowerCase() : null,
        size: Number(p.size) || null,
      }));
    manifestCache.set(dir, { mtimeMs: stat.mtimeMs, packages });
    return packages;
  } catch (err) {
    console.error(`[rmm] Invalid agent manifest ${file}:`, err.message);
    return null;
  }
}

function sha256OfFile(filePath) {
  const stamp = fileStamp(fs.statSync(filePath));
  const cached = hashCache.get(filePath);
  if (cached && cached.stamp === stamp) return cached.sha256;
  const hash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  hashCache.set(filePath, { stamp, sha256: hash });
  return hash;
}

/** Agent version an MSI really installs (read from its tables), cached per file state. */
function msiVersionOfFile(filePath) {
  const stamp = fileStamp(fs.statSync(filePath));
  const cached = msiVersionCache.get(filePath);
  if (cached && cached.stamp === stamp) return cached.version;
  const version = readMsiAgentVersion(filePath);
  msiVersionCache.set(filePath, { stamp, version });
  return version;
}

function legacyWindowsMsiPath() {
  const root = resolveAgentsRoot();
  const candidates = [
    path.join(root, "windows/dist", WINDOWS_MSI_FILE),
    path.join(root, "windows/build/publish", WINDOWS_MSI_FILE),
    path.join(BACKEND_DIR, "assets/rmm", WINDOWS_MSI_FILE),
    path.join("/RMM/Agents/windows/dist", WINDOWS_MSI_FILE),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/**
 * Package for a platform/arch, or null when none is published.
 * @returns {{platform, arch, version, format, file, path, sha256, size}|null}
 */
export function getAgentPackage(platform, arch) {
  const plat = normalizePlatform(platform);
  const wantedArch = normalizeArch(arch, plat);
  const dir = distDir(plat);
  const packages = readManifest(dir) || [];
  const match =
    packages.find((p) => p.platform === plat && p.arch === wantedArch) ||
    // Windows ships one x64 MSI (runs on ARM64 Windows through emulation).
    (plat === "windows" ? packages.find((p) => p.platform === plat) : null);
  if (match) {
    const filePath = path.join(dir, match.file);
    if (!fs.existsSync(filePath)) return null;
    const size = fs.statSync(filePath).size;
    // A package copied without its manifest.json leaves the old entry behind: trust the file.
    let version = match.version;
    if (match.format === "msi") {
      const embedded = msiVersionOfFile(filePath);
      if (embedded && embedded !== version) {
        warnOnce(
          `[rmm] ${filePath}: manifest.json says ${version}, the MSI installs ${embedded} — serving it as ${embedded}`,
        );
        version = embedded;
      }
    }
    // Agents compare the bytes they receive with this hash: it must be the served file's own.
    // Two builds of the same version often have the same size, so the size alone cannot tell a
    // stale manifest entry from a good one.
    const sha256 = sha256OfFile(filePath);
    if (match.sha256 && match.sha256 !== sha256) {
      warnOnce(
        `[rmm] ${filePath}: manifest.json announces SHA-256 ${match.sha256.slice(0, 12)}…, the file is ${sha256.slice(0, 12)}… — announcing the file's own hash (copy manifest.json from the same build as the package)`,
      );
    }
    return {
      ...match,
      version,
      path: filePath,
      sha256,
      size,
    };
  }
  if (plat === "windows") {
    const legacy = legacyWindowsMsiPath();
    if (!legacy) return null;
    return {
      platform: "windows",
      arch: "x64",
      // null when unreadable: nothing is offered to agents rather than a made-up version.
      version: msiVersionOfFile(legacy),
      format: "msi",
      file: WINDOWS_MSI_FILE,
      path: legacy,
      sha256: sha256OfFile(legacy),
      size: fs.statSync(legacy).size,
    };
  }
  return null;
}

/**
 * Name the browser saves the package under, with the agent version in it:
 * VeritasAgent-Windows-Setup.msi → VeritasAgent-Windows-Setup-1.2.0.msi,
 * VeritasAgent-linux-x64.tar.gz → VeritasAgent-linux-x64-1.2.0.tar.gz.
 * Left unchanged when the file name already carries the version.
 */
export function agentDownloadFilename(pkg) {
  const file = path.basename(String(pkg?.file || ""));
  const version = String(pkg?.version || "")
    .trim()
    .replace(/^v/i, "")
    .replace(/[^0-9A-Za-z.+-]/g, "");
  if (!file || !version || file.includes(version)) return file;
  const ext = file.toLowerCase().endsWith(".tar.gz") ? ".tar.gz" : path.extname(file);
  return `${file.slice(0, file.length - ext.length)}-${version}${ext}`;
}

/** Latest published version for that platform/arch (null = nothing to offer, never ask agents to update). */
export function getLatestAgentVersion(platform, arch) {
  try {
    return getAgentPackage(platform, arch)?.version || null;
  } catch (err) {
    console.error("[rmm] agent package lookup:", err.message);
    return null;
  }
}

/** Every published package (Administration → RMM → Deployment). */
export function listAgentPackages() {
  const out = [];
  for (const platform of AGENT_PLATFORMS) {
    for (const arch of PLATFORM_ARCHES[platform]) {
      try {
        const pkg = getAgentPackage(platform, arch);
        if (pkg && pkg.arch === arch) {
          out.push({
            platform,
            arch,
            version: pkg.version,
            format: pkg.format,
            file: pkg.file,
            downloadName: agentDownloadFilename(pkg),
            sha256: pkg.sha256,
            size: pkg.size,
          });
        }
      } catch {
        // unreadable package: skip
      }
    }
  }
  return out;
}

/**
 * Reads an agent's "Package checksum mismatch (expected X…, got Y…)" against the package served
 * now, so the server log says which side was wrong:
 * - "stale-hash": the agent received this very file but was given another hash (manifest.json
 *   from another build, before the server announced the file's own hash): retrying now works;
 * - "altered-download": the hash was right, the bytes changed on the way (proxy, firewall or
 *   antivirus inspecting downloads on the machine's network);
 * - "package-changed": the package was replaced since that attempt.
 * Null when the error is not a checksum mismatch or no package is published.
 */
export function diagnoseChecksumMismatch(error, pkg) {
  const match = /checksum mismatch \(expected ([0-9a-f]+)\W*, got ([0-9a-f]+)/i.exec(
    String(error || ""),
  );
  const served = String(pkg?.sha256 || "").toLowerCase();
  if (!match || !served) return null;
  const expected = match[1].toLowerCase();
  const got = match[2].toLowerCase();
  if (served.startsWith(got)) return "stale-hash";
  if (served.startsWith(expected)) return "altered-download";
  return "package-changed";
}

/** Streams a package with its version + hash headers. */
export function streamAgentPackage(res, pkg, { forAgentUpdate = false } = {}) {
  if (!pkg) {
    const err = new Error("Agent package unavailable on this server");
    err.status = 404;
    throw err;
  }
  res.setHeader("Content-Type", pkg.format === "msi" ? "application/x-msi" : "application/gzip");
  res.setHeader("Content-Length", String(pkg.size));
  if (pkg.version) {
    res.setHeader("X-Veritas-Agent-Version", pkg.version);
    res.setHeader("X-Veritas-Installer-Version", pkg.version);
  }
  res.setHeader("X-Veritas-Sha256", pkg.sha256);
  res.setHeader("Cache-Control", "no-store");
  if (forAgentUpdate) res.setHeader("X-Veritas-Agent-Update", "1");
  res.setHeader("Content-Disposition", `attachment; filename="${agentDownloadFilename(pkg)}"`);
  const stream = fs.createReadStream(pkg.path);
  stream.on("error", (err) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || "Unable to read package" });
      return;
    }
    res.destroy(err);
  });
  stream.pipe(res);
}

// ---------- Windows MSI (legacy helpers kept for existing routes / scripts) ----------

export function getWindowsInstallerFilenames() {
  return { msi: WINDOWS_MSI_FILE };
}

function getWindowsMsiPath() {
  const pkg = getAgentPackage("windows", "x64");
  if (!pkg)
    throw new Error(`Agent MSI not found under ${path.join(resolveAgentsRoot(), "windows/dist")}`);
  return pkg.path;
}

function agentMsiAvailable() {
  return Boolean(getAgentPackage("windows", "x64"));
}

function ensureWindowsMsiBuilt() {
  if (agentMsiAvailable()) return getWindowsMsiPath();
  if (process.platform !== "win32") {
    throw new Error(
      "MSI installer unavailable on this server (build on Windows with .NET SDK + WiX, or ship a prebuilt MSI in RMM/Agents/windows/dist)",
    );
  }
  const agentRoot = path.join(resolveAgentsRoot(), "windows");
  const buildScript = path.join(agentRoot, "build.ps1");
  if (!fs.existsSync(buildScript)) {
    throw new Error(`Agent build script missing: ${buildScript}`);
  }
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", buildScript],
    { cwd: agentRoot, stdio: "pipe", encoding: "utf8" },
  );
  if (result.status !== 0 || !agentMsiAvailable()) {
    const detail = (result.stderr || result.stdout || "").trim().split("\n").filter(Boolean).pop();
    throw new Error(detail || "MSI build failed — install .NET SDK + WiX Toolset and retry");
  }
  return getWindowsMsiPath();
}

export function streamWindowsSetupMsi(res) {
  ensureWindowsMsiBuilt();
  streamAgentPackage(res, getAgentPackage("windows", "x64"), { forAgentUpdate: false });
}

export function streamWindowsAgentUpdateMsi(res) {
  streamAgentPackage(res, getAgentPackage("windows", "x64"), { forAgentUpdate: true });
}

/** Shell installer for Linux/macOS (RMM/Agents/unix/packaging/install.sh). */
export function getUnixInstallScriptPath() {
  const candidates = [
    path.join(resolveAgentsRoot(), "unix/packaging/install.sh"),
    "/RMM/Agents/unix/packaging/install.sh",
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}
