import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { AudioLines, FileAudio, Plus, Trash2, UploadCloud } from 'lucide-react';

import {
  ALLOWED_AUDIO_EXTENSIONS,
  SUPPORTED_AUDIO_LABEL,
  SUPPORTED_AUDIO_UPPER,
} from '~/shared/types';
import { ApiError, createMeetingFromParts, type MeetingUploadProgress } from '~/client/lib/api';
import { cn, fileExtension, formatBytes, stripExt } from '~/client/lib/format';
import { useDragSort } from '~/client/hooks/useDragSort';
import { Button } from '~/client/components/ui/Button';

type PendingPart = {
  key: string;
  file: File;
};

let keySeq = 0;
const partKey = () => `part-${++keySeq}`;

/**
 * The multi-file uploader for a meeting. It only collects audio files — the
 * server measures each recording and stacks them one after the other once it
 * transcribes. Timeline positions are edited after the fact in the workspace.
 * Also used to extend an existing meeting with new parts.
 */
export function PartPicker({
  maxBytes,
  addToJobId,
  submitLabel = 'Generate minutes',
  onSubmitted,
  onCancel,
  tourTarget,
  onPartsChange,
}: {
  maxBytes: number;
  /** When set, uploaded parts append to this meeting instead of a new one. */
  addToJobId?: string;
  submitLabel?: string;
  onSubmitted: (jobId: string) => void;
  onCancel?: () => void;
  tourTarget?: string;
  /** Fired whenever the number of selected files changes (0 → 1+). */
  onPartsChange?: (count: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [parts, setParts] = useState<PendingPart[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<MeetingUploadProgress | null>(null);

  const onProgress = useCallback((p: MeetingUploadProgress) => {
    setProgress(p);
  }, []);

  useEffect(() => {
    onPartsChange?.(parts.length);
  }, [parts.length, onPartsChange]);

  const pickFiles = useCallback(
    (candidates: FileList | File[] | null | undefined) => {
      if (!candidates || candidates.length === 0 || uploading) return;
      setError(null);
      setErrorCode(null);
      const next: PendingPart[] = [];
      for (const candidate of Array.from(candidates)) {
        const ext = fileExtension(candidate.name);
        if (!(ALLOWED_AUDIO_EXTENSIONS as readonly string[]).includes(ext)) {
          setError(
            `"${stripExt(candidate.name)}" is not a supported audio format. Use ${SUPPORTED_AUDIO_LABEL}.`,
          );
          continue;
        }
        if (candidate.size > maxBytes) {
          setError(
            `"${candidate.name}" is ${formatBytes(candidate.size)} — the limit is ${formatBytes(maxBytes)}.`,
          );
          continue;
        }
        next.push({ key: partKey(), file: candidate });
      }
      if (next.length > 0) {
        setParts((prev) => [...prev, ...next]);
        if (inputRef.current) inputRef.current.value = '';
      }
    },
    [maxBytes, uploading],
  );

  const removePart = useCallback(
    (key: string) => {
      if (uploading) return;
      setParts((prev) => prev.filter((p) => p.key !== key));
    },
    [uploading],
  );

  const commitOrder = useCallback(
    (ordered: PendingPart[]) => {
      if (uploading) return;
      setParts(ordered);
    },
    [uploading],
  );

  const sort = useDragSort<PendingPart>({
    items: parts,
    getId: (part) => part.key,
    onCommit: commitOrder,
    disabled: uploading,
  });

  const start = useCallback(async () => {
    if (parts.length === 0 || uploading) return;
    setError(null);
    setErrorCode(null);
    setUploading(true);
    setProgress({ loaded: 0, total: null, partIndex: 0 });
    try {
      const { jobId } = await createMeetingFromParts(
        parts.map((p) => ({ file: p.file })),
        {
          addToJobId,
          onProgress,
        },
      );
      onSubmitted(jobId);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'The upload failed. Check your connection and try again.';
      setError(message);
      setErrorCode(err instanceof ApiError ? err.code : null);
      setUploading(false);
    }
  }, [parts, uploading, addToJobId, onProgress, onSubmitted]);

  const percent =
    progress?.total != null && progress.total > 0
      ? Math.min(1, progress.loaded / progress.total)
      : null;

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
            multiple
            accept={ALLOWED_AUDIO_EXTENSIONS.join(',') + ',audio/*'}
            className="sr-only"
            onChange={(e) => pickFiles(e.target.files)}
          />

          {parts.length === 0 ? (
            <button
              type="button"
              role="button"
              aria-label="Add meeting recordings"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFiles(e.dataTransfer.files);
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
                  Drag and drop recordings here
                </span>
                <span className="mt-1 block text-sm text-ink-500">
                  or{' '}
                  <span className="font-medium text-honey-700 underline decoration-honey-400/50 underline-offset-2">
                    browse from your computer
                  </span>
                  {addToJobId ? ' — new parts continue this meeting' : ' — put them in any order'}
                </span>
              </span>
              <span className="text-xs tracking-wide text-ink-400">
                {SUPPORTED_AUDIO_UPPER} — up to {formatBytes(maxBytes)} each
              </span>
              <span className="text-xs text-ink-400">
                Uploaded as-is. Noisy recording?{' '}
                <Link
                  to="/clean"
                  className="font-medium text-honey-700 underline decoration-honey-400/50 underline-offset-2"
                >
                  Clean it first
                </Link>
                .
              </span>
            </button>
          ) : (
            <div className="flex flex-col gap-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400">
                Meeting recordings ({parts.length})
              </p>

              <ul
                ref={sort.listRef}
                data-tour="upload-reorder"
                onPointerDown={sort.onPointerDown}
                onPointerMove={sort.onPointerMove}
                onPointerUp={sort.onPointerUp}
                onPointerCancel={sort.onPointerCancel}
                className={cn('space-y-2.5', sort.dragId && 'select-none')}
                aria-label="Selected recordings"
              >
                {parts.map((part, i) => (
                  <li
                    key={part.key}
                    ref={sort.itemRef(part.key)}
                    data-drag-id={part.key}
                    style={sort.dragStyle(part.key, i) ?? undefined}
                    title="Drag to reorder"
                    className={cn(
                      'flex cursor-grab touch-none items-center gap-4 rounded-2xl border border-paper-200 bg-paper-100/70 p-4 active:cursor-grabbing',
                      sort.dragId === part.key && 'shadow-raise',
                    )}
                  >
                    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-paper-200 text-ink-600">
                      <FileAudio className="size-6" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink-950">{part.file.name}</p>
                      <p className="mt-0.5 text-sm text-ink-500">{formatBytes(part.file.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePart(part.key)}
                      disabled={uploading}
                      aria-label={`Remove ${part.file.name}`}
                      className="rounded-full p-2 text-ink-400 transition-colors hover:bg-paper-200 hover:text-ink-800 disabled:opacity-40"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="large"
                  variant="tertiary"
                  onClick={() => inputRef.current?.click()}
                  disabled={uploading}
                  aria-label="Add another recording"
                >
                  <Plus className="size-4" aria-hidden />
                  Add another
                </Button>
                {onCancel && (
                  <Button size="large" variant="tertiary" onClick={onCancel} disabled={uploading}>
                    Cancel
                  </Button>
                )}
              </div>

              {uploading && (
                <div aria-live="polite">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="inline-flex items-center gap-2 text-ink-600">
                      <AudioLines className="size-4 animate-pulse text-honey-600" aria-hidden />
                      Uploading part {(progress?.partIndex ?? 0) + 1} of {parts.length}…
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
                </div>
              )}

              {!uploading && (
                <Button
                  size="large"
                  onClick={start}
                  className="flex-1 py-2"
                  disabled={parts.length === 0}
                >
                  {submitLabel}
                </Button>
              )}
            </div>
          )}

          {error && (
            <div className="mt-4 space-y-2">
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-berry-500/10 px-4 py-3 text-sm text-berry-600"
              >
                <span aria-hidden>&#9888;</span>
                <span>{error}</span>
              </p>
              {errorCode === 'out_of_credits' && (
                <Link
                  to="/billing"
                  className="inline-flex items-center gap-1.5 rounded-full bg-honey-400 px-4 py-2 text-sm font-semibold text-ink-950 transition-colors hover:bg-honey-300"
                >
                  Add credits
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
