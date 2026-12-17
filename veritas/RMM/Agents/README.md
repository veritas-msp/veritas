# Veritas RMM agents

One agent per OS, one shared core:

> **Status:** only the **Windows** agent is delivered. The Linux and macOS agents below are
> **in preparation**: written, but neither released nor tested on real machines.

```
RMM/Agents/
├── VERSION                    # agent version for every platform
├── Directory.Build.props      # injects VERSION into every .NET project
├── core/VeritasAgent.Core/    # protocol, main loop, remote update (shared)
├── windows/                   # Windows service + MSI (WiX)      → windows/dist/
└── unix/                      # Linux (systemd) + macOS (launchd) → unix/dist/
```

| Platform | Package | Service | Install |
|----------|---------|---------|---------|
| Windows 10/11, Server 2016+ (x64) | `VeritasAgent-Windows-Setup.msi` | `VeritasAgent` (LocalSystem) | `msiexec /i … APIURL=… TOKEN=… /qn` |
| Linux x64 / ARM64 (Debian, Ubuntu, RHEL family, SUSE, Arch, Raspberry Pi OS 64-bit), in preparation | `VeritasAgent-linux-<arch>.tar.gz` | systemd `veritas-agent` | `curl -fsSL <api>/rmm/agent/install.sh \| sudo sh -s -- --url <api> --token <token>` |
| macOS 13+ (Apple silicon, Intel), in preparation | `VeritasAgent-macos-<arch>.tar.gz` | launchd `com.veritas.agent` | same command |

iOS, iPadOS, Android and ChromeOS do not allow a background agent: they are managed through an MDM.

## How an agent talks to the server

1. **Enroll** once with the company's enrollment token (`POST /api/rmm/enroll`) → gets its own secret.
2. **Light heartbeat** every N minutes (`POST /api/rmm/heartbeat`): status, metrics, light inventory.
3. **Command poll** every ~20 s (`GET /api/rmm/agent/commands`): full sync, update now, heartbeat now.
4. **Full inventory** only on request (software, services, hardware…). The server staggers
   fleet-wide requests (`syncNotBefore`) and accepts at most `RMM_MAX_CONCURRENT_FULL_SYNC` (default 4)
   at a time; others get `503 + Retry-After` and keep their request pending.
   A request made while an agent was already collecting stays pending (the server only clears the
   request that the inventory answers).

## Windows Update (agent 1.3+)

The agent scans Windows Update on its own schedule, apart from the full inventory: every
`updatesScanIntervalHours` (Administration → RMM → Settings, 12 h by default, 1–168 h), 5 minutes after
a reboot and right after an install. The scan runs in the background (Windows Update Agent API,
`IsInstalled=0 and IsHidden=0`); its result is kept in `windows-update-scan.json` in the data folder and
sent with every heartbeat:

- a summary each time: last successful scan and last attempt, error and its code (`0x8024…`), counts
  (pending, security, critical, reboot likely, drivers, optional, upgrades, antivirus definitions), the
  oldest pending security update's release date, last successful install, failures not fixed since;
- the lists (pending updates with KB, classification from the category id, MSRC severity, CVEs,
  release date, size; drivers, optional, upgrades; the last 40 entries of Windows' own history with
  their result code) only when the scan changed and on a full sync;
- Windows Update health: source (WSUS server, Microsoft Update, Windows Update), automatic update
  policy, deferrals, pause, target version, `wuauserv` / `UsoSvc` start types.

"Pending" counts what Windows would install as a quality update: not drivers, optional updates,
feature upgrades or antivirus definitions (counted apart). The console only shows a device as up to
date when its last successful scan is less than 72 h old; supervision alerts can report a failing scan,
an overdue security update, a pending reboot or a failed install, on workstations and servers.

`updates.install` installs the security scope, everything, or exactly the updates picked in the console
(`updateIds` / `kbs`, agent 1.3+ only: the server refuses a picked list for an older agent).

## Remote actions

From the equipment page (RMM → Actions), with the `rmm.remote_actions` permission (admins have it):
run a script (PowerShell / cmd / bash / sh / zsh) or one from the shared library (Administration → RMM →
Scripts), reboot / shut down, list / start / stop / restart services, list / kill processes, install
pending OS updates (security only or all, optional reboot), search / install / uninstall software
(winget on Windows, apt / dnf / zypper / pacman / snap on Linux, Homebrew on macOS).

`POST /api/rmm/agents/:id/jobs` queues a job; the agent receives it with its next command poll
(≤ 20 s, then every 4 s for 3 minutes while someone is working on it), runs it as SYSTEM / root with
a timeout, and posts the output, exit code and structured result. Every action lands in the equipment
activity log with its author. Agents need version 1.2.0 or later.

Local check without the server: `VeritasAgent.exe --run-job services.list` /
`sudo veritas-agent --run-job script '{"shell":"bash","body":"uptime"}'`.

## Publishing a new version (remote update)

1. Bump `RMM/Agents/VERSION`.
2. Build:
   ```powershell
   cd veritas/RMM/Agents/windows; .\build.ps1   # MSI + windows/dist/manifest.json (.NET 10 SDK + WiX 3.14)
   cd ../unix; .\build.ps1                       # 4 tar.gz + unix/dist/manifest.json (.NET 10 SDK)
   ```
3. Copy `windows/dist/` and `unix/dist/` to the Veritas server (Docker mounts `./veritas/RMM` at `/RMM`).

The server reads each `manifest.json` (version + SHA-256) and offers that version to the agents of the
same platform: automatically when auto-update is on, or from Administration → RMM → Agents
(update a selection, a company, or by waves).

The agent downloads the package for its platform/arch, **checks the SHA-256**, then:

- **Windows**: silent MSI major upgrade (msiexec exit code and log are reported on failure).
- **Linux / macOS**: unpacks into `versions/<version>`, runs the new binary's `--version` as a self-test,
  flips the `current` symlink atomically, restarts through systemd/launchd. If the new version crashes
  3 times before it reports, the launcher rolls back to `previous`.

On its next start the agent reports `succeeded` or `failed` (with the error); failures show in the
agents list and stop the "forced" flag. Automatic retries back off (30 min, 1 h, 2 h … 24 h).

## Local checks

```powershell
VeritasAgent.exe --inventory full      # Windows: print what would be sent
veritas-agent --inventory full         # Linux / macOS
sudo veritas-agent status              # Linux / macOS: config + service state
```
