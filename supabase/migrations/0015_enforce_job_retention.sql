-- Enforce job retention on the Supabase share path and prune expired rows.
--
-- Job retention (JOB_TTL_MS, default 7 days) was only enforced server-side
-- against the in-memory job set each hour; the share RPCs resolved rows purely
-- by token, so an expired workspace stayed reachable by its share link (and
-- its password check kept succeeding) until the owner happened to list their
-- jobs and the per-owner prune deleted the row. The three share functions now
-- take the server's retention cutoff and refuse rows older than it, and a new
-- `jobs_prune_expired` sweep deletes expired rows from the table itself, so
-- retention is enforced in both places at once. Retained bucket objects are
-- reclaimed by the server alongside the prune.
--
-- Run once against the project (after 0014):
--   supabase db push   (or paste into Dashboard -> SQL editor)

-- Drop the pre-cutoff signatures (superseded; they would linger unrevoked).
drop function if exists public.get_shared_job(text);
drop function if exists public.verify_share_password(text, text);
drop function if exists public.write_shared_job(text, text, jsonb);

-- Resolves a share token to the public job shape; null when nothing shares it
-- or the row is past its retention cutoff.
create or replace function public.get_shared_job(p_token text, p_cutoff timestamptz)
returns jsonb
language sql
security definer
set search_path = public, extensions
stable
as $$
    select public.openminutes_public_job(j)
    from public.jobs j
    where j.share_token = p_token
      and j.updated_at >= p_cutoff
$$;

-- Constant-ish password check for a share password (bcrypt via pgcrypto).
create or replace function public.verify_share_password(p_token text, p_password text, p_cutoff timestamptz)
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
          and j.updated_at >= p_cutoff
    ), false)
$$;

-- Applies a share write (title / speakerNames / transcript / structured
-- minutes) once the token matches, the row is within retention, and the
-- password checks out. Returns the updated public job, or null when the token
-- doesn't resolve or the password is wrong. Only whitelisted keys are ever
-- copied out of p_changes.
create or replace function public.write_shared_job(
    p_token text,
    p_password text,
    p_changes jsonb,
    p_cutoff timestamptz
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
    select * into r from public.jobs
    where share_token = p_token
      and updated_at >= p_cutoff;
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

-- Deletes rows past the retention cutoff, mirroring the hourly map-side TTL
-- prune so the table stays bounded and expired workspaces stop resolving.
create or replace function public.jobs_prune_expired(p_cutoff timestamptz)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    n integer;
begin
    delete from public.jobs where updated_at < p_cutoff;
    get diagnostics n = row_count;
    return n;
end;
$$;

-- The new signatures and the new prune function are SECURITY DEFINER: never
-- callable by the published anon key, service role only (see 0014).
revoke execute on function public.get_shared_job(text, timestamptz) from public, anon, authenticated;
revoke execute on function public.verify_share_password(text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.write_shared_job(text, text, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function public.jobs_prune_expired(timestamptz) from public, anon, authenticated;

grant execute on function public.get_shared_job(text, timestamptz) to service_role;
grant execute on function public.verify_share_password(text, text, timestamptz) to service_role;
grant execute on function public.write_shared_job(text, text, jsonb, timestamptz) to service_role;
grant execute on function public.jobs_prune_expired(timestamptz) to service_role;

-- Make PostgREST pick up the function and privilege changes immediately.
notify pgrst, 'reload schema';
