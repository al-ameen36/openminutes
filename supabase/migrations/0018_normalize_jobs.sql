-- Normalize job storage: scalars become columns, collections become child tables.
--
-- Every job row serialized its whole payload into one `data` jsonb blob:
-- title/status/error/speakerNames/transcript/originalTranscript/
-- transcriptEdits/notes/structuredMinutes/structuredMinutesStale plus the
-- audios array. Retention sweeps rewrote megabyte blobs to flip a status, and
-- field shapes drifted unchecked. This migration:
--
--   1. promotes scalar fields to typed columns on public.jobs,
--   2. moves audios/transcriptEdits/notes into child tables
--      (job_audio_parts/transcript_edits/job_notes) with FK cascades,
--   3. rewrites the affected RPCs over the new layout with identical
--      contracts (signatures and grants unchanged),
--   4. backfills every row from `data`, tolerating legacy shapes (JSON nulls
--      where arrays were expected, fractional numerics, missing ids or
--      timestamps, unknown statuses), then drops the blob column.
--
-- Run once against the project (after 0017):
--   supabase db push   (or paste into Dashboard -> SQL editor)

alter table public.jobs
    add column if not exists title text,
    add column if not exists status text not null default 'queued',
    add column if not exists error jsonb,
    add column if not exists speaker_names jsonb not null default '{}'::jsonb,
    add column if not exists transcript jsonb,
    add column if not exists original_transcript jsonb,
    add column if not exists structured_minutes jsonb,
    add column if not exists structured_minutes_stale boolean not null default false;

create table if not exists public.job_audio_parts (
    job_id          uuid    not null references public.jobs (id) on delete cascade,
    position        integer not null check (position >= 0),
    id              text    not null,
    filename        text    not null default '',
    size_bytes      bigint,
    mime_type       text,
    duration_ms     bigint,
    start_offset_ms bigint not null default 0,
    storage_path    text,
    primary key (job_id, position),
    unique (job_id, id)
);

create table if not exists public.transcript_edits (
    seq       bigserial   primary key,
    job_id    uuid        not null references public.jobs (id) on delete cascade,
    editor    text,
    change    jsonb,
    edited_at timestamptz not null default now()
);

create index if not exists transcript_edits_job_seq_idx
    on public.transcript_edits (job_id, seq desc);

create table if not exists public.job_notes (
    job_id   uuid        not null references public.jobs (id) on delete cascade,
    position integer     not null check (position >= 0),
    id       text        not null,
    para_id  integer     not null default 0 check (para_id >= 0),
    body     text        not null default '',
    author   text,
    noted_at timestamptz not null default now(),
    primary key (job_id, id)
);

create index if not exists job_notes_job_pos_idx
    on public.job_notes (job_id, position);

-- Child tables are written exclusively through the SECURITY DEFINER RPCs
-- below, so RLS stays enabled with no policies: direct row access is denied
-- for every PostgREST role, while the definer functions keep working.
alter table public.job_audio_parts enable row level security;
alter table public.transcript_edits enable row level security;
alter table public.job_notes enable row level security;

