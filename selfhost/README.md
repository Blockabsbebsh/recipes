# Self-hosting on the home server

The app and the backend it needs, on one machine, reached only over Tailscale.
supabase-js talks to the same paths (`/auth/v1`, `/rest/v1`, `/functions/v1`)
on the app's own origin; the one difference the app knows about is live
updates (`VITE_LIVE=sse`, `src/lib/live.ts`).

| Service | What it is                                                  | Memory |
|---------|-------------------------------------------------------------|--------|
| db      | Plain Postgres 17 plus pg_cron (`db/Dockerfile`)            | ~50 MB |
| auth    | GoTrue: password sign-in, sign-ups off                       | ~12 MB |
| rest    | PostgREST                                                    | ~14 MB |
| live    | Deno, `live/server.ts`: live updates and the Barbora function | ~20 MB |
| gateway | nginx: the built app plus the routes above                   | ~10 MB |

About 105 MB in all. Supabase's own image, Realtime, Studio, Kong, Storage and
the rest are not used: the first version of this stack ran them and took ~390 MB,
235 of it Realtime alone, for two phones.

- **Database.** `db/bootstrap.sh` creates, on first start, the handful of
  things a Supabase database has that the migrations rely on: the `anon`,
  `authenticated` and `service_role` roles with Supabase's statement limits,
  the default grants the hardening migration takes back, `extensions.pgcrypto`,
  GoTrue's `auth` schema, and the `supabase_realtime` publication the
  migrations add tables to (nothing reads it). The migrations then apply
  unchanged, and the resulting schema was checked identical to Supabase's.
- **Live updates.** `db/live.sql` adds a trigger to each household table that
  sends the household id on `pg_notify('household_changes')`. `live/server.ts`
  listens and holds one Server-Sent Events stream per open app, after checking
  the access token and household membership; an event says only "changed", and
  the app reloads as it did on a Realtime event. A stream ends when its token
  expires, and the app reconnects with a fresh one, catching up as it does.
- **Barbora function.** `supabase/functions/barbora-products` runs unchanged
  inside the live service, behind the same check as the hosted `verify_jwt`.
- **Sign-in.** No mail server: GoTrue confirms accounts itself, and a
  forgotten password is reset on the server (below).

## Files

- `docker-compose.yml`, `nginx.conf`, `db/` (image, first start, live triggers), `live/server.ts`
- `scripts/init.sh`: writes `.env` (secrets, mode 600, git-ignored). Run once.
- `scripts/migrate.sh`: applies new `supabase/migrations/*.sql`, recorded in
  `supabase_migrations.schema_migrations` as the Supabase CLI does, then
  `db/live.sql`, and has PostgREST reload its schema.
- `scripts/build-app.sh`: builds the app into `app/`, which nginx serves.
- `scripts/smoke.sh`: end-to-end check through the gateway with throwaway
  accounts (sign-in, sign-up refused, household and invite, row security, an
  RPC, the live stream, the Barbora function). Cleans up after itself.
- `scripts/import.sh`: the one-time copy from the hosted project (done
  2026-12-10), using `scripts/load.sh`.

## The move

Needs, from the Supabase dashboard: **Connect → Session pooler** URI and the
database password. Nothing else, and only at step 3.

1. Stack and schema (done once, already done on the server):
   ```bash
   cd selfhost
   scripts/init.sh https://home-server.<tailnet>.ts.net:8446
   docker compose up -d
   scripts/migrate.sh
   scripts/smoke.sh
   ```
2. Freeze: ask the household not to edit anything for ten minutes.
3. Copy the data (asks for the URI; prints the schema diff if the hosted
   database has drifted from the migrations, and row counts at the end):
   ```bash
   scripts/import.sh
   ```
4. Build and publish on the tailnet:
   ```bash
   scripts/build-app.sh
   sudo tailscale serve --bg --https 8446 http://127.0.0.1:8099
   ```
5. On each phone (Tailscale on): open `https://home-server.<tailnet>.ts.net:8446`,
   sign in with the same email and password, add to the home screen, remove the
   old icon.
6. After a week without trouble: delete `selfhost/cutover/` (it holds password
   hashes), turn off the GitHub Pages deploy, pause or delete the hosted project.

Until step 6 the hosted project still works, so going back is opening the old
icon. Anything written on the server in the meantime would have to be copied
back by hand.

## Day to day

- New migration: add it to `supabase/migrations/`, then `scripts/migrate.sh`.
- App change: `git pull && selfhost/scripts/build-app.sh`. Phones get it at
  their next launch (`index.html` is never cached).
- Function or live-service change: `docker compose restart live`.
- Forgotten password:
  ```bash
  docker compose exec db psql -U postgres -d postgres -c \
    "update auth.users set encrypted_password = extensions.crypt('NEW PASSWORD', extensions.gen_salt('bf')) where email = 'someone@example.com'"
  ```
- Backups: the nightly bun-backup should carry a `pg_dump` of this database
  (to add in home-server when the move happens).
