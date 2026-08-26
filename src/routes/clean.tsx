import { useCallback, useEffect, useRef, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  AudioLines,
  Download,
  FileAudio,
  Loader2,
  Play,
  Sparkles,
  UploadCloud,
} from 'lucide-react';

import { ALLOWED_AUDIO_EXTENSIONS, SUPPORTED_AUDIO_UPPER } from '~/shared/types';
import {
  CLEAN_AUDIO_FORMATS,
  cleanAudioFile,
  CleanAudioError,
  type CleanAudioFormat,
  type CleanAudioProgress,
} from '~/client/lib/cleanAudio';
import { ApiError, createMeetingFromParts } from '~/client/lib/api';
import { getAppConfig } from '~/server/appConfig';
import { useAuth, isReady } from '~/client/auth/session';
import { Button } from '~/client/components/ui/Button';
import { AppHeader } from '~/client/components/ui/AppHeader';
import { ToolsMenu } from '~/client/components/ui/ToolsMenu';
import { CoachMarks } from '~/client/tour/CoachMarks';
import { TourReplayButton } from '~/client/tour/TourReplayButton';
import { activeSteps, cleanTour } from '~/client/tour/steps';
import { isTourDone, resetTour } from '~/client/tour/storage';
import { cn, fileExtension, formatBytes, stripExt } from '~/client/lib/format';

export const Route = createFileRoute('/clean')({
  loader: () => getAppConfig(),
  component: CleanPage,
});

/** Above this size a recording is processed fully in memory; warn the user. */
const BIG_FILE_BYTES = 300 * 1024 * 1024;

