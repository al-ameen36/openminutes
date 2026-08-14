-- Make share-password verification tolerant of modern bcrypt variants.
--
-- The app used to store bcryptjs hashes verbatim, which use the `$2b$`
-- prefix. pgcrypto's crypt() only implements the `$2a$` variant, so those
-- hashes could never be verified and every share password was rejected. New
-- hashes are stored as `$2a$` by the app now; this migration makes the SQL
-- verifiers rewrite `$2b$`/`$2y$`/`$2x$` to `$2a$` too, so passwords set while
-- the bug was live still unlock without the owner re-saving them.
--
--   supabase db push   (or paste into Dashboard -> SQL editor)

-- Normalizes any recognized bcrypt variant prefix to the `$2a$` pgcrypto
-- accepts. A `$2a$` hash (or anything else) passes through untouched.
create or replace function public.crypt_bf_salt(stored text)
returns text
language sql
immutable
as $$
    select regexp_replace(stored, '^\$2[abxy]\$', '$2a$')
$$;

-- Constant-ish password check for a share password (bcrypt via pgcrypto).
-- Both sides are normalized: the stored hash may still carry a `$2b$` prefix
-- from before the fix, and crypt() re-derives a `$2a$` hash from the
-- normalized salt.
create or replace function public.verify_share_password(p_token text, p_password text)
returns boolean
language sql
security definer
set search_path = public, extensions
stable
as $$
    select coalesce((
        select public.crypt_bf_salt(j.share_password_hash) =
               crypt(p_password, public.crypt_bf_salt(j.share_password_hash))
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
    edits jsonb;
    entry jsonb;
begin
    select * into r from public.jobs where share_token = p_token;
    if not found then
        return null;
    end if;

    if r.share_password_hash is not null
        and (p_password is null
             or not public.crypt_bf_salt(r.share_password_hash) =
                 crypt(p_password, public.crypt_bf_salt(r.share_password_hash))) then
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
        edits := coalesce(r.data -> 'transcriptEdits', '[]'::jsonb);
        entry := coalesce(
            patched -> 'transcriptEdit',
            jsonb_build_object(
                'by', null::text,
                'at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            )
        );
        edits := jsonb_build_array(entry) || edits;
        if jsonb_array_length(edits) > 100 then
            edits := edits - 100;
        end if;
        r.data := jsonb_set(r.data, '{transcriptEdits}', edits);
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

grant execute on function public.write_shared_job(text, text, jsonb) to anon, authenticated;