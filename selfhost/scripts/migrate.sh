#!/usr/bin/env bash
# Applies supabase/migrations/*.sql that this database has not seen, in order,
# each in its own transaction, as the postgres role (as on hosted Supabase, so
# functions and tables get the same owner). Recorded in the same table the
# Supabase CLI uses. Then db/live.sql, every time.
set -euo pipefail
cd "$(dirname "$0")/.."
# The migrations reference auth.users, which GoTrue creates on its first start.
for _ in $(seq 60); do
  docker compose exec -T db psql -X -At -U postgres -d postgres -c "select to_regclass('auth.identities') is not null" 2>/dev/null | grep -qx t && break
  sleep 2
done
psql() { docker compose exec -T db psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

psql -c "create schema if not exists supabase_migrations;
         create table if not exists supabase_migrations.schema_migrations(
           version text primary key, name text, statements text[]);"
done=$(psql -At -c "select version from supabase_migrations.schema_migrations")
n=0
for f in ../supabase/migrations/*.sql; do
  base=$(basename "$f" .sql); version=${base%%_*}; name=${base#*_}
  grep -qx "$version" <<<"$done" && continue
  echo "applying $base"
  { cat "$f"; printf "\n;insert into supabase_migrations.schema_migrations(version, name) values ('%s', '%s');\n" "$version" "$name"; } \
    | psql --single-transaction
  n=$((n + 1))
done
echo "$n migration(s) applied"
psql < db/live.sql
echo "live updates wired"
# PostgREST caches the schema; Supabase reloads it by event trigger, this does it by hand.
psql -c "notify pgrst, 'reload schema'"