function CleanPage() {
  const { maxUploadBytes } = Route.useLoaderData();
  const navigate = useNavigate();
  const auth = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleaned, setCleaned] = useState<File | null>(null);
  const [progress, setProgress] = useState<CleanAudioProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Object URL for the cleaned file, revoked whenever a new result replaces it.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // 0 = downmix + compress only, 50 = original default, 100 = strongest denoise.
  const [strength, setStrength] = useState(50);
  // 0 = most compressed, 100 = least; default sits at the original 24 kbps.
  const [compression, setCompression] = useState(33);
  const [format, setFormat] = useState<CleanAudioFormat>('ogg');
  const [tourOpen, setTourOpen] = useState(false);

  const accountKey = auth.status === 'signed-in' ? auth.user.id : 'guest';

  // Keep an object URL for the latest cleaned result alive so the player can
  // point at it; revoke the previous URL whenever a new result replaces it.
  useEffect(() => {
    if (!cleaned) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(cleaned);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [cleaned]);

  useEffect(() => {
    if (!isReady(auth)) return;
    if (isTourDone('clean', accountKey)) return;
    // Let the fade-up entrance animations settle before pointing at elements.
    const timer = window.setTimeout(() => setTourOpen(true), 650);
    return () => window.clearTimeout(timer);
  }, [auth, accountKey]);

  // The dropzone step teaches choosing a file; once one is picked the sliders
  // appear, so the config steps run as a separate one-shot stage on selection.
  useEffect(() => {
    if (!isReady(auth)) return;
    if (!file) return;
    if (isTourDone('clean-config', accountKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 350);
    return () => window.clearTimeout(timer);
  }, [auth, accountKey, file]);

  // Once cleaning finishes the result card and download button appear, so
  // those steps run as their own one-shot stage.
  useEffect(() => {
    if (!isReady(auth)) return;
    if (!cleaned) return;
    if (isTourDone('clean-done', accountKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 350);
    return () => window.clearTimeout(timer);
  }, [auth, accountKey, cleaned]);

  const replayTour = () => {
    resetTour('clean', accountKey);
    resetTour('clean-config', accountKey);
    resetTour('clean-done', accountKey);
    setTourOpen(true);
  };

  const pick = useCallback(
    (candidates: FileList | File[] | null | undefined) => {
      if (!candidates || candidates.length === 0 || cleaning) return;
      setError(null);
      setCleaned(null);
      const candidate = Array.from(candidates)[0];
      const ext = fileExtension(candidate.name);
      if (!(ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) {
        setError(
          `"${stripExt(candidate.name)}" is not a supported audio format. Use ${SUPPORTED_AUDIO_UPPER}.`,
        );
        return;
      }
      if (candidate.size > maxUploadBytes) {
        setError(
          `"${candidate.name}" is ${formatBytes(candidate.size)} — the limit is ${formatBytes(maxUploadBytes)}.`,
        );
        return;
      }
      setFile(candidate);
      if (inputRef.current) inputRef.current.value = '';
    },
    [maxUploadBytes, cleaning],
  );

  const start = useCallback(async () => {
    if (!file || cleaning) return;
    setError(null);
    setCleaning(true);
    setProgress(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await cleanAudioFile(file, setProgress, controller.signal, {
        strength: strength / 100,
        bitrateKbps: compressionToKbps(compression),
        format,
      });
      setCleaned(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof CleanAudioError
          ? err.message
          : 'Cleaning failed. Check your connection and try again.',
      );
    } finally {
      setCleaning(false);
      setProgress(null);
    }
  }, [file, cleaning, strength, compression, format]);

  const download = useCallback(() => {
    if (!cleaned) return;
    const url = URL.createObjectURL(cleaned);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = cleaned.name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [cleaned]);

  const transcribe = useCallback(
    async (audioFile: File) => {
      if (uploading) return;
      setError(null);
      setUploadError(null);
      setUploading(true);
      try {
        const { jobId } = await createMeetingFromParts([{ file: audioFile }]);
        navigate({ to: '/workspace/$jobId', params: { jobId } });
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : 'Upload failed. Check your connection and try again.';
        setUploadError(message);
      } finally {
        setUploading(false);
      }
    },
    [uploading, navigate],
  );

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#090A0F] text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
      />

      <div className="relative mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-16 pt-8 sm:px-6">
        <AppHeader
          rightSlot={
            <>
              <TourReplayButton onClick={replayTour} />
              <ToolsMenu />
            </>
          }
        />

        <main className="flex flex-1 flex-col justify-center py-14">
          <p
            className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
            style={{ animationDelay: '60ms' }}
          >
            <span className="h-px w-6 bg-honey-400/60" aria-hidden />
            Audio cleaning studio
          </p>

          <h1
            className="fade-up max-w-xl font-display text-[2.4rem] font-medium leading-[1.08] tracking-tight sm:text-5xl"
            style={{ animationDelay: '120ms' }}
          >
            Reduce noise, then make it <span className="highlight-sweep">smaller.</span>
          </h1>

          <p
            className="fade-up mt-5 max-w-lg text-[15px] leading-relaxed text-desk-400 sm:text-base"
            style={{ animationDelay: '200ms' }}
          >
            Background noise is reduced right in your browser. Tune how much cleaning you want, pick
            an output format, then download the result and upload it from the home page.
          </p>

          <div className="fade-up mt-10" style={{ animationDelay: '280ms' }}>
            <div className="relative rounded-3xl bg-paper-50 text-ink-950 shadow-raise">
              <div className="p-6 sm:p-10">
                <input
                  ref={inputRef}
                  type="file"
                  accept={ALLOWED_AUDIO_EXTENSIONS.join(',') + ',audio/*'}
                  className="sr-only"
                  onChange={(e) => pick(e.target.files)}
                />

                {!file ? (
                  <button
                    type="button"
                    data-tour="clean-dropzone"
                    aria-label="Choose a recording to clean"
                    onClick={() => inputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      pick(e.dataTransfer.files);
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
                        Drop a recording here
                      </span>
                      <span className="mt-1 block text-sm text-ink-500">
                        or{' '}
                        <span className="font-medium text-honey-700 underline decoration-honey-400/50 underline-offset-2">
                          browse from your computer
                        </span>
                      </span>
                    </span>
                    <span className="text-xs tracking-wide text-ink-400">
                      {SUPPORTED_AUDIO_UPPER} — up to {formatBytes(maxUploadBytes)}
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-col gap-5">
                    <div className="flex items-center gap-4">
                      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-paper-200 text-ink-600">
                        <FileAudio className="size-6" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink-950">{file.name}</p>
                        <p className="mt-0.5 text-sm text-ink-500">{formatBytes(file.size)}</p>
                        {file.size > BIG_FILE_BYTES && (
                          <p className="mt-1 text-xs text-ink-400">
                            Large file — cleaning runs in your browser and may use a lot of memory.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setFile(null)}
                        disabled={cleaning}
                        aria-label="Choose a different recording"
                        className="rounded-full p-2 text-ink-400 transition-colors hover:bg-paper-200 hover:text-ink-800 disabled:opacity-40"
                      >
                        <svg
                          className="size-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          aria-hidden
                        >
                          <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>

                    <div className="grid gap-5 rounded-2xl border border-paper-200 bg-paper-100/70 p-5">
                      <div data-tour="clean-format">
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <label className="font-medium text-ink-800">Output format</label>
                          <span className="tabular-nums font-medium text-honey-700">
                            {formatLabel(format)}
                          </span>
                        </div>
                        <div
                          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                          role="group"
                          aria-label="Output format"
                        >
                          {CLEAN_AUDIO_FORMATS.map((f) => (
                            <button
                              key={f.value}
                              type="button"
                              onClick={() => {
                                setFormat(f.value);
                                setCleaned(null);
                              }}
                              disabled={cleaning}
                              aria-pressed={format === f.value}
                              title={f.description}
                              className={cn(
                                'rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-40',
                                format === f.value
                                  ? 'border-honey-500 bg-honey-400/15 text-ink-950'
                                  : 'border-paper-200 bg-white text-ink-700 hover:border-paper-300 hover:bg-paper-100',
                              )}
                            >
                              <span className="block text-sm font-medium">{f.label}</span>
                              <span className="mt-0.5 block text-[11px] leading-tight text-ink-400">
                                {f.ext}
                              </span>
                            </button>
                          ))}
                        </div>
                        <p className="mt-1.5 text-xs text-ink-400">
                          {CLEAN_AUDIO_FORMATS.find((f) => f.value === format)?.description}
                        </p>
                      </div>
                      <Slider
                        id="clean-strength"
                        dataTour="clean-strength"
                        label="Cleaning"
                        hint={strengthHint(strength)}
                        minLabel="Gentle"
                        maxLabel="Strong"
                        value={strength}
                        disabled={cleaning}
                        onChange={(v) => {
                          setStrength(v);
                          setCleaned(null);
                        }}
                      />
                      <Slider
                        id="clean-compression"
                        dataTour="clean-compression"
                        label="Compression"
                        hint={formatIsLossy(format) ? compressionHint(compression) : 'n/a'}
                        minLabel="Smallest file"
                        maxLabel="Best quality"
                        value={compression}
                        disabled={cleaning || !formatIsLossy(format)}
                        onChange={(v) => {
                          setCompression(v);
                          setCleaned(null);
                        }}
                      />
                    </div>

                    {cleaning && (
                      <div aria-live="polite">
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <span className="inline-flex items-center gap-2 text-ink-600">
                            <Sparkles className="size-4 animate-pulse text-honey-600" aria-hidden />
                            {progress?.phase === 'downloading' && 'Downloading cleaning tools…'}
                            {progress?.phase === 'cleaning' && 'Processing your recording…'}
                          </span>
                          <span className="tabular-nums text-ink-500">
                            {progress?.phase === 'downloading'
                              ? progress.ratio != null && progress.ratio > 0
                                ? `${Math.round(progress.ratio * 100)}%`
                                : progress.totalBytes != null
                                  ? `${formatBytes(progress.loadedBytes)} / ${formatBytes(progress.totalBytes)}`
                                  : formatBytes(progress.loadedBytes)
                              : progress?.phase === 'cleaning'
                                ? progress.ratio != null
                                  ? `${Math.round(progress.ratio * 100)}%`
                                  : ''
                                : ''}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-paper-200">
                          {progress?.ratio != null ? (
                            <div
                              className="h-full rounded-full bg-honey-500 transition-[width] duration-200"
                              style={{
                                width: `${Math.max(0, Math.min(100, progress.ratio * 100))}%`,
                              }}
                            />
                          ) : (
                            <div className="progress-indeterminate h-full w-full" aria-hidden />
                          )}
                        </div>
                        <div className="mt-3 flex justify-end">
                          <Button
                            size="compact"
                            variant="tertiary"
                            onClick={() => abortRef.current?.abort()}
                            aria-label="Cancel cleaning"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}

                    {!cleaning && cleaned && (
                      <div className="flex items-center gap-4 rounded-xl bg-leaf-500/10 px-4 py-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-leaf-500/20 text-leaf-700">
                          <Download className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink-950">
                            Cleaned: {cleaned.name}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-500">
                            {formatBytes(file.size)} → {formatBytes(cleaned.size)}
                          </p>
                        </div>
                      </div>
                    )}

                    {!cleaning && cleaned && previewUrl && (
                      <div
                        data-tour="clean-preview"
                        className="rounded-2xl border border-paper-200 bg-paper-100/70 p-3"
                      >
                        <div className="mb-2 flex items-center gap-2 text-xs text-ink-600">
                          <Play className="size-3.5 text-honey-600" aria-hidden />
                          <span>Hear the result before downloading</span>
                        </div>
                        <audio
                          key={previewUrl}
                          controls
                          src={previewUrl}
                          className="h-11 w-full"
                          aria-label="Preview of the cleaned recording"
                        >
                          Your browser does not support audio preview.
                        </audio>
                      </div>
                    )}

                    {!cleaning && (
                      <div className="flex flex-wrap items-center gap-3">
                        {cleaned ? (
                          <>
                            <Button
                              size="large"
                              onClick={() => transcribe(cleaned)}
                              disabled={uploading}
                              data-tour="clean-transcribe"
                            >
                              {uploading ? (
                                <Loader2 className="size-4 animate-spin" aria-hidden />
                              ) : (
                                <AudioLines className="size-4" aria-hidden />
                              )}
                              {uploading ? 'Uploading…' : 'Transcribe cleaned audio'}
                            </Button>
                            <Button size="large" onClick={download} data-tour="clean-download">
                              <Download className="size-4" aria-hidden />
                              Download
                            </Button>
                            <Button
                              size="large"
                              variant="tertiary"
                              onClick={() => {
                                setFile(null);
                                setCleaned(null);
                              }}
                            >
                              Clean another
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="large"
                              onClick={start}
                              className="flex-1 py-2"
                              data-tour="clean-submit"
                            >
                              <Sparkles className="size-4" aria-hidden />
                              Clean audio
                            </Button>
                            <Button
                              size="large"
                              variant="tertiary"
                              onClick={() => transcribe(file)}
                              disabled={uploading}
                            >
                              {uploading ? (
                                <Loader2 className="size-4 animate-spin" aria-hidden />
                              ) : (
                                <AudioLines className="size-4" aria-hidden />
                              )}
                              {uploading ? 'Uploading…' : 'Transcribe as-is'}
                            </Button>
                            <Button size="large" variant="tertiary" onClick={() => setFile(null)}>
                              Choose a different recording
                            </Button>
                          </>
                        )}
                      </div>
                    )}

                    {error && (
                      <p
                        role="alert"
                        className="flex items-start gap-2 rounded-xl bg-berry-500/10 px-4 py-3 text-sm text-berry-600"
                      >
                        <span aria-hidden>&#9888;</span>
                        <span>{error}</span>
                      </p>
                    )}

                    {uploadError && (
                      <p
                        role="alert"
                        className="flex items-start gap-2 rounded-xl bg-berry-500/10 px-4 py-3 text-sm text-berry-600"
                      >
                        <span aria-hidden>&#9888;</span>
                        <span>{uploadError}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>

        <footer
          className="fade-up flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-desk-500"
          style={{ animationDelay: '360ms' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="size-3.5" aria-hidden />
            Cleaning runs entirely in your browser
          </span>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-medium text-desk-400 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-300"
          >
            Upload the result for your minutes
          </Link>
        </footer>
      </div>

      {tourOpen && (
        <CoachMarks
          steps={activeSteps(cleanTour(file !== null, cleaned !== null))}
          stage={cleaned ? 'clean-done' : file ? 'clean-config' : 'clean'}
          accountKey={accountKey}
          onFinish={() => setTourOpen(false)}
        />
      )}
    </div>
  );
}

function Slider({
  id,
  dataTour,
  label,
  hint,
  minLabel,
  maxLabel,
  value,
  disabled,
  onChange,
}: {
  id: string;
  dataTour?: string;
  label: string;
  hint: string;
  minLabel: string;
  maxLabel: string;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div data-tour={dataTour}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <label htmlFor={id} className="font-medium text-ink-800">
          {label}
        </label>
        <span className="tabular-nums font-medium text-honey-700">{hint}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-paper-300 accent-honey-500 disabled:opacity-40"
      />
      <div className="mt-1 flex justify-between text-xs text-ink-400">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  );
}

/** Human label for the 0..100 cleaning intensity. */
function strengthHint(strength: number): string {
  if (strength <= 0) return 'None';
  if (strength < 30) return 'Gentle';
  if (strength < 70) return 'Balanced';
  if (strength < 95) return 'Strong';
  return 'Maximum';
}

/** Display name for the selected output format. */
function formatLabel(format: CleanAudioFormat): string {
  return CLEAN_AUDIO_FORMATS.find((f) => f.value === format)?.label ?? 'Opus';
}

/** True when the format is lossy, so the compression slider applies. */
function formatIsLossy(format: CleanAudioFormat): boolean {
  return CLEAN_AUDIO_FORMATS.find((f) => f.value === format)?.lossy ?? true;
}

/** Bitrate the 0..100 compression slider maps to (12–48 kbps Opus speech). */
function compressionToKbps(compression: number): number {
  return 12 + Math.round(((48 - 12) * compression) / 100);
}

function compressionHint(compression: number): string {
  return `${compressionToKbps(compression)} kbps`;
}
