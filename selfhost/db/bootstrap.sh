#!/bin/sh
# First start only. The few pieces of a Supabase database that the migrations,
# GoTrue and PostgREST expect: the client roles and their limits, the login
# roles with the generated password, the extensions schema, the auth schema for
# GoTrue to fill, and the publication the migrations add tables to (nothing
# reads it here; live updates come from selfhost/db/live.sql).
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d postgres -v pw="$POSTGRES_PASSWORD" <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
alter role anon set statement_timeout = '3s';
alter role authenticated set statement_timeout = '8s';

create role authenticator login noinherit password :'pw';
alter role authenticator set statement_timeout = '8s';
alter role authenticator set lock_timeout = '8s';
grant anon, authenticated, service_role to authenticator;

create role supabase_auth_admin login createrole password :'pw';
alter role supabase_auth_admin set search_path = auth;
alter role supabase_auth_admin set idle_in_transaction_session_timeout = 60000;
create schema auth authorization supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role;

-- Live updates: listens for changes and reads who belongs to which household
-- (bypassrls, but its only grant is two columns of household_members).
create role live login bypassrls password :'pw';

-- As on Supabase: the client roles get everything on public by default and
-- the migrations take back what they should not have.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
alter role postgres set search_path = "$user", public, extensions;

create publication supabase_realtime;
SQL
