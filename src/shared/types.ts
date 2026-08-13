export type TranscriptWord = {
  text: string;
  /** 0..1 as reported by the provider; null when unknown. */
  confidence: number | null;
  /** True when a user corrected this word; text is then authoritative. */
  corrected?: boolean;
  /** Punctuation printed directly after this word (",", ".", "…"). Kept
   * separate so corrections replace the word without eating its punctuation. */
  punctuation?: string | null;
};

export type TranscriptSegment = {
  startMs: number;
  endMs: number;
  speaker: string | null;
  text: string;
  words: TranscriptWord[];
};

export type Transcript = {
  id: string;
  language: string | null;
  durationMs: number | null;
  segments: TranscriptSegment[];
  source: string;
  createdAt: string;
};

/** One user correction to a transcript: who changed it and when. */
export type TranscriptEdit = {
  /** When the edit happened (ISO timestamp). */
  at: string;
  /** The editor's account email, or null when unknown (guest/legacy mode). */
  by: string | null;
};

export type JobStatus = 'queued' | 'transcribing' | 'completed' | 'failed';

export type JobError = {
  code: string;
  message: string;
  retryable: boolean;
};

export type AudioMeta = {
  filename: string;
  size: number;
  mimeType: string | null;
  durationMs: number | null;
};

export type Job = {
  id: string;
  /** Supabase user id that owns this workspace; null in legacy/guest mode
   * (no Supabase configured). Used to scope read/write access per account. */
  ownerId: string | null;
  title: string | null;
  status: JobStatus;
  audio: AudioMeta;
  /** Overrides the auto-detected speaker name for a label, e.g. { S1: "Ada" }. */
  speakerNames: Record<string, string>;
  transcript: Transcript | null;
  /** Every user correction to the transcript, newest first. */
  transcriptEdits: TranscriptEdit[];
  /** LLM-generated structured minutes, persisted once per job. */
  structuredMinutes: MeetingMinutes | null;
  /** True when the transcript changed after structuredMinutes were generated. */
  structuredMinutesStale: boolean;
  /** Unguessable token granting link access to this workspace. Null when sharing is off. */
  shareToken: string | null;
  /** scrypt hash ("salt:hash") of the share password; null = no password required. */
  sharePasswordHash: string | null;
  /** True when link sharing is enabled (public views only). */
  shareEnabled?: boolean;
  /** True when the share link is gated behind a password (public views only). */
  shareRequiresPassword?: boolean;
  error: JobError | null;
  createdAt: string;
  updatedAt: string;
};

/** Lightweight view of a job for listings (no transcript/audio payload). */
export type JobSummary = {
  id: string;
  title: string | null;
  status: JobStatus;
  filename: string;
  size: number;
  durationMs: number | null;
  language: string | null;
  createdAt: string;
  updatedAt: string;
};

export const ALLOWED_AUDIO_EXTENSIONS = [
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.mp4',
  '.amr',
] as const;

export type AllowedExtension = (typeof ALLOWED_AUDIO_EXTENSIONS)[number];

/** "wav, mp3, m4a, …" derived from ALLOWED_AUDIO_EXTENSIONS. */
export const SUPPORTED_AUDIO_LABEL = ALLOWED_AUDIO_EXTENSIONS.map((e) => e.slice(1)).join(', ');

/** "WAV · MP3 · M4A · …" for marketing copy. */
export const SUPPORTED_AUDIO_UPPER = ALLOWED_AUDIO_EXTENSIONS.map((e) =>
  e.slice(1).toUpperCase(),
).join(' · ');

export type SpeakerInfo = {
  label: string;
  name: string | null;
};

export type Point = {
  id: string;
  text: string;
  speaker: string | null;
  /** Paragraph id in the transcript this point was drawn from, if any. */
  refId: number | null;
};

export type ActionItem = {
  id: string;
  task: string;
  owner: string | null;
  speaker: string | null;
  refId: number | null;
};

export type MeetingMinutes = {
  title: string;
  date: { text: string; certainty: 'exact' | 'approximate' } | null;
  durationMs: number | null;
  language: string | null;
  participants: SpeakerInfo[];
  discussionPoints: Point[];
  decisions: Point[];
  actionItems: ActionItem[];
  conclusions: Point[];
};
