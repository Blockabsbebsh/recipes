#!/usr/bin/env bash
# Writes selfhost/.env with fresh secrets and the keys derived from them.
# Run once. Refuses to overwrite: new secrets would lock everyone out.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -e .env ] && { echo ".env already exists; not touching it"; exit 1; }
url=${1:?usage: init.sh https://<host>.<tailnet>.ts.net:<port>}

rand() { openssl rand -base64 "$1" | tr -d '/+=\n' | cut -c1-"$2"; }
jwt=$(rand 48 48)

# HS256 keys with no expiry the way Supabase issues them: only the role differs.
sign() {
  local b64='openssl base64 -A | tr "+/" "-_" | tr -d "="'
  local head body sig
  head=$(printf '{"alg":"HS256","typ":"JWT"}' | eval "$b64")
  body=$(printf '{"role":"%s","iss":"supabase","iat":%d,"exp":%d}' "$1" "$(date +%s)" 4102444800 | eval "$b64")
  sig=$(printf '%s.%s' "$head" "$body" | openssl dgst -sha256 -hmac "$jwt" -binary | eval "$b64")
  printf '%s.%s.%s' "$head" "$body" "$sig"
}

umask 077
cat > .env <<ENV
PUBLIC_URL=$url
PORT=8099
POSTGRES_PASSWORD=$(rand 48 40)
JWT_SECRET=$jwt
ANON_KEY=$(sign anon)
SERVICE_ROLE_KEY=$(sign service_role)
SECRET_KEY_BASE=$(rand 96 64)
REALTIME_DB_ENC_KEY=$(rand 24 16)
REALTIME_COOKIE=$(rand 48 40)
ENV
echo "wrote $(pwd)/.env"
