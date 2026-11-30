# Linux / macOS agent packages (gitignored build output)

`..\build.ps1` (from Windows, .NET SDK 10) writes here:

- `VeritasAgent-linux-x64.tar.gz`, `VeritasAgent-linux-arm64.tar.gz`
- `VeritasAgent-macos-arm64.tar.gz`, `VeritasAgent-macos-x64.tar.gz`
- `manifest.json` — version + SHA-256 of each package

The Veritas server serves them from this folder (Docker: `./veritas/RMM` is mounted at `/RMM`).
Copy the folder to the server and every agent picks up the new version on its next heartbeat.
