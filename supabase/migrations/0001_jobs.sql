-- OpenMinutes job storage for Supabase mode.
--
-- When OPENMINUTES_DATA_DIR-locked local mode is off (i.e. SUPABASE_URL +
-- SUPABASE_PUBLISHABLE_KEY are set), every job's data lives here under the
-- owning account. Owner-scoped access uses RLS (auth.uid() = owner_id); the
-- server always talks to this table on the server side with the signed-in
-- account's access token, never from the browser.
--
-- Share links are capability-based (token + optional password), which RLS
-- cannot express for a visitor who is not the owner, so the share surface
-- goes through SECURITY DEFINER functions below that self-verify the token
-- and password. Storage of raw rows stays fully RLS-covered.
--
-- Run once against the project:
--   supabase db push   (or paste into Dashboard -> SQL editor)

-- pgcrypto provides crypt()/gen_salt('bf') for share password hashes. Supabase
-- installs extensions into the `extensions` schema (plain Postgres has no such
-- schema, so we make sure it exists). `CREATE EXTENSION IF NOT EXISTS
-- ... WITH SCHEMA` is a NO-OP when the extension is already installed in a
-- different schema, so we additionally MOVE it to `extensions` - that way the
-- function bodies below (whose search_path is `public, extensions`) can always
-- resolve crypt(). Safe to re-run: moving an already-moved extension is a no-op.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
do $$
begin
    if exists (select 1 from pg_catalog.pg_extension where extname = 'pgcrypto') then
        execute 'alter extension pgcrypto set schema extensions';
    end if;
end
$$;

create table if not exists public.jobs (
    id                    uuid        primary key,
    owner_id              uuid,
    share_token           text        unique,
    share_password_hash   text,
    data                  jsonb       not null default '{}'::jsonb,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now()
);

create index if not exists jobs_owner_id_idx on public.jobs (owner_id);

alter table public.jobs enable row level security;

-- The server acts as the signing-in account (verified access token in the
-- Authorization header), so rows are scoped to that account. Dropped first so
-- the migration can be re-run after a partial failure.
drop policy if exists "own jobs" on public.jobs;
create policy "own jobs"
    on public.jobs
    for all
    to authenticated
    using (auth.uid() = owner_id)
    with check (auth.uid() = owner_id);

-- Needed for PostgREST to touch the table at all; RLS is what actually gates.
grant select, insert, update, delete on public.jobs to anon, authenticated;

-- Public shape of a job: everything in `data` (which never holds owner_id,
-- the share token/password hash or the local audio file path) plus the two
-- derived share flags.
create or replace function public.openminutes_public_job(j public.jobs)
returns jsonb
language sql
stable
as $$
    select jsonb_set(
        jsonb_set(j.data, '{shareEnabled}', to_jsonb(j.share_token is not null)),
        '{shareRequiresPassword}', to_jsonb(j.share_password_hash is not null)
    )
$$;

-- Resolves a share token to the public job shape; null when nothing shares it.
create or replace function public.get_shared_job(p_token text)
returns jsonb
language sql
security definer
set search_path = public, extensions
stable
as $$
    select public.openminutes_public_job(j)
    from public.jobs j
    where j.share_token = p_token
$$;

-- Constant-ish password check for a share password (bcrypt via pgcrypto).
create or replace function public.verify_share_password(p_token text, p_password text)
returns boolean
language sql
security definer
set search_path = public, extensions
stable
as $$
    select coalesce((
        select j.share_password_hash = crypt(p_password, j.share_password_hash)
        from public.jobs j
        where j.share_token = p_token
    ), false)
$$;

-- Applies a share write (title / speakerNames / transcript / structured
-- minutes) once the token matches and the password checks out. Returns the
-- updated public job, or null when the token doesn't resolve or the password
-- is wrong. Only whitelisted keys are ever copied out of p_changes.
create or replace function public.write_shared_job(
    p_token text,
    p_password text,
    p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    r public.jobs;
    patched jsonb := coalesce(p_changes, '{}'::jsonb);
begin
    select * into r from public.jobs where share_token = p_token;
    if not found then
        return null;
    end if;

    if r.share_password_hash is not null
        and (p_password is null
             or not r.share_password_hash = crypt(p_password, r.share_password_hash)) then
        return null;
    end if;

    if patched ? 'title' then
        r.data := jsonb_set(r.data, '{title}', patched -> 'title');
    end if;
    if patched ? 'speakerNames' then
        r.data := jsonb_set(r.data, '{speakerNames}', patched -> 'speakerNames');
    end if;
    if patched ? 'transcript' then
        r.data := jsonb_set(r.data, '{transcript}', patched -> 'transcript');
    end if;
    if patched ? 'structuredMinutes' then
        r.data := jsonb_set(r.data, '{structuredMinutes}', patched -> 'structuredMinutes');
    end if;
    if patched ? 'structuredMinutesStale' then
        r.data := jsonb_set(r.data, '{structuredMinutesStale}', patched -> 'structuredMinutesStale');
    end if;

    update public.jobs
    set data = r.data, updated_at = now()
    where id = r.id;

    return public.openminutes_public_job(r);
end;
$$;

grant execute on function public.get_shared_job(text) to anon, authenticated;
grant execute on function public.verify_share_password(text, text) to anon, authenticated;
grant execute on function public.write_shared_job(text, text, jsonb) to anon, authenticated;