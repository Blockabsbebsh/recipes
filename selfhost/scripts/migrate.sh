#!/usr/bin/env bash
# Applies supabase/migrations/*.sql that this database has not seen, in order,
# each in its own transaction, as the postgres role (as on hosted Supabase, so
# functions and tables get the same owner). Recorded in the same table the
# Supabase CLI uses.
set -euo pipefail
cd "$(dirname "$0")/.."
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
