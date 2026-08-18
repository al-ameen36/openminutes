-- Restore bcrypt-variant normalization in write_shared_job.
--
-- Migrations 0008 and 0011 recreated write_shared_job from 0004 but dropped
-- the crypt_bf_salt() normalization: they compare with raw
-- crypt(p_password, r.share_password_hash), which rejects legacy `$2b$`
-- hashes that verify_share_password (still normalized, never recreated)
-- accepts. Result: passwords set while the `$2b$` bug was live could read a
-- share but every write silently returned null.
--
-- This re-applies 0004's normalization so writes and reads agree again.
--
--   supabase db push   (or paste into Dashboard -> SQL editor)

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
        if patched ? 'transcriptChange' then
            entry := entry || jsonb_build_object('change', patched -> 'transcriptChange');
        end if;
        edits := jsonb_build_array(entry) || edits;
        if jsonb_array_length(edits) > 100 then
            edits := edits - 100;
        end if;
        r.data := jsonb_set(r.data, '{transcriptEdits}', edits);
    end if;
    if patched ? 'notes' then
        r.data := jsonb_set(r.data, '{notes}', patched -> 'notes');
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
