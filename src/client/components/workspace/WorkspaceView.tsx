import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  Clock,
  FileAudio,
  GripVertical,
  Link2,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { Link } from '@tanstack/react-router';

import type { Job, Transcript, TranscriptNote } from '~/shared/types';
import type { MeetingMinutes } from '~/shared/types';
import { meetingDurationMs } from '~/shared/types';
import {
  cn,
  formatBytes,
  formatMs,
  languageLabel,
  msToTimeInput,
  speakerDisplayName,
  timeInputToMs,
} from '~/client/lib/format';
import { useDragSort } from '~/client/hooks/useDragSort';
import { Logo } from '~/client/components/ui/Logo';
import { Badge } from '~/client/components/ui/Badge';
import { ConfirmModal } from '~/client/components/ui/ConfirmModal';
import { EditableTitle } from '~/client/components/ui/EditableTitle';
import { EditableSpeakerName } from '~/client/components/ui/EditableSpeakerName';
import { MinutesView } from '~/client/components/workspace/MinutesView';
import { TranscriptView } from '~/client/components/workspace/TranscriptView';
import { ShareModal } from '~/client/components/workspace/ShareModal';
import { TourReplayButton } from '~/client/tour/TourReplayButton';
import { CreditsBadge } from '~/client/components/ui/CreditsBadge';

export type Tab = 'minutes' | 'transcript';

