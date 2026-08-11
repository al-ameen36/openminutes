import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Central, typed access to runtime configuration. Every knob reads from the
 * environment with a documented default — see `.env.example`. Values are read
 * once at module load so the server fails fast on invalid input.
 */

function str(name: string, fallback: string): string {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

function int(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(
      `Invalid value for ${name}: expected a positive number, got "${raw}".`,
    )
  }
  return Math.round(parsed)
}

export const config = {
  speechmatics: {
    apiKey: str('SPEECHMATICS_API_KEY', ''),
    /** Explicit base URL; when empty, `region` selects a known endpoint. */
    baseUrl: str('SPEECHMATICS_BASE_URL', ''),
    region: str('SPEECHMATICS_REGION', 'eu1'),
    model: str('SPEECHMATICS_MODEL', 'enhanced'),
    language: str('SPEECHMATICS_LANGUAGE', 'en'),
  },
  uploads: {
    /** Upper bound for a single upload, in bytes. */
    maxBytes: int('MAX_UPLOAD_BYTES', 900 * 1024 * 1024),
  },
  storage: {
    /** Where in-progress audio files are staged before transcription. */
    dir: str('OPENMINUTES_DATA_DIR', join(tmpdir(), 'openminutes')),
  },
  enhancement: {
    /** Clean the audio with DeepFilterNet before transcription. Off by default. */
    enabled: str('AUDIO_ENHANCE', 'false') === 'true',
    /** Path to the `deep-filter` binary (from DeepFilterNet releases). */
    bin: str('DEEPFILTER_BIN', 'deep-filter'),
    /** Path to a DeepFilterNet3 model tar.gz (see README). */
    model: str('DEEPFILTER_MODEL', ''),
    /** Path to ffmpeg, used to decode uploads into 48 kHz WAV. */
    ffmpeg: str('FFMPEG_BIN', 'ffmpeg'),
  },
}
