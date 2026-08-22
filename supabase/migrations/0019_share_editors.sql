-- Figma-style edit lists for shared workspaces.
--
-- Sharing used to be all-or-nothing: any signed-in account holding the link
-- (and password) could rewrite title, speakers, notes and minutes. This adds
-- a per-job editor list: viewing stays open to every signed-in account, but
-- only listed editors may write — and only the transcript.
--
--   1. new share_editors table keyed by (job_id, lowercased email),
--   2. owner RPC to replace a job's whole list in one call,
--   3. membership check RPC used by the share write gate,
--   4. snapshots carry the owner-visible list; public share shapes strip it,
--   5. save_job_snapshot persists the list alongside everything else.
--
-- Run once against the project (after 0018):
--   supabase db push   (or paste into Dashboard -> SQL editor)

create table if not exists public.share_editors (
    job_id   uuid        not null references public.jobs (id) on delete cascade,
    email    text        not null check (email = lower(email) and length(email) between 3 and 320),
    added_at timestamptz not null default now(),
    primary key (job_id, email)
);

-- Like the other job child tables this one is written exclusively through
-- SECURITY DEFINER RPCs: RLS stays enabled with no policies, denying direct
-- PostgREST access while the definer functions keep working.
alter table public.share_editors enable row level security;

-- Replaces the whole edit list in one call after verifying the caller owns
-- the job. Emails arrive pre-normalized from the server but are normalized
-- again here so nothing case-variant can slip through.
create or replace function public.save_share_editors(p_job uuid, p_owner uuid, p_emails jsonb)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
    if not exists (
        select 1 from public.jobs j where j.id = p_job and j.owner_id = p_owner
    ) then
        raise exception 'save_share_editors: job % is not owned by %', p_job, p_owner;
    end if;

    delete from public.share_editors where job_id = p_job;
    insert into public.share_editors (job_id, email)
    select p_job, lower(trim(t.e))
    from jsonb_array_elements_text(
        case when jsonb_typeof(p_emails) = 'array' then p_emails else '[]'::jsonb end
    ) as t(e)
    where length(trim(t.e)) between 3 and 320
    on conflict do nothing;
end;
$$;

create or replace function public.is_share_editor(p_job uuid, p_email text)
returns boolean
language sql
security definer
set search_path = public, extensions
stable
as $$
    select exists (
        select 1
        from public.share_editors se
        where se.job_id = p_job
          and se.email = lower(coalesce(p_email, ''))
    )
$$;

-- Owner-facing snapshots include the current edit list; public share shapes
-- strip it below.
create or replace function public.openminutes_job_snapshot(j public.jobs)
returns jsonb
language sql
stable
as $$
    select jsonb_build_object(
        'id', j.id::text,
        'ownerId', j.owner_id::text,
        'shareToken', j.share_token,
        'sharePasswordHash', j.share_password_hash,
        'title', j.title,
        'status', j.status,
        'error', j.error,
        'speakerNames', j.speaker_names,
        'transcript', j.transcript,
        'originalTranscript', j.original_transcript,
        'transcriptEdits', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'at', to_char(e.edited_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                       'by', e.editor,
                       'change', e.change
                   ) order by e.seq desc)
            from public.transcript_edits e
            where e.job_id = j.id
        ), '[]'::jsonb),
        'notes', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', n.id,
                       'paraId', n.para_id,
                       'text', n.body,
                       'by', n.author,
                       'at', to_char(n.noted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                   ) order by n.position)
            from public.job_notes n
            where n.job_id = j.id
        ), '[]'::jsonb),
        'structuredMinutes', j.structured_minutes,
        'structuredMinutesStale', j.structured_minutes_stale,
        'createdAt', to_char(j.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'updatedAt', to_char(j.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'audios', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', p.id,
                       'filename', p.filename,
                       'size', p.size_bytes,
                       'mimeType', p.mime_type,
                       'durationMs', p.duration_ms,
                       'startOffsetMs', p.start_offset_ms,
                       'storagePath', p.storage_path
                   ) order by p.position)
            from public.job_audio_parts p
            where p.job_id = j.id
        ), '[]'::jsonb),
        'editors', coalesce((
            select jsonb_agg(se.email order by se.added_at, se.email)
            from public.share_editors se
            where se.job_id = j.id
        ), '[]'::jsonb)
    )
$$;

create or replace function public.openminutes_public_job(j public.jobs)
returns jsonb
language sql
stable
as $$
    select public.openminutes_job_snapshot(j)
        - 'ownerId' - 'shareToken' - 'sharePasswordHash' - 'editors'
        || jsonb_build_object(
            'shareEnabled', (j.share_token is not null),
            'shareRequiresPassword', (j.share_password_hash is not null)
        )
$$;

