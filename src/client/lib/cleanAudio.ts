/**
 * In-browser audio cleaning via ffmpeg.wasm. The ffmpeg core (~31 MB, single
 * thread) is fetched lazily from a pinned CDN, stashed in the Cache API, and
 * kept warm for the whole page session, so the server never needs an ffmpeg
 * binary: recordings are denoised and downmixed to the canonical 16 kHz mono
 * s16 WAV right here, then uploaded. A cached core means repeat uploads skip
 * straight to cleaning instead of re-showing the download phase.
 *
 * The `dist/esm` core build is required: the worker that `@ffmpeg/ffmpeg`
 * spawns is an ES module, so it can only load a core with a real
 * `export default` (the UMD build exposes nothing under `import()`).
 */

/** Latest published @ffmpeg/core; the dist files are self-contained wasm. */
const FFMPEG_CORE_VERSION = '0.12.10';
const FFMPEG_CORE_BASE = `https://unpkg.com/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/esm`;

/**
 * Byte size of the pinned core's wasm. The CDN streams it without a
 * Content-Length on cross-origin fetches, so this is the fallback that lets us
 * show a real download percentage. The version is pinned, so the file is fixed.
 */
const KNOWN_CORE_WASM_BYTES = 32_232_419;

/**
 * Builds the ffmpeg `-af` chain for a given cleaning strength (0..1).
 *
 * The chain always downmixes to the canonical 16 kHz mono and applies the
 * gentle compressor, so the output is always a consistent, compressed file.
 * The denoise stages are scaled by strength: 0 leaves the noise untouched
 * (still downmixed + compressed), 0.5 reproduces the original default, 1
 * applies the strongest broadband (afftdn) and non-local-means (anlmdn)
 * reduction. afftdn at a lower noise floor reduces more; anlmdn's s is its
 * denoise strength.
 */
function denoiseFilters(strength: number): string {
  const s = Math.max(0, Math.min(1, strength));
  const base = 'aresample=16000,aformat=channel_layouts=mono';
  const compress = 'acompressor=threshold=-18dB:ratio=3:attack=15:release=250:makeup=3';
  if (s <= 0) return `${base},${compress}`;
  const noiseFloor = s <= 0.5 ? -45 + (s / 0.5) * 20 : -25 + ((s - 0.5) / 0.5) * 5;
  const nlmsStrength = s <= 0.5 ? 0.0002 + (s / 0.5) * 0.0008 : 0.001 + ((s - 0.5) / 0.5) * 0.004;
  return `${base},afftdn=nf=${noiseFloor.toFixed(1)},anlmdn=s=${nlmsStrength.toFixed(4)}:r=0.003,${compress}`;
}

export class CleanAudioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CleanAudioError';
  }
}

export type CleanAudioProgress =
  | {
      phase: 'downloading';
      /** 0..1 while the core's size is known; null while it is not. */
      ratio: number | null;
      loadedBytes: number;
      totalBytes: number | null;
    }
  | {
      phase: 'cleaning';
      /** 0..1 while ffmpeg can report progress, null while it cannot. */
      ratio: number | null;
    };

export type CleanAudioFormat = 'ogg' | 'mp3' | 'm4a' | 'wav';

/** The output formats the cleaning studio can produce, in offer order. */
export const CLEAN_AUDIO_FORMATS: {
  value: CleanAudioFormat;
  label: string;
  description: string;
  ext: string;
  mime: string;
  codec: string;
  /** Lossy codecs honour the compression bitrate; WAV is uncompressed. */
  lossy: boolean;
}[] = [
  {
    value: 'ogg',
    label: 'Opus',
    description: 'Smallest file — the default',
    ext: '.ogg',
    mime: 'audio/ogg',
    codec: 'libopus',
    lossy: true,
  },
  {
    value: 'mp3',
    label: 'MP3',
    description: 'Plays on almost anything',
    ext: '.mp3',
    mime: 'audio/mpeg',
    codec: 'libmp3lame',
    lossy: true,
  },
  {
    value: 'm4a',
    label: 'M4A',
    description: 'AAC — great on Apple devices',
    ext: '.m4a',
    mime: 'audio/mp4',
    codec: 'aac',
    lossy: true,
  },
  {
    value: 'wav',
    label: 'WAV',
    description: 'Lossless, but much larger',
    ext: '.wav',
    mime: 'audio/wav',
    codec: 'pcm_s16le',
    lossy: false,
  },
];

