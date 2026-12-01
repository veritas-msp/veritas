#!/bin/sh
# Veritas RMM agent — Linux / macOS installer.
#
#   curl -fsSL https://veritas.example.com/api/rmm/agent/install.sh | sudo sh -s -- \
#        --url https://veritas.example.com/api --token <enrollment-code> [--family serveurs|ordinateurs]
#
#   <enrollment-code>: short code from Administration → RMM → Tokens (ABCD-EFGH-JKLM; case and
#   dashes are ignored by the server). Legacy long tokens are still accepted.
#
# Downloads the agent for this OS/CPU (authorised by the enrollment token), verifies its SHA-256,
# installs it under /opt/veritas-agent (Linux) or /Library/Veritas/Agent (macOS) and starts the
# systemd / launchd service. Re-running it upgrades or reconfigures the agent in place.
set -eu

URL="${VERITAS_API_URL:-}"
TOKEN="${VERITAS_ENROLLMENT_TOKEN:-}"
FAMILY="${VERITAS_FAMILY:-}"

while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL="$2"; shift 2 ;;
    --url=*) URL="${1#*=}"; shift ;;
    --token) TOKEN="$2"; shift 2 ;;
    --token=*) TOKEN="${1#*=}"; shift ;;
    --family) FAMILY="$2"; shift 2 ;;
    --family=*) FAMILY="${1#*=}"; shift ;;
    -h|--help) sed -n '2,10p' "$0" 2>/dev/null || true; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

fail() { echo "veritas-agent: $*" >&2; exit 1; }

[ -n "$URL" ] || fail "missing --url (e.g. https://veritas.example.com/api)"
[ -n "$TOKEN" ] || fail "missing --token (Administration → RMM → Enrollment tokens)"
[ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"

URL="${URL%/}"
case "$URL" in */api) ;; *) URL="$URL/api" ;; esac

case "$(uname -s)" in
  Linux) PLATFORM=linux ;;
  Darwin) PLATFORM=macos ;;
  *) fail "unsupported OS $(uname -s)" ;;
esac
case "$(uname -m)" in
  x86_64|amd64) ARCH=x64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) fail "unsupported CPU $(uname -m) (x64 and arm64 only)" ;;
esac
if [ "$PLATFORM" = macos ] && [ "$ARCH" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  ARCH=arm64 # Rosetta shell on Apple silicon
fi

TMP="$(mktemp -d 2>/dev/null || mktemp -d -t veritas-agent)"
trap 'rm -rf "$TMP"' EXIT INT TERM
PKG="$TMP/agent.tar.gz"
HEADERS="$TMP/headers"

echo "Downloading Veritas Agent for $PLATFORM/$ARCH…"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL --retry 3 -D "$HEADERS" -H "X-Veritas-Enrollment-Token: $TOKEN" \
    "$URL/rmm/agent/package/$PLATFORM/$ARCH" -o "$PKG" || fail "download failed (check the URL and the token)"
elif command -v wget >/dev/null 2>&1; then
  wget -q -S --header "X-Veritas-Enrollment-Token: $TOKEN" \
    "$URL/rmm/agent/package/$PLATFORM/$ARCH" -O "$PKG" 2>"$HEADERS" || fail "download failed (check the URL and the token)"
else
  fail "curl or wget is required"
fi

EXPECTED="$(tr -d '\r' < "$HEADERS" | awk 'tolower($1)=="x-veritas-sha256:" {print tolower($2)}' | tail -n1)"
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL="$(sha256sum "$PKG" | awk '{print $1}')"
else
  ACTUAL="$(shasum -a 256 "$PKG" | awk '{print $1}')"
fi
if [ -n "$EXPECTED" ] && [ "$EXPECTED" != "$ACTUAL" ]; then
  fail "checksum mismatch (expected $EXPECTED, got $ACTUAL)"
fi

mkdir -p "$TMP/pkg"
tar -xzf "$PKG" -C "$TMP/pkg"
chmod 0755 "$TMP/pkg/veritas-agent" "$TMP/pkg/veritas-agent-run"
if [ "$PLATFORM" = macos ]; then
  xattr -d com.apple.quarantine "$TMP/pkg/veritas-agent" 2>/dev/null || true
  codesign -v "$TMP/pkg/veritas-agent" 2>/dev/null || codesign --force --sign - "$TMP/pkg/veritas-agent"
fi

# Token through the environment: it never shows in `ps`.
VERITAS_API_URL="$URL" VERITAS_ENROLLMENT_TOKEN="$TOKEN" VERITAS_FAMILY="$FAMILY" \
  "$TMP/pkg/veritas-agent" install
