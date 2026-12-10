# Plain Postgres plus pg_cron, which rotates invite codes nightly
# (supabase/migrations/20260902125042_rotate_invite_codes.sql).
FROM postgres:17.9-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17-cron \
 && rm -rf /var/lib/apt/lists/*
