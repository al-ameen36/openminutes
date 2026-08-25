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
  X,
} from 'lucide-react';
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
import { ConfirmModal } from '~/client/components/ui/ConfirmModal';
import { EditableTitle } from '~/client/components/ui/EditableTitle';
import { EditableSpeakerName } from '~/client/components/ui/EditableSpeakerName';
import { MinutesView } from '~/client/components/workspace/MinutesView';
import { TranscriptView } from '~/client/components/workspace/TranscriptView';
import { TourReplayButton } from '~/client/tour/TourReplayButton';
import { CreditsBadge } from '~/client/components/ui/CreditsBadge';
import { ShareModalContent } from './ShareModalContent';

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
  readOnly?: boolean;
  transcriptOnlyEdit?: boolean;
  shareToken?: string;
  authEnabled?: boolean;
  tab?: Tab;
  onTabChange?: (tab: Tab) => void;
  onShareConfigChanged?: () => void;
  banner?: React.ReactNode;
  onReplayTour?: () => void;
  onAddRecording?: () => void;
  onDeletePart?: (partId: string) => void;
  deletingPartId?: string | null;
  onRetimePart?: (partId: string, startOffsetMs: number) => void;
  retimingPartId?: string | null;
  onReorderPart?: (orderedIds: string[]) => void;
  reorderingParts?: boolean;
  notes?: TranscriptNote[];
  onSaveNotes?: (notes: TranscriptNote[]) => void;
  noteAuthor?: string | null;
  auth?: {
    status: 'signed-in' | 'loading' | 'signed-out';
    user?: { email?: string | null; avatarUrl?: string | null };
  };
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
    <div className="relative min-h-dvh bg-[#090A0F] font-sans antialiased text-slate-100 selection:bg-rose-500/30 selection:text-rose-200">
      {/* Ambient Glows */}
      <div
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-32 left-1/3 h-[500px] w-[500px] rounded-full bg-amber-600/10 blur-[140px]"
        aria-hidden
      />

      {/* Noise Texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
        aria-hidden
      />

      <div className="relative mx-auto max-w-md px-6 pb-24 pt-8 sm:px-8">
        {/* Navbar */}
        <header className="mb-10 flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-2">
            {onReplayTour && <TourReplayButton onClick={onReplayTour} />}
            <CreditsBadge />
            {onShareConfigChanged && (
              <button
                type="button"
                data-tour="workspace-share"
                onClick={() => setShowShare(true)}
                title="Share this workspace"
                className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 backdrop-blur-xl transition-all duration-300 hover:border-emerald-500/30 hover:bg-emerald-500/10 hover:text-emerald-400"
              >
                <Link2 className="size-4" aria-hidden />
              </button>
            )}
            {onDeleteWorkspace && (
              <button
                type="button"
                onClick={() => setShowConfirmDelete(true)}
                title="Delete workspace"
                className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 backdrop-blur-xl transition-all duration-300 hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            )}
          </div>
        </header>

        {banner && <div className="mb-8">{banner}</div>}

        {/* Title Section */}
        <div className="fade-up" data-tour="workspace-title">
          <div className="mb-4 flex items-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 backdrop-blur-md">
              <CheckCircle2 className="size-3.5 text-emerald-400" aria-hidden />
              <span className="font-manrope text-[11px] font-bold uppercase tracking-widest text-emerald-300">
                Completed
              </span>
            </div>
            <span className="text-xs text-slate-500">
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

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {meta.map((item, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-xs font-medium text-slate-300 backdrop-blur-md"
              >
                {item.icon}
                {item.label}
              </span>
            ))}
          </div>
        </div>

        {/* Recordings Section */}
        {job.audios.length > 0 && (
          <section className="fade-up mt-8">
            <h2 className="mb-4 flex items-center gap-2 font-manrope text-[11px] font-bold uppercase tracking-widest text-slate-400">
              <span className="size-1.5 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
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
                      onReorderPart && !reorderingParts && 'cursor-grab active:cursor-grabbing',
                      sort.dragId === audio.id && 'shadow-raise',
                    )}
                  >
                    <div className="group flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3 backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.08]">
                      {onReorderPart && (
                        <span aria-hidden className="shrink-0 text-slate-500">
                          <GripVertical className="size-4" aria-hidden />
                        </span>
                      )}
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400">
                        <FileAudio className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">{audio.filename}</p>
                        <p className="mt-0.5 text-xs tabular-nums text-slate-500">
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
                          className="grid size-8 shrink-0 place-items-center rounded-xl text-slate-500 opacity-0 transition-all duration-300 hover:bg-rose-500/10 hover:text-rose-400 disabled:cursor-not-allowed disabled:opacity-30 group-hover:opacity-100"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {onAddRecording && (
              <button
                type="button"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3 text-sm font-medium text-slate-300 backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white sm:w-auto"
                onClick={onAddRecording}
                data-tour="workspace-add-recording"
              >
                <Plus className="size-4" aria-hidden />
                Add another recording
              </button>
            )}
          </section>
        )}

        {/* Participants Section */}
        {minutes.participants.length > 0 && (
          <section className="fade-up mt-8">
            <h2 className="mb-4 flex items-center gap-2 font-manrope text-[11px] font-bold uppercase tracking-widest text-slate-400">
              <span className="size-1.5 rounded-full bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
              Participants
            </h2>
            <div className="flex flex-wrap gap-2">
              {minutes.participants.map((p) => (
                <span
                  key={p.label}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-sm backdrop-blur-md"
                >
                  <Users className="size-3.5 text-slate-500" aria-hidden />
                  <EditableSpeakerName
                    name={speakerDisplayName(p.label, job.speakerNames, p.name)}
                    onSave={(name) => onRenameSpeaker(p.label, name)}
                    readOnly={readOnly || transcriptOnlyEdit}
                  />
                  <span className="text-xs text-slate-500">{p.label}</span>
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Tabs */}
        <nav
          data-tour="workspace-tabs"
          className="mb-10 mt-10 inline-flex rounded-full border border-white/10 bg-white/[0.05] p-1 backdrop-blur-xl"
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
                'rounded-full px-5 py-2 text-sm font-medium transition-all duration-300',
                tab === t
                  ? 'bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-lg shadow-rose-500/25'
                  : 'text-slate-400 hover:text-white',
              )}
            >
              {t === 'minutes' ? 'Meeting minutes' : 'Transcript'}
            </button>
          ))}
        </nav>

        {/* Tab Content */}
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

        {/* Delete Confirmation Modal */}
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

        {/* Share Sheet */}
        {onShareConfigChanged && (
          <div
            className={`fixed inset-0 z-[60] transition-all duration-300 ${
              showShare ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
            onClick={() => setShowShare(false)}
          >
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <div
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.03] p-6 shadow-2xl backdrop-blur-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-6 flex items-center justify-between">
                <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                  Share
                </span>
                <button
                  type="button"
                  onClick={() => setShowShare(false)}
                  className="grid size-8 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-400 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
                >
                  <span className="sr-only">Close</span>
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <ShareModalContent
                job={job}
                onChanged={onShareConfigChanged}
                authEnabled={authEnabled}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Part Start Editor ────────────────────────────────────────────────────── */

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
      className="flex items-center gap-1.5 text-xs text-slate-500"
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
        className="rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1 text-sm tabular-nums text-white caret-rose-400 outline-none backdrop-blur-xl transition-colors focus:border-rose-500/50 disabled:opacity-50"
      />
    </label>
  );
}
