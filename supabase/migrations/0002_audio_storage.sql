-- OpenMinutes audio upload bucket for Supabase mode.
--
-- Vercel Functions cap request bodies at 4.5 MB, so the browser uploads the
-- audio straight to Supabase Storage and the server downloads it from there.
-- The bucket is private and every object lives under the owning account:
--   <user id>/<uuid>.<ext>
-- which lets the RLS policies below scope access to the owner alone. The
-- server (acting as the signing-in account) deletes the object after it has
-- been pulled into the worker's local staging dir.
--
-- Run once against the project (or with `supabase db push`). Safe to re-run.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audio-uploads', 'audio-uploads', false, 1073741824, null)
on conflict (id) do nothing;

drop policy if exists "audio uploads: insert own" on storage.objects;
create policy "audio uploads: insert own"
    on storage.objects
    for insert
    to authenticated
    with check (
        bucket_id = 'audio-uploads'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "audio uploads: read own" on storage.objects;
create policy "audio uploads: read own"
    on storage.objects
    for select
    to authenticated
    using (
        bucket_id = 'audio-uploads'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "audio uploads: delete own" on storage.objects;
create policy "audio uploads: delete own"
    on storage.objects
    for delete
    to authenticated
    using (
        bucket_id = 'audio-uploads'
        and (storage.foldername(name))[1] = auth.uid()::text
    );
