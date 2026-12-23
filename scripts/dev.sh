#!/usr/bin/env bash
# Runs the app and the local timer together. Uses ~/.local/node22 if present.
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node22/bin:$PATH" NEXT_TELEMETRY_DISABLED=1
node scripts/ticker.mjs &
trap 'kill $!' EXIT
npx next dev