/** Inputs for building one cleaning/transcode invocation. */
export interface FfmpegArgsInput {
  inName: string;
  outName: string;
  format: (typeof CLEAN_AUDIO_FORMATS)[number];
  /** Cleaning strength 0..1 (clamped). */
  strength?: number;
  /** Lossy bitrate in kbps (clamped to 8..256, default 24); ignored for WAV. */
  bitrateKbps?: number;
}

/** The single ffmpeg invocation that cleans and re-encodes a recording.
 * Exported for unit tests: this string list IS the audio-quality contract. */
export function buildFfmpegArgs(input: FfmpegArgsInput): string[] {
  const args = [
    '-i',
    input.inName,
    '-af',
    denoiseFilters(input.strength ?? 0.5),
    '-ar',
    '16000',
    '-ac',
    '1',
    '-c:a',
    input.format.codec,
  ];
  if (input.format.lossy) {
    const kbps = Math.max(8, Math.min(256, Math.round(input.bitrateKbps ?? 24)));
    args.push('-b:a', `${kbps}k`);
  }
  args.push(input.outName);
  return args;
}

type DownloadProgress = { loaded: number; total: number | null };

let ffmpegPromise: Promise<import('@ffmpeg/ffmpeg').FFmpeg> | null = null;

/**
 * Fetches a URL into a Blob, reporting cumulative byte progress so the user
 * can watch the cleaning-tools download.
 */
async function downloadWithProgress(
  url: string,
  mime: string,
  onProgress: (p: DownloadProgress) => void,
  fallbackTotal?: number,
): Promise<Blob> {
  // force-cache: the core is pinned to an immutable version, so repeated
  // upload sessions skip the ~32 MB download entirely.
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) {
    throw new Error('Could not download the cleaning tools. Check your connection and try again.');
  }
  const headerTotal = res.headers.get('Content-Length');
  const totalBytes = headerTotal ? Number(headerTotal) : (fallbackTotal ?? null);
  const reader = res.body?.getReader();
  if (!reader) {
    const blob = await res.blob();
    onProgress({ loaded: blob.size, total: blob.size });
    return blob;
  }
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress({ loaded, total: totalBytes });
  }
  // slice() copies each chunk into a fresh ArrayBuffer, which Blob accepts.
  return new Blob(
    chunks.map((chunk) => chunk.slice()),
    { type: mime },
  );
}

/** Loads the wasm core once and reuses it for the whole upload session. */
function loadFfmpeg(
  onDownload?: (p: DownloadProgress) => void,
): Promise<import('@ffmpeg/ffmpeg').FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg');
      const [jsBlob, wasmBlob] = await Promise.all([
        getCoreBlob(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, 'text/javascript', onDownload),
        getCoreBlob(
          `${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`,
          'application/wasm',
          onDownload,
          KNOWN_CORE_WASM_BYTES,
        ),
      ]);
      const ffmpeg = new FFmpeg();
      await ffmpeg.load({
        coreURL: URL.createObjectURL(jsBlob),
        wasmURL: URL.createObjectURL(wasmBlob),
      });
      return ffmpeg;
    })().catch(() => {
      // Forget the failed attempt so the next call can retry the load.
      ffmpegPromise = null;
      throw new CleanAudioError(
        'Audio cleaning could not start. Check your connection and try again.',
      );
    });
  }
  return ffmpegPromise;
}

/** Cache name is versioned so a core upgrade re-downloads instead of reusing. */
const CORE_CACHE_NAME = `openminutes-core-v${FFMPEG_CORE_VERSION}`;

/**
 * Returns the core file, pulling it from the Cache API when already stored so
 * repeat page loads skip the download phase entirely. Falls back to a normal
 * download (with progress) when the cache is unavailable or misses.
 */
