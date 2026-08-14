/**
 * In-browser audio cleaning via ffmpeg.wasm. The ffmpeg core (~31 MB, single
 * thread) is fetched lazily from a pinned CDN and kept warm for the upload
 * session, so the server never needs an ffmpeg binary: recordings are denoised
 * and downmixed to the canonical 16 kHz mono s16 WAV right here, then uploaded.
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
 * Downmix to the canonical 16 kHz mono first so the (CPU-bound) denoise
 * filters run on a fraction of the samples: denoising a 48 kHz stereo source
 * is ~6x slower with no audible benefit for speech.
 *
 * Then denoise (afftdn at a fixed noise floor), a light non-local-means pass
 * with a halved research window (r is a duration in seconds), then a gentle
 * compressor.
 */
const DENOISE_FILTERS =
  'aresample=16000,aformat=channel_layouts=mono,afftdn=nf=-25,anlmdn=s=0.001:r=0.003,acompressor=threshold=-18dB:ratio=3:attack=15:release=250:makeup=3';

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

type DownloadProgress = { loaded: number; total: number | null };

/** A rejection from the ffmpeg worker is a string, not an Error — always show the detail. */
function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error
    ? err.message
    : err !== undefined && err !== null
      ? String(err)
      : fallback;
}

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
  if (!res.ok) throw new Error(`The download failed (HTTP ${res.status}).`);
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
      const jsBlob = await downloadWithProgress(
        `${FFMPEG_CORE_BASE}/ffmpeg-core.js`,
        'text/javascript',
        onDownload ?? (() => {}),
      );
      const wasmBlob = await downloadWithProgress(
        `${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`,
        'application/wasm',
        onDownload ?? (() => {}),
        KNOWN_CORE_WASM_BYTES,
      );
      const ffmpeg = new FFmpeg();
      await ffmpeg.load({
        coreURL: URL.createObjectURL(jsBlob),
        wasmURL: URL.createObjectURL(wasmBlob),
      });
      return ffmpeg;
    })().catch((err) => {
      // Forget the failed attempt so the next call can retry the load.
      ffmpegPromise = null;
      throw new CleanAudioError(
        `Audio cleaning couldn't start: ${messageOf(err, 'ffmpeg failed to load.')}`,
      );
    });
  }
  return ffmpegPromise;
}

/** Frees the wasm core (and its worker) after an upload session. */
export function disposeFfmpeg(): void {
  void ffmpegPromise?.then((ffmpeg) => ffmpeg.terminate()).catch(() => {});
  ffmpegPromise = null;
}

/**
 * Denoises and downmixes one recording to a 16 kHz mono s16 WAV, returning a
 * new File ready to be uploaded. Throws CleanAudioError when the wasm core
 * can't load or the conversion fails.
 */
export async function cleanAudioFile(
  file: File,
  onProgress?: (progress: CleanAudioProgress) => void,
): Promise<File> {
  const ffmpeg = await loadFfmpeg((p) =>
    onProgress?.({
      phase: 'downloading',
      ratio: p.total != null && p.total > 0 ? Math.min(1, p.loaded / p.total) : null,
      loadedBytes: p.loaded,
      totalBytes: p.total,
    }),
  );
  const base = file.name.slice(0, file.name.lastIndexOf('.')) || 'audio';
  const inName = `in${file.name.slice(file.name.lastIndexOf('.')) || '.wav'}`;
  const outName = `${base}.wav`;

  await ffmpeg.writeFile(inName, await (await import('@ffmpeg/util')).fetchFile(file));
  const handler = ({ progress }: { progress: number }) => {
    onProgress?.({
      phase: 'cleaning',
      ratio: Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null,
    });
  };
  ffmpeg.on('progress', handler);
  try {
    await ffmpeg.exec([
      '-i',
      inName,
      '-af',
      DENOISE_FILTERS,
      '-ar',
      '16000',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      outName,
    ]);
    const data = await ffmpeg.readFile(outName);
    return new File([data as BlobPart], outName, { type: 'audio/wav' });
  } catch (err) {
    throw new CleanAudioError(
      `Audio cleaning failed: ${messageOf(err, 'the recording could not be processed.')}`,
    );
  } finally {
    ffmpeg.off('progress', handler);
    await ffmpeg.deleteFile(inName).catch(() => {});
    await ffmpeg.deleteFile(outName).catch(() => {});
  }
}
