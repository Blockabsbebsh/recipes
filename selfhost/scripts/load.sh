#!/usr/bin/env bash
# Loads cutover/auth.sql and cutover/app.sql (data-only pg_dumps: GoTrue's
# accounts, then the app's tables) into this database in one transaction,
# replacing whatever is there. Triggers stay off while it runs, so rows arrive
# exactly as they were (row caps, invite codes and announcements included).
set -euo pipefail
cd "$(dirname "$0")/.."
{
  echo "set session_replication_role = replica;"
  echo "do \$\$ declare t text; begin
    for t in select format('%I.%I', schemaname, tablename) from pg_tables
             where schemaname in ('public', 'private') loop
      execute 'truncate ' || t || ' cascade';
    end loop; end \$\$;"
  echo "delete from auth.identities; delete from auth.users;"
  grep -vE '^\\(un)?restrict ' cutover/auth.sql
  grep -vE '^\\(un)?restrict ' cutover/app.sql
} | docker compose exec -T db psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U postgres -d postgres >/dev/null
echo "loaded"
