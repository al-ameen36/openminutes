-- Restrict the audio-uploads bucket to audio-ish content types.
--
-- Supabase validates allowed_mime_types against the upload request's
-- Content-Type header. That header is client-controlled (spoofable), so this
-- is only a coarse first gate: genuine recordings arrive as audio/* (browser
-- cleaning emits audio/ogg, raw picks are whatever the OS assigned), some
-- phones record meetings as video/mp4, and clients that cannot guess a type
-- send application/octet-stream. Everything else — images, documents, HTML,
-- archives — is rejected before it is stored. The real content check happens
-- server-side in validateAudioContent(), which reads the file's magic bytes.
--
-- Safe to re-run (updates in place).

update storage.buckets
set allowed_mime_types = array[
    'audio/*',
    'video/mp4',
    'application/octet-stream'
]
where id = 'audio-uploads';
