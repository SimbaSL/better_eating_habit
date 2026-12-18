#!/usr/bin/env bash
# Local dev on macOS: reads secrets from the login Keychain, builds, and starts the
# server on 127.0.0.1. Nothing secret is written to disk or printed.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname)" != "Darwin" ]]; then
  echo "This script uses the macOS Keychain. Elsewhere, set PLATFORM_TOKEN and ANTHROPIC_API_KEY yourself." >&2
  exit 1
fi

missing=0
read_secret() { # $1 = env var name, $2 = Keychain service name, $3 = how to create the value
  local value
  if value="$(security find-generic-password -s "$2" -w 2>/dev/null)" && [[ -n "$value" ]]; then
    export "$1=$value"
  else
    echo "Missing Keychain item \"$2\" for $1. Add it with:" >&2
    echo "  security add-generic-password -a \"\$USER\" -s $2 -w $3" >&2
    missing=1
  fi
}

read_secret PLATFORM_TOKEN bhwai-platform-token '"$(openssl rand -hex 32)"'
# -w with no value makes `security` prompt for the key, so it stays out of shell history.
read_secret ANTHROPIC_API_KEY anthropic-api-key ''
[[ "$missing" == 0 ]] || exit 1

export BIND_HOST="${BIND_HOST:-127.0.0.1}"
npm run build
exec node dist/main.js
