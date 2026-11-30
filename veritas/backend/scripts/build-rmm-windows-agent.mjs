#!/usr/bin/env node
/**
 * Builds the native Veritas Windows agent MSI from RMM/Agents/windows.
 * The version comes from RMM/Agents/VERSION; the build writes dist/manifest.json.
 */
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const agentRoot = path.resolve(__dirname, "../../RMM/Agents/windows");
const buildScript = path.join(agentRoot, "build.ps1");

if (process.platform !== "win32") {
  console.error("Windows agent MSI must be built on Windows (.NET SDK + WiX).");
  process.exit(1);
}

const result = spawnSync(
  "powershell.exe",
  [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    buildScript,
  ],
  {
    cwd: agentRoot,
    stdio: "inherit",
    env: process.env,
  },
);

process.exit(result.status ?? 1);
