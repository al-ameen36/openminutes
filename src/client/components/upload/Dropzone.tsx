import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Check, FileAudio, UploadCloud } from 'lucide-react';

import {
  ALLOWED_AUDIO_EXTENSIONS,
  SUPPORTED_AUDIO_LABEL,
  SUPPORTED_AUDIO_UPPER,
} from '~/shared/types';
import { createTranscription, type UploadProgress, ApiError } from '~/client/lib/api';
import { formatBytes, formatEta, formatMs, formatSpeed, stripExt } from '~/client/lib/format';
import { Button } from '~/client/components/ui/Button';
import { cn } from '~/client/lib/format';

export function Dropzone({
  maxBytes,
  onJobCreated,
  tourTarget,
}: {
  /** Server-configured upload limit, provided by the home route loader. */
  maxBytes: number;
  onJobCreated: (jobId: string) => void;
  /** Optional `data-tour` hook so the onboarding overlay can highlight this. */
  tourTarget?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ loaded: number; total: number | null; speed: number }>(
    {
      loaded: 0,
      total: null,
      speed: 0,
    },
  );
  const speedRef = useRef<{ time: number; loaded: number } | null>(null);

  useEffect(() => {
    if (!uploading) speedRef.current = null;
  }, [uploading]);

  const onProgress = useCallback(({ loaded, total }: UploadProgress) => {
    const now = performance.now();
    const last = speedRef.current;
    speedRef.current = { time: now, loaded };
    setProgress((p) => {
      let speed = p.speed;
      if (last) {
        const dt = (now - last.time) / 1000;
        const delta = loaded - last.loaded;
        if (dt > 0 && delta >= 0) {
          const instant = delta / dt;
          // Exponential smoothing keeps the number stable from event to event.
          speed = p.speed > 0 ? p.speed * 0.7 + instant * 0.3 : instant;
        }
      }
      return { loaded, total, speed };
    });
  }, []);

  const pickFile = useCallback(
    (candidate: File | null | undefined) => {
      if (!candidate) return;
      setError(null);
      const ext = candidate.name.slice(candidate.name.lastIndexOf('.')).toLowerCase();
      if (!(ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) {
        setError(
          `"${stripExt(candidate.name)}" is not a supported audio format. Use ${SUPPORTED_AUDIO_LABEL}.`,
        );
        setFile(null);
        return;
      }
      if (candidate.size > maxBytes) {
        setError(
          `That file is ${formatBytes(candidate.size)} — the limit is ${formatBytes(maxBytes)}.`,
        );
        setFile(null);
        return;
      }
      setFile(candidate);
      setDurationMs(null);
      speedRef.current = null;
      setProgress({ loaded: 0, total: null, speed: 0 });
      void readDuration(candidate).then((ms) => setDurationMs(ms));
    },
    [maxBytes],
  );

  const start = useCallback(async () => {
    if (!file || uploading) return;
    setError(null);
    setUploading(true);
    setProgress({ loaded: 0, total: file.size, speed: 0 });
    try {
      const { jobId } = await createTranscription(file, onProgress);
      onJobCreated(jobId);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'The upload failed. Check your connection and try again.';
      setError(message);
      setUploading(false);
    }
  }, [file, uploading, onProgress, onJobCreated]);

  const isActive = uploading;

  const percent =
    progress.total != null && progress.total > 0
      ? Math.min(1, progress.loaded / progress.total)
      : null;
  const remaining =
    progress.total != null && progress.total > 0
      ? Math.max(0, progress.total - progress.loaded)
      : null;
  const eta = remaining != null && progress.speed > 0 ? remaining / progress.speed : null;

  return (
    <div className="w-full" data-tour={tourTarget}>
      <div
        className={cn(
          'relative rounded-3xl bg-paper-50 text-ink-950 shadow-raise transition-all duration-200',
          dragging && '-translate-y-0.5',
        )}
      >
        <div className="p-6 sm:p-10">
          <input
            ref={inputRef}
            type="file"
            accept={ALLOWED_AUDIO_EXTENSIONS.join(',') + ',audio/*'}
            className="sr-only"
            onChange={(e) => pickFile(e.target.files?.[0])}
          />

          {!file ? (
            <button
              type="button"
              role="button"
              aria-label="Add a meeting recording"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFile(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                'group flex w-full flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-paper-300 px-6 py-14 text-center transition-colors',
                'hover:border-honey-500/60 hover:bg-paper-100/60',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-honey-500',
                dragging && 'border-honey-500 bg-paper-100/70',
              )}
            >
              <span className="grid size-12 place-items-center rounded-2xl bg-paper-100 text-ink-600 transition-colors group-hover:bg-honey-400/15 group-hover:text-honey-600">
                <UploadCloud className="size-6" aria-hidden />
              </span>
              <span>
                <span className="block text-base font-medium text-ink-950">
                  Drag and drop a recording here
                </span>
                <span className="mt-1 block text-sm text-ink-500">
                  or{' '}
                  <span className="font-medium text-honey-700 underline decoration-honey-400/50 underline-offset-2">
                    browse from your computer
                  </span>
                </span>
              </span>
              <span className="text-xs tracking-wide text-ink-400">
                {SUPPORTED_AUDIO_UPPER} — up to {formatBytes(maxBytes)}
              </span>
            </button>
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex items-center gap-4 rounded-2xl border border-paper-200 bg-paper-100/70 p-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-paper-200 text-ink-600">
                  <FileAudio className="size-6" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink-950">{file.name}</p>
                  <p className="mt-0.5 text-sm text-ink-500">
                    {formatBytes(file.size)}
                    {durationMs ? ` · ${formatMs(durationMs)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    setError(null);
                    if (inputRef.current) inputRef.current.value = '';
                  }}
                  disabled={isActive}
                  className="rounded-full p-2 text-ink-400 transition-colors hover:bg-paper-200 hover:text-ink-800 disabled:opacity-40"
                  aria-label="Remove file"
                >
                  <span aria-hidden className="text-xl leading-none">
                    ×
                  </span>
                </button>
              </div>

              {uploading && (
                <div aria-live="polite">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="inline-flex items-center gap-2 text-ink-600">
                      <AudioLines className="size-4 animate-pulse text-honey-600" aria-hidden />
                      Uploading audio…
                    </span>
                    <span className="tabular-nums text-ink-500">
                      {percent != null ? `${Math.round(percent * 100)}%` : ''}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-paper-200">
                    {percent != null ? (
                      <div
                        className="h-full rounded-full bg-honey-500 transition-[width] duration-200"
                        style={{ width: `${Math.max(4, percent * 100)}%` }}
                      />
                    ) : (
                      <div className="progress-indeterminate h-full w-full" aria-hidden />
                    )}
                  </div>
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-ink-500">
                    <span>
                      {formatBytes(progress.loaded)}
                      {progress.total != null ? ` of ${formatBytes(progress.total)}` : ''}
                    </span>
                    {progress.speed > 0 && (
                      <span className="text-ink-400">· {formatSpeed(progress.speed)}</span>
                    )}
                    {remaining != null && remaining <= 0 ? (
                      <span className="text-ink-400">· finalizing…</span>
                    ) : (
                      eta != null && <span className="text-ink-400">· {formatEta(eta)}</span>
                    )}
                  </p>
                </div>
              )}

              {!uploading && (
                <div className="flex items-center gap-3">
                  <Button size="lg" onClick={start} className="flex-1" disabled={!file}>
                    Generate minutes
                  </Button>
                  <Button
                    size="lg"
                    variant="ghost"
                    onClick={() => inputRef.current?.click()}
                    aria-label="Choose a different file"
                  >
                    Choose different
                  </Button>
                </div>
              )}
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl bg-berry-500/10 px-4 py-3 text-sm text-berry-600"
            >
              <Check className="mt-0.5 size-4 shrink-0 rotate-45" aria-hidden />
              <span>{error}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (!window.Audio) return resolve(null);
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(audio.duration) ? audio.duration * 1000 : null);
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    audio.src = url;
  });
}