async function getCoreBlob(
  url: string,
  mime: string,
  onDownload?: (p: DownloadProgress) => void,
  fallbackTotal?: number,
): Promise<Blob> {
  const report = onDownload ?? (() => {});
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CORE_CACHE_NAME);
      const hit = await cache.match(url);
      if (hit) return await hit.blob();
    } catch {
      // cache is best-effort; fall through to a plain download
    }
  }
  const blob = await downloadWithProgress(url, mime, report, fallbackTotal);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CORE_CACHE_NAME);
      await cache.put(url, new Response(blob, { headers: { 'Content-Type': mime } }));
    } catch {
      // caching is best-effort
    }
  }
  return blob;
}

/**
 * Opt-in: frees the wasm core (and its worker). Not called automatically —
 * the core stays warm across uploads and cached across page loads, so the
 * download phase only appears once per browser.
 */
export function disposeFfmpeg(): void {
  void ffmpegPromise?.then((ffmpeg) => ffmpeg.terminate()).catch(() => {});
  ffmpegPromise = null;
}

/**
 * Denoises and downmixes one recording to a 16 kHz mono s16 stream, then
 * re-encodes it to the requested output format, returning a new File ready to
 * be uploaded or downloaded. Throws CleanAudioError when the wasm core can't
 * load or the conversion fails, or when the caller aborts `signal`. Aborting
 * frees the worker; the cached core is reloaded on the next call.
 */
export async function cleanAudioFile(
  file: File,
  onProgress?: (progress: CleanAudioProgress) => void,
  signal?: AbortSignal,
  options: { strength?: number; bitrateKbps?: number; format?: CleanAudioFormat } = {},
): Promise<File> {
  const ffmpeg = await loadFfmpeg((p) =>
    onProgress?.({
      phase: 'downloading',
      ratio: p.total != null && p.total > 0 ? Math.min(1, p.loaded / p.total) : null,
      loadedBytes: p.loaded,
      totalBytes: p.total,
    }),
  );
  signal?.throwIfAborted();
  const base = file.name.slice(0, file.name.lastIndexOf('.')) || 'audio';
  const inName = `in${file.name.slice(file.name.lastIndexOf('.')) || '.wav'}`;
  const format =
    CLEAN_AUDIO_FORMATS.find((f) => f.value === options.format) ?? CLEAN_AUDIO_FORMATS[0];
  const outName = `${base}${format.ext}`;

  await ffmpeg.writeFile(inName, await (await import('@ffmpeg/util')).fetchFile(file));
  signal?.throwIfAborted();
  const handler = ({ progress }: { progress: number }) => {
    onProgress?.({
      phase: 'cleaning',
      ratio: Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null,
    });
  };
  ffmpeg.on('progress', handler);
  // ffmpeg.exec cannot be interrupted, so terminate the worker the moment the
  // caller aborts — Cancel then takes effect immediately instead of after the
  // current exec returns. The cached core is reloaded on the next call.
  const onAbort = () => {
    try {
      ffmpeg.terminate();
    } catch {
      // the worker is already gone
    }
    ffmpegPromise = null;
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // Re-encode the cleaned audio instead of keeping raw WAV so uploads stay
    // tiny — a 40-minute meeting at 24 kbps drops from ~77 MB to ~7 MB. The
    // caller picks the format and bitrate; WAV ignores the bitrate (lossless).
    await ffmpeg.exec(
      buildFfmpegArgs({
        inName,
        outName,
        format,
        strength: options.strength,
        bitrateKbps: options.bitrateKbps,
      }),
    );
    signal?.throwIfAborted();
    const data = await ffmpeg.readFile(outName);
    return new File([data as BlobPart], outName, { type: format.mime });
  } catch {
    throw new CleanAudioError(
      signal?.aborted
        ? 'Audio cleaning cancelled.'
        : 'Audio cleaning failed. Try a different recording or adjust the settings.',
    );
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      ffmpeg.off('progress', handler);
    } catch {
      // the worker may already be terminated on abort
    }
    await ffmpeg.deleteFile(inName).catch(() => {});
    await ffmpeg.deleteFile(outName).catch(() => {});
  }
}