create or replace function public.save_job_snapshot(p_job jsonb)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    v_id uuid := public.om_text(p_job -> 'id')::uuid;
begin
    if v_id is null then
        raise exception 'save_job_snapshot: missing or invalid job id';
    end if;

    insert into public.jobs as j (
        id, owner_id, share_token, share_password_hash,
        title, status, error, speaker_names,
        transcript, original_transcript, structured_minutes, structured_minutes_stale,
        created_at, updated_at
    ) values (
        v_id,
        public.om_text(p_job -> 'ownerId')::uuid,
        nullif(public.om_text(p_job -> 'shareToken'), ''),
        nullif(public.om_text(p_job -> 'sharePasswordHash'), ''),
        public.om_text(p_job -> 'title'),
        case when p_job ->> 'status' in ('queued', 'transcribing', 'completed', 'failed')
             then p_job ->> 'status' else 'queued' end,
        case when jsonb_typeof(p_job -> 'error') = 'object' then p_job -> 'error' end,
        case when jsonb_typeof(p_job -> 'speakerNames') = 'object' then p_job -> 'speakerNames' else '{}'::jsonb end,
        case when jsonb_typeof(p_job -> 'transcript') = 'object' then p_job -> 'transcript' end,
        case when jsonb_typeof(p_job -> 'originalTranscript') = 'object' then p_job -> 'originalTranscript' end,
        case when jsonb_typeof(p_job -> 'structuredMinutes') = 'object' then p_job -> 'structuredMinutes' end,
        case when jsonb_typeof(p_job -> 'structuredMinutesStale') = 'boolean'
             then (p_job ->> 'structuredMinutesStale')::boolean else false end,
        coalesce(public.om_timestamptz(p_job -> 'createdAt'), now()),
        coalesce(public.om_timestamptz(p_job -> 'updatedAt'), now())
    )
    on conflict (id) do update set
        owner_id                 = excluded.owner_id,
        share_token              = excluded.share_token,
        share_password_hash      = excluded.share_password_hash,
        title                    = excluded.title,
        status                   = excluded.status,
        error                    = excluded.error,
        speaker_names            = excluded.speaker_names,
        transcript               = excluded.transcript,
        original_transcript      = excluded.original_transcript,
        structured_minutes       = excluded.structured_minutes,
        structured_minutes_stale = excluded.structured_minutes_stale,
        created_at               = excluded.created_at,
        updated_at               = excluded.updated_at;

    delete from public.job_audio_parts where job_id = v_id;
    delete from public.transcript_edits where job_id = v_id;
    delete from public.job_notes where job_id = v_id;

    insert into public.job_audio_parts
        (job_id, position, id, filename, size_bytes, mime_type, duration_ms, start_offset_ms, storage_path)
    select
        v_id,
        p.ordinality - 1,
        coalesce(nullif(public.om_text(p.value -> 'id'), ''), gen_random_uuid()::text),
        coalesce(public.om_text(p.value -> 'filename'), ''),
        public.om_bigint(p.value -> 'size'),
        public.om_text(p.value -> 'mimeType'),
        public.om_bigint(p.value -> 'durationMs'),
        coalesce(public.om_bigint(p.value -> 'startOffsetMs'), 0),
        public.om_text(p.value -> 'storagePath')
    from jsonb_array_elements(
        case when jsonb_typeof(p_job -> 'audios') = 'array'
             then p_job -> 'audios' else '[]'::jsonb end
    ) with ordinality as p(value, ordinality)
    where jsonb_typeof(p.value) = 'object'
    on conflict do nothing;

    insert into public.transcript_edits (job_id, editor, change, edited_at)
    select v_id,
           public.om_text(e.value -> 'by'),
           case when jsonb_typeof(e.value -> 'change') = 'object' then e.value -> 'change' end,
           coalesce(public.om_timestamptz(e.value -> 'at'), now())
    from jsonb_array_elements(
        case when jsonb_typeof(p_job -> 'transcriptEdits') = 'array'
             then p_job -> 'transcriptEdits' else '[]'::jsonb end
    ) with ordinality as e(value, ord)
    where jsonb_typeof(e.value) = 'object';

    insert into public.job_notes (job_id, position, id, para_id, body, author, noted_at)
    select
        v_id,
        n.ordinality - 1,
        coalesce(nullif(public.om_text(n.value -> 'id'), ''), gen_random_uuid()::text),
        coalesce(least(greatest(coalesce(public.om_bigint(n.value -> 'paraId'), 0), -2147483648), 2147483647), 0)::integer,
        coalesce(public.om_text(n.value -> 'text'), ''),
        public.om_text(n.value -> 'by'),
        coalesce(public.om_timestamptz(n.value -> 'at'), now())
    from jsonb_array_elements(
        case when jsonb_typeof(p_job -> 'notes') = 'array'
             then p_job -> 'notes' else '[]'::jsonb end
    ) with ordinality as n(value, ordinality)
    where jsonb_typeof(n.value) = 'object'
    on conflict do nothing;

    -- Edit lists ride along with every owner save; the dedicated RPC below
    -- handles modal-driven updates that must not wait for a full flush.
    delete from public.share_editors where job_id = v_id;
    insert into public.share_editors (job_id, email)
    select v_id, lower(trim(t.e))
    from jsonb_array_elements_text(
        case when jsonb_typeof(p_job -> 'editors') = 'array'
             then p_job -> 'editors' else '[]'::jsonb end
    ) as t(e)
    where length(trim(t.e)) between 3 and 320
    on conflict do nothing;
end;
$$;

create or replace function public.load_owned_jobs(p_owner uuid, p_cutoff timestamptz)
returns setof jsonb
language sql
security definer
set search_path = public, extensions
stable
as $$
    select public.openminutes_job_snapshot(j)
    from public.jobs j
    where j.owner_id = p_owner
      and j.updated_at >= p_cutoff
$$;

create or replace function public.load_owned_job(p_owner uuid, p_id uuid, p_cutoff timestamptz)
returns jsonb
language sql
security definer
set search_path = public, extensions
stable
as $$
    select public.openminutes_job_snapshot(j)
    from public.jobs j
    where j.owner_id = p_owner
      and j.id = p_id
      and j.updated_at >= p_cutoff
$$;

revoke execute on function public.save_share_editors(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.is_share_editor(uuid, text) from public, anon, authenticated;
grant execute on function public.save_share_editors(uuid, uuid, jsonb) to service_role;
grant execute on function public.is_share_editor(uuid, text) to service_role;

-- Make PostgREST pick up the function and privilege changes immediately.
notify pgrst, 'reload schema';