-- Tolerant extractors shared by the backfill and the rewritten RPCs. They
-- accept any legacy JSON shape and never raise: wrong-typed values collapse
-- to SQL null (or the caller's fallback) instead of aborting a write.
create or replace function public.om_text(v jsonb)
returns text
language sql
immutable
as $$
    select case when jsonb_typeof(v) = 'string' then v #>> '{}' end
$$;

create or replace function public.om_bigint(v jsonb)
returns bigint
language sql
immutable
as $$
    select case
        when jsonb_typeof(v) = 'number' then least(greatest(round(v::text::numeric), -9223372036854775808), 9223372036854775807)::bigint
        when jsonb_typeof(v) = 'string'
             and v #>> '{}' ~ '^-?[0-9]+(\.[0-9]+)?$'
            then least(greatest(round((v #>> '{}')::numeric), -9223372036854775808), 9223372036854775807)::bigint
    end
$$;

create or replace function public.om_timestamptz(v jsonb)
returns timestamptz
language sql
immutable
as $$
    select case
        when jsonb_typeof(v) = 'string'
             and coalesce(v #>> '{}', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
            then (v #>> '{}')::timestamptz
    end
$$;

-- Backfill: promote the scalar columns. Unknown statuses fall back to
-- 'queued' so the CHECK below cannot reject legacy rows; wrong-typed values
-- collapse to null/false rather than failing the migration.
update public.jobs j set
    title                    = public.om_text(j.data -> 'title'),
    status                   = case when j.data ->> 'status' in ('queued', 'transcribing', 'completed', 'failed')
                                   then j.data ->> 'status' else 'queued' end,
    error                    = case when jsonb_typeof(j.data -> 'error') = 'object' then j.data -> 'error' end,
    speaker_names            = case when jsonb_typeof(j.data -> 'speakerNames') = 'object' then j.data -> 'speakerNames' else '{}'::jsonb end,
    transcript               = case when jsonb_typeof(j.data -> 'transcript') = 'object' then j.data -> 'transcript' end,
    original_transcript      = case when jsonb_typeof(j.data -> 'originalTranscript') = 'object' then j.data -> 'originalTranscript' end,
    structured_minutes       = case when jsonb_typeof(j.data -> 'structuredMinutes') = 'object' then j.data -> 'structuredMinutes' end,
    structured_minutes_stale = coalesce(
        case when jsonb_typeof(j.data -> 'structuredMinutesStale') = 'boolean'
             then (j.data ->> 'structuredMinutesStale')::boolean end, false)
where jsonb_typeof(j.data) = 'object';

alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs
    add constraint jobs_status_check
    check (status in ('queued', 'transcribing', 'completed', 'failed'));

with arr as (
    select j.id as job_id, j.data -> 'audios' as items
    from public.jobs j
    where jsonb_typeof(j.data -> 'audios') = 'array'
),
parts as (
    select a.job_id, p.ordinality - 1 as position, p.value as part
    from arr a
    cross join lateral jsonb_array_elements(a.items) with ordinality as p(value, ordinality)
    where jsonb_typeof(p.value) = 'object'
)
insert into public.job_audio_parts
    (job_id, position, id, filename, size_bytes, mime_type, duration_ms, start_offset_ms, storage_path)
select
    job_id,
    position,
    coalesce(nullif(public.om_text(part -> 'id'), ''), gen_random_uuid()::text),
    coalesce(public.om_text(part -> 'filename'), ''),
    public.om_bigint(part -> 'size'),
    public.om_text(part -> 'mimeType'),
    public.om_bigint(part -> 'durationMs'),
    coalesce(public.om_bigint(part -> 'startOffsetMs'), 0),
    public.om_text(part -> 'storagePath')
from parts
on conflict do nothing;

-- Edit history is stored newest-first in the blob; inserting in array order
-- keeps seq ascending along that order, so readers sort by seq descending.
insert into public.transcript_edits (job_id, editor, change, edited_at)
select j.id,
       public.om_text(e.value -> 'by'),
       case when jsonb_typeof(e.value -> 'change') = 'object' then e.value -> 'change' end,
       coalesce(public.om_timestamptz(e.value -> 'at'), now())
from public.jobs j
cross join lateral jsonb_array_elements(
    case when jsonb_typeof(j.data -> 'transcriptEdits') = 'array'
         then j.data -> 'transcriptEdits' else '[]'::jsonb end
) with ordinality as e(value, ord)
where jsonb_typeof(e.value) = 'object';

with arr as (
    select j.id as job_id, j.data -> 'notes' as items
    from public.jobs j
    where jsonb_typeof(j.data -> 'notes') = 'array'
),
notes as (
    select a.job_id, n.ordinality - 1 as position, n.value as note
    from arr a
    cross join lateral jsonb_array_elements(a.items) with ordinality as n(value, ordinality)
    where jsonb_typeof(n.value) = 'object'
)
insert into public.job_notes (job_id, position, id, para_id, body, author, noted_at)
select
    job_id,
    position,
    coalesce(nullif(public.om_text(note -> 'id'), ''), gen_random_uuid()::text),
    coalesce(least(greatest(coalesce(public.om_bigint(note -> 'paraId'), 0), -2147483648), 2147483647), 0)::integer,
    coalesce(public.om_text(note -> 'text'), ''),
    public.om_text(note -> 'by'),
    coalesce(public.om_timestamptz(note -> 'at'), now())
from notes
on conflict do nothing;

-- Full internal snapshot: exactly what the server serializes and reads back,
-- including the owner/share secrets that never appear on the public shape.
-- Timestamps render as ISO strings with milliseconds, matching what the
-- server wrote into the old blob.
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
        ), '[]'::jsonb)
    )
$$;

-- Public share shape: the snapshot minus secrets, plus the two derived flags.
-- Same output contract as the pre-normalization function of the same name.
create or replace function public.openminutes_public_job(j public.jobs)
returns jsonb
language sql
stable
as $$
    select public.openminutes_job_snapshot(j)
        - 'ownerId' - 'shareToken' - 'sharePasswordHash'
        || jsonb_build_object(
            'shareEnabled', (j.share_token is not null),
            'shareRequiresPassword', (j.share_password_hash is not null)
        )
$$;

-- Applies a share write (title/speakerNames/transcript/structured minutes)
-- once the token resolves within retention and the password checks out.
-- Whitelist unchanged from 0015; unknown keys in p_changes are ignored.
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
    select * into r
    from public.jobs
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

    update public.jobs j set
        title                    = case when patched ? 'title' then public.om_text(patched -> 'title') else j.title end,
        speaker_names            = case when jsonb_typeof(patched -> 'speakerNames') = 'object' then patched -> 'speakerNames' else j.speaker_names end,
        transcript               = case when jsonb_typeof(patched -> 'transcript') = 'object' then patched -> 'transcript' else j.transcript end,
        structured_minutes       = case when jsonb_typeof(patched -> 'structuredMinutes') = 'object' then patched -> 'structuredMinutes' else j.structured_minutes end,
        structured_minutes_stale = case when jsonb_typeof(patched -> 'structuredMinutesStale') = 'boolean'
                                        then (patched ->> 'structuredMinutesStale')::boolean
                                        else j.structured_minutes_stale end,
        updated_at               = now()
    where j.id = r.id
    returning * into r;

    return public.openminutes_public_job(r);
end;
$$;

-- Inserts or replaces a whole job owned by the server-side account, replacing
-- its child rows atomically. Part/note ids come from the client, so they stay
-- text; positions derive from array order.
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
end;
$$;

-- Owner-scoped reads within the retention window, returned as full snapshots.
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

-- Fails in-flight jobs orphaned by a server restart (contract from 0007).
create or replace function public.jobs_fail_stale(p_cutoff timestamptz)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    n integer;
begin
    update public.jobs
    set status = 'failed',
        error = jsonb_build_object(
            'code', 'interrupted',
            'message', 'The server restarted while this job was processing. You can retry it.',
            'retryable', true
        ),
        updated_at = now()
    where status in ('queued', 'transcribing')
      and updated_at < p_cutoff;
    get diagnostics n = row_count;
    return n;
end;
$$;

-- The blob column is fully migrated at this point.
alter table public.jobs drop column data;

-- Helper functions are an implementation detail: server-callable RPCs run as
-- the definer (postgres), so callers never need direct EXECUTE on them.
revoke execute on function public.om_text(jsonb) from public, anon, authenticated;
revoke execute on function public.om_bigint(jsonb) from public, anon, authenticated;
revoke execute on function public.om_timestamptz(jsonb) from public, anon, authenticated;
revoke execute on function public.save_job_snapshot(jsonb) from public, anon, authenticated;
revoke execute on function public.load_owned_jobs(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.load_owned_job(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.om_text(jsonb) to service_role;
grant execute on function public.om_bigint(jsonb) to service_role;
grant execute on function public.om_timestamptz(jsonb) to service_role;
grant execute on function public.save_job_snapshot(jsonb) to service_role;
grant execute on function public.load_owned_jobs(uuid, timestamptz) to service_role;
grant execute on function public.load_owned_job(uuid, uuid, timestamptz) to service_role;

-- Make PostgREST pick up the function and privilege changes immediately.
notify pgrst, 'reload schema';
