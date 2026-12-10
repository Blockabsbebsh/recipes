#!/usr/bin/env bash
# Runs scripts/smoke.mjs against the running stack, from inside its network.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
repo=$(cd .. && pwd)
[ -d "$repo/node_modules/@supabase/supabase-js" ] || docker run --rm --memory 1g -u "$(id -u):$(id -g)" \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm -v "$repo:/w" -w /w node:24-alpine npm ci --no-audit --no-fund >/dev/null
docker run --rm --memory 256m --network recipes_default -e ANON_KEY -e SERVICE_ROLE_KEY \
  -v "$repo:/w:ro" -w /w node:24-alpine node selfhost/scripts/smoke.mjs
