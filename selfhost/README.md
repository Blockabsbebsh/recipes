# Self-hosting on the home server

The app and the parts of Supabase it uses, on one machine, reached only over
Tailscale. The app code does not change: supabase-js talks to the same paths
(`/auth/v1`, `/rest/v1`, `/realtime/v1`, `/functions/v1`) on the app's own
origin instead of `*.supabase.co`.

| Service   | What it is                                    | Memory (idle) |
|-----------|-----------------------------------------------|---------------|
| db        | `supabase/postgres` 17, with Supabase's roles | ~110 MB       |
| auth      | GoTrue: password sign-in, sign-ups off        | ~20 MB        |
| rest      | PostgREST                                     | ~50 MB        |
| realtime  | Supabase Realtime (live updates)              | ~210 MB       |
| functions | `barbora-products`, unchanged, under Deno     | ~20 MB        |
| gateway   | nginx: the built app plus the API routes      | ~10 MB        |

Not included: Studio, Storage, Kong, analytics, the pooler, mail. The app
uses none of them. Without mail there are no confirmation or password-reset
emails; GoTrue confirms accounts itself, and a forgotten password is reset on
the server (below).

`functions/serve.ts` stands in for the hosted runtime's `verify_jwt`: the
function only answers a valid, unexpired token for a signed-in user.

## Files

- `docker-compose.yml`, `nginx.conf`, `db/*.sql` (the database's first start)
- `scripts/init.sh`: writes `.env` (secrets, mode 600, git-ignored). Run once.
- `scripts/migrate.sh`: applies new `supabase/migrations/*.sql`, recorded in
  `supabase_migrations.schema_migrations` as the Supabase CLI does.
- `scripts/build-app.sh`: builds the app into `app/`, which nginx serves.
- `scripts/smoke.sh`: end-to-end check through the gateway with throwaway
  accounts (sign-in, sign-up refused, household and invite, row security, an
  RPC, a live update, the Barbora function). Cleans up after itself.
- `scripts/import.sh`: the one-time copy from the hosted project.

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
- Function change: `docker compose restart functions`.
- Forgotten password:
  ```bash
  docker compose exec db psql -U supabase_admin -d postgres -c \
    "update auth.users set encrypted_password = extensions.crypt('NEW PASSWORD', extensions.gen_salt('bf')) where email = 'someone@example.com'"
  ```
- Backups: the nightly bun-backup should carry a `pg_dump` of this database
  (to add in home-server when the move happens).
