import type { MinutesService } from './types'
import { buildMinutes } from './extractor'

/** Rule-based, deterministic minutes generator. Honest: only reports what
 *  it can actually find in the transcript text. */
class HeuristicMinutesService implements MinutesService {
  readonly id = 'heuristic-extractor-v1'

  async generate(
    transcript: Parameters<MinutesService['generate']>[0],
    options: { title: string },
  ) {
    return buildMinutes(transcript, options.title)
  }
}

/**
 * The swap point for minutes generation. Replace with an LLM-backed
 * implementation (server-side) later without touching the UI.
 */
export const minutesService: MinutesService = new HeuristicMinutesService()
