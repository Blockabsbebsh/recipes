#!/usr/bin/env bash
# One-time copy of the hosted project's data into this server: both accounts
# (passwords included, so nobody resets anything) and every app table.
#
#   selfhost/scripts/import.sh            # asks for the connection string
#   SUPABASE_DB_URL=... selfhost/scripts/import.sh
#
# The connection string is the "Session pooler" URI under Connect in the
# Supabase dashboard, with the database password filled in. It is never written
# to disk. The dumps are (they hold password hashes): selfhost/cutover/, mode
# 700, git-ignored. Delete it once the move is settled.
#
# Steps: compare the hosted schema with the migrations applied here and stop if
# they differ (FORCE=1 to go on anyway); dump; load everything in one
# transaction, replacing what is here; compare row counts.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  read -rsp "Supabase session pooler URI: " SUPABASE_DB_URL; echo
fi
export PGURL=$SUPABASE_DB_URL
umask 077; mkdir -p cutover; chmod 700 cutover
remote() { docker compose exec -T -e PGURL db sh -c "$1"; }
local_() { docker compose exec -T db sh -c "$1"; }
# Strips what differs between any two servers but not between the schemas:
# settings, comments, and layout (functions applied through the dashboard lose
# their comments and line breaks). One statement per line, for a readable diff.
norm() {
  grep -vE '^(SET |SELECT pg_catalog|\\(un)?restrict )' | sed 's/--.*$//' \
    | tr -s ' \t\n' ' ' | sed 's/ *\([(),;]\) */\1/g; s/;/;\n/g'
}

echo "comparing schemas"
schema='pg_dump --schema-only --no-owner --no-privileges -n public -n private'
remote "$schema \"\$PGURL\"" | norm > cutover/cloud-schema.sql
local_ "$schema -U postgres postgres" | norm > cutover/local-schema.sql
if ! diff -u cutover/local-schema.sql cutover/cloud-schema.sql > cutover/schema.diff; then
  echo "the hosted schema differs from the migrations: see $(pwd)/cutover/schema.diff"
  [ "${FORCE:-}" = 1 ] || exit 1
fi

echo "dumping"
remote 'pg_dump --data-only --no-owner --no-privileges -t auth.users -t auth.identities "$PGURL"' > cutover/auth.sql
remote 'pg_dump --data-only --no-owner --no-privileges -n public -n private "$PGURL"' > cutover/app.sql

echo "loading"
{
  echo "set session_replication_role = replica;"  # no triggers: rows arrive as they were
  echo "do \$\$ declare t text; begin
    for t in select format('%I.%I', schemaname, tablename) from pg_tables
             where schemaname in ('public', 'private') loop
      execute 'truncate ' || t || ' cascade';
    end loop; end \$\$;"
  echo "delete from auth.identities; delete from auth.users;"
  grep -vE '^\\(un)?restrict ' cutover/auth.sql
  grep -vE '^\\(un)?restrict ' cutover/app.sql
} | docker compose exec -T db psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U supabase_admin -d postgres >/dev/null

echo "row counts (hosted / here)"
counts="select string_agg(format('%s %s', t, (xpath('/row/n/text()',
          query_to_xml(format('select count(*) as n from %s', t), false, true, '')))[1]), E'\n' order by t)
        from (select format('%I.%I', schemaname, tablename) t from pg_tables
              where schemaname in ('public', 'private') union all select 'auth.users') s"
paste <(remote "psql -X -At \"\$PGURL\" -c \"$counts\"") <(local_ "psql -X -At -U postgres -c \"$counts\"") \
  | awk '{ printf "%-32s %6s %6s%s\n", $1, $2, $4, ($2 == $4 ? "" : "  <- differs") }'
