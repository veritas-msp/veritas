# Place the prebuilt installer here (gitignored):
#   VeritasAgent-Windows-Setup.msi
#   manifest.json   (version + SHA-256, written by build.ps1)
#
# This folder holds the binary artifact, not the agent source.
# Source lives in ../src and ../msi ; build with:
#   cd veritas/backend && npm run build:rmm-agent
# (Windows machine with .NET SDK + WiX Toolset)
#
# On the Veritas host (same server as Docker), copy the whole folder (MSI + manifest.json) to:
#   veritas/RMM/Agents/windows/dist/
# docker-compose mounts ./veritas/RMM → /RMM so Administration → RMM can serve it.
# git pull does NOT update this folder: copy it again after every agent build.
# The server reads the agent version from the MSI itself, so an MSI without its manifest
# (or with a stale one) is shown and offered under its real version.
