#!/usr/bin/env bash
# Builds the app for this server into selfhost/app, which nginx serves.
# The API is the same origin, so the build carries no host name.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
repo=$(cd .. && pwd)
docker run --rm --memory 1g -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm \
  -e VITE_SUPABASE_URL=/ -e VITE_LIVE=sse -e VITE_SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" \
  -v "$repo:/w" -w /w node:24-alpine sh -c 'npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null'
# Refill the folder rather than replace it: nginx has the folder itself mounted.
mkdir -p app && find app -mindepth 1 -delete && cp -r ../dist/. app/
echo "built into $(pwd)/app"