export function WorkspaceView({
  job,
  minutes,
  transcript,
  onCorrectWords,
  onRenameTitle,
  onRenameSpeaker,
  onDeleteWorkspace,
  isDeletingWorkspace = false,
  renameError = null,
  aiEnabled = false,
  aiTemplates = [],
  structuredMinutesStale = false,
  structuredMinutesLoading = false,
  structuredMinutesError = null,
  onGenerateStructured,
  readOnly = false,
  transcriptOnlyEdit = false,
  shareToken,
  authEnabled = false,
  tab: controlledTab,
  onTabChange,
  onShareConfigChanged,
  banner,
  onReplayTour,
  onAddRecording,
  onDeletePart,
  deletingPartId = null,
  onRetimePart,
  retimingPartId = null,
  onReorderPart,
  reorderingParts = false,
  notes = [],
  onSaveNotes,
  noteAuthor = null,
}: {
  job: Job;
  minutes: MeetingMinutes;
  transcript: Transcript;
  onCorrectWords: (covered: { segment: number; word: number }[], text: string) => void;
  onRenameTitle: (title: string) => void;
  onRenameSpeaker: (label: string, name: string) => void;
  onDeleteWorkspace?: () => void;
  isDeletingWorkspace?: boolean;
  renameError?: string | null;
  aiEnabled?: boolean;
  aiTemplates?: string[];
  structuredMinutesStale?: boolean;
  structuredMinutesLoading?: boolean;
  structuredMinutesError?: string | null;
  onGenerateStructured?: () => void;
  /** Read-only rendering (shared link without edit permission). */
  readOnly?: boolean;
  /** Shared-link editor in account mode: transcript corrections are allowed
   * while title, speakers, notes and AI minutes stay read-only (owner-only). */
  transcriptOnlyEdit?: boolean;
  /** When present, AI minutes are generated through the shared-workspace API. */
  shareToken?: string;
  /** Account auth (Supabase) on: drives the share-modal copy about editing. */
  authEnabled?: boolean;
  /** Controlled active tab; defaults to internal state when omitted. */
  tab?: Tab;
  onTabChange?: (tab: Tab) => void;
  /** Owner-only: called after share settings change so the job can be refetched. */
  onShareConfigChanged?: () => void;
  /** Optional strip rendered between the header and the workspace content. */
  banner?: React.ReactNode;
  /** Shows the "?" replay button in the header when provided. */
  onReplayTour?: () => void;
  /** Owner-only: opens the "add recording" flow that extends the meeting. */
  onAddRecording?: () => void;
  /** Owner-only: removes a meeting audio part (shown per part when provided). */
  onDeletePart?: (partId: string) => void;
  /** The audio part currently being removed, to disable its button. */
  deletingPartId?: string | null;
  /** Owner-only: moves a part to a new start time (later parts shift along). */
  onRetimePart?: (partId: string, startOffsetMs: number) => void;
  /** The audio part currently being moved, to disable its editor. */
  retimingPartId?: string | null;
  /** Owner-only: rearranges the recordings into a new timeline order. */
  onReorderPart?: (orderedIds: string[]) => void;
  /** True while the reorder request is in flight. */
  reorderingParts?: boolean;
  /** User-added annotations pinned after transcript paragraphs. */
  notes?: TranscriptNote[];
  /** Persists the full note list; omitted (or readOnly) hides note editing. */
  onSaveNotes?: (notes: TranscriptNote[]) => void;
  /** Account email attributed to new notes; null in guest/legacy mode. */
  noteAuthor?: string | null;
}) {
  const [internalTab, setInternalTab] = useState<Tab>('minutes');
  const tab = controlledTab ?? internalTab;
  const setTab = onTabChange ?? setInternalTab;
  const [focusRefId, setFocusRefId] = useState<number | null>(null);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [showShare, setShowShare] = useState(false);

  const meta = useMemo(() => {
    const items: { icon: React.ReactNode; label: string }[] = [];
    const durationMs = meetingDurationMs(job.audios);
    if (durationMs != null)
      items.push({
        icon: <Clock className="size-3.5" aria-hidden />,
        label: formatMs(durationMs),
      });
    const totalBytes = job.audios.reduce((sum, a) => sum + (a.size ?? 0), 0);
    items.push({
      icon: <FileAudio className="size-3.5" aria-hidden />,
      label: formatBytes(totalBytes),
    });
    if (minutes.participants.length > 0)
      items.push({
        icon: <Users className="size-3.5" aria-hidden />,
        label: `${minutes.participants.length} speaker${minutes.participants.length === 1 ? '' : 's'}`,
      });
    const lang = languageLabel(job.transcript?.language ?? null);
    if (lang)
      items.push({
        icon: <AudioLines className="size-3.5" aria-hidden />,
        label: lang,
      });
    return items;
  }, [job, minutes]);

  const goToTranscript = (refId: number) => {
    setTab('transcript');
    setFocusRefId(refId);
  };

  const sort = useDragSort<Job['audios'][number]>({
    items: job.audios,
    getId: (audio) => audio.id,
    onCommit: (ordered) => onReorderPart?.(ordered.map((audio) => audio.id)),
    disabled: !onReorderPart || reorderingParts,
  });

  return (
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto max-w-2xl px-6 pb-24 pt-8 sm:px-8">
        <header className="mb-10 flex items-center justify-between">
          <Link
            to="/"
            className="transition-opacity hover:opacity-80"
            aria-label="OpenMinutes home"
          >
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            {onReplayTour && <TourReplayButton onClick={onReplayTour} />}
            <CreditsBadge />
            {onShareConfigChanged && (
              <button
                type="button"
                data-tour="workspace-share"
                onClick={() => setShowShare(true)}
                title="Share this workspace"
                className="grid size-9 place-items-center rounded-full border border-desk-line text-desk-400 transition-colors hover:border-leaf-500/40 hover:bg-leaf-500/10 hover:text-leaf-400"
              >
                <Link2 className="size-4" aria-hidden />
              </button>
            )}
            {onDeleteWorkspace && (
              <button
                type="button"
                onClick={() => setShowConfirmDelete(true)}
                title="Delete workspace"
                className="grid size-9 place-items-center rounded-full border border-desk-line text-desk-400 transition-colors hover:border-berry-500/40 hover:bg-berry-500/10 hover:text-berry-400"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            )}
            <Link
              to="/"
              className="rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              New recording
            </Link>
          </div>
        </header>

        {banner && <div className="mb-8">{banner}</div>}

        <div className="fade-up" data-tour="workspace-title">
          <div className="mb-3 flex items-center gap-2">
            <Badge className="border-leaf-500/30 bg-leaf-500/10 text-leaf-500">
              <CheckCircle2 className="size-3.5" aria-hidden />
              Completed
            </Badge>
            <span className="text-xs text-desk-500">
              {job.audios.length} audio file{job.audios.length === 1 ? '' : 's'}
            </span>
          </div>

          <EditableTitle
            title={job.title}
            onSave={onRenameTitle}
            placeholder={minutes.title}
            error={renameError}
            readOnly={readOnly || transcriptOnlyEdit}
          />

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {meta.map((item, i) => (
              <Badge key={i} className="gap-1.5">
                {item.icon}
                {item.label}
              </Badge>
            ))}
          </div>
        </div>

        {job.audios.length > 0 && (
          <section className="fade-up mt-6">
            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-desk-500">
              Recordings
            </h2>
            <ul
              ref={sort.listRef}
              data-tour="workspace-reorder"
              onPointerDown={sort.onPointerDown}
              onPointerMove={sort.onPointerMove}
              onPointerUp={sort.onPointerUp}
              onPointerCancel={sort.onPointerCancel}
              className={cn('space-y-2', sort.dragId && 'select-none')}
            >
              {job.audios.map((audio, i) => {
                const prevEnd =
                  i === 0
                    ? 0
                    : job.audios[i - 1].startOffsetMs + (job.audios[i - 1].durationMs ?? 0);
                const endMs = audio.startOffsetMs + (audio.durationMs ?? 0);
                return (
                  <li
                    key={audio.id}
                    ref={sort.itemRef(audio.id)}
                    data-drag-id={audio.id}
                    style={sort.dragStyle(audio.id, i) ?? undefined}
                    title={onReorderPart ? 'Drag to reorder' : undefined}
                    className={cn(
                      'flex touch-none flex-wrap items-center gap-3 rounded-lg border border-desk-line bg-white/[0.03] px-4 py-3',
                      onReorderPart && !reorderingParts && 'cursor-grab active:cursor-grabbing',
                      sort.dragId === audio.id && 'shadow-raise',
                    )}
                  >
                    {onReorderPart && (
                      <span aria-hidden className="shrink-0 text-desk-500">
                        <GripVertical className="size-4" aria-hidden />
                      </span>
                    )}
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/5 text-desk-400">
                      <FileAudio className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{audio.filename}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-desk-500">
                        {audio.durationMs != null ? formatMs(audio.durationMs) : '—'}
                        {audio.durationMs != null && <> · ends {formatMs(endMs)}</>}
                      </p>
                    </div>
                    {onRetimePart && (
                      <div className="flex items-center gap-2" data-tour="workspace-retime">
                        <PartStartEditor
                          valueMs={audio.startOffsetMs}
                          minMs={prevEnd}
                          disabled={retimingPartId === audio.id}
                          onCommit={(ms) => onRetimePart(audio.id, ms)}
                        />
                      </div>
                    )}
                    {onDeletePart && (
                      <button
                        type="button"
                        onClick={() => onDeletePart(audio.id)}
                        disabled={
                          deletingPartId === audio.id ||
                          retimingPartId === audio.id ||
                          reorderingParts
                        }
                        aria-label={`Remove ${audio.filename}`}
                        title="Remove this audio (re-transcribes the meeting)"
                        className="grid size-8 shrink-0 place-items-center rounded-full text-desk-500 transition-colors hover:bg-berry-500/10 hover:text-berry-400 disabled:opacity-40"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {onAddRecording && (
              <button
                type="button"
                data-tour="workspace-add-recording"
                onClick={onAddRecording}
                className="mt-3 inline-flex items-center gap-2 rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                <Plus className="size-4" aria-hidden />
                Add another recording
              </button>
            )}
          </section>
        )}

        {minutes.participants.length > 0 && (
          <section className="fade-up mt-6">
            <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-desk-500">
              Participants
            </h2>
            <div className="flex flex-wrap gap-2">
              {minutes.participants.map((p) => (
                <span
                  key={p.label}
                  className="inline-flex items-center gap-2 rounded-full border border-desk-line bg-white/5 px-3.5 py-1.5 text-sm"
                >
                  <Users className="size-3.5 text-desk-500" aria-hidden />
                  <EditableSpeakerName
                    name={speakerDisplayName(p.label, job.speakerNames, p.name)}
                    onSave={(name) => onRenameSpeaker(p.label, name)}
                    readOnly={readOnly || transcriptOnlyEdit}
                  />
                  <span className="text-xs text-desk-500">{p.label}</span>
                </span>
              ))}
            </div>
          </section>
        )}

        <nav
          data-tour="workspace-tabs"
          className="mb-10 mt-10 inline-flex rounded-full border border-desk-line bg-white/5 p-1"
          role="tablist"
          aria-label="Workspace sections"
          onKeyDown={(e) => {
            const tabs = ['minutes', 'transcript'] as const;
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const dir = e.key === 'ArrowRight' ? 1 : -1;
            const index = tabs.indexOf(tab);
            setTab(tabs[(index + dir + tabs.length) % tabs.length]);
          }}
        >
          {(['minutes', 'transcript'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
              className={cn(
                'rounded-full px-5 py-2 text-sm font-medium transition-colors',
                tab === t ? 'bg-white text-ink-950 shadow-sm' : 'text-desk-400 hover:text-white',
              )}
            >
              {t === 'minutes' ? 'Meeting minutes' : 'Transcript'}
            </button>
          ))}
        </nav>

        {tab === 'minutes' ? (
          <div id="panel-minutes" role="tabpanel" aria-labelledby="tab-minutes">
            <MinutesView
              minutes={minutes}
              speakerNames={job.speakerNames}
              onGoToTranscript={goToTranscript}
              aiEnabled={aiEnabled && !readOnly && !transcriptOnlyEdit}
              aiTemplates={aiTemplates}
              jobId={job.id}
              shareToken={shareToken}
              structuredMinutesStale={structuredMinutesStale}
              structuredMinutesLoading={structuredMinutesLoading}
              structuredMinutesError={structuredMinutesError}
              onGenerateStructured={
                readOnly || transcriptOnlyEdit ? undefined : onGenerateStructured
              }
            />
          </div>
        ) : (
          <div id="panel-transcript" role="tabpanel" aria-labelledby="tab-transcript">
            <TranscriptView
              transcript={transcript}
              focusRefId={focusRefId}
              onCorrectWords={onCorrectWords}
              downloadTitle={job.title ?? minutes.title}
              speakerNames={job.speakerNames}
              onRenameSpeaker={transcriptOnlyEdit ? undefined : onRenameSpeaker}
              readOnly={readOnly && !transcriptOnlyEdit}
              transcriptEdits={job.transcriptEdits}
              notes={notes}
              onSaveNotes={readOnly ? undefined : onSaveNotes}
              noteAuthor={noteAuthor}
            />
          </div>
        )}
      </div>

      {onDeleteWorkspace && (
        <ConfirmModal
          isOpen={showConfirmDelete}
          title={`Delete "${job.title ?? minutes.title}"?`}
          description="This action cannot be undone. This workspace recording and transcript will be permanently deleted."
          isLoading={isDeletingWorkspace}
          onConfirm={() => {
            onDeleteWorkspace();
          }}
          onClose={() => setShowConfirmDelete(false)}
        />
      )}

      {onShareConfigChanged && (
        <ShareModal
          isOpen={showShare}
          job={job}
          onClose={() => setShowShare(false)}
          onChanged={onShareConfigChanged}
          authEnabled={authEnabled}
        />
      )}
    </div>
  );
}

/**
 * Editable "starts at" field for one recording. Commits on blur or Enter; the
 * value is clamped so the part can't slide onto the previous section, and
 * editing a part shifts every one after it (cascade).
 */
function PartStartEditor({
  valueMs,
  minMs,
  disabled,
  onCommit,
}: {
  valueMs: number;
  minMs: number;
  disabled: boolean;
  onCommit: (startOffsetMs: number) => void;
}) {
  const [draft, setDraft] = useState(msToTimeInput(valueMs));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(msToTimeInput(valueMs));
  }, [valueMs]);

  const commit = () => {
    const parsed = timeInputToMs(draft);
    if (parsed == null) {
      setDraft(msToTimeInput(valueMs));
      return;
    }
    const clamped = Math.max(minMs, parsed);
    if (clamped !== valueMs) onCommit(clamped);
    else setDraft(msToTimeInput(clamped));
  };

  return (
    <label
      className="flex items-center gap-1.5 text-xs text-desk-500"
      title="Start time — later recordings shift along with it"
    >
      <Clock className="size-3.5" aria-hidden />
      <span className="sr-only">Starts at</span>
      <input
        ref={inputRef}
        type="time"
        step="1"
        value={draft}
        min={msToTimeInput(minMs)}
        disabled={disabled}
        aria-label="Start time"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            inputRef.current?.blur();
          }
        }}
        className="rounded-lg border border-desk-line bg-white/[0.03] px-2 py-1 text-sm tabular-nums text-white caret-honey-400 outline-none transition-colors focus:border-honey-500/50 disabled:opacity-50"
      />
    </label>
  );
}
