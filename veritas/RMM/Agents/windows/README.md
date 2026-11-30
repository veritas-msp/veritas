# Veritas Agent — Windows (native service)

Native RMM agent for Veritas: **Windows Service** (.NET), packaged as a single **MSI**. Linux and macOS: see `../unix` and `../README.md`.

## Layout

```
RMM/Agents/windows/
├── src/VeritasAgent/     # .NET Worker Service
├── msi/Product.wxs       # WiX 3 installer
├── build.ps1             # publish + MSI
├── build/                # intermediate (gitignored)
└── dist/                 # VeritasAgent-Windows-Setup.msi (gitignored or CI artifact)
```

## Runtime

| Item | Value |
|------|--------|
| Service | `VeritasAgent` (LocalSystem) |
| Binaries | `C:\Program Files\Veritas\Agent\` |
| State | `%ProgramData%\Veritas\Agent\` (`config.dat` DPAPI, `logs\`) |
| Protocol | `POST /api/rmm/enroll`, `POST /api/rmm/heartbeat` |

## Silent install (GPO / Intune)

```bat
msiexec /i VeritasAgent-Windows-Setup.msi ^
  APIURL="https://your-veritas.example/api" ^
  TOKEN="<enrollment-token>" ^
  FAMILY="ordinateurs" ^
  /qn /L*v %TEMP%\VeritasAgent-install.log
```

`FAMILY` = `ordinateurs` (workstation) or `serveurs` (server).

## Build

Requirements: .NET SDK 10+, WiX Toolset 3.11+.

```powershell
cd veritas/RMM/Agents/windows
.\build.ps1            # version from ..\VERSION
```

Or from the backend:

```bash
cd veritas/backend
npm run build:rmm-agent
```

Output: `dist/VeritasAgent-Windows-Setup.msi` — served by Administration → RMM → Deployment.

**Important:** `RMM/` is the agent *source*. The downloadable installer is the MSI binary in `dist/`, which is not committed to git. On a Linux Docker host you cannot build it; build once on Windows, then copy the MSI onto **the same Veritas server**:

```text
veritas/RMM/Agents/windows/dist/VeritasAgent-Windows-Setup.msi
```

`docker-compose` mounts `./veritas/RMM` → `/RMM` so the backend can serve that file. After copying the MSI, restart the backend container (`docker compose up -d`).

## Migration from legacy PowerShell agent

On first start, the service migrates `%ProgramData%\VeritasAgent\config.json` into DPAPI storage and removes scheduled task `VeritasAgentHeartbeat`.

## Self-update

The version comes from `RMM/Agents/VERSION`; `build.ps1` writes `dist/manifest.json` (version + SHA-256).
Heartbeat / command responses include `latestAgentVersion` and `latestPackageSha256`. When newer than
the running build, the agent downloads `GET /api/rmm/agent/update/windows/x64` (Bearer agent secret),
checks the SHA-256 and runs a silent MSI upgrade; the outcome is reported on the next start.
Agents ≤ 1.0.16 still use `GET /api/rmm/agent/update/windows/msi`.

The service shares its protocol and update logic with the Linux / macOS agents
(`../core/VeritasAgent.Core`, see `../README.md`).
