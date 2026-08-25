import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { AlertCircle, Check, FileAudio, GripVertical, Plus, UploadCloud, X } from 'lucide-react';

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
  addToJobId?: string;
  submitLabel?: string;
  onSubmitted: (jobId: string) => void;
  onCancel?: () => void;
  tourTarget?: string;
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
          'relative flex flex-col rounded-3xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl transition-all duration-300',
          'focus-within:border-white/25 focus-within:bg-white/[0.05]',
          dragging && 'border-rose-500/80 bg-white/[0.06] ring-2 ring-rose-500/20',
        )}
      >
        <span className="mb-4 font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
          Audio Record Files
        </span>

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
              'group relative flex w-full flex-col items-center gap-3.5 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center transition-all duration-300',
              'hover:border-white/25 hover:bg-white/[0.04]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40',
              dragging && 'border-rose-500/60 bg-rose-500/[0.05]',
            )}
          >
            <div className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] shadow-inner transition-transform duration-300 group-hover:scale-105">
              <UploadCloud
                className="size-6 text-slate-300 transition-colors group-hover:text-white"
                strokeWidth={1.75}
                aria-hidden
              />
            </div>

            <div>
              <span className="block font-sans text-[15px] font-semibold text-white">
                Drag files to upload
              </span>
              <span className="mt-0.5 block text-xs font-medium text-slate-500">
                or choose from your computer
              </span>
            </div>

            <span className="inline-flex items-center rounded-xl border border-white/10 bg-white/10 px-4 py-2 text-xs font-bold text-white transition-all hover:bg-white/20 active:scale-95">
              Browse file
            </span>

            <span className="font-manrope text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              {SUPPORTED_AUDIO_UPPER} • Max {formatBytes(maxBytes)} each
            </span>
          </button>
        ) : (
          <div className="flex flex-col">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                {uploading ? 'Uploading recordings...' : 'Queued Files'}
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-xs font-bold text-slate-300">
                {parts.length}
              </span>
            </div>

            <ul
              ref={sort.listRef}
              data-tour="upload-reorder"
              onPointerDown={sort.onPointerDown}
              onPointerMove={sort.onPointerMove}
              onPointerUp={sort.onPointerUp}
              onPointerCancel={sort.onPointerCancel}
              className={cn('divide-y divide-white/5', sort.dragId && 'select-none')}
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
              <div className="mt-5 flex items-center gap-2.5 pt-4 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-xs font-bold text-slate-300 transition-all hover:border-white/20 hover:bg-white/10 hover:text-white active:scale-95"
                >
                  <Plus className="size-3.5 stroke-[2.5]" aria-hidden />
                  Add another
                </button>
                <button
                  type="button"
                  onClick={start}
                  className="flex-1 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-rose-500/20 transition-all hover:bg-rose-600 hover:shadow-rose-500/30 active:scale-95"
                >
                  {submitLabel}
                </button>
              </div>
            )}

            {uploading && (
              <button
                type="button"
                onClick={onCancel}
                className="mt-5 w-full rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-xs font-bold text-slate-400 transition-all hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 space-y-2">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-500/80 bg-rose-500/10 p-3.5 text-xs font-medium text-rose-400"
            >
              <AlertCircle className="size-4 shrink-0 stroke-[2] text-rose-500" />
              <span className="flex-1 leading-relaxed">{error}</span>
            </div>
            {errorCode === 'out_of_credits' && (
              <Link
                to="/billing"
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-rose-600"
              >
                Add credits
              </Link>
            )}
          </div>
        )}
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
  return (
    <li
      ref={sort.itemRef(part.key)}
      data-drag-id={part.key}
      style={sort.dragStyle(part.key, index) ?? undefined}
      title="Drag to reorder"
      className={cn(
        'group flex items-center gap-3 py-3 transition-colors duration-150',
        'cursor-grab touch-none active:cursor-grabbing',
        sort.dragId === part.key && 'z-10 rounded-xl bg-white/[0.08] shadow-2xl backdrop-blur-md',
      )}
    >
      <span className="text-slate-600 opacity-0 transition-opacity group-hover:opacity-100">
        <GripVertical className="size-4" />
      </span>

      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-rose-400">
        <FileAudio className="size-4 stroke-[1.75]" aria-hidden />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate font-sans text-[13.5px] font-semibold text-white">
            {part.file.name}
            <span className="ml-2 font-normal text-slate-500">{formatBytes(part.file.size)}</span>
          </p>
          <button
            type="button"
            onClick={onRemove}
            disabled={uploading}
            aria-label={`Remove ${part.file.name}`}
            className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-white/10 hover:text-slate-300 disabled:opacity-40"
          >
            <X className="size-3.5 stroke-[2]" aria-hidden />
          </button>
        </div>

        {/* Track */}
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-rose-500 transition-all duration-300"
            style={{ width: '100%' }}
          />
        </div>

        <div className="mt-1.5 flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1 font-semibold text-rose-400">
            <Check className="size-3 stroke-[2.5]" aria-hidden />
            Ready
          </span>
        </div>
      </div>
    </li>
  );
}
