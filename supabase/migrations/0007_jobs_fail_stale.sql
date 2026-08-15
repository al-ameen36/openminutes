-- Fails in-flight jobs orphaned by a server restart.
--
-- In Supabase mode every job row keeps its status inside `data`. When the
-- server process dies or is restarted (crash, deploy), any row still
-- `queued`/`transcribing` has no live process behind it — the in-memory job
-- state and the staged audio are gone. Those rows would otherwise sit
-- mid-flight forever while the client's poll never ends, so the server fails
-- them on boot (with a short grace so a zero-downtime deploy that briefly
-- overlaps the old instance doesn't kill its in-flight work). The owner can
-- then retry.
--
-- Run once against the project (after 0006):
--   supabase db push   (or paste into Dashboard -> SQL editor)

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
    set data = jsonb_set(
            jsonb_set(data, '{status}', to_jsonb('failed'::text)),
            '{error}',
            jsonb_build_object(
                'code', 'interrupted',
                'message', 'The server restarted while this job was processing. You can retry it.',
                'retryable', true
            )
        ),
        updated_at = now()
    where data ->> 'status' in ('queued', 'transcribing')
      and updated_at < p_cutoff;
    get diagnostics n = row_count;
    return n;
end;
$$;

grant execute on function public.jobs_fail_stale(timestamptz) to anon, authenticated;

-- Make PostgREST pick up the function above immediately.
notify pgrst, 'reload schema';
