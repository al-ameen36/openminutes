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

/** One user correction to a transcript: what was replaced, and when. */
export type TranscriptChange = {
  /** The words the correction replaced, by their segment/word coordinates. */
  covered: { segment: number; word: number }[];
  /** The exact original words that were replaced (kept so the change is
   * reversible and the provider's output can be reconstructed). */
  before: TranscriptWord[];
  /** The replacement text the user typed. */
  after: string;
};

/** One user correction to a transcript: who changed it, when, and (when the
 * client captured it) the exact word change. */
export type TranscriptEdit = {
  /** When the edit happened (ISO timestamp). */
  at: string;
  /** The editor's account email, or null when unknown (guest/legacy mode). */
  by: string | null;
  /** The exact words replaced and the replacement text. Missing on edits
   * recorded before change capture existed. */
  change?: TranscriptChange;
};

/** One user-added note/annotation pinned after a transcript paragraph. */
export type TranscriptNote = {
  id: string;
  /** Paragraph id in the rendered transcript this note follows. */
  paraId: number;
  text: string;
  /** The note author's account email, or null when unknown (guest/legacy mode). */
  by: string | null;
  /** When the note was added (ISO timestamp). */
  at: string;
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

/** One audio file inside a meeting, positioned on the shared timeline. */
export type MeetingPart = {
  id: string;
  filename: string;
  size: number;
  mimeType: string | null;
  durationMs: number | null;
  /** Where this part starts on the meeting timeline, in ms. The first part
   * starts at 0; later parts can start after the previous one ends so gaps
   * (pauses, lunch, a deleted section) appear in the transcript timeline. */
  startOffsetMs: number;
};

/** End of the meeting timeline (the last part's end), or null when unknown. */
export function meetingDurationMs(
  parts: Pick<MeetingPart, 'startOffsetMs' | 'durationMs'>[],
): number | null {
  let total: number | null = null;
  for (const part of parts) {
    if (part.durationMs == null) continue;
    const end = part.startOffsetMs + part.durationMs;
    total = total == null ? end : Math.max(total, end);
  }
  return total;
}

export type Job = {
  id: string;
  /** Supabase user id that owns this workspace; null in legacy/guest mode
   * (no Supabase configured). Used to scope read/write access per account. */
  ownerId: string | null;
  title: string | null;
  status: JobStatus;
  /** The audio parts that make up this meeting, in timeline order. */
  audios: MeetingPart[];
  /** Overrides the auto-detected speaker name for a label, e.g. { S1: "Ada" }. */
  speakerNames: Record<string, string>;
  transcript: Transcript | null;
  /** The pristine transcript as produced (or as it stood before the first
   * correction), kept for later use; null until a transcript exists. */
  originalTranscript: Transcript | null;
  /** Every user correction to the transcript, newest first. */
  transcriptEdits: TranscriptEdit[];
  /** User-added notes pinned after transcript paragraphs. */
  notes: TranscriptNote[];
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
  /** Account emails allowed to edit this workspace through its share link
   * (transcript only). Present on owner reads; stripped from share reads. */
  editors?: string[];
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
  /** Number of audio parts in the meeting (1 for a single recording). */
  parts: number;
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

/** An empty minutes shape, used before structured minutes exist. */
export function emptyMinutes(title: string): MeetingMinutes {
  return {
    title,
    date: null,
    durationMs: null,
    language: null,
    participants: [],
    discussionPoints: [],
    decisions: [],
    actionItems: [],
    conclusions: [],
  };
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Recording / AI Coaching Types
 * ────────────────────────────────────────────────────────────────────────────── */

export type CoachingAdvice = {
  approach: string;
  suggestedQuestions: string[];
  talkingPoints: string[];
  risks: string[];
};

export type LiveInsight = {
  id: string;
  type: 'action_item' | 'decision' | 'question' | 'commitment' | 'blocker' | 'follow_up';
  text: string;
  speaker: string | null;
  timestampMs: number;
  confidence: number;
};
