import type { TranscriptSegment } from '~/shared/types';

export type TranscriptionInput = {
  /** Absolute path to the audio file on disk. */
  filePath: string;
  filename: string;
  mimeType: string | null;
};

export type TranscriptionOutput = {
  durationMs: number | null;
  language: string | null;
  segments: TranscriptSegment[];
  source: string;
};

/**
 * Boundary between the application and a speech-to-text provider.
 * Implementations can be swapped freely (Speechmatics, Whisper.cpp,
 * a self-hosted model, …) without touching the rest of the app.
 */
export interface TranscriptionService {
  readonly id: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptionOutput>;
}
