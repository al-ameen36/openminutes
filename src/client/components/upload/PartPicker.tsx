import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Check, FileAudio, Plus, UploadCloud, X } from 'lucide-react';

import {
  ALLOWED_AUDIO_EXTENSIONS,
  SUPPORTED_AUDIO_LABEL,
  SUPPORTED_AUDIO_UPPER,
} from '~/shared/types';
import { ApiError, createMeetingFromParts } from '~/client/lib/api';
import { cn, fileExtension, formatBytes, stripExt } from '~/client/lib/format';
import { useDragSort } from '~/client/hooks/useDragSort';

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

  const onProgress = useCallback(() => {}, []);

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

  return (
    <div className="w-full" data-tour={tourTarget}>
      <div
        className={cn(
          'relative rounded-[22px] bg-white text-[#1b1d20] transition-all duration-200',
          'shadow-[0_1px_2px_rgba(20,20,30,0.04),0_30px_60px_-24px_rgba(30,20,60,0.25)]',
          dragging && '-translate-y-0.5',
        )}
      >
        <div className="p-6">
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
                'group flex w-full flex-col items-center gap-4 rounded-[14px] border-2 border-dashed border-[#d6d9de] px-6 py-16 text-center transition-colors',
                'hover:border-[#3d7bf0]/50 hover:bg-[#f2f6ff]',
                'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3d7bf0]',
                dragging && 'border-[#3d7bf0] bg-[#f2f6ff]',
              )}
            >
              <span className="text-[#c7cbd1] transition-colors group-hover:text-[#3d7bf0]/60">
                <UploadCloud className="size-9" strokeWidth={1.5} aria-hidden />
              </span>
              <span>
                <span className="block text-[15px] font-medium text-[#4c5157]">
                  Drag files to upload
                </span>
                <span className="mt-1 block text-[13px] text-[#8b8f96]">or</span>
              </span>
              <span className="rounded-[9px] bg-[#3d7bf0] px-[22px] py-[11px] text-[14px] font-semibold text-white transition-colors hover:bg-[#2f63cc]">
                Browse file
              </span>
              <span className="text-[12px] tracking-wide text-[#8b8f96]">
                {SUPPORTED_AUDIO_UPPER} — up to {formatBytes(maxBytes)} each
              </span>
            </button>
          ) : (
            <div className="flex flex-col">
              <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8b8f96]">
                {uploading ? 'Uploading...' : 'Selected files'} ({parts.length})
              </p>

              <ul
                ref={sort.listRef}
                data-tour="upload-reorder"
                onPointerDown={sort.onPointerDown}
                onPointerMove={sort.onPointerMove}
                onPointerUp={sort.onPointerUp}
                onPointerCancel={sort.onPointerCancel}
                className={cn('flex flex-col', sort.dragId && 'select-none')}
                aria-label="Selected recordings"
              >
                {parts.map((part, i) => (
                  <FileRow
                    key={part.key}
                    part={part}
                    index={i}
                    sort={sort}
                    uploading={uploading}
                    onRemove={() => removePart(part.key)}
                  />
                ))}
              </ul>

              {!uploading && (
                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-[10px] bg-[#f1f2f5] px-4 py-2.5 text-[13px] font-semibold text-[#1b1d20] transition-colors hover:bg-[#e3e6ea]"
                  >
                    <Plus className="size-3.5" aria-hidden />
                    Add another
                  </button>
                  <button
                    type="button"
                    onClick={start}
                    className="flex-1 rounded-[10px] bg-[#3d7bf0] px-4 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2f63cc]"
                  >
                    {submitLabel}
                  </button>
                </div>
              )}

              {uploading && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="mt-4 w-full rounded-[10px] bg-[#f1f2f5] px-4 py-3 text-[14px] font-semibold text-[#1b1d20] transition-colors hover:bg-[#e3e6ea]"
                >
                  Cancel
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="mt-4 space-y-2">
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-[#fef2f2] px-4 py-3 text-sm text-[#e5473c]"
              >
                <span aria-hidden>&#9888;</span>
                <span>{error}</span>
              </p>
              {errorCode === 'out_of_credits' && (
                <Link
                  to="/billing"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#3d7bf0] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#2f63cc]"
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

/* ── File row ────────────────────────────────────────────────────────────── */

function FileRow({
  part,
  index,
  sort,
  uploading,
  onRemove,
}: {
  part: PendingPart;
  index: number;
  sort: ReturnType<typeof useDragSort<PendingPart>>;
  uploading: boolean;
  onRemove: () => void;
}) {
  const ext = fileExtension(part.file.name);
  const iconClass =
    ext === 'pdf'
      ? 'text-[#e5473c]'
      : ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)
        ? 'text-[#3d7bf0]'
        : 'text-[#8b8f96]';

  return (
    <li
      ref={sort.itemRef(part.key)}
      data-drag-id={part.key}
      style={sort.dragStyle(part.key, index) ?? undefined}
      title="Drag to reorder"
      className={cn(
        'flex items-center gap-3 border-b border-[#eceef1] py-3 animation-[slideIn_0.3s_ease] last:border-b-0',
        'cursor-grab touch-none active:cursor-grabbing',
        sort.dragId === part.key && 'shadow-raise',
      )}
    >
      <span
        className={`grid size-[34px] shrink-0 place-items-center rounded-lg bg-[#f1f2f5] ${iconClass}`}
      >
        <FileAudio className="size-4" strokeWidth={1.5} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate text-[13.5px] font-semibold text-[#1b1d20]">
            {part.file.name}{' '}
            <span className="font-normal text-[#8b8f96]">
              &middot; {formatBytes(part.file.size)}
            </span>
          </p>
          <button
            type="button"
            onClick={onRemove}
            disabled={uploading}
            aria-label={`Remove ${part.file.name}`}
            className="shrink-0 p-0.5 text-[#b3b7bd] transition-colors hover:text-[#8b8f96] disabled:opacity-40"
          >
            <X className="size-3.5" strokeWidth={2} aria-hidden />
          </button>
        </div>
        {/* Progress track */}
        <div className="mt-2 h-[5px] overflow-hidden rounded bg-[#eceef1]">
          <div
            className="h-full rounded bg-[#3d7bf0] transition-[width] duration-200"
            style={{ width: '100%' }}
          />
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[12px]">
          <span className="flex items-center gap-1 text-[#22a35a] font-semibold">
            <Check className="size-3" strokeWidth={2.5} aria-hidden />
            Ready
          </span>
        </div>
      </div>
    </li>
  );
}
