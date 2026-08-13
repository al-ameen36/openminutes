-- OpenMinutes transcript edit history.
--
-- Every user correction to a transcript is recorded as { by, at } on the job's
-- `data.transcriptEdits` (newest first). Owner-route edits are appended by the
-- server before the row is persisted; share-link edits go through
-- write_shared_job, so that function is replaced here to append the entry the
-- caller supplies under the reserved `transcriptEdit` key. This re-creates the
-- base function, so it is safe to run on both fresh and existing projects.
--
-- Run once against the project:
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
        -- Record who changed the transcript and when, newest first, capped so
        -- the log can't grow without bound.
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