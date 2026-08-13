import { SpeechmaticsService } from './speechmatics';
import type { TranscriptionService } from './types';

/**
 * The one place the app picks its transcription provider.
 * Swapping Speechmatics for another backend means changing this export.
 */
export const transcriptionService: TranscriptionService = new SpeechmaticsService();
