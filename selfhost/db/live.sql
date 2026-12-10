-- Self-hosting only, applied by scripts/migrate.sh after the migrations on
-- every run (idempotent). Every change to a household's data announces the
-- household on channel `household_changes`; live/server.ts relays that to the
-- household's open apps, which then reload. Postgres folds repeats within a
-- transaction, so a bulk import is one announcement.

create or replace function private.announce_household_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_notify('household_changes', coalesce(new.household_id, old.household_id)::text);
  return null;
end;
$$;
revoke all on function private.announce_household_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['recipes', 'recipe_ingredients', 'recipe_tags', 'tags',
                           'roster_entries', 'shopping_queue', 'ingredients', 'household_members'] loop
    execute format('drop trigger if exists announce_change on public.%I', t);
    execute format('create trigger announce_change after insert or update or delete on public.%I
                    for each row execute function private.announce_household_change()', t);
  end loop;
end $$;

-- The relay's own rights: see who belongs where, nothing more.
grant usage on schema public to live;
grant select (household_id, user_id) on public.household_members to live;
